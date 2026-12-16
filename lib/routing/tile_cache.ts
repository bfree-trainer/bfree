// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Tiny IndexedDB key/value cache for downloaded map data, so a tile is
 * downloaded at most once per `CACHE_TTL_MS` and re-routing in a familiar area
 * works offline.  Any failure just means a cache miss.
 */

const CACHE_TTL_MS = 30 * 24 * 3600 * 1000;
const DB_NAME = 'bfree-osm';
const STORE = 'tiles';

type CacheEntry<T> = { fetched: number; value: T };

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
	if (!dbPromise) {
		dbPromise = new Promise((resolve) => {
			if (typeof indexedDB === 'undefined') return resolve(null);
			// v2: entries are `{ fetched, value }` keyed by source-specific keys.
			const req = indexedDB.open(DB_NAME, 2);
			req.onupgradeneeded = () => {
				const db = req.result;
				if (db.objectStoreNames.contains(STORE)) db.deleteObjectStore(STORE);
				db.createObjectStore(STORE);
			};
			req.onsuccess = () => {
				const db = req.result;
				// A page running a newer version wants to upgrade the database:
				// let go of it, or that page would wait until this one is closed.
				// This page then carries on without the cache.
				db.onversionchange = () => {
					db.close();
					dbPromise = null;
				};
				dbPromise = Promise.resolve(db);
				resolve(db);
			};
			req.onerror = () => resolve(null);
			// Another page holds on to an older version.  Don't wait for it:
			// do without the cache until it's closed and `onsuccess` follows.
			req.onblocked = () => resolve(null);
		});
	}
	return dbPromise;
}

export async function cacheGet<T>(key: string): Promise<T | null> {
	const db = await openDb();
	if (!db) return null;
	return new Promise((resolve) => {
		const req = db.transaction(STORE).objectStore(STORE).get(key);
		req.onsuccess = () => {
			const entry = req.result as CacheEntry<T> | undefined;
			resolve(entry && Date.now() - entry.fetched < CACHE_TTL_MS ? entry.value : null);
		};
		req.onerror = () => resolve(null);
	});
}

export async function cachePut<T>(key: string, value: T): Promise<void> {
	const db = await openDb();
	if (!db) return;
	await new Promise<void>((resolve) => {
		const tx = db.transaction(STORE, 'readwrite');
		tx.objectStore(STORE).put({ fetched: Date.now(), value } satisfies CacheEntry<T>, key);
		tx.oncomplete = () => resolve();
		tx.onerror = () => resolve();
	});
}

/**
 * Run `fn` over `items` with at most `limit` calls in flight.
 */
export async function forEachLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
	let next = 0;
	const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
		while (next < items.length) await fn(items[next++]);
	});
	await Promise.all(runners);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Number of cached files. */
export async function cacheCount(): Promise<number> {
	const db = await openDb();
	if (!db) return 0;
	return new Promise((resolve, reject) => {
		const req = db.transaction(STORE).objectStore(STORE).count();
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

/** Delete everything cached. */
export async function cacheClear(): Promise<void> {
	const db = await openDb();
	if (!db) return;
	await new Promise<void>((resolve, reject) => {
		const tx = db.transaction(STORE, 'readwrite');
		tx.objectStore(STORE).clear();
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
		tx.onabort = () => reject(tx.error);
	});
}
