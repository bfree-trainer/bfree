// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { createActivityLog } from '../activity_log';
import { formatLongDate } from '../locale';

export type ActivityLogger = ReturnType<typeof createActivityLog>;

export type RideEntry = {
	id: string;
	ts: number;
	date: string;
	logger: ActivityLogger;
};

export class RideAlreadyExistsError extends Error {
	constructor(id: string) {
		super(`Ride already exists: ${id}`);
		this.name = 'RideAlreadyExistsError';
	}
}

/** The browser's ride storage (IndexedDB) could not be opened or written. */
export class RideStorageError extends Error {
	constructor(message: string, options?: { cause?: unknown }) {
		super(message, options);
		this.name = 'RideStorageError';
	}
}

/**
 * Repository interface for ride (activity log) persistence.
 * Implementations may use localStorage, IndexedDB, a remote API, etc.
 */
export interface RideRepository {
	/**
	 * Resolves when the repository has finished initialising and any data
	 * migration has completed.  Read/write methods work synchronously via an
	 * in-memory cache once this promise resolves.
	 */
	readonly ready: Promise<void>;
	/** Return all stored rides, newest first. */
	findAll(): RideEntry[];
	/** Return the most recent `n` rides, newest first. */
	findLastN(n: number): RideEntry[];
	/** Return all rides whose start time falls within [start, end] (inclusive), newest first. */
	findBetween(start: Date, end: Date): RideEntry[];
	/** Persist or update a ride. */
	save(logger: ActivityLogger): void;
	/**
	 * Persist a new ride. Waits for `ready` and resolves once the ride has been
	 * written to storage. Rejects with RideAlreadyExistsError if the key already
	 * exists, or RideStorageError if the storage can't be opened or written.
	 */
	saveNew(logger: ActivityLogger): Promise<void>;
	/** Remove a ride by its storage key. */
	delete(id: string): void;
}

// ---------------------------------------------------------------------------
// IndexedDB implementation (replaces the old localStorage implementation)
//
// localStorage has a hard ~5-10 MB per-origin quota.  Importing hundreds of
// GPX/FIT rides easily exceeds that limit, causing silent QuotaExceededError
// failures.  IndexedDB is quota-managed by the browser against available disk
// space and is therefore suitable for storing many large activity logs.
//
// Design:
//  - An in-memory Map<key, jsonString> mirrors every IndexedDB record so that
//    all read methods remain synchronous (no API change required).
//  - Write methods update the in-memory cache immediately (synchronous) and
//    then fire-and-forget the corresponding IndexedDB transaction.
//  - On first construction the `ready` promise handles:
//      1. Opening / creating the IndexedDB database.
//      2. One-time migration of any existing `activity_log:*` entries from
//         localStorage into IndexedDB (so existing user data is preserved).
//      3. Loading every IndexedDB record into the in-memory cache.
// ---------------------------------------------------------------------------

const DB_NAME = 'bfree';
const DB_VERSION = 1;
const STORE_NAME = 'activity_logs';
const KEY_PREFIX = 'activity_log:';

class IndexedDbRideRepository implements RideRepository {
	private cache = new Map<string, string>();
	private db: IDBDatabase | null = null;

	readonly ready: Promise<void>;

	constructor() {
		this.ready = this.init();
	}

	private init(): Promise<void> {
		if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
			// SSR or environments without IndexedDB – stay empty.
			return Promise.resolve();
		}
		return this.openDb(DB_VERSION)
			.then((db) => {
				this.db = db;
				// A page running a newer version wants to upgrade the database:
				// let go of it, or that page would wait until this one is closed.
				db.onversionchange = () => {
					db.close();
					this.db = null;
				};
				return this.migrateFromLocalStorage();
			})
			.then(() => this.loadCache());
	}

	private openDb(version?: number): Promise<IDBDatabase> {
		return new Promise((resolve, reject) => {
			const req = indexedDB.open(DB_NAME, version);
			req.onupgradeneeded = (e) => {
				const db = (e.target as IDBOpenDBRequest).result;
				if (!db.objectStoreNames.contains(STORE_NAME)) {
					db.createObjectStore(STORE_NAME);
				}
			};
			req.onsuccess = (e) => resolve((e.target as IDBOpenDBRequest).result);
			req.onblocked = () => console.warn('Waiting for another Bfree tab to let go of the ride database.');
			req.onerror = (e) => reject((e.target as IDBOpenDBRequest).error);
		});
	}

	/** Copy all activity_log:* entries from localStorage into IndexedDB (runs once). */
	private migrateFromLocalStorage(): Promise<void> {
		if (!this.db) return Promise.resolve();

		// Collect entries to migrate
		const entries: [string, string][] = [];
		for (const key in localStorage) {
			if (key.startsWith(KEY_PREFIX)) {
				entries.push([key, localStorage[key]]);
			}
		}
		if (entries.length === 0) return Promise.resolve();

		return new Promise((resolve, reject) => {
			const tx = this.db.transaction(STORE_NAME, 'readwrite');
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error);
			const store = tx.objectStore(STORE_NAME);
			for (const [key, value] of entries) {
				// put() overwrites any existing entry, ensuring idempotent migration.
				store.put(value, key);
			}
		});
	}

	/** Populate the in-memory cache from IndexedDB. */
	private loadCache(): Promise<void> {
		if (!this.db) return Promise.resolve();

		return new Promise((resolve, reject) => {
			const tx = this.db.transaction(STORE_NAME, 'readonly');
			const store = tx.objectStore(STORE_NAME);
			const req = store.openCursor();
			req.onsuccess = (e) => {
				const cursor = (e.target as IDBRequest<IDBCursorWithValue>).result;
				if (cursor) {
					this.cache.set(cursor.key as string, cursor.value as string);
					cursor.continue();
				} else {
					resolve();
				}
			};
			req.onerror = () => reject(req.error);
		});
	}

	/** Change the stored rides in the background. */
	private write(what: string, change: (store: IDBObjectStore) => void): void {
		const run = (db: IDBDatabase) => {
			const tx = db.transaction(STORE_NAME, 'readwrite');
			tx.onerror = () => console.error(`IndexedDB ${what} failed:`, tx.error);
			change(tx.objectStore(STORE_NAME));
		};
		if (this.db) {
			run(this.db);
			return;
		}
		if (typeof indexedDB === 'undefined') return;
		// Either still opening, or let go for an upgrade.  A ride must not be
		// lost in the latter case, so open whatever version there is now.
		this.ready
			.then(async () => {
				if (this.db) return run(this.db);
				const db = await this.openDb();
				run(db);
				db.close(); // once the transaction is done
			})
			.catch((err) => console.error(`IndexedDB ${what} failed:`, err));
	}

	private jsonToEntry(key: string, json: string): RideEntry {
		const logger = createActivityLog('trainerFreeRide');
		logger.importJson(json);
		const ts = logger.getStartTime();
		return { id: key, ts, date: formatLongDate(ts), logger };
	}

	findAll(): RideEntry[] {
		const arr: RideEntry[] = [];
		for (const [key, json] of this.cache) {
			arr.push(this.jsonToEntry(key, json));
		}
		return arr.sort((a, b) => b.ts - a.ts);
	}

	findLastN(n: number): RideEntry[] {
		return this.findAll().slice(0, n);
	}

	findBetween(start: Date, end: Date): RideEntry[] {
		const from = start.getTime();
		const to = end.getTime();
		return this.findAll().filter((entry) => entry.ts >= from && entry.ts <= to);
	}

	save(logger: ActivityLogger): void {
		const date = logger.getStartTimeISO();
		if (!date) throw new Error('Save failed: activity log has no start time');

		const key = `${KEY_PREFIX}${date}`;
		const json = logger.json();
		this.cache.set(key, json);

		this.write('save', (store) => store.put(json, key));
	}

	async saveNew(logger: ActivityLogger): Promise<void> {
		const date = logger.getStartTimeISO();
		if (!date) throw new Error('Save failed: activity log has no start time');

		// Without this, a save made before (or after a failed) init would land
		// only in the in-memory cache and silently vanish on reload.
		try {
			await this.ready;
		} catch (err) {
			throw new RideStorageError(`Couldn't open the browser's ride storage: ${describeError(err)}`, {
				cause: err,
			});
		}
		if (typeof indexedDB === 'undefined') {
			throw new RideStorageError("This browser doesn't provide storage for rides (IndexedDB).");
		}

		const key = `${KEY_PREFIX}${date}`;
		if (this.cache.has(key)) {
			throw new RideAlreadyExistsError(key);
		}

		const json = logger.json();
		this.cache.set(key, json);

		// The page lets go of the database while a newer version of the app
		// upgrades it; the ride must not be lost then, so open whatever version
		// there is now just for this.
		let db = this.db;
		const opened = !db;
		try {
			if (!db) db = await this.openDb();
			await new Promise<void>((resolve, reject) => {
				const tx = db.transaction(STORE_NAME, 'readwrite');
				tx.oncomplete = () => resolve();
				tx.onabort = () => reject(tx.error);
				tx.objectStore(STORE_NAME).add(json, key);
			});
		} catch (err) {
			this.cache.delete(key);
			if (err instanceof DOMException && err.name === 'ConstraintError') {
				throw new RideAlreadyExistsError(key);
			}
			throw new RideStorageError(`Couldn't save the ride: ${describeError(err)}`, { cause: err });
		} finally {
			if (opened) db?.close();
		}
	}

	delete(id: string): void {
		if (!id.startsWith(KEY_PREFIX)) {
			throw new Error(`Invalid activity log ID: must start with "${KEY_PREFIX}"`);
		}

		this.cache.delete(id);

		this.write('delete', (store) => store.delete(id));
	}
}

function describeError(err: unknown): string {
	if (err instanceof Error) return err.message;
	return String(err ?? 'unknown error');
}

export const rideRepository: RideRepository = new IndexedDbRideRepository();
