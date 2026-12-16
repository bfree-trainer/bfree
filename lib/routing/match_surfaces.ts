// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Coord, RoadSurface } from '../gpx_parser';
import { distM } from './graph';

/**
 * Works out which surface a recorded or imported track runs on, by matching
 * it to the roads around it.
 *
 * GPS tracks wander several metres and often run between a road and the path
 * beside it, so taking the nearest road at every point would flip back and
 * forth.  Instead this finds the most plausible sequence of surfaces for the
 * whole track (Viterbi): a change of surface has to be worth it.
 */

/** How badly a track fits the best road of each surface; Infinity if there's none around. */
export type SurfaceFit = Record<RoadSurface, number>;

const SURFACES: RoadSurface[] = ['paved', 'unpaved', 'unknown'];

/** The track is compared with the roads at points this far apart. */
export const MATCH_STEP_M = 10;
/** How much worse a fit has to get before the surface is taken to change. */
const CHANGE_COST = 4;

/**
 * Surface of the stretch leading up to each point of a track.
 *
 * `fit` tells how well a position, with the direction of travel there (east
 * and north, any length), matches the roads around it.
 */
export function matchSurfaces(
	track: Coord[],
	fit: (p: Coord, east: number, north: number) => SurfaceFit
): RoadSurface[] {
	const dist = [0];
	for (let i = 1; i < track.length; i++) {
		dist.push(dist[i - 1] + distM(track[i - 1].lat, track[i - 1].lon, track[i].lat, track[i].lon));
	}
	const total = dist[dist.length - 1];
	if (track.length < 2 || total <= 0) return track.map(() => 'unknown');

	// Evenly spaced samples, so that neither dense nor sparse tracks matter.
	const n = Math.max(1, Math.ceil(total / MATCH_STEP_M));
	const step = total / n;
	const samples: Coord[] = [];
	for (let i = 0, j = 1; i <= n; i++) {
		const d = i * step;
		while (j < track.length - 1 && dist[j] < d) j++;
		const t = Math.min(1, (d - dist[j - 1]) / (dist[j] - dist[j - 1] || 1));
		samples.push({
			lat: track[j - 1].lat + t * (track[j].lat - track[j - 1].lat),
			lon: track[j - 1].lon + t * (track[j].lon - track[j - 1].lon),
		});
	}

	let cost = [0, 0, 0];
	const cameFrom: number[][] = [];
	samples.forEach((p, i) => {
		const a = samples[Math.max(0, i - 1)];
		const b = samples[Math.min(n, i + 1)];
		const fits = fit(p, (b.lon - a.lon) * Math.cos((p.lat * Math.PI) / 180), b.lat - a.lat);
		const cheapest = cost.indexOf(Math.min(...cost));
		const from = SURFACES.map((_, s) => (cost[cheapest] + CHANGE_COST < cost[s] ? cheapest : s));
		cost = SURFACES.map((surface, s) => cost[from[s]] + (from[s] === s ? 0 : CHANGE_COST) + fits[surface]);
		cameFrom.push(from);
	});
	const matched: number[] = new Array(n + 1);
	matched[n] = cost.indexOf(Math.min(...cost));
	for (let i = n; i > 0; i--) matched[i - 1] = cameFrom[i][matched[i]];

	return track.map((_, i) => {
		if (i === 0) return SURFACES[matched[0]];
		// The surface most of the stretch is on.
		const first = Math.round(dist[i - 1] / step);
		const last = Math.max(first, Math.round(dist[i] / step) - 1);
		const counts = [0, 0, 0];
		for (let k = first; k <= last; k++) counts[matched[Math.min(n, k)]]++;
		return SURFACES[counts.indexOf(Math.max(...counts))];
	});
}
