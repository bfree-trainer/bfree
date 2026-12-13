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
import { overpassSource } from './overpass_source';
import type { RouteOptions } from './profile';
import type { RoadSource, SourceConfig } from './source';
import { vectorSource } from './vector_source';

export type RouteRequest = { id: number; waypoints: Coord[]; source: SourceConfig; options: RouteOptions };
export type RouteResponse = { id: number; ok: true; route: Coord[] } | { id: number; ok: false; error: string };

/** Legs longer than this need intermediate waypoints. */
const MAX_LEG_M = 150_000;
/** Hard cap on how much map data a single leg may pull in. */
const MAX_TILES_PER_LEG = 120;

let sourceId = '';
let source: RoadSource;
let graph: RoutingGraph;
let loaded: Set<string>;

/** (Re)initialise when the configured data source changes. */
function selectSource(config: SourceConfig) {
	const id = `${config.type}:${config.url}`;
	if (id === sourceId) return;
	sourceId = id;
	source = config.type === 'overpass' ? overpassSource(config.url) : vectorSource(config.url);
	graph = new RoutingGraph();
	loaded = new Set();
}

async function ensureTiles(keys: string[]) {
	const missing = keys.filter((k) => !loaded.has(k));
	if (missing.length === 0) return;
	await source.load(missing, (key, chunk) => {
		if (loaded.has(key)) return;
		graph.addChunk(chunk);
		loaded.add(key);
	});
}

async function routeLeg(from: Coord, to: Coord, options: RouteOptions): Promise<Coord[]> {
	const d = distM(from.lat, from.lon, to.lat, to.lon);
	if (d > MAX_LEG_M) {
		throw new Error(`Points are ${Math.round(d / 1000)} km apart; add waypoints in between.`);
	}

	// Start with a narrow corridor and widen it if the route has to detour
	// (rivers, motorways, …) outside of it.
	const paddings = [Math.max(1000, d * 0.2), Math.max(4000, d * 0.6)];
	for (const padding of paddings) {
		const tiles = source.corridorTiles(from, to, padding);
		if (tiles.length > MAX_TILES_PER_LEG) break;
		await ensureTiles(tiles);
		const route = graph.route(from, to, options);
		if (route) return route;
	}
	throw new Error('No bicycle route found between these points.');
}

async function handle(req: RouteRequest): Promise<Coord[]> {
	selectSource(req.source);
	const out: Coord[] = [];
	for (let i = 0; i + 1 < req.waypoints.length; i++) {
		const leg = await routeLeg(req.waypoints[i], req.waypoints[i + 1], req.options ?? {});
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
