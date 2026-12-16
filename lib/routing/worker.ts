// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

/// <reference lib="webworker" />

/**
 * Web Worker that routes bicycles locally on OpenStreetMap data.
 *
 * Map data is fetched on demand: a thin strip along each leg up front, then
 * whatever tiles the route search reaches.  Everything is kept in memory (and
 * in IndexedDB) so later requests in the same area are instant.
 */

import type { Coord, RoadSurface } from '../gpx_parser';
import { ElevationTiles } from './dem';
import { distM, MATCH_RADIUS_M, type OsmChunk, type ProfilePoint, RoutingGraph } from './graph';
import { matchSurfaces } from './match_surfaces';
import { overpassSource } from './overpass_source';
import type { RouteOptions } from './profile';
import type { RoadSource, SourceConfig } from './source';
import { vectorSource } from './vector_source';

export type RouteRequest = {
	id: number;
	kind: 'route';
	waypoints: Coord[];
	source: SourceConfig;
	/** Terrarium elevation tile URL template, or '' to ignore hills. */
	elevationUrl: string;
	options: RouteOptions;
};
/** Terrain heights at given points, for routes the router didn't make itself. */
export type ElevationRequest = { id: number; kind: 'elevations'; points: Coord[]; elevationUrl: string };
/** Road surfaces along a track that the router didn't make itself. */
export type SurfaceRequest = {
	id: number;
	kind: 'surfaces';
	track: Coord[];
	source: SourceConfig;
	elevationUrl: string;
};
export type WorkerRequest = RouteRequest | ElevationRequest | SurfaceRequest;
export type WorkerResponse =
	| { id: number; ok: true; route: ProfilePoint[] }
	| { id: number; ok: true; elevations: (number | null)[] }
	| { id: number; ok: true; surfaces: RoadSurface[] }
	| { id: number; ok: false; error: string };

/** Legs longer than this need intermediate waypoints. */
const MAX_LEG_M = 150_000;
/**
 * Cap on new tiles a single leg may pull in (zoom 14 tiles are ~2 km wide
 * and 50–400 kB each).  Long legs on a sensible road network stay well
 * below this; hitting it usually means the search is flooding around an
 * obstacle such as a bay, so ask for a waypoint instead.
 */
const MAX_NEW_TILES_PER_LEG = 600;
/**
 * Lower cap when avoiding hills: in mountains that search keeps exploring
 * for a flat way round that doesn't exist, so give up on it sooner and use
 * the default hill setting (see `handle`).
 */
const MAX_NEW_TILES_AVOIDING_HILLS = 250;
/** Half-width of the strip along the straight line that is loaded up front. */
const PRELOAD_PADDING_M = 500;

let sourceId = '';
let source: RoadSource;
let dem: ElevationTiles | null;
let graph: RoutingGraph;
let loaded: Set<string>;

const demByUrl = new Map<string, ElevationTiles>();

/** The (shared) elevation tiles for a URL template, or null for none. */
function getDem(url: string): ElevationTiles | null {
	if (!url) return null;
	let tiles = demByUrl.get(url);
	if (!tiles) {
		tiles = new ElevationTiles(url);
		demByUrl.set(url, tiles);
	}
	return tiles;
}

async function elevations(req: ElevationRequest): Promise<(number | null)[]> {
	const tiles = getDem(req.elevationUrl);
	if (!tiles) return req.points.map(() => null);
	await tiles.ensurePoints(req.points);
	return req.points.map(({ lat, lon }) => {
		const h = tiles.at(lat, lon);
		return Number.isNaN(h) ? null : h;
	});
}

async function surfaces(req: SurfaceRequest): Promise<RoadSurface[]> {
	selectSource(req.source, req.elevationUrl);
	const keys = new Set<string>();
	for (let i = 0; i < req.track.length; i++) {
		const from = req.track[Math.max(0, i - 1)];
		for (const key of source.corridorTiles(from, req.track[i], MATCH_RADIUS_M)) keys.add(key);
	}
	if (keys.size > MAX_NEW_TILES_PER_LEG) throw new Error('The track is too long to look up its surfaces.');
	await ensureTiles([...keys]);
	return matchSurfaces(req.track, (p, east, north) => graph.surfaceFit(p, east, north));
}

/** (Re)initialise when the configured data sources change. */
function selectSource(config: SourceConfig, elevationUrl: string) {
	const id = `${config.type}:${config.url}|${elevationUrl}`;
	if (id === sourceId) return;
	sourceId = id;
	source = config.type === 'overpass' ? overpassSource(config.url) : vectorSource(config.url);
	const tiles = getDem(elevationUrl);
	dem = tiles;
	graph = new RoutingGraph(tiles ? (lat, lon) => tiles.at(lat, lon) : undefined);
	loaded = new Set();
}

/** Load the terrain heights under a chunk of roads. */
async function ensureElevation(chunk: OsmChunk) {
	if (!dem || chunk.nodes.length === 0) return;
	const n = chunk.nodes;
	let s = Infinity;
	let w = Infinity;
	let north = -Infinity;
	let e = -Infinity;
	for (let i = 0; i < n.length; i += 3) {
		s = Math.min(s, n[i + 1]);
		north = Math.max(north, n[i + 1]);
		w = Math.min(w, n[i + 2]);
		e = Math.max(e, n[i + 2]);
	}
	await dem.ensure(s, w, north, e);
}

async function ensureTiles(keys: string[]) {
	const missing = keys.filter((k) => !loaded.has(k));
	if (missing.length === 0) return;
	const chunks: [string, OsmChunk][] = [];
	await source.load(missing, (key, chunk) => {
		chunks.push([key, chunk]);
	});
	// Heights must be known before roads are added: climbs are worked out then.
	await Promise.all(chunks.map(([, chunk]) => ensureElevation(chunk)));
	for (const [key, chunk] of chunks) {
		if (loaded.has(key)) continue;
		graph.addChunk(chunk);
		loaded.add(key);
	}
}

/** The search pulled in more map data than a leg is allowed. */
class TooMuchDataError extends Error {}

async function routeLeg(from: Coord, to: Coord, options: RouteOptions): Promise<ProfilePoint[]> {
	const d = distM(from.lat, from.lon, to.lat, to.lon);
	if (d > MAX_LEG_M) {
		throw new Error(`Points are ${Math.round(d / 1000)} km apart; add waypoints in between.`);
	}

	const maxNewTiles = options.hills === 'avoid' ? MAX_NEW_TILES_AVOIDING_HILLS : MAX_NEW_TILES_PER_LEG;
	let newTiles = 0;
	const tooMuchData = () =>
		new TooMuchDataError(
			`Couldn't find a route within ${maxNewTiles} map tiles of this ${Math.round(d / 1000)} km leg; add a waypoint in between.`
		);
	const load = async (keys: string[]) => {
		const missing = keys.filter((k) => !loaded.has(k));
		if (missing.length === 0) return;
		newTiles += missing.length;
		if (newTiles > maxNewTiles) throw tooMuchData();
		await ensureTiles(missing);
	};

	// Load a thin strip along the straight line in one go (downloads run in
	// parallel), plus everything around the end points for snapping.  The
	// search fetches the rest as it reaches it.
	// Waypoints snap to the nearest road within 1 km, so load that far around them.
	const ends = [...source.corridorTiles(from, from, 1000), ...source.corridorTiles(to, to, 1000)];
	const strip = source.corridorTiles(from, to, PRELOAD_PADDING_M);
	await load(strip.length <= maxNewTiles / 2 ? [...new Set([...strip, ...ends])] : [...new Set(ends)]);

	for (const [p, which] of [
		[from, 'start'],
		[to, 'end'],
	] as const) {
		if (!graph.hasRoadNear(p)) throw new Error(`There's no road or path within 1 km of the ${which} of this leg.`);
	}

	const ensureLoaded = (lat: number, lon: number): Promise<void> | null => {
		const keys = source.tilesAt(lat, lon);
		if (keys.every((k) => loaded.has(k))) return null;
		return load(keys);
	};

	const route = await graph.route(from, to, options, ensureLoaded);
	if (!route) throw new Error('No bicycle route found between these points.');
	return route;
}

async function handle(req: RouteRequest): Promise<ProfilePoint[]> {
	selectSource(req.source, req.elevationUrl ?? '');
	const out: ProfilePoint[] = [];
	for (let i = 0; i + 1 < req.waypoints.length; i++) {
		// Each leg after the first carries on from where the previous one arrived.
		const approach = out.length >= 2 ? out[out.length - 2] : req.options?.approach;
		const from = req.waypoints[i];
		const to = req.waypoints[i + 1];
		let leg: ProfilePoint[];
		try {
			leg = await routeLeg(from, to, { ...req.options, approach });
		} catch (err) {
			// In mountains every way climbs, and avoiding hills can make the
			// search explore too far.  Better a normal route than none.
			if (!(err instanceof TooMuchDataError) || req.options?.hills !== 'avoid') throw err;
			leg = await routeLeg(from, to, { ...req.options, hills: 'neutral', approach });
		}
		const last = out[out.length - 1];
		const first = leg[0];
		out.push(...(last && first && last.lat === first.lat && last.lon === first.lon ? leg.slice(1) : leg));
	}
	return out;
}

// Process one request at a time so concurrent requests don't download the
// same tiles twice.
let queue: Promise<unknown> = Promise.resolve();

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
	const req = ev.data;
	queue = queue.then(async () => {
		let msg: WorkerResponse;
		try {
			if (req.kind === 'elevations') msg = { id: req.id, ok: true, elevations: await elevations(req) };
			else if (req.kind === 'surfaces') msg = { id: req.id, ok: true, surfaces: await surfaces(req) };
			else msg = { id: req.id, ok: true, route: await handle(req) };
		} catch (err) {
			msg = { id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) };
		}
		self.postMessage(msg);
	});
};
