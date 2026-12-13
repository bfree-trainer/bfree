// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Coord } from '../gpx_parser';
import { getOsrmRoute } from './osrm';
import type { RouteRequest, RouteResponse } from './worker';

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (r: Coord[]) => void; reject: (e: Error) => void }>();

function getWorker(): Worker {
	if (!worker) {
		worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
		worker.onmessage = (ev: MessageEvent<RouteResponse>) => {
			const msg = ev.data;
			const p = pending.get(msg.id);
			if (!p) return;
			pending.delete(msg.id);
			if ('route' in msg) p.resolve(msg.route);
			else p.reject(new Error(msg.error));
		};
		worker.onerror = (ev) => {
			// A crashed worker fails everything in flight; the next call starts a fresh one.
			const err = new Error(`Routing worker failed: ${ev.message}`);
			for (const p of pending.values()) p.reject(err);
			pending.clear();
			worker?.terminate();
			worker = null;
		};
	}
	return worker;
}

function routeLocally(waypoints: Coord[]): Promise<Coord[]> {
	const id = nextId++;
	const req: RouteRequest = {
		id,
		waypoints: waypoints.map(({ lat, lon }) => ({ lat, lon })),
		overpassUrl: process.env.NEXT_PUBLIC_OVERPASS_URL,
	};
	return new Promise((resolve, reject) => {
		pending.set(id, { resolve, reject });
		getWorker().postMessage(req);
	});
}

/**
 * Get a bicycle route through two or more waypoints.
 *
 * By default the route is computed in the browser, in a Web Worker, on
 * OpenStreetMap data downloaded for the area around the route.  If
 * NEXT_PUBLIC_OSRM_BASE_URL is set, a self-hosted OSRM server is used instead.
 *
 * @returns Route coordinates, including all intermediate points.
 * @throws Error if no route can be found or map data can't be loaded.
 */
export async function getRoute(waypoints: Coord[]): Promise<Coord[]> {
	if (waypoints.length < 2) return waypoints;
	const osrm = process.env.NEXT_PUBLIC_OSRM_BASE_URL;
	return osrm ? getOsrmRoute(osrm, waypoints) : routeLocally(waypoints);
}
