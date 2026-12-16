// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Coord, CourseData, RoadSurface, Trackpoint } from './gpx_parser';
import haversine from './haversine';

/** Metres of a course on each kind of surface. */
export type SurfaceLengths = { paved: number; unpaved: number; unknown: number };

/** Looked up surfaces of stretches between two points, by `stretchKey`. */
export type SurfaceLookup = ReadonlyMap<string, RoadSurface>;

export function stretchKey(a: Coord, b: Coord): string {
	return [a.lat, a.lon, b.lat, b.lon].map((v) => v.toFixed(6)).join();
}

/**
 * The parts of a course whose surface is neither stored with it nor looked
 * up yet, as with imported GPX files.  Each starts at the point before.
 */
export function stretchesWithoutSurface(course: CourseData, lookup: SurfaceLookup): Trackpoint[][] {
	const out: Trackpoint[][] = [];
	for (const { trackpoints } of course.tracks.flatMap((t) => t.segments)) {
		let run: Trackpoint[] | null = null;
		for (let i = 1; i < trackpoints.length; i++) {
			const [a, b] = [trackpoints[i - 1], trackpoints[i]];
			if (b.surface || lookup.has(stretchKey(a, b))) {
				run = null;
			} else if (run) {
				run.push(b);
			} else {
				run = [a, b];
				out.push(run);
			}
		}
	}
	return out;
}

/** How much of a course is on each kind of surface, with `lookup` for what isn't stored with it. */
export function surfaceLengths(course: CourseData, lookup: SurfaceLookup): SurfaceLengths {
	const lengths: SurfaceLengths = { paved: 0, unpaved: 0, unknown: 0 };
	for (const { trackpoints } of course.tracks.flatMap((t) => t.segments)) {
		for (let i = 1; i < trackpoints.length; i++) {
			const a = trackpoints[i - 1];
			const b = trackpoints[i];
			lengths[b.surface ?? lookup.get(stretchKey(a, b)) ?? 'unknown'] += haversine(
				[a.lat, a.lon],
				[b.lat, b.lon]
			);
		}
	}
	return lengths;
}

/** Whole percentages that add up to exactly 100 (largest remainder method). */
export function wholePercentages(values: number[]): number[] {
	const total = values.reduce((sum, v) => sum + v, 0);
	if (total <= 0) return values.map(() => 0);
	const exact = values.map((v) => (v / total) * 100);
	const out = exact.map(Math.floor);
	const byRemainder = exact.map((v, i) => ({ i, rest: v - out[i] })).sort((a, b) => b.rest - a.rest);
	const missing = 100 - out.reduce((sum, v) => sum + v, 0);
	for (const { i } of byRemainder.slice(0, missing)) out[i]++;
	return out;
}
