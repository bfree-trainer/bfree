// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Map data kept in the browser so it isn't downloaded again: the road and
 * elevation tiles used for routing (IndexedDB), and the images of the
 * background map (stored by the service worker, see public/sw.js).
 */

import { clearRoutingData } from './routing';
import { cacheCount } from './routing/tile_cache';

const MAP_IMAGE_HOST = 'tile.openstreetmap.org';

/** Stored map images.  The rest of the service worker's cache is the app itself, which must stay to work offline. */
async function mapImages(): Promise<{ cache: Cache; request: Request }[]> {
	if (typeof caches === 'undefined') return [];
	const out: { cache: Cache; request: Request }[] = [];
	for (const name of await caches.keys()) {
		const cache = await caches.open(name);
		for (const request of await cache.keys()) {
			const { hostname } = new URL(request.url);
			if (hostname === MAP_IMAGE_HOST || hostname.endsWith(`.${MAP_IMAGE_HOST}`)) out.push({ cache, request });
		}
	}
	return out;
}

/** Number of map tiles stored in the browser. */
export async function countMapData(): Promise<number> {
	const [routing, images] = await Promise.all([cacheCount(), mapImages()]);
	return routing + images.length;
}

/** Delete all stored map data.  Rides, courses and settings aren't touched. */
export async function clearMapData(): Promise<void> {
	await clearRoutingData();
	await Promise.all((await mapImages()).map(({ cache, request }) => cache.delete(request)));
}
