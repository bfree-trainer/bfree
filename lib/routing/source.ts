// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Coord } from '../gpx_parser';
import type { OsmChunk } from './graph';

/** Where the router gets its road data from. */
export type SourceConfig = { type: 'vector'; url: string } | { type: 'overpass'; url: string };

/** A road data source that delivers the network in tiles. */
export interface RoadSource {
	/**
	 * Keys of the tiles whose data can contain roads through a point: its own
	 * tile, plus the neighbours when it lies on a tile edge (where roads are
	 * cut and continue in the next tile).
	 */
	tilesAt(lat: number, lon: number): string[];
	/** Keys of the tiles covering a corridor of `paddingM` metres around `from`→`to`. */
	corridorTiles(from: Coord, to: Coord, paddingM: number): string[];
	/** Load tiles (cached or downloaded), calling `onTile` as each becomes available. */
	load(keys: string[], onTile: (key: string, chunk: OsmChunk) => void): Promise<void>;
}

/** Tile grid geometry: which tile a point is in, and a tile's bounds. */
export type TileScheme = {
	/** Fractional tile coordinates of a point; `Math.floor` gives the tile. */
	tileCoord(lat: number, lon: number): [number, number];
	bounds(x: number, y: number): { s: number; w: number; n: number; e: number };
};

/** Points closer than this to a tile edge (in tile widths, ≈ 2 m at zoom 14) count as on it. */
const EDGE_MARGIN = 0.001;

export function tilesAt(scheme: TileScheme, lat: number, lon: number): string[] {
	const [fx, fy] = scheme.tileCoord(lat, lon);
	const x = Math.floor(fx);
	const y = Math.floor(fy);
	const xs = [x];
	const ys = [y];
	if (fx - x < EDGE_MARGIN) xs.push(x - 1);
	else if (x + 1 - fx < EDGE_MARGIN) xs.push(x + 1);
	if (fy - y < EDGE_MARGIN) ys.push(y - 1);
	else if (y + 1 - fy < EDGE_MARGIN) ys.push(y + 1);
	const keys: string[] = [];
	for (const tx of xs) for (const ty of ys) keys.push(tileKey(tx, ty));
	return keys;
}

export function tileKey(x: number, y: number): string {
	return `${x}/${y}`;
}

export function parseTileKey(key: string): [number, number] {
	const [x, y] = key.split('/').map(Number);
	return [x, y];
}

/**
 * Tiles of `scheme` whose centre lies within `paddingM` (plus half a tile
 * diagonal) of the straight line `from`→`to`.
 */
export function corridorTiles(scheme: TileScheme, from: Coord, to: Coord, paddingM: number): string[] {
	const cosLat = Math.cos((((from.lat + to.lat) / 2) * Math.PI) / 180);
	const padLat = paddingM / 111e3;
	const padLon = padLat / cosLat;
	const [xa, ya] = scheme
		.tileCoord(Math.min(from.lat, to.lat) - padLat, Math.min(from.lon, to.lon) - padLon)
		.map(Math.floor);
	const [xb, yb] = scheme
		.tileCoord(Math.max(from.lat, to.lat) + padLat, Math.max(from.lon, to.lon) + padLon)
		.map(Math.floor);

	// Local plane where one unit is one degree of latitude.
	const ax = from.lon * cosLat;
	const ay = from.lat;
	const dx = to.lon * cosLat - ax;
	const dy = to.lat - ay;
	const l2 = dx * dx + dy * dy;

	const keys: string[] = [];
	for (let x = Math.min(xa, xb); x <= Math.max(xa, xb); x++) {
		for (let y = Math.min(ya, yb); y <= Math.max(ya, yb); y++) {
			const { s, w, n, e } = scheme.bounds(x, y);
			const halfDiag = (Math.hypot((e - w) * cosLat, n - s) / 2) * 1.01;
			const px = ((w + e) / 2) * cosLat - ax;
			const py = (s + n) / 2 - ay;
			const t = l2 > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
			if (Math.hypot(px - t * dx, py - t * dy) <= padLat + halfDiag) keys.push(tileKey(x, y));
		}
	}
	return keys;
}
