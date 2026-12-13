// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Coord } from '../gpx_parser';
import type { OsmChunk, OsmWay } from './graph';
import { RELEVANT_TAGS, ROUTABLE_HIGHWAYS } from './profile';

/**
 * Loads OSM road data in fixed-size tiles from an Overpass API endpoint and
 * caches it in IndexedDB, so a tile is downloaded at most once per
 * `CACHE_TTL_MS` and re-routing in a familiar area works offline.
 */

/** Tile edge in degrees (≈ 5.5 km north-south). */
export const TILE_DEG = 0.05;
const CACHE_TTL_MS = 30 * 24 * 3600 * 1000;
/** Bump when the stored chunk format or the query changes. */
const CACHE_VERSION = 'v1';
const DB_NAME = 'bfree-osm';
const STORE = 'tiles';
/** Overpass allows only a couple of concurrent requests per client. */
const MAX_CONCURRENT = 2;
const MAX_RETRIES = 3;

export type TileKey = string;

export function tileKey(x: number, y: number): TileKey {
	return `${x}/${y}`;
}

function tileBounds(key: TileKey) {
	const [x, y] = key.split('/').map(Number);
	return { s: y * TILE_DEG, w: x * TILE_DEG, n: (y + 1) * TILE_DEG, e: (x + 1) * TILE_DEG };
}

/**
 * Tiles covering a corridor of `paddingM` metres around the straight line
 * `from`→`to`.
 */
export function corridorTiles(from: Coord, to: Coord, paddingM: number): TileKey[] {
	const cosLat = Math.cos((((from.lat + to.lat) / 2) * Math.PI) / 180);
	const padLat = paddingM / 111e3;
	const padLon = padLat / cosLat;
	const x0 = Math.floor((Math.min(from.lon, to.lon) - padLon) / TILE_DEG);
	const x1 = Math.floor((Math.max(from.lon, to.lon) + padLon) / TILE_DEG);
	const y0 = Math.floor((Math.min(from.lat, to.lat) - padLat) / TILE_DEG);
	const y1 = Math.floor((Math.max(from.lat, to.lat) + padLat) / TILE_DEG);

	// Work in a local plane where one unit is one degree of latitude.
	const ax = from.lon * cosLat;
	const ay = from.lat;
	const dx = to.lon * cosLat - ax;
	const dy = to.lat - ay;
	const l2 = dx * dx + dy * dy;
	const halfDiag = (Math.hypot(TILE_DEG * cosLat, TILE_DEG) / 2) * 1.01;

	const keys: TileKey[] = [];
	for (let x = x0; x <= x1; x++) {
		for (let y = y0; y <= y1; y++) {
			const px = (x + 0.5) * TILE_DEG * cosLat - ax;
			const py = (y + 0.5) * TILE_DEG - ay;
			const t = l2 > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
			const d = Math.hypot(px - t * dx, py - t * dy);
			if (d <= padLat + halfDiag) keys.push(tileKey(x, y));
		}
	}
	return keys;
}

// ---------------------------------------------------------------------------
// IndexedDB cache
// ---------------------------------------------------------------------------

type CacheEntry = { fetched: number; chunk: OsmChunk };

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
	if (!dbPromise) {
		dbPromise = new Promise((resolve) => {
			if (typeof indexedDB === 'undefined') return resolve(null);
			const req = indexedDB.open(DB_NAME, 1);
			req.onupgradeneeded = () => req.result.createObjectStore(STORE);
			req.onsuccess = () => resolve(req.result);
			// A missing cache only costs bandwidth; don't fail routing over it.
			req.onerror = () => resolve(null);
		});
	}
	return dbPromise;
}

async function cacheGet(key: TileKey): Promise<OsmChunk | null> {
	const db = await openDb();
	if (!db) return null;
	return new Promise((resolve) => {
		const req = db.transaction(STORE).objectStore(STORE).get(`${CACHE_VERSION}:${key}`);
		req.onsuccess = () => {
			const entry = req.result as CacheEntry | undefined;
			resolve(entry && Date.now() - entry.fetched < CACHE_TTL_MS ? entry.chunk : null);
		};
		req.onerror = () => resolve(null);
	});
}

async function cachePut(key: TileKey, chunk: OsmChunk): Promise<void> {
	const db = await openDb();
	if (!db) return;
	await new Promise<void>((resolve) => {
		const tx = db.transaction(STORE, 'readwrite');
		tx.objectStore(STORE).put({ fetched: Date.now(), chunk } satisfies CacheEntry, `${CACHE_VERSION}:${key}`);
		tx.oncomplete = () => resolve();
		tx.onerror = () => resolve();
	});
}

// ---------------------------------------------------------------------------
// Overpass
// ---------------------------------------------------------------------------

function buildQuery(key: TileKey): string {
	const { s, w, n, e } = tileBounds(key);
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchTile(overpassUrl: string, key: TileKey): Promise<OsmChunk> {
	const body = `data=${encodeURIComponent(buildQuery(key))}`;
	for (let attempt = 0; ; attempt++) {
		// POST keeps these out of the service worker's GET cache; we cache
		// the compact parsed form in IndexedDB instead.
		const res = await fetch(overpassUrl, {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body,
		});
		if (res.ok) {
			const json = await res.json();
			return toChunk(json.elements);
		}
		const retriable = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
		if (!retriable || attempt >= MAX_RETRIES) {
			throw new Error(`Map data request failed: ${res.status} ${res.statusText}`);
		}
		await sleep(2000 * 2 ** attempt);
	}
}

/**
 * Load the given tiles, from cache when possible, calling `onTile` for each
 * as soon as it's available.
 */
export async function loadTiles(
	overpassUrl: string,
	keys: TileKey[],
	onTile: (key: TileKey, chunk: OsmChunk) => void
): Promise<void> {
	const missing: TileKey[] = [];
	await Promise.all(
		keys.map(async (key) => {
			const cached = await cacheGet(key);
			if (cached) onTile(key, cached);
			else missing.push(key);
		})
	);

	let next = 0;
	const workers = Array.from({ length: Math.min(MAX_CONCURRENT, missing.length) }, async () => {
		while (next < missing.length) {
			const key = missing[next++];
			const chunk = await fetchTile(overpassUrl, key);
			onTile(key, chunk);
			await cachePut(key, chunk);
		}
	});
	await Promise.all(workers);
}
