// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { AppUpdatedError, checkAppUpdated } from '../app_update';
import type { Coord, RoadSurface } from '../gpx_parser';
import haversine from '../haversine';
import type { ProfilePoint } from './graph';
import { getOsrmRoute } from './osrm';
import type { HillPreference, RouteOptions } from './profile';
import type { SourceConfig } from './source';
import { cacheClear } from './tile_cache';
import type { WorkerRequest, WorkerResponse } from './worker';

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (r: WorkerResponse) => void; reject: (e: Error) => void }>();

/**
 * Stop the worker; the next call starts a fresh one.  Returns a function
 * that fails everything that was in flight.
 */
function stopWorker(): (err: Error) => void {
	const inFlight = [...pending.values()];
	pending.clear();
	worker?.terminate();
	worker = null;
	return (err) => {
		for (const p of inFlight) p.reject(err);
	};
}

/**
 * Delete the road and elevation data downloaded for routing, both stored and
 * in memory.
 */
export async function clearRoutingData(): Promise<void> {
	// First, or it could store another download after the cache is emptied.
	stopWorker()(new Error('The map data was cleared.'));
	await cacheClear();
}

function getWorker(): Worker {
	if (!worker) {
		worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
		let hasRun = false;
		worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
			hasRun = true;
			const msg = ev.data;
			const p = pending.get(msg.id);
			if (!p) return;
			pending.delete(msg.id);
			if ('error' in msg) p.reject(new Error(msg.error));
			else p.resolve(msg);
		};
		worker.onerror = async (ev) => {
			const fail = stopWorker();
			// The worker's files are only loaded when it's first needed, so a
			// page opened before an update may find them gone.
			const updated = !hasRun && (await checkAppUpdated());
			fail(updated ? new AppUpdatedError() : new Error(`Routing worker failed: ${ev.message}`));
		};
	}
	return worker;
}

function ask(req: DistributiveOmit<WorkerRequest, 'id'>): Promise<WorkerResponse> {
	const id = nextId++;
	return new Promise((resolve, reject) => {
		pending.set(id, { resolve, reject });
		getWorker().postMessage({ ...req, id } as WorkerRequest);
	});
}

const elevationUrl = () => process.env.NEXT_PUBLIC_ELEVATION_TILES_URL ?? '';

const roadSource = (): SourceConfig =>
	process.env.NEXT_PUBLIC_OVERPASS_URL
		? { type: 'overpass', url: process.env.NEXT_PUBLIC_OVERPASS_URL }
		: { type: 'vector', url: process.env.NEXT_PUBLIC_ROUTING_TILES_URL };

async function routeLocally(waypoints: Coord[], options: RouteOptions): Promise<ProfilePoint[]> {
	const res = await ask({
		kind: 'route',
		waypoints: waypoints.map(({ lat, lon }) => ({ lat, lon })),
		source: roadSource(),
		elevationUrl: elevationUrl(),
		options,
	});
	return 'route' in res ? res.route : [];
}

export { ANY_GRADE_PCT, DEFAULT_MAX_GRADE_PCT, MAX_GRADE_CHOICES_PCT } from './profile';
export type { HillPreference, ProfilePoint, RouteOptions };

/**
 * Get a bicycle route through two or more waypoints.
 *
 * By default the route is computed in the browser, in a Web Worker, on
 * OpenStreetMap road data from vector tiles downloaded for the area around
 * the route (NEXT_PUBLIC_ROUTING_TILES_URL), or from an Overpass server if
 * NEXT_PUBLIC_OVERPASS_URL is set.  If
 * NEXT_PUBLIC_OSRM_BASE_URL is set, a self-hosted OSRM server is used instead.
 *
 * `options` only apply to the local router; OSRM uses its own profile.
 *
 * @returns Route coordinates, including all intermediate points.  Points
 *          from the local router carry terrain heights (`ele`) where known,
 *          with extra points on slopes so the profile follows the terrain.
 * @throws Error if no route can be found or map data can't be loaded.
 */
export async function getRoute(waypoints: Coord[], options: RouteOptions = {}): Promise<ProfilePoint[]> {
	if (waypoints.length < 2) return waypoints;
	const osrm = process.env.NEXT_PUBLIC_OSRM_BASE_URL;
	return osrm ? getOsrmRoute(osrm, waypoints) : routeLocally(waypoints, options);
}

/**
 * Terrain heights in metres at points, from the same elevation tiles the
 * router uses (NEXT_PUBLIC_ELEVATION_TILES_URL), cached in the browser.
 * For points the router didn't produce, such as straight-line legs and
 * imported tracks without heights.
 *
 * @returns One height per point, or null where none is available.
 */
export async function getElevations(points: Coord[]): Promise<(number | null)[]> {
	if (points.length === 0) return [];
	const res = await ask({
		kind: 'elevations',
		points: points.map(({ lat, lon }) => ({ lat, lon })),
		elevationUrl: elevationUrl(),
	});
	return 'elevations' in res ? res.elevations : points.map(() => null);
}

/** Tracks are matched to roads in pieces of this many metres, so that routing requests can go in between. */
const SURFACE_CHUNK_M = 20_000;

/**
 * Road surfaces along a track the router didn't produce, such as an imported
 * GPX file, by matching it to the same road data the router uses.
 *
 * @returns For each point, the surface of the road leading up to it.
 * @throws Error if map data can't be loaded, or when aborted.
 */
export async function getSurfaces(track: Coord[], signal?: AbortSignal): Promise<RoadSurface[]> {
	const out: RoadSurface[] = track.length > 0 ? ['unknown'] : [];
	for (let from = 0; from + 1 < track.length; ) {
		signal?.throwIfAborted();
		let to = from + 1;
		for (let d = 0; to + 1 < track.length; to++) {
			d += haversine([track[to - 1].lat, track[to - 1].lon], [track[to].lat, track[to].lon]);
			if (d > SURFACE_CHUNK_M) break;
		}
		const res = await ask({
			kind: 'surfaces',
			track: track.slice(from, to + 1).map(({ lat, lon }) => ({ lat, lon })),
			source: roadSource(),
			elevationUrl: elevationUrl(),
		});
		if ('surfaces' in res) out.push(...res.surfaces.slice(1));
		from = to;
	}
	return out;
}
