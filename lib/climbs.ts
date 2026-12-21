// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

/** Finds the climbs on a route and gives them a category from 4 (easiest) to HC. */

import type { Coord } from './gpx_parser';
import haversine from './haversine';

export type ClimbCategory = 'HC' | '1' | '2' | '3' | '4';

export type Climb = {
	/** Distance from the start of the route to the foot and the top of the climb, metres. */
	startM: number;
	endM: number;
	/** Height difference between the foot and the top, metres. */
	gainM: number;
	/** Average grade, percent. */
	gradePct: number;
	/** Undefined for climbs too small for a category. */
	category?: ClimbCategory;
};

/**
 * Strava's climb categories: each needs a score above this, where the score
 * is length in metres × average grade in percent, i.e. 100 × the height gained.
 * https://support.strava.com/en-us/articles/15402015-climb-categorization
 */
const CATEGORY_MIN_SCORE: readonly [ClimbCategory, number][] = [
	['HC', 80_000],
	['1', 64_000],
	['2', 32_000],
	['3', 16_000],
	['4', 8_000],
];
/** A climb averages at least this grade, as a fraction. */
const MIN_GRADE = 0.03;
/** Smaller climbs than this are left out, unless they're steep enough for a category. */
const MIN_LENGTH_M = 500;
const MIN_GAIN_M = 30;

/**
 * How much height a climb may lose, compared with climbing on at MIN_GRADE,
 * before it counts as over: this many metres (0.7 km of flat road, or a
 * shorter dip), or this share of what it has gained so far if that's more.
 */
const MAX_LOSS_M = 20;
const MAX_LOSS_SHARE = 0.25;

/** The profile is evened out to steps of this length, averaged over ±SMOOTHING_M. */
const STEP_M = 25;
const SMOOTHING_M = 50;

export function findClimbs(points: readonly (Coord & { ele?: number })[]): Climb[] {
	const { heights, stepM } = evenProfile(points);

	// Height relative to a road climbing at MIN_GRADE: rises on any stretch
	// that is steep enough.  A climb runs from a low to the next high of it.
	const rel = heights.map((h, i) => h - i * stepM * MIN_GRADE);
	const climbs: Climb[] = [];
	let foot = 0;
	let top = 0;
	for (let i = 1; i <= rel.length; i++) {
		const gained = rel[top] - rel[foot];
		const over =
			i === rel.length || rel[i] < rel[foot] || rel[top] - rel[i] > Math.max(MAX_LOSS_M, MAX_LOSS_SHARE * gained);
		if (over) {
			const lengthM = (top - foot) * stepM;
			const gainM = heights[top] - heights[foot];
			const category = CATEGORY_MIN_SCORE.find(([, min]) => gainM * 100 > min)?.[0];
			if (category || (lengthM >= MIN_LENGTH_M && gainM >= MIN_GAIN_M)) {
				climbs.push({
					startM: foot * stepM,
					endM: top * stepM,
					gainM,
					gradePct: (gainM / lengthM) * 100,
					category,
				});
			}
			foot = i;
			top = i;
		} else if (rel[i] > rel[top]) {
			top = i;
		}
	}
	return climbs;
}

/** Evenly spaced, lightly smoothed heights along a track; points without a height are bridged. */
export function evenProfile(points: readonly (Coord & { ele?: number })[]): { heights: number[]; stepM: number } {
	const dist: number[] = [];
	const ele: number[] = [];
	let d = 0;
	points.forEach((p, i) => {
		if (i > 0) d += haversine([points[i - 1].lat, points[i - 1].lon], [p.lat, p.lon]);
		if (p.ele != null && Number.isFinite(p.ele)) {
			dist.push(d);
			ele.push(p.ele);
		}
	});
	if (ele.length < 2 || d <= 0) return { heights: [], stepM: STEP_M };

	const n = Math.max(1, Math.round(d / STEP_M));
	const stepM = d / n;
	const raw: number[] = [];
	for (let i = 0, j = 1; i <= n; i++) {
		const at = i * stepM;
		while (j < dist.length - 1 && dist[j] < at) j++;
		const t = Math.min(1, Math.max(0, (at - dist[j - 1]) / (dist[j] - dist[j - 1] || 1)));
		raw.push(ele[j - 1] + t * (ele[j] - ele[j - 1]));
	}
	// The window shrinks towards the ends, so the first and last heights stay put.
	const half = Math.round(SMOOTHING_M / stepM);
	const heights = raw.map((_, i) => {
		const w = Math.min(half, i, n - i);
		let sum = 0;
		for (let k = i - w; k <= i + w; k++) sum += raw[k];
		return sum / (2 * w + 1);
	});
	return { heights, stepM };
}
