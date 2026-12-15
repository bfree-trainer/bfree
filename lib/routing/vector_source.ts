// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type { Coord } from '../gpx_parser';
import type { OsmChunk, OsmWay } from './graph';
import type { WayTags } from './profile';
import { corridorTiles, parseTileKey, type RoadSource, type TileScheme, tilesAt } from './source';
import { cacheGet, cachePut, forEachLimited, sleep } from './tile_cache';

/**
 * Road data from OpenMapTiles-schema vector tiles (e.g. OpenFreeMap, or a
 * self-hosted planetiler/PMTiles build).  These are static files served by a
 * CDN, so there's no query server to overload, and the same files can be
 * hosted alongside Bfree.
 *
 * Zoom 14 tiles carry every road with `class`/`subclass`, `oneway`,
 * `bicycle`, `access` and a coarse `surface`.  Not included: bike-specific
 * one-way exceptions (`oneway:bicycle=no`) and painted cycle lanes on roads.
 *
 * Vector tiles cut lines at the tile edge (plus a small buffer) and quantise
 * coordinates to the tile grid, so OSM node ids are gone.  Node identity is
 * rebuilt from the quantised position, which junctions share exactly, and
 * each line is clipped to the exact tile bounds so that the pieces from
 * neighbouring tiles meet at a common point on the shared edge.
 */

const Z = 14;
const N = 2 ** Z;
/** Clip points on a shared tile edge closer than this (tile pixels, ≈ 0.5 m each) are the same node. */
const EDGE_TOLERANCE_PX = 1.5;
const MAX_CONCURRENT = 4;
const MAX_RETRIES = 3;
const CACHE_PREFIX = 'vector:v1:';

const scheme: TileScheme = {
	tileCoord: (lat, lon) => [
		((lon + 180) / 360) * N,
		((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * N,
	],
	bounds: (x, y) => ({ s: tileLat(y + 1), w: tileLon(x), n: tileLat(y), e: tileLon(x + 1) }),
};

function tileLon(x: number): number {
	return (x / N) * 360 - 180;
}

function tileLat(y: number): number {
	return (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / N))) * 180) / Math.PI;
}

/** Map OpenMapTiles `transportation` properties to the OSM tags the bicycle profile understands. */
function omtToOsmTags(p: Record<string, unknown>): WayTags | null {
	if (p.indoor === 1) return null;
	const cls = p.class as string;
	const sub = p.subclass as string | undefined;
	let highway: string;
	switch (cls) {
		case 'trunk':
		case 'primary':
		case 'secondary':
		case 'tertiary':
		case 'service':
		case 'track':
			highway = cls;
			break;
		case 'minor': // residential, unclassified, living_street, road
			highway = 'unclassified';
			break;
		case 'path':
			if (sub === 'corridor' || sub === 'platform') return null;
			highway =
				sub && ['cycleway', 'footway', 'pedestrian', 'path', 'steps', 'bridleway'].includes(sub) ? sub : 'path';
			break;
		default: // motorway, busway, raceway, rail, ferry, piers, …
			return null;
	}
	const tags: WayTags = { highway };
	if (p.oneway === 1) tags.oneway = 'yes';
	else if (p.oneway === -1) tags.oneway = '-1';
	if (p.brunnel === 'bridge') tags.bridge = 'yes';
	else if (p.brunnel === 'tunnel') tags.tunnel = 'yes';
	for (const k of ['bicycle', 'foot', 'access', 'surface'] as const) {
		if (typeof p[k] === 'string') tags[k] = p[k] as string;
	}
	if (p.mtb_scale !== undefined) tags['mtb:scale'] = String(p.mtb_scale);
	return tags;
}

/**
 * Converts tiles to graph chunks.  Stateful: it remembers the nodes created
 * on tile edges so the next tile across an edge connects to them.
 */
class TileConverter {
	private edgeNodes = new Map<string, { pos: number; id: number }[]>();
	private nextEdgeId = -1;
	private nextWayId = 1;

	convert(key: string, data: ArrayBuffer): OsmChunk {
		const [tx, ty] = parseTileKey(key);
		const nodes: number[] = [];
		const ways: OsmWay[] = [];
		const layer = new VectorTile(new PbfReader(new Uint8Array(data))).layers.transportation;
		if (!layer) return { nodes, ways };

		const ext = layer.extent;
		const G = N * ext; // world size in pixels
		const x0 = tx * ext;
		const x1 = (tx + 1) * ext;
		const y0 = ty * ext;
		const y1 = (ty + 1) * ext;
		const emitted = new Set<number>();

		const emit = (id: number, gx: number, gy: number) => {
			if (emitted.has(id)) return;
			emitted.add(id);
			const lon = (gx / G) * 360 - 180;
			const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * gy) / G))) * 180) / Math.PI;
			nodes.push(id, lat, lon);
		};

		/** A point on the tile edge: shared with the neighbour via `edgeNodes`. */
		const edgeNode = (gx: number, gy: number, preferredId: number): number => {
			const lineKey = gx === x0 || gx === x1 ? `x${gx}` : `y${gy}`;
			const pos = lineKey[0] === 'x' ? gy : gx;
			let list = this.edgeNodes.get(lineKey);
			if (!list) {
				list = [];
				this.edgeNodes.set(lineKey, list);
			}
			for (const n of list) {
				if (Math.abs(n.pos - pos) <= EDGE_TOLERANCE_PX) return n.id;
			}
			const id = preferredId || this.nextEdgeId--;
			list.push({ pos, id });
			return id;
		};

		const onEdge = (gx: number, gy: number) => gx === x0 || gx === x1 || gy === y0 || gy === y1;

		const vertexNode = (gx: number, gy: number): number => {
			const own = gx * G + gy + 1; // unique, deterministic for integer pixel positions
			const id = onEdge(gx, gy) ? edgeNode(gx, gy, own) : own;
			emit(id, gx, gy);
			return id;
		};

		const clipNode = (gx: number, gy: number): number => {
			const id = edgeNode(gx, gy, 0);
			emit(id, gx, gy);
			return id;
		};

		// Collect the routable lines first so broken junctions can be repaired
		// before clipping.
		const lines: TileLine[] = [];
		for (let i = 0; i < layer.length; i++) {
			const f = layer.feature(i);
			if (f.type !== 2) continue; // lines only
			const tags = omtToOsmTags(f.properties);
			if (!tags) continue;
			const level = `${f.properties.brunnel ?? ''}${f.properties.layer ?? ''}`;
			for (const line of f.loadGeometry()) {
				lines.push({ pts: line.map((p) => [p.x, p.y]), tags, level });
			}
		}
		repairJunctions(lines);

		for (const { pts, tags } of lines) {
			let piece: number[] = [];
			const flush = () => {
				if (piece.length >= 2) ways.push({ id: this.nextWayId++, nodes: piece, tags });
				piece = [];
			};

			for (let j = 0; j + 1 < pts.length; j++) {
				const ax = x0 + pts[j][0];
				const ay = y0 + pts[j][1];
				const bx = x0 + pts[j + 1][0];
				const by = y0 + pts[j + 1][1];
				const clip = clipSegment(ax, ay, bx, by, x0, y0, x1, y1);
				if (!clip) {
					flush();
					continue;
				}
				const [t0, t1] = clip;
				const startId =
					t0 > 0 ? clipNode(...edgePoint(ax, ay, bx, by, t0, x0, y0, x1, y1)) : vertexNode(ax, ay);
				const endId = t1 < 1 ? clipNode(...edgePoint(ax, ay, bx, by, t1, x0, y0, x1, y1)) : vertexNode(bx, by);
				if (piece.length === 0 || piece[piece.length - 1] !== startId) {
					flush();
					piece.push(startId);
				}
				if (endId !== startId) piece.push(endId);
				if (t1 < 1) flush(); // left the tile
			}
			flush();
		}
		return { nodes, ways };
	}
}

type TileLine = { pts: [number, number][]; tags: WayTags; level: string };

/** Max distance (tile pixels, ≈ 0.5 m each) between a vertex and a line it should join. */
const JUNCTION_TOLERANCE_PX = 1.5;
const GRID_PX = 32;

/**
 * Restore junctions lost to line simplification.
 *
 * In OSM, roads that meet share a node.  Vector tile builders simplify lines,
 * which can drop that shared vertex from a straight road while the side road
 * still ends exactly on it: the T-junction is gone.  For every vertex that
 * no other line shares, find a segment of another line passing within
 * `JUNCTION_TOLERANCE_PX` and insert the vertex into it.  Line ends may join
 * anything (a bridge does connect to the road at its end); mid-line vertices
 * only join lines on the same level, so roads don't connect to bridges or
 * tunnels crossing them.
 */
function repairJunctions(lines: TileLine[]) {
	const k = (x: number, y: number) => `${x},${y}`;
	const shared = new Map<string, number>();
	for (const l of lines) for (const [x, y] of l.pts) shared.set(k(x, y), (shared.get(k(x, y)) ?? 0) + 1);

	// Grid index of segments: line index and segment index.
	const grid = new Map<string, number[]>();
	lines.forEach((l, li) => {
		for (let j = 0; j + 1 < l.pts.length; j++) {
			const [ax, ay] = l.pts[j];
			const [bx, by] = l.pts[j + 1];
			const cx0 = Math.floor((Math.min(ax, bx) - JUNCTION_TOLERANCE_PX) / GRID_PX);
			const cx1 = Math.floor((Math.max(ax, bx) + JUNCTION_TOLERANCE_PX) / GRID_PX);
			const cy0 = Math.floor((Math.min(ay, by) - JUNCTION_TOLERANCE_PX) / GRID_PX);
			const cy1 = Math.floor((Math.max(ay, by) + JUNCTION_TOLERANCE_PX) / GRID_PX);
			for (let cx = cx0; cx <= cx1; cx++) {
				for (let cy = cy0; cy <= cy1; cy++) {
					const key = k(cx, cy);
					const cell = grid.get(key);
					if (cell) cell.push(li, j);
					else grid.set(key, [li, j]);
				}
			}
		}
	});

	// Points to insert, per line and segment: [t, x, y].
	const inserts = new Map<string, [number, number, number][]>();
	lines.forEach((l, li) => {
		l.pts.forEach(([px, py], vi) => {
			if ((shared.get(k(px, py)) ?? 0) > 1) return;
			const isEnd = vi === 0 || vi === l.pts.length - 1;
			const cell = grid.get(k(Math.floor(px / GRID_PX), Math.floor(py / GRID_PX)));
			if (!cell) return;
			let best: { lj: string; t: number; d: number } | null = null;
			for (let c = 0; c < cell.length; c += 2) {
				const oi = cell[c];
				const j = cell[c + 1];
				if (oi === li && (j === vi || j + 1 === vi || j === vi - 1)) continue; // own neighbouring segments
				const o = lines[oi];
				if (!isEnd && o.level !== l.level) continue;
				const [ax, ay] = o.pts[j];
				const [bx, by] = o.pts[j + 1];
				const dx = bx - ax;
				const dy = by - ay;
				const l2 = dx * dx + dy * dy;
				if (l2 === 0) continue;
				const t = ((px - ax) * dx + (py - ay) * dy) / l2;
				if (t <= 0 || t >= 1) continue;
				const d = Math.hypot(ax + t * dx - px, ay + t * dy - py);
				if (d <= JUNCTION_TOLERANCE_PX && (!best || d < best.d)) best = { lj: `${oi}:${j}`, t, d };
			}
			if (!best) return;
			const list = inserts.get(best.lj);
			if (list) list.push([best.t, px, py]);
			else inserts.set(best.lj, [[best.t, px, py]]);
		});
	});

	if (inserts.size === 0) return;
	lines.forEach((l, li) => {
		const out: [number, number][] = [];
		for (let j = 0; j < l.pts.length; j++) {
			out.push(l.pts[j]);
			const extra = inserts.get(`${li}:${j}`);
			if (extra) for (const [, x, y] of extra.sort((a, b) => a[0] - b[0])) out.push([x, y]);
		}
		l.pts = out;
	});
}

/** Liang–Barsky: the visible parameter range [t0, t1] of segment a→b inside the box, or null. */
function clipSegment(
	ax: number,
	ay: number,
	bx: number,
	by: number,
	x0: number,
	y0: number,
	x1: number,
	y1: number
): [number, number] | null {
	const dx = bx - ax;
	const dy = by - ay;
	let t0 = 0;
	let t1 = 1;
	const p = [-dx, dx, -dy, dy];
	const q = [ax - x0, x1 - ax, ay - y0, y1 - ay];
	for (let k = 0; k < 4; k++) {
		if (p[k] === 0) {
			if (q[k] < 0) return null;
			continue;
		}
		const r = q[k] / p[k];
		if (p[k] < 0) {
			if (r > t1) return null;
			if (r > t0) t0 = r;
		} else {
			if (r < t0) return null;
			if (r < t1) t1 = r;
		}
	}
	return t0 < t1 ? [t0, t1] : null;
}

/** Point at parameter t on a→b, snapped exactly onto the tile edge it crosses. */
function edgePoint(
	ax: number,
	ay: number,
	bx: number,
	by: number,
	t: number,
	x0: number,
	y0: number,
	x1: number,
	y1: number
): [number, number] {
	let x = ax + t * (bx - ax);
	let y = ay + t * (by - ay);
	const eps = 1e-6;
	if (Math.abs(x - x0) < eps) x = x0;
	else if (Math.abs(x - x1) < eps) x = x1;
	else if (Math.abs(y - y0) < eps) y = y0;
	else if (Math.abs(y - y1) < eps) y = y1;
	return [x, y];
}

/** Resolve a TileJSON URL (or a `{z}/{x}/{y}` template) to a tile URL template. */
async function resolveTemplate(url: string): Promise<string> {
	if (url.includes('{z}')) return url;
	const cacheKey = `${CACHE_PREFIX}tilejson:${url}`;
	try {
		const res = await fetch(url);
		if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
		const tilejson = await res.json();
		const template = tilejson.tiles?.[0];
		if (typeof template !== 'string') throw new Error('TileJSON has no tile URLs');
		await cachePut(cacheKey, template);
		return template;
	} catch (err) {
		// Offline: fall back to the last known template so cached tiles still work.
		const cached = await cacheGet<string>(cacheKey);
		if (cached) return cached;
		throw new Error(`Couldn't load map data index (${url}): ${err instanceof Error ? err.message : err}`);
	}
}

async function fetchTile(template: string, key: string): Promise<ArrayBuffer> {
	const [x, y] = parseTileKey(key);
	const url = template.replace('{z}', String(Z)).replace('{x}', String(x)).replace('{y}', String(y));
	for (let attempt = 0; ; attempt++) {
		const res = await fetch(url);
		if (res.ok) return res.arrayBuffer();
		if (res.status === 404 || res.status === 204) return new ArrayBuffer(0); // empty (e.g. open sea)
		const retriable = res.status === 429 || res.status >= 500;
		if (!retriable || attempt >= MAX_RETRIES) {
			throw new Error(`Map data request failed: ${res.status} ${res.statusText}`);
		}
		await sleep(1000 * 2 ** attempt);
	}
}

export function vectorSource(tileJsonUrl: string): RoadSource {
	const converter = new TileConverter();
	let template: Promise<string> | null = null;

	return {
		tilesAt: (lat: number, lon: number) => tilesAt(scheme, lat, lon),
		corridorTiles: (from: Coord, to: Coord, paddingM: number) => corridorTiles(scheme, from, to, paddingM),
		async load(keys, onTile) {
			const missing: string[] = [];
			await Promise.all(
				keys.map(async (key) => {
					const cached = await cacheGet<ArrayBuffer>(`${CACHE_PREFIX}${tileJsonUrl}:${key}`);
					if (cached) onTile(key, converter.convert(key, cached));
					else missing.push(key);
				})
			);
			if (missing.length === 0) return;

			if (!template) {
				template = resolveTemplate(tileJsonUrl);
				template.catch(() => {
					template = null; // retry next time
				});
			}
			const tpl = await template;
			await forEachLimited(missing, MAX_CONCURRENT, async (key) => {
				const data = await fetchTile(tpl, key);
				onTile(key, converter.convert(key, data));
				await cachePut(`${CACHE_PREFIX}${tileJsonUrl}:${key}`, data);
			});
		},
	};
}
