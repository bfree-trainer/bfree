// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Estimates the height of the road surface along a route from terrain heights.
 *
 * Terrain data at ~30 m per pixel doesn't resolve a road cut into a hillside:
 * being a few metres off sideways reads the slope above or below it, which
 * turns a steady 8 % climb into a series of 25 % ramps and dips.  How wrong a
 * height can be depends on how steep the ground is *across* the road, so a
 * road traversing a mountainside is smoothed a lot, while a street that goes
 * straight up a hill, where sideways errors don't matter, keeps its gradient.
 *
 * The heights returned are the most likely ones given those uncertainties and
 * that a road's gradient changes gradually (a Whittaker smoother).
 */

export type RoadHeightOptions = {
	/** Height error on ground that is level across the road, metres. */
	baseErrorM: number;
	/** How far off sideways a height may have been taken, metres. */
	sidewaysErrorM: number;
	/** Typical change of gradient over 100 m of road, as a fraction. */
	gradeChangePer100M: number;
};

/**
 * Chosen against 1 m survey data (IGN, USGS) on mountain passes, coast roads
 * and city streets, where it more than halves the gradient error.  The
 * sideways error is larger than any map is off, as it also covers the
 * averaging over ~90 m in the terrain data itself.  Still heavier smoothing
 * scores marginally better overall but flattens streets that are truly steep.
 */
export const ROAD_HEIGHT_OPTIONS: RoadHeightOptions = {
	baseErrorM: 2,
	sidewaysErrorM: 40,
	gradeChangePer100M: 0.04,
};

/** Neighbouring heights come from the same blurred pixels within about this distance. */
const CORRELATION_M = 90;
/** Error given to terrain under a bridge or over a tunnel: it says nothing about the road. */
const BRUNNEL_ERROR_M = 1000;
/** Error given to the ends, which have to meet the neighbouring legs' ends. */
const END_ERROR_M = 0.01;

/**
 * @param heights Terrain height at evenly spaced points along the road.
 * @param crossSlopes Steepness of the ground across the road at each, rise/run.
 * @param brunnel Whether each is on a bridge or in a tunnel.
 * @param stepM Distance between the points.
 * @returns Estimated road height at each point.
 */
export function roadHeights(
	heights: readonly number[],
	crossSlopes: readonly number[],
	brunnel: readonly boolean[],
	stepM: number,
	options: RoadHeightOptions = ROAD_HEIGHT_OPTIONS
): number[] {
	const n = heights.length;
	if (n < 3) return [...heights];

	// Minimise Σ wᵢ(hᵢ - zᵢ)² + λ Σ (hᵢ₋₁ - 2hᵢ + hᵢ₊₁)²: a symmetric system
	// with five diagonals, of which d0 is the main one.
	const gradeVariance = (options.gradeChangePer100M ** 2 * stepM) / 100;
	const lambda = 1 / (gradeVariance * stepM ** 2);
	const correlated = Math.max(1, CORRELATION_M / stepM);
	const d0 = new Float64Array(n);
	const d1 = new Float64Array(n);
	const d2 = new Float64Array(n);
	const x = new Float64Array(n);
	for (let i = 0; i < n; i++) {
		const end = i === 0 || i === n - 1;
		const error = end
			? END_ERROR_M
			: brunnel[i]
				? BRUNNEL_ERROR_M
				: Math.hypot(options.baseErrorM, options.sidewaysErrorM * crossSlopes[i]);
		const w = 1 / (error ** 2 * (end ? 1 : correlated));
		d0[i] += w;
		x[i] = w * heights[i];
	}
	for (let i = 1; i + 1 < n; i++) {
		d0[i - 1] += lambda;
		d0[i] += 4 * lambda;
		d0[i + 1] += lambda;
		d1[i - 1] -= 2 * lambda;
		d1[i] -= 2 * lambda;
		d2[i - 1] += lambda;
	}

	// Solve by LDLᵀ decomposition, in place.
	for (let i = 0; i < n; i++) {
		const a = i + 1 < n ? d1[i] / d0[i] : 0;
		const b = i + 2 < n ? d2[i] / d0[i] : 0;
		if (i + 1 < n) {
			d0[i + 1] -= a * d1[i];
			if (i + 2 < n) {
				d1[i + 1] -= a * d2[i];
				d0[i + 2] -= b * d2[i];
			}
			x[i + 1] -= a * x[i];
			if (i + 2 < n) x[i + 2] -= b * x[i];
		}
		x[i] /= d0[i];
		d1[i] = a;
		d2[i] = b;
	}
	for (let i = n - 2; i >= 0; i--) {
		x[i] -= d1[i] * x[i + 1];
		if (i + 2 < n) x[i] -= d2[i] * x[i + 2];
	}
	return Array.from(x);
}
