// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Coord } from './gpx_parser';
import haversine from './haversine';

/**
 * The elevation model includes buildings and bridges, which show up as short
 * spikes along city routes.  Elevation is averaged over this distance either
 * side of each point before summing the climb, and rises smaller than
 * `CLIMB_THRESHOLD_M` are ignored.
 */
const CLIMB_SMOOTHING_M = 150;
const CLIMB_THRESHOLD_M = 3;

/** Approximate total climb along a track in metres.  Points without a height are skipped. */
export function elevationGainM(points: readonly (Coord & { ele?: number })[]): number {
	const pts = points.filter((tp) => tp.ele != null);
	if (pts.length < 2) return 0;
	// Cumulative distance along the track.
	const dist = [0];
	for (let i = 1; i < pts.length; i++) {
		dist.push(dist[i - 1] + haversine([pts[i - 1].lat, pts[i - 1].lon], [pts[i].lat, pts[i].lon]));
	}
	// Sliding-window mean of elevation within ±CLIMB_SMOOTHING_M.
	let gain = 0;
	let lo = 0;
	let hi = 0;
	let sum = 0;
	let base: number | undefined;
	for (let i = 0; i < pts.length; i++) {
		while (hi < pts.length && dist[hi] <= dist[i] + CLIMB_SMOOTHING_M) sum += pts[hi++].ele;
		while (dist[lo] < dist[i] - CLIMB_SMOOTHING_M) sum -= pts[lo++].ele;
		const ele = sum / (hi - lo);
		if (base === undefined || ele < base) {
			base = ele;
		} else if (ele - base >= CLIMB_THRESHOLD_M) {
			gain += ele - base;
			base = ele;
		}
	}
	return gain;
}
