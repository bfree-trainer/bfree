// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CourseData } from './gpx_parser';
import haversine from './haversine';

/** Metres of a course on each kind of surface. */
export type SurfaceLengths = { paved: number; unpaved: number; unknown: number };

/**
 * How much of a course is on each kind of surface, or null when nothing is
 * known about it, as with imported GPX files.
 */
export function surfaceLengths(course: CourseData): SurfaceLengths | null {
	const lengths: SurfaceLengths = { paved: 0, unpaved: 0, unknown: 0 };
	for (const { trackpoints } of course.tracks.flatMap((t) => t.segments)) {
		for (let i = 1; i < trackpoints.length; i++) {
			const a = trackpoints[i - 1];
			const b = trackpoints[i];
			lengths[b.surface ?? 'unknown'] += haversine([a.lat, a.lon], [b.lat, b.lon]);
		}
	}
	return lengths.paved + lengths.unpaved > 0 ? lengths : null;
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
