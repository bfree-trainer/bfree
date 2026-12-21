// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Plans round trips of a given length.
 *
 * The start and three more points are spread evenly round a circle that
 * passes through the start, and routed in order.  Roads are never as straight
 * as the crow flies, so the circle is resized until the length fits.  When a
 * direction doesn't work out (the sea is in the way, or it only leads back the
 * same way), another one is tried.
 */

import { AppUpdatedError } from './app_update';
import { elevationGainM } from './elevation_gain';
import type { Coord } from './gpx_parser';
import haversine from './haversine';
import type { HillPreference, ProfilePoint } from './routing';

export type RoundTripTarget = {
	distanceM: number;
	/** Metres to climb, or undefined to leave it to the hill setting. */
	climbM?: number;
};

/** How to get from the end of a route back to its start. */
export type WayBack = 'shortest' | 'same';

/** What the planner is asked to do: plan a new trip, or bring the route back to its start. */
export type RoundTripRequest = { target: RoundTripTarget } | { wayBack: WayBack };

export type RoundTrip = {
	/** The start, the points the route was led through, and the start again. */
	waypoints: Coord[];
	/** The path to each waypoint without its first point; the first is just the start. */
	segments: ProfilePoint[][];
	distanceM: number;
	climbM: number;
};

export type RoundTripLegOptions = {
	/** The point the rider came from just before this leg. */
	approach?: Coord;
	/** Roads already ridden, to be avoided. */
	avoidRoads: Coord[];
	/** Overrides the user's hill setting, to reach a climbing target. */
	hills?: HillPreference;
};

type RouteLeg = (from: Coord, to: Coord, options: RoundTripLegOptions) => Promise<ProfilePoint[]>;

const EARTH_R = 6371e3;
const DEG = Math.PI / 180;

/** Points the loop is led through besides the start. */
const VIA_POINTS = 3;
/** First guess for how much longer roads are than straight lines. */
const DETOUR = 1.35;
/** A trip this close to the wanted length, as a share of it, is good enough. */
const DISTANCE_TOLERANCE = 0.06;
/** And this close to the wanted climbing. */
const CLIMB_TOLERANCE = 0.15;
const CLIMB_TOLERANCE_M = 30;
/** More than this share ridden twice isn't much of a round trip. */
const MAX_OVERLAP = 0.15;
/** Sizes to try in one direction, and loops to try in all. */
const MAX_SIZES = 4;
const MAX_LOOPS = 12;
/** Stop looking for a closer trip after this long if the length is roughly right ... */
const SEARCH_MS = 15_000;
const ROUGH_DISTANCE_TOLERANCE = 0.2;
/** ... and after this long if there's any trip at all. */
const MAX_SEARCH_MS = 45_000;
/** Turning by this much each time covers all directions evenly (the golden angle). */
const NEXT_DIRECTION = 137.5;
/** A detour to a via point and back is cut off if it's no longer than this share of the trip. */
const MAX_SPUR_SHARE = 0.15;
/** Passing this close to a place ridden before counts as riding the same road. */
const OVERLAP_CELL_M = 20;
/** ... unless it's the same pass, less than this far back along the route. */
const OVERLAP_MIN_GAP_M = 300;

const distM = (a: Coord, b: Coord) => haversine([a.lat, a.lon], [b.lat, b.lon]);

function pathLengthM(path: readonly Coord[]): number {
	let d = 0;
	for (let i = 1; i < path.length; i++) d += distM(path[i - 1], path[i]);
	return d;
}

/** The point a distance away from another in a compass direction, degrees. */
function pointAt(from: Coord, bearing: number, d: number): Coord {
	const north = (d * Math.cos(bearing * DEG)) / EARTH_R / DEG;
	const east = (d * Math.sin(bearing * DEG)) / EARTH_R / DEG;
	const lat = from.lat + north;
	return { lat, lon: from.lon + east / Math.cos(((from.lat + lat) / 2) * DEG) };
}

/** The last point before the end of a path that differs from it. */
function comingFrom(path: readonly Coord[]): Coord | undefined {
	const end = path[path.length - 1];
	return path.findLast((p) => p.lat !== end.lat || p.lon !== end.lon);
}

/**
 * Cut off a detour to the point where two legs meet: from where the first leg
 * passes a place the second one returns to.  Via points are placed blindly and
 * often end up in a dead end or a side street.
 */
function cutSpur(first: ProfilePoint[], second: ProfilePoint[], maxSpurM: number): [ProfilePoint[], ProfilePoint[]] {
	const key = (p: Coord) => `${p.lat},${p.lon}`;
	/** Where the second leg last passes each point, and how far into it that is. */
	const passes = new Map<string, { index: number; d: number }>();
	for (let i = 0, d = 0; i < second.length - 1 && d <= maxSpurM; i++) {
		if (i > 0) d += distM(second[i - 1], second[i]);
		passes.set(key(second[i]), { index: i, d });
	}
	let cut: [number, number] | undefined;
	let longest = 0;
	for (let i = first.length - 1, d = 0; i > 0 && d <= maxSpurM; i--) {
		if (i < first.length - 1) d += distM(first[i], first[i + 1]);
		const pass = passes.get(key(first[i]));
		if (pass && d + pass.d <= maxSpurM && d + pass.d > longest) {
			longest = d + pass.d;
			cut = [i, pass.index];
		}
	}
	return cut ? [first.slice(0, cut[0] + 1), second.slice(cut[1])] : [first, second];
}

/** Share of a path that goes along roads it has been on before, in either direction. */
function overlapShare(path: readonly Coord[]): number {
	const total = pathLengthM(path);
	if (total === 0) return 0;
	const cosLat = Math.cos(path[0].lat * DEG);
	const cell = OVERLAP_CELL_M / (EARTH_R * DEG);
	/** Distance along the path when each grid cell was first visited. */
	const visited = new Map<string, number>();
	let samples = 0;
	let repeated = 0;
	let d = 0;
	let next = 0;
	for (let i = 1; i < path.length; i++) {
		const len = distM(path[i - 1], path[i]);
		for (; next < d + len; next += OVERLAP_CELL_M) {
			const t = (next - d) / len;
			const x = Math.floor(((path[i - 1].lon + t * (path[i].lon - path[i - 1].lon)) * cosLat) / cell);
			const y = Math.floor((path[i - 1].lat + t * (path[i].lat - path[i - 1].lat)) / cell);
			samples++;
			let before = false;
			for (let nx = x - 1; nx <= x + 1 && !before; nx++) {
				for (let ny = y - 1; ny <= y + 1 && !before; ny++) {
					const at = visited.get(`${nx},${ny}`);
					before = at !== undefined && next - at > OVERLAP_MIN_GAP_M;
				}
			}
			if (before) repeated++;
			const here = `${x},${y}`;
			if (!visited.has(here)) visited.set(here, next);
		}
		d += len;
	}
	return samples > 0 ? repeated / samples : 0;
}

/** Route one loop: round a circle of a radius whose centre is in a direction from the start. */
async function routeLoop(
	start: Coord,
	direction: number,
	turn: 1 | -1,
	radiusM: number,
	target: RoundTripTarget,
	hills: HillPreference | undefined,
	routeLeg: RouteLeg
): Promise<RoundTrip & { overlap: number }> {
	const centre = pointAt(start, direction, radiusM);
	const stops = [start];
	for (let i = 1; i <= VIA_POINTS; i++) {
		stops.push(pointAt(centre, direction + 180 + (turn * 360 * i) / (VIA_POINTS + 1), radiusM));
	}
	stops.push(start);

	const legs: ProfilePoint[][] = [];
	const ridden: Coord[] = [];
	for (let i = 0; i + 1 < stops.length; i++) {
		const previous = legs[i - 1];
		const leg = await routeLeg(stops[i], stops[i + 1], {
			approach: previous && comingFrom(previous),
			avoidRoads: ridden,
			hills,
		});
		if (leg.length < 2) throw new Error('No round trip found here.');
		legs.push(leg);
		ridden.push(...leg.map(({ lat, lon }) => ({ lat, lon })));
	}
	for (let i = 1; i < legs.length; i++) {
		[legs[i - 1], legs[i]] = cutSpur(legs[i - 1], legs[i], target.distanceM * MAX_SPUR_SHARE);
	}

	const path = [legs[0][0], ...legs.flatMap((leg) => leg.slice(1))];
	const vias = legs.slice(0, -1).map((leg) => leg[leg.length - 1]);
	return {
		waypoints: [start, ...vias.map(({ lat, lon }) => ({ lat, lon })), start],
		segments: [[start], ...legs.map((leg) => leg.slice(1))],
		distanceM: pathLengthM(path),
		climbM: elevationGainM(path),
		overlap: overlapShare(path),
	};
}

/**
 * Plan a round trip of about the wanted length, and climbing if given.
 *
 * Each call heads off in a random direction, so calling it again gives a
 * different trip.
 *
 * @returns The trip closest to what was asked for, which may be off if
 *          nothing closer was found.
 * @throws Error if there's no round trip at all.
 */
export async function planRoundTrip(
	start: Coord,
	target: RoundTripTarget,
	routeLeg: RouteLeg,
	random: () => number = Math.random
): Promise<RoundTrip> {
	const sides = VIA_POINTS + 1;
	// Perimeter of the polygon through the points, for a circle of radius 1.
	const perimeter = 2 * sides * Math.sin(Math.PI / sides);
	let radiusM = target.distanceM / (perimeter * DETOUR);
	let direction = random() * 360;
	const turn = random() < 0.5 ? 1 : -1;
	const climbToleranceM = Math.max(CLIMB_TOLERANCE_M, (target.climbM ?? 0) * CLIMB_TOLERANCE);

	let best: RoundTrip | undefined;
	let bestScore = Infinity;
	let failure: unknown;
	let hills: HillPreference | undefined = target.climbM === undefined ? undefined : 'neutral';
	let loops = 0;
	const started = Date.now();
	const giveUp = () => {
		if (loops >= MAX_LOOPS) return true;
		if (!best) return false;
		const rough = Math.abs(best.distanceM / target.distanceM - 1) <= ROUGH_DISTANCE_TOLERANCE;
		return Date.now() - started > (rough ? SEARCH_MS : MAX_SEARCH_MS);
	};
	while (!giveUp()) {
		let last: (RoundTrip & { overlap: number }) | undefined;
		for (let size = 0; size < MAX_SIZES && !giveUp(); size++) {
			loops++;
			try {
				last = await routeLoop(start, direction, turn, radiusM, target, hills, routeLeg);
			} catch (err) {
				if (err instanceof AppUpdatedError) throw err;
				failure = err;
				break;
			}
			const { overlap, ...trip } = last;
			const distanceOff = Math.abs(trip.distanceM / target.distanceM - 1);
			const climbOffM = target.climbM === undefined ? 0 : Math.abs(trip.climbM - target.climbM);
			const score = distanceOff / DISTANCE_TOLERANCE + overlap / MAX_OVERLAP + climbOffM / climbToleranceM;
			if (score < bestScore) {
				best = trip;
				bestScore = score;
			}
			const fits = distanceOff <= DISTANCE_TOLERANCE;
			if (fits && overlap <= MAX_OVERLAP && climbOffM <= climbToleranceM) return trip;
			// Resizing won't help with the rest; try another direction.
			if (fits) break;
			radiusM *= Math.min(1.6, Math.max(0.6, target.distanceM / trip.distanceM));
		}
		if (last && target.climbM !== undefined) {
			if (last.climbM < target.climbM - climbToleranceM) hills = 'seek';
			else if (last.climbM > target.climbM + climbToleranceM) hills = 'avoid';
		}
		direction += NEXT_DIRECTION;
	}
	if (!best) throw failure instanceof Error ? failure : new Error('No round trip found here.');
	return best;
}
