// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

/// <reference lib="webworker" />

/**
 * Web Worker that routes bicycles locally on OpenStreetMap data.
 *
 * Map data is fetched on demand for a corridor around each leg and kept in
 * memory (and in IndexedDB) so later requests in the same area are instant.
 */

import type { Coord } from '../gpx_parser';
import { distM, RoutingGraph } from './graph';
import { corridorTiles, loadTiles, type TileKey } from './osm_tiles';

export type RouteRequest = { id: number; waypoints: Coord[]; overpassUrl: string };
export type RouteResponse = { id: number; ok: true; route: Coord[] } | { id: number; ok: false; error: string };

/** Legs longer than this need intermediate waypoints. */
const MAX_LEG_M = 150_000;
/** Hard cap on how much map data a single leg may pull in. */
const MAX_TILES_PER_LEG = 120;

const graph = new RoutingGraph();
const loaded = new Set<TileKey>();

async function ensureTiles(overpassUrl: string, keys: TileKey[]) {
	const missing = keys.filter((k) => !loaded.has(k));
	if (missing.length === 0) return;
	await loadTiles(overpassUrl, missing, (key, chunk) => {
		if (loaded.has(key)) return;
		graph.addChunk(chunk);
		loaded.add(key);
	});
}

async function routeLeg(overpassUrl: string, from: Coord, to: Coord): Promise<Coord[]> {
	const d = distM(from.lat, from.lon, to.lat, to.lon);
	if (d > MAX_LEG_M) {
		throw new Error(`Points are ${Math.round(d / 1000)} km apart; add waypoints in between.`);
	}

	// Start with a narrow corridor and widen it if the route has to detour
	// (rivers, motorways, …) outside of it.
	const paddings = [Math.max(2000, d * 0.25), Math.max(6000, d * 0.6)];
	for (const padding of paddings) {
		const tiles = corridorTiles(from, to, padding);
		if (tiles.length > MAX_TILES_PER_LEG) break;
		await ensureTiles(overpassUrl, tiles);
		const route = graph.route(from, to);
		if (route) return route;
	}
	throw new Error('No bicycle route found between these points.');
}

async function handle(req: RouteRequest): Promise<Coord[]> {
	const out: Coord[] = [];
	for (let i = 0; i + 1 < req.waypoints.length; i++) {
		const leg = await routeLeg(req.overpassUrl, req.waypoints[i], req.waypoints[i + 1]);
		const last = out[out.length - 1];
		const first = leg[0];
		out.push(...(last && first && last.lat === first.lat && last.lon === first.lon ? leg.slice(1) : leg));
	}
	return out;
}

// Process one request at a time so concurrent requests don't download the
// same tiles twice.
let queue: Promise<unknown> = Promise.resolve();

self.onmessage = (ev: MessageEvent<RouteRequest>) => {
	const req = ev.data;
	queue = queue.then(async () => {
		let msg: RouteResponse;
		try {
			msg = { id: req.id, ok: true, route: await handle(req) };
		} catch (err) {
			msg = { id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) };
		}
		self.postMessage(msg);
	});
};
