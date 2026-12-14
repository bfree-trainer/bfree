// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Coord } from '../gpx_parser';
import type { OsmChunk, OsmWay } from './graph';
import { RELEVANT_TAGS, ROUTABLE_HIGHWAYS } from './profile';
import { corridorTiles, parseTileKey, type RoadSource, type TileScheme, tilesAt } from './source';
import { cacheGet, cachePut, forEachLimited, sleep } from './tile_cache';

/**
 * Road data from an Overpass API endpoint, queried in 0.05° tiles.
 *
 * Has full OSM tags (e.g. `oneway:bicycle`, cycle lanes), but needs an
 * Overpass server that accepts the traffic: the public ones are shared,
 * rate limited and may refuse clients outright.
 */

/** Tile edge in degrees (≈ 5.5 km north-south). */
const TILE_DEG = 0.05;
/** Bump when the stored chunk format or the query changes. */
const CACHE_PREFIX = 'overpass:v1:';
/** Overpass allows only a couple of concurrent requests per client. */
const MAX_CONCURRENT = 2;
const MAX_RETRIES = 3;

const scheme: TileScheme = {
	tileCoord: (lat, lon) => [lon / TILE_DEG, lat / TILE_DEG],
	bounds: (x, y) => ({ s: y * TILE_DEG, w: x * TILE_DEG, n: (y + 1) * TILE_DEG, e: (x + 1) * TILE_DEG }),
};

function buildQuery(key: string): string {
	const { s, w, n, e } = scheme.bounds(...parseTileKey(key));
	const highways = ROUTABLE_HIGHWAYS.join('|');
	return `[out:json][timeout:90];way["highway"~"^(${highways})$"](${s},${w},${n},${e});out body qt;>;out skel qt;`;
}

type OverpassElement =
	| { type: 'node'; id: number; lat: number; lon: number }
	| { type: 'way'; id: number; nodes: number[]; tags?: Record<string, string> };

function toChunk(elements: OverpassElement[]): OsmChunk {
	const nodes: number[] = [];
	const ways: OsmWay[] = [];
	for (const el of elements) {
		if (el.type === 'node') {
			nodes.push(el.id, el.lat, el.lon);
		} else if (el.type === 'way') {
			const tags: Record<string, string> = {};
			for (const k of RELEVANT_TAGS) {
				const v = el.tags?.[k];
				if (v !== undefined) tags[k] = v;
			}
			ways.push({ id: el.id, nodes: el.nodes, tags });
		}
	}
	return { nodes, ways };
}

async function fetchTile(overpassUrl: string, key: string): Promise<OsmChunk> {
	const body = `data=${encodeURIComponent(buildQuery(key))}`;
	for (let attempt = 0; ; attempt++) {
		// POST keeps these out of the service worker's GET cache; the compact
		// parsed form is cached in IndexedDB instead.
		const res = await fetch(overpassUrl, {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body,
		});
		if (res.ok) {
			// Overpass reports bans, timeouts and out-of-memory errors with
			// HTTP 200, as JSON with an `error`/`remark` field or as an HTML page.
			const text = await res.text();
			let json: { elements?: OverpassElement[]; error?: string; remark?: string };
			try {
				json = JSON.parse(text);
			} catch {
				throw new Error(`Map data server returned an unexpected response: ${text.slice(0, 200)}`);
			}
			if (!Array.isArray(json.elements) || json.error || (json.remark && /error/i.test(json.remark))) {
				throw new Error(`Map data server refused the request: ${json.error ?? json.remark ?? 'no data'}`);
			}
			return toChunk(json.elements);
		}
		const retriable = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
		if (!retriable || attempt >= MAX_RETRIES) {
			throw new Error(`Map data request failed: ${res.status} ${res.statusText}`);
		}
		await sleep(2000 * 2 ** attempt);
	}
}

export function overpassSource(overpassUrl: string): RoadSource {
	return {
		tilesAt: (lat: number, lon: number) => tilesAt(scheme, lat, lon),
		corridorTiles: (from: Coord, to: Coord, paddingM: number) => corridorTiles(scheme, from, to, paddingM),
		async load(keys, onTile) {
			const missing: string[] = [];
			await Promise.all(
				keys.map(async (key) => {
					const cached = await cacheGet<OsmChunk>(CACHE_PREFIX + key);
					if (cached) onTile(key, cached);
					else missing.push(key);
				})
			);
			await forEachLimited(missing, MAX_CONCURRENT, async (key) => {
				const chunk = await fetchTile(overpassUrl, key);
				onTile(key, chunk);
				await cachePut(CACHE_PREFIX + key, chunk);
			});
		},
	};
}
