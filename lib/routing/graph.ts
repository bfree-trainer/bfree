// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Coord, RoadSurface } from '../gpx_parser';
import type { SurfaceFit } from './match_surfaces';
import {
	AVOID_LINEAR,
	AVOID_QUADRATIC,
	CLIMB_NEUTRAL_S_PER_M,
	DEFAULT_MAX_GRADE_PCT,
	DOUBTFUL_PENALTY,
	MAX_SPEED_MS,
	MIN_FACTOR,
	RIDDEN_PENALTY,
	type RouteOptions,
	SEEK_FLAT_FACTOR,
	SEEK_FULL_GRADE,
	SurfaceClass,
	TOO_STEEP_MAIN_ROAD_SHARE,
	TOO_STEEP_S_PER_M,
	TURN_COST_S,
	TURN_FULL_ANGLE,
	TURN_MIN_ANGLE,
	UNPAVED_PENALTY,
	type WayProfile,
	type WayTags,
	wayProfile,
} from './profile';
import { roadHeights } from './road_heights';

/** A way as delivered by the OSM loader: node ids plus the tags we care about. */
export type OsmWay = { id: number; nodes: number[]; tags: WayTags };
/** Flat node list: `[id0, lat0, lon0, id1, lat1, lon1, …]`. */
export type OsmChunk = { nodes: number[]; ways: OsmWay[] };

const EARTH_R = 6371e3;
const DEG = Math.PI / 180;

/** Great-circle distance in metres. */
export function distM(lat1: number, lon1: number, lat2: number, lon2: number): number {
	const dLat = (lat2 - lat1) * DEG;
	const dLon = (lon2 - lon1) * DEG;
	const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(dLon / 2) ** 2;
	return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Weighted A*: the admissible heuristic (best speed and cheapest road type
 * all the way) underestimates real costs 1.3–2.5×, which makes the search
 * flood outwards like Dijkstra and, worse, download map data everywhere it
 * floods.  Inflating it keeps the search heading for the goal, at the price
 * of routes that may be slightly costlier than optimal.
 */
const HEURISTIC_WEIGHT = 2.5;

/**
 * Extra cost, in perceived seconds, of leaving a mid-route waypoint back the
 * way the rider arrived.  Big enough that riding on to the next junction and
 * turning there wins unless that is a detour of roughly 2–3 km; not a ban, so
 * a waypoint at the end of a dead end still routes.
 */
const UTURN_PENALTY = 600;
/** A departure this many degrees or more off the arrival heading counts as turning back. */
const UTURN_ANGLE = 135;
/**
 * Turning back counts for this many metres ridden from the waypoint, so the
 * route can't dodge the penalty by riding on a little and coming straight
 * back along a parallel way (a footway, the other carriageway).  Shorter than
 * a lap of a typical block, so riding round the block and back past the
 * waypoint isn't penalised.
 */
const UTURN_RADIUS_M = 150;

/** Compass bearing from one point to another, degrees, local flat approximation. */
function bearing(aLat: number, aLon: number, bLat: number, bLon: number): number {
	const x = (bLon - aLon) * Math.cos(((aLat + bLat) / 2) * DEG);
	const y = bLat - aLat;
	return Math.atan2(x, y) / DEG;
}

/** Absolute difference between two bearings, 0–180 degrees. */
function angleDiff(a: number, b: number): number {
	const d = Math.abs(a - b) % 360;
	return d > 180 ? 360 - d : d;
}

/** Terrain height is sampled at most this far apart along a road to find its climbs. */
const ELE_SAMPLE_M = 25;

/**
 * Extra profile points are added along a road where its height departs from
 * a straight slope between its ends by more than this, so gradients
 * follow the road without bloating flat stretches.
 */
const PROFILE_TOLERANCE_M = 1;

/** The slope across a road is measured between points this far either side of it. */
const CROSS_SLOPE_M = 20;

/** A point on a route, and what the road up to it is like. */
type RoadPoint = Coord & { brunnel: boolean; surface?: RoadSurface };

/** A route point with its height in metres and the surface of the road up to it, if known. */
export type ProfilePoint = Coord & { ele?: number; surface?: RoadSurface };

/** Terrain height in metres at a point, or NaN if unknown. */
export type ElevationAt = (lat: number, lon: number) => number;

/** Roads within this distance of a recorded track may be the one it follows. */
export const MATCH_RADIUS_M = 30;
/** Typical distance between a recorded track and the road it was recorded on. */
const GPS_ERROR_M = 6;
/** Cost of a road at right angles to the track when matching it. */
const ACROSS_COST = 8;
/** Cost of taking a track to follow no mapped road at all. */
const OFF_ROAD_COST = (MATCH_RADIUS_M / GPS_ERROR_M) ** 2 / 2;

/** Grid cell size of the snapping index, degrees (≈ 220 m north-south). */
const SNAP_CELL = 0.002;
/** Waypoints farther than this from any routable way are rejected. */
const MAX_SNAP_DIST_M = 1000;
/**
 * Prefer snapping to parts of the network with at least this many nodes, so a
 * click next to an isolated courtyard footway or private driveway lands on the
 * street instead.
 */
const MIN_COMPONENT_NODES = 50;

/** Binary min-heap keyed by a number, holding node indexes. */
class MinHeap {
	private keys: number[] = [];
	private vals: number[] = [];

	get size() {
		return this.keys.length;
	}

	peekKey(): number {
		return this.keys[0];
	}

	push(key: number, val: number) {
		const k = this.keys;
		const v = this.vals;
		let i = k.length;
		k.push(key);
		v.push(val);
		while (i > 0) {
			const p = (i - 1) >> 1;
			if (k[p] <= key) break;
			k[i] = k[p];
			v[i] = v[p];
			i = p;
		}
		k[i] = key;
		v[i] = val;
	}

	pop(): number {
		const k = this.keys;
		const v = this.vals;
		const top = v[0];
		const lastK = k.pop();
		const lastV = v.pop();
		const n = k.length;
		if (n > 0) {
			let i = 0;
			for (;;) {
				const l = 2 * i + 1;
				if (l >= n) break;
				const r = l + 1;
				const c = r < n && k[r] < k[l] ? r : l;
				if (k[c] >= lastK) break;
				k[i] = k[c];
				v[i] = v[c];
				i = c;
			}
			k[i] = lastK;
			v[i] = lastV;
		}
		return top;
	}
}

/** Where a waypoint lands on the network: a point on segment a→b at fraction t. */
type Snap = {
	seg: number;
	t: number;
	lat: number;
	lon: number;
};

/**
 * Incrementally built bicycle routing graph.
 *
 * Chunks of OSM data (e.g. map tiles) can be added in any order and may
 * overlap: ways are de-duplicated by id and share nodes by id, so the
 * topology stitches together across chunk borders automatically.
 */
export class RoutingGraph {
	private nodeIndex = new Map<number, number>();
	private lat: number[] = [];
	private lon: number[] = [];
	/** Per node: height in metres, NaN if unknown. */
	private ele: number[] = [];
	/** Per node: outgoing directed edges as indexes into the edge arrays. */
	private adj: number[][] = [];
	/** Union-find over nodes (undirected connectivity) with component sizes. */
	private ufParent: number[] = [];
	private ufSize: number[] = [];

	private edgeFrom: number[] = [];
	private edgeTo: number[] = [];
	private edgeCost: number[] = [];
	private edgeSurface: SurfaceClass[] = [];
	/** Per edge: the surface the map data states. */
	private edgeMappedSurface: RoadSurface[] = [];
	private edgeLen: number[] = [];
	/** Per edge: metres climbed riding it (sum of the ups along it). */
	private edgeClimb: number[] = [];
	/** Per edge: metres descended riding it. */
	private edgeDrop: number[] = [];
	/** Per edge: 1 on a bridge or in a tunnel. */
	private edgeBrunnel: number[] = [];
	/** Per edge: 1 on a main road. */
	private edgeMain: number[] = [];

	/** Undirected segments for snapping; each references its directed edges (or -1). */
	private segA: number[] = [];
	private segB: number[] = [];
	private segFwd: number[] = [];
	private segBwd: number[] = [];
	private segBrunnel: number[] = [];
	private segSurface: RoadSurface[] = [];
	/** Per segment: 1 on footways and the like, less likely to be ridden than the road beside them. */
	private segDoubtful: number[] = [];
	private snapGrid = new Map<string, number[]>();

	private seenWays = new Set<number>();
	/** Coordinates of nodes that we've seen but no way has referenced yet. */
	private pendingCoords = new Map<number, [number, number]>();

	/** `elevationAt` gives terrain heights; without it, routes ignore hills. */
	constructor(private elevationAt: ElevationAt = () => Number.NaN) {}

	get nodeCount() {
		return this.lat.length;
	}

	get segmentCount() {
		return this.segA.length;
	}

	addChunk(chunk: OsmChunk) {
		const n = chunk.nodes;
		for (let i = 0; i < n.length; i += 3) {
			if (!this.nodeIndex.has(n[i])) this.pendingCoords.set(n[i], [n[i + 1], n[i + 2]]);
		}

		for (const way of chunk.ways) {
			if (this.seenWays.has(way.id)) continue;
			const profile = wayProfile(way.tags);
			if (!profile) continue;
			const idx = way.nodes.map((id) => this.node(id));
			if (idx.some((i) => i < 0)) continue; // incomplete way; a later chunk will have it
			this.seenWays.add(way.id);
			// The terrain under a bridge or over a tunnel isn't the road's
			// height: ride straight from one end to the other instead.
			if (profile.brunnel && idx.length > 2) this.levelOut(idx);
			for (let i = 0; i + 1 < idx.length; i++) {
				this.addSegment(idx[i], idx[i + 1], profile);
			}
		}
		this.pendingCoords.clear();
	}

	private node(osmId: number): number {
		let i = this.nodeIndex.get(osmId);
		if (i !== undefined) return i;
		const c = this.pendingCoords.get(osmId);
		if (!c) return -1;
		i = this.lat.length;
		this.nodeIndex.set(osmId, i);
		this.lat.push(c[0]);
		this.lon.push(c[1]);
		this.ele.push(this.elevationAt(c[0], c[1]));
		this.adj.push([]);
		this.ufParent.push(i);
		this.ufSize.push(1);
		return i;
	}

	private find(i: number): number {
		const p = this.ufParent;
		while (p[i] !== i) {
			p[i] = p[p[i]];
			i = p[i];
		}
		return i;
	}

	private union(a: number, b: number) {
		let ra = this.find(a);
		let rb = this.find(b);
		if (ra === rb) return;
		if (this.ufSize[ra] < this.ufSize[rb]) [ra, rb] = [rb, ra];
		this.ufParent[rb] = ra;
		this.ufSize[ra] += this.ufSize[rb];
	}

	private componentSize(node: number): number {
		return this.ufSize[this.find(node)];
	}

	/** Interpolate the heights of a way's inner nodes linearly between its ends. */
	private levelOut(idx: number[]) {
		const first = idx[0];
		const last = idx[idx.length - 1];
		const dists = [0];
		for (let i = 1; i < idx.length; i++) {
			const a = idx[i - 1];
			const b = idx[i];
			dists.push(dists[i - 1] + distM(this.lat[a], this.lon[a], this.lat[b], this.lon[b]));
		}
		const total = dists[dists.length - 1];
		if (total <= 0) return;
		for (let i = 1; i + 1 < idx.length; i++) {
			const t = dists[i] / total;
			this.ele[idx[i]] = this.ele[first] * (1 - t) + this.ele[last] * t;
		}
	}

	/**
	 * Metres climbed and descended riding from a to b, from terrain heights
	 * sampled along the segment (or just the end nodes on a bridge or in a
	 * tunnel).  Zero if heights are unknown.
	 */
	private climbs(a: number, b: number, len: number, brunnel: boolean): [up: number, down: number] {
		const n = brunnel ? 1 : Math.max(1, Math.ceil(len / ELE_SAMPLE_M));
		let up = 0;
		let down = 0;
		let prev = this.ele[a];
		for (let i = 1; i <= n; i++) {
			const t = i / n;
			const h =
				i === n
					? this.ele[b]
					: this.elevationAt(
							this.lat[a] + t * (this.lat[b] - this.lat[a]),
							this.lon[a] + t * (this.lon[b] - this.lon[a])
						);
			const d = h - prev;
			if (Number.isNaN(d)) return [0, 0];
			if (d > 0) up += d;
			else down -= d;
			prev = h;
		}
		return [up, down];
	}

	private addEdge(
		from: number,
		to: number,
		cost: number,
		len: number,
		climb: number,
		drop: number,
		way: WayProfile
	): number {
		const e = this.edgeTo.length;
		this.edgeFrom.push(from);
		this.edgeTo.push(to);
		this.edgeCost.push(cost);
		this.edgeSurface.push(way.surface);
		this.edgeMappedSurface.push(way.mappedSurface);
		this.edgeLen.push(len);
		this.edgeClimb.push(climb);
		this.edgeDrop.push(drop);
		this.edgeBrunnel.push(way.brunnel ? 1 : 0);
		this.edgeMain.push(way.mainRoad ? 1 : 0);
		this.adj[from].push(e);
		return e;
	}

	private addSegment(a: number, b: number, way: WayProfile) {
		if (a === b) return;
		const len = distM(this.lat[a], this.lon[a], this.lat[b], this.lon[b]);
		this.union(a, b);
		const { forward, backward, brunnel } = way;
		const [up, down] = this.climbs(a, b, len, brunnel);
		const fwd = forward > 0 ? this.addEdge(a, b, len * forward, len, up, down, way) : -1;
		const bwd = backward > 0 ? this.addEdge(b, a, len * backward, len, down, up, way) : -1;

		const s = this.segA.length;
		this.segA.push(a);
		this.segB.push(b);
		this.segFwd.push(fwd);
		this.segBwd.push(bwd);
		this.segBrunnel.push(brunnel ? 1 : 0);
		this.segSurface.push(way.mappedSurface);
		this.segDoubtful.push(way.surface === SurfaceClass.Doubtful ? 1 : 0);

		// Register the segment in every grid cell its bounding box touches.
		const x0 = Math.floor(Math.min(this.lon[a], this.lon[b]) / SNAP_CELL);
		const x1 = Math.floor(Math.max(this.lon[a], this.lon[b]) / SNAP_CELL);
		const y0 = Math.floor(Math.min(this.lat[a], this.lat[b]) / SNAP_CELL);
		const y1 = Math.floor(Math.max(this.lat[a], this.lat[b]) / SNAP_CELL);
		for (let x = x0; x <= x1; x++) {
			for (let y = y0; y <= y1; y++) {
				const key = `${x},${y}`;
				const cell = this.snapGrid.get(key);
				if (cell) cell.push(s);
				else this.snapGrid.set(key, [s]);
			}
		}
	}

	/**
	 * Find the closest point on a routable segment, preferring the connected
	 * part of the network over small islands.
	 */
	private snap(p: Coord): Snap | null {
		return (
			this.snapWhere(p, (s) => this.componentSize(this.segA[s]) >= MIN_COMPONENT_NODES) ??
			this.snapWhere(p, () => true)
		);
	}

	private snapWhere(p: Coord, accept: (seg: number) => boolean): Snap | null {
		const cosLat = Math.cos(p.lat * DEG);
		const cx = Math.floor(p.lon / SNAP_CELL);
		const cy = Math.floor(p.lat / SNAP_CELL);
		const maxRing = Math.ceil(MAX_SNAP_DIST_M / (SNAP_CELL * 111e3 * cosLat)) + 1;

		let best: Snap | null = null;
		let bestD = Infinity;
		for (let ring = 0; ring <= maxRing; ring++) {
			for (let x = cx - ring; x <= cx + ring; x++) {
				for (let y = cy - ring; y <= cy + ring; y++) {
					if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== ring) continue;
					const cell = this.snapGrid.get(`${x},${y}`);
					if (!cell) continue;
					for (const s of cell) {
						if (!accept(s)) continue;
						const a = this.segA[s];
						const b = this.segB[s];
						// Project in a local equirectangular plane (metres-ish).
						const ax = (this.lon[a] - p.lon) * cosLat;
						const ay = this.lat[a] - p.lat;
						const bx = (this.lon[b] - p.lon) * cosLat;
						const by = this.lat[b] - p.lat;
						const dx = bx - ax;
						const dy = by - ay;
						const l2 = dx * dx + dy * dy;
						let t = l2 > 0 ? -(ax * dx + ay * dy) / l2 : 0;
						t = Math.max(0, Math.min(1, t));
						const px = ax + t * dx;
						const py = ay + t * dy;
						const d = px * px + py * py;
						if (d < bestD) {
							bestD = d;
							best = {
								seg: s,
								t,
								lat: this.lat[a] + t * (this.lat[b] - this.lat[a]),
								lon: this.lon[a] + t * (this.lon[b] - this.lon[a]),
							};
						}
					}
				}
			}
			// After `ring` rings every segment within `ring` cell widths has been
			// seen, so a hit closer than that can't be beaten.
			if (best && Math.sqrt(bestD) <= ring * SNAP_CELL * cosLat) break;
		}
		if (!best) return null;
		if (distM(p.lat, p.lon, best.lat, best.lon) > MAX_SNAP_DIST_M) return null;
		return best;
	}

	/**
	 * How well a track passing a point in a direction (east and north, any
	 * length) fits the roads around it, by surface.  See `matchSurfaces`.
	 */
	surfaceFit(p: Coord, east: number, north: number): SurfaceFit {
		const fit: SurfaceFit = { paved: Infinity, unpaved: Infinity, unknown: OFF_ROAD_COST };
		const cosLat = Math.cos(p.lat * DEG);
		const perDeg = EARTH_R * DEG;
		const padLat = MATCH_RADIUS_M / perDeg;
		const padLon = padLat / cosLat;
		const heading = Math.hypot(east, north);
		for (let x = Math.floor((p.lon - padLon) / SNAP_CELL); x <= Math.floor((p.lon + padLon) / SNAP_CELL); x++) {
			for (let y = Math.floor((p.lat - padLat) / SNAP_CELL); y <= Math.floor((p.lat + padLat) / SNAP_CELL); y++) {
				for (const s of this.snapGrid.get(`${x},${y}`) ?? []) {
					// Metres east and north of p.
					const ax = (this.lon[this.segA[s]] - p.lon) * cosLat * perDeg;
					const ay = (this.lat[this.segA[s]] - p.lat) * perDeg;
					const dx = (this.lon[this.segB[s]] - p.lon) * cosLat * perDeg - ax;
					const dy = (this.lat[this.segB[s]] - p.lat) * perDeg - ay;
					const len = Math.hypot(dx, dy);
					const t = len > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (len * len))) : 0;
					const d = Math.hypot(ax + t * dx, ay + t * dy);
					if (d > MATCH_RADIUS_M) continue;
					// Sine of the angle between the track and the road: 0 along it, 1 across.
					const across = len > 0 && heading > 0 ? Math.abs(dx * north - dy * east) / (len * heading) : 0;
					const cost = (d / GPS_ERROR_M) ** 2 / 2 + ACROSS_COST * across ** 2 + this.segDoubtful[s];
					const surface = this.segSurface[s];
					if (cost < fit[surface]) fit[surface] = cost;
				}
			}
		}
		return fit;
	}

	/** Whether there's a routable road within snapping distance of a point. */
	hasRoadNear(p: Coord): boolean {
		return this.snap(p) !== null;
	}

	/**
	 * Cheapest bicycle route between two points.
	 *
	 * `ensureLoaded`, if given, is called before the search expands a node,
	 * with the node's position.  It returns `null` when all map data around
	 * that position is already in the graph, or a promise that resolves once
	 * it has been added.  This lets the search pull in map data only where it
	 * actually goes, instead of a guessed corridor.  It may throw (e.g. a
	 * download budget is exhausted), which aborts the search.
	 *
	 * @returns The route geometry (starting and ending at the snapped points),
	 *          or `null` if the points aren't connected.
	 */
	async route(
		from: Coord,
		to: Coord,
		options: RouteOptions = {},
		ensureLoaded?: (lat: number, lon: number) => Promise<void> | null
	): Promise<ProfilePoint[] | null> {
		// Penalties only ever add to the plain cost, so the A* heuristic stays admissible.
		const surfacePenalty = {
			[SurfaceClass.Paved]: 1,
			[SurfaceClass.Doubtful]: options.avoidUnpaved ? DOUBTFUL_PENALTY : 1,
			[SurfaceClass.Unpaved]: options.avoidUnpaved ? UNPAVED_PENALTY : 1,
		};
		const hills = options.hills ?? 'neutral';
		const maxGrade = (options.maxGradePct ?? DEFAULT_MAX_GRADE_PCT[hills]) / 100;
		const cost = (e: number) => {
			let c = this.edgeCost[e] * surfacePenalty[this.edgeSurface[e]];
			const climb = this.edgeClimb[e];
			const len = this.edgeLen[e];
			const grade = len > 0 ? climb / len : 0;
			// Metres climbed or descended beyond what the maximum grade allows.
			const excess = Math.max(climb, this.edgeDrop[e]) - maxGrade * len;
			if (hills === 'seek') c *= SEEK_FLAT_FACTOR - (SEEK_FLAT_FACTOR - 1) * Math.min(1, grade / SEEK_FULL_GRADE);
			else if (hills === 'avoid') c *= 1 + grade * AVOID_LINEAR + grade * grade * AVOID_QUADRATIC;
			else c += climb * CLIMB_NEUTRAL_S_PER_M;
			if (excess > 0) c += excess * TOO_STEEP_S_PER_M * (this.edgeMain[e] ? TOO_STEEP_MAIN_ROAD_SHARE : 1);
			return c;
		};
		/** Longitudes of the points ridden before by latitude.  Routes carry the exact node positions. */
		const ridden = new Map<number, Set<number>>();
		for (const { lat, lon } of options.avoidRoads ?? []) {
			const lons = ridden.get(lat);
			if (lons) lons.add(lon);
			else ridden.set(lat, new Set([lon]));
		}
		const wasRidden = (i: number) => ridden.get(this.lat[i])?.has(this.lon[i]) ?? false;

		const s = this.snap(from);
		const g = this.snap(to);
		if (!s || !g) return null;

		const sA = this.segA[s.seg];
		const sB = this.segB[s.seg];
		const gA = this.segA[g.seg];
		const gB = this.segB[g.seg];
		const fwdCost = (seg: number) => (this.segFwd[seg] >= 0 ? cost(this.segFwd[seg]) : -1);
		const bwdCost = (seg: number) => (this.segBwd[seg] >= 0 ? cost(this.segBwd[seg]) : -1);

		// No U-turns at a mid-route waypoint: penalise heading back the way the
		// rider arrived while still close to the start point.
		const ap = options.approach;
		const arrival = ap && distM(ap.lat, ap.lon, s.lat, s.lon) > 0.5 ? bearing(ap.lat, ap.lon, s.lat, s.lon) : null;
		const turnBack = (aLat: number, aLon: number, bLat: number, bLon: number) =>
			arrival !== null &&
			distM(aLat, aLon, bLat, bLon) > 0.5 &&
			angleDiff(arrival, bearing(aLat, aLon, bLat, bLon)) >= UTURN_ANGLE
				? UTURN_PENALTY
				: 0;
		/** Metres ridden from the start point, while it's under UTURN_RADIUS_M. */
		const along = new Map<number, number>();

		// Both points on the same segment, and the direction between them is allowed.
		let best = Infinity;
		let direct = false;
		if (s.seg === g.seg) {
			const c = g.t >= s.t ? fwdCost(s.seg) : bwdCost(s.seg);
			if (c >= 0) {
				best = Math.abs(g.t - s.t) * c + turnBack(s.lat, s.lon, g.lat, g.lon);
				direct = true;
			}
		}

		// Goal: reach either end of the goal segment, then ride the rest of it.
		const goalExtra = new Map<number, number>();
		const gf = fwdCost(g.seg);
		const gb = bwdCost(g.seg);
		if (gf >= 0) goalExtra.set(gA, g.t * gf); // gA → point
		if (gb >= 0) {
			const c = (1 - g.t) * gb; // gB → point
			if (!goalExtra.has(gB) || goalExtra.get(gB) > c) goalExtra.set(gB, c);
		}
		if (goalExtra.size === 0) return null;

		const hw = options.heuristicWeight ?? HEURISTIC_WEIGHT;
		// Lower bound on the climbing cost still to come: at least the height
		// difference up to the goal has to be climbed.  Keeps the search from
		// flooding when hills are expensive.
		// (When avoiding hills, each metre climbed adds at least AVOID_LINEAR
		// metres' worth of the cheapest riding.)
		const climbRate =
			hills === 'avoid'
				? (AVOID_LINEAR * MIN_FACTOR) / MAX_SPEED_MS
				: hills === 'neutral'
					? CLIMB_NEUTRAL_S_PER_M
					: 0;
		const goalEle = this.elevationAt(g.lat, g.lon);
		const h = (i: number) => {
			const flat = (distM(this.lat[i], this.lon[i], g.lat, g.lon) * MIN_FACTOR) / MAX_SPEED_MS;
			const up = goalEle - this.ele[i];
			return hw * (flat + (up > 0 ? up * climbRate : 0));
		};

		// What the search keeps track of is normally just the node it has
		// reached.  What a turn costs also depends on the way it got there, so
		// with `fewerTurns` it's the edge that was ridden to the node instead,
		// which takes a few times more work.  A start exactly on a node has no
		// edge; it's written as a negative number.
		const byEdge = options.fewerTurns ?? false;
		const nodeOf = (state: number) => (!byEdge ? state : state < 0 ? -state - 1 : this.edgeTo[state]);
		const startState = (node: number, edge?: number) => (!byEdge ? node : (edge ?? -node - 1));
		/** Cost of turning from an edge towards a point, if there's another way to go on. */
		const turnCost = (state: number, lat: number, lon: number): number => {
			if (!byEdge || state < 0) return 0;
			const a = this.edgeFrom[state];
			const u = this.edgeTo[state];
			const angle = angleDiff(
				bearing(this.lat[a], this.lon[a], this.lat[u], this.lon[u]),
				bearing(this.lat[u], this.lon[u], lat, lon)
			);
			if (angle <= TURN_MIN_ANGLE) return 0;
			// A bend with no junction isn't a turn, however sharp.
			let onward = -1;
			const junction = this.adj[u].some((e) => {
				const v = this.edgeTo[e];
				if (v === a || v === onward) return false;
				if (onward >= 0) return true;
				onward = v;
				return false;
			});
			if (!junction) return 0;
			return TURN_COST_S * Math.min(1, (angle - TURN_MIN_ANGLE) / (TURN_FULL_ANGLE - TURN_MIN_ANGLE));
		};

		const dist = new Map<number, number>();
		/** The state each state was reached from; none for a start. */
		const prev = new Map<number, number>();
		/** The edge each state was reached by; none for a start. */
		const prevEdge = new Map<number, number>();
		const heap = new MinHeap();
		const start = (node: number, cost: number, edge?: number) => {
			const state = startState(node, edge);
			if (cost < (dist.get(state) ?? Infinity)) {
				dist.set(state, cost);
				const a = distM(s.lat, s.lon, this.lat[node], this.lon[node]);
				if (a < UTURN_RADIUS_M) along.set(state, a);
				else along.delete(state);
				heap.push(cost + h(node), state);
			}
		};
		const sf = fwdCost(s.seg);
		const sb = bwdCost(s.seg);
		if (sf >= 0) start(sB, (1 - s.t) * sf + turnBack(s.lat, s.lon, this.lat[sB], this.lon[sB]), this.segFwd[s.seg]);
		if (sb >= 0) start(sA, s.t * sb + turnBack(s.lat, s.lon, this.lat[sA], this.lon[sA]), this.segBwd[s.seg]);
		// A start exactly on a node departs along any of that node's edges.
		if (s.t === 0) start(sA, 0);
		if (s.t === 1) start(sB, 0);

		let bestEnd: number | undefined;
		const closed = new Set<number>();
		while (heap.size > 0) {
			if (heap.peekKey() >= best) break;
			const state = heap.pop();
			if (closed.has(state)) continue;
			const u = nodeOf(state);
			// All edges of u come from tiles around it: make sure they're
			// loaded before expanding, so u's adjacency is complete.
			const loading = ensureLoaded?.(this.lat[u], this.lon[u]);
			if (loading) await loading;
			closed.add(state);
			const du = dist.get(state);

			const extra = goalExtra.get(u);
			if (extra !== undefined) {
				const total = du + extra + (extra > 0 ? turnCost(state, g.lat, g.lon) : 0);
				if (total < best) {
					best = total;
					bestEnd = state;
					direct = false;
				}
			}

			const au = along.get(state);
			const riddenU = ridden.size > 0 && wasRidden(u);
			for (const e of this.adj[u]) {
				const v = this.edgeTo[e];
				const next = byEdge ? e : v;
				let nd = du + cost(e) * (riddenU && wasRidden(v) ? RIDDEN_PENALTY : 1);
				if (au !== undefined) nd += turnBack(this.lat[u], this.lon[u], this.lat[v], this.lon[v]);
				// Turns only add to the cost: skip working them out when it's too high already.
				const known = dist.get(next) ?? Infinity;
				if (nd >= known) continue;
				nd += turnCost(state, this.lat[v], this.lon[v]);
				if (nd < known) {
					dist.set(next, nd);
					prev.set(next, state);
					prevEdge.set(next, e);
					const av =
						au === undefined ? Infinity : au + distM(this.lat[u], this.lon[u], this.lat[v], this.lon[v]);
					if (av < UTURN_RADIUS_M) along.set(next, av);
					else along.delete(next);
					heap.push(nd + h(v), next);
				}
			}
		}

		const sp = { lat: s.lat, lon: s.lon };
		const gp = { lat: g.lat, lon: g.lon };
		const path: RoadPoint[] = [{ ...sp, brunnel: false }];
		if (direct) {
			path.push({ ...gp, brunnel: this.segBrunnel[s.seg] === 1, surface: this.segSurface[s.seg] });
		} else {
			if (bestEnd === undefined) return null;
			const states: number[] = [];
			for (let st: number | undefined = bestEnd; st !== undefined; st = prev.get(st)) states.push(st);
			states.reverse();
			states.forEach((st, i) => {
				const n = nodeOf(st);
				const e = prevEdge.get(st);
				const brunnel = i === 0 ? this.segBrunnel[s.seg] : this.edgeBrunnel[e];
				const surface = i === 0 ? this.segSurface[s.seg] : this.edgeMappedSurface[e];
				path.push({ lat: this.lat[n], lon: this.lon[n], brunnel: brunnel === 1, surface });
			});
			path.push({ ...gp, brunnel: this.segBrunnel[g.seg] === 1, surface: this.segSurface[g.seg] });
		}
		return this.withHeights(dedupe(path), this.snapHeight(s), this.snapHeight(g));
	}

	/**
	 * Height of a snapped point.  Depends only on the point, so that legs
	 * meeting at a waypoint agree on it.
	 */
	private snapHeight(p: Snap): number {
		if (this.segBrunnel[p.seg] !== 1) return this.elevationAt(p.lat, p.lon);
		return this.ele[this.segA[p.seg]] * (1 - p.t) + this.ele[this.segB[p.seg]] * p.t;
	}

	/** Steepness of the terrain at b across the direction a→c, rise/run; 0 if unknown. */
	private crossSlope(a: Coord, b: Coord, c: Coord): number {
		const cosLat = Math.cos(b.lat * DEG);
		const dx = (c.lon - a.lon) * cosLat;
		const dy = c.lat - a.lat;
		const len = Math.hypot(dx, dy);
		if (len === 0) return 0;
		const reach = CROSS_SLOPE_M / (EARTH_R * DEG);
		const lat = (dx / len) * reach;
		const lon = ((-dy / len) * reach) / cosLat;
		const rise = this.elevationAt(b.lat + lat, b.lon + lon) - this.elevationAt(b.lat - lat, b.lon - lon);
		return Number.isNaN(rise) ? 0 : Math.abs(rise) / (2 * CROSS_SLOPE_M);
	}

	/**
	 * Add road heights to a route.  Points are added along the road where its
	 * profile departs from a straight slope between two points by more than
	 * PROFILE_TOLERANCE_M.  Stretches without terrain data get no heights.
	 */
	private withHeights(path: RoadPoint[], startEle: number, endEle: number): ProfilePoint[] {
		const dist = [0];
		for (let i = 1; i < path.length; i++) {
			dist.push(dist[i - 1] + distM(path[i - 1].lat, path[i - 1].lon, path[i].lat, path[i].lon));
		}
		const total = dist[dist.length - 1];
		const n = Math.max(1, Math.ceil(total / ELE_SAMPLE_M));
		const step = total / n;

		const samples: RoadPoint[] = [];
		for (let i = 0, j = 1; i <= n && path.length > 1; i++) {
			while (j < path.length - 1 && dist[j] < i * step) j++;
			samples.push({
				...between(path[j - 1], path[j], (i * step - dist[j - 1]) / (dist[j] - dist[j - 1] || 1)),
				brunnel: path[j].brunnel,
			});
		}
		const terrain = samples.map((p, i) => (i === 0 ? startEle : i === n ? endEle : this.elevationAt(p.lat, p.lon)));
		const heights = terrain.slice();
		for (let from = 0; from < terrain.length; from++) {
			if (Number.isNaN(terrain[from])) continue;
			let to = from;
			while (to < terrain.length && !Number.isNaN(terrain[to])) to++;
			const run = samples.slice(from, to);
			const cross = run.map((p, i) =>
				this.crossSlope(run[Math.max(0, i - 1)], p, run[Math.min(run.length - 1, i + 1)])
			);
			const smooth = roadHeights(
				terrain.slice(from, to),
				cross,
				run.map((p) => p.brunnel),
				step
			);
			for (let i = from; i < to; i++) heights[i] = smooth[i - from];
			from = to;
		}

		const heightAt = (d: number) => {
			const i = Math.min(n - 1, Math.floor(d / step));
			const t = d / step - i;
			if (t <= 0) return heights[i];
			if (t >= 1) return heights[i + 1];
			return heights[i] * (1 - t) + heights[i + 1] * t;
		};
		const point = ({ lat, lon }: Coord, d: number, surface?: RoadSurface): ProfilePoint => {
			const ele = heightAt(d);
			return { lat, lon, ...(!Number.isNaN(ele) && { ele }), ...(surface && { surface }) };
		};
		if (path.length < 2)
			return path.map(({ lat, lon }) => (Number.isNaN(startEle) ? { lat, lon } : { lat, lon, ele: startEle }));
		const out = [point(path[0], 0)];
		for (let i = 1; i < path.length; i++) {
			const len = dist[i] - dist[i - 1];
			const parts = Math.max(1, Math.floor(len / ELE_SAMPLE_M));
			const h = Array.from({ length: parts + 1 }, (_, k) => heightAt(dist[i - 1] + (len * k) / parts));
			for (const k of profileBends(h)) {
				out.push(
					point(between(path[i - 1], path[i], k / parts), dist[i - 1] + (len * k) / parts, path[i].surface)
				);
			}
			out.push(point(path[i], dist[i], path[i].surface));
		}
		return out;
	}
}

/** The point a fraction t of the way from a to b. */
function between(a: Coord, b: Coord, t: number): Coord {
	return { lat: a.lat + t * (b.lat - a.lat), lon: a.lon + t * (b.lon - a.lon) };
}

/**
 * Indexes of the inner heights needed to follow an evenly spaced profile
 * within PROFILE_TOLERANCE_M (Douglas–Peucker on height).
 */
function profileBends(h: number[]): number[] {
	const keep: number[] = [];
	const simplify = (i: number, j: number) => {
		let worst = -1;
		let worstD = PROFILE_TOLERANCE_M;
		for (let k = i + 1; k < j; k++) {
			const line = h[i] + ((h[j] - h[i]) * (k - i)) / (j - i);
			const d = Math.abs(h[k] - line);
			if (d > worstD) {
				worstD = d;
				worst = k;
			}
		}
		if (worst < 0) return;
		simplify(i, worst);
		keep.push(worst);
		simplify(worst, j);
	};
	simplify(0, h.length - 1);
	return keep;
}

/** Drop consecutive duplicate points (a snap that lands exactly on a node). */
function dedupe<T extends Coord>(path: T[]): T[] {
	return path.filter((p, i) => i === 0 || p.lat !== path[i - 1].lat || p.lon !== path[i - 1].lon);
}
