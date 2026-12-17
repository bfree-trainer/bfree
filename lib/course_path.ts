// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

/** A course as one line to ride along, looked up by the distance ridden. */

import { type Climb, evenProfile, findClimbs } from './climbs';
import type { Coord, CourseData, Trackpoint } from './gpx_parser';
import haversine from './haversine';

export type CoursePath = {
	points: Trackpoint[];
	/** Distance from the start to each point, metres. */
	distM: number[];
	totalM: number;
	/** Smoothed heights every `stepM` metres; empty if the course has none. */
	heights: number[];
	stepM: number;
	climbs: Climb[];
};

/** The steepest grade sent to the trainer either way, percent. */
const MAX_GRADE_PCT = 20;
/** The grade is taken over this distance either side of the rider, so it changes gradually. */
const GRADE_REACH_M = 25;

/** All trackpoints of a course in riding order. */
export function coursePoints(course: CourseData): Trackpoint[] {
	return course.tracks.flatMap((t) => t.segments.flatMap((s) => s.trackpoints));
}

/** Returns null if the course is too short to ride. */
export function createCoursePath(points: Trackpoint[]): CoursePath | null {
	const distM: number[] = [];
	points.forEach((p, i) => {
		const prev = points[i - 1];
		distM.push(i === 0 ? 0 : distM[i - 1] + haversine([prev.lat, prev.lon], [p.lat, p.lon]));
	});
	const totalM = distM[distM.length - 1] ?? 0;
	if (!(totalM > 0)) return null;
	return { points, distM, totalM, ...evenProfile(points), climbs: findClimbs(points) };
}

/**
 * Index of the point that ends the stretch the rider is on.  `points[i - 1]`
 * and `points[i]` are either side of them, except past the ends.
 */
export function stretchAt({ distM }: CoursePath, atM: number): number {
	let lo = 1;
	let hi = distM.length - 1;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (distM[mid] > atM) hi = mid;
		else lo = mid + 1;
	}
	return lo;
}

/** Position on the course; the start or finish if `atM` is past either. */
export function positionAt(path: CoursePath, atM: number): Coord {
	const i = stretchAt(path, atM);
	const [a, b] = [path.points[i - 1], path.points[i]];
	const lengthM = path.distM[i] - path.distM[i - 1];
	const t = lengthM > 0 ? Math.min(1, Math.max(0, (atM - path.distM[i - 1]) / lengthM)) : 1;
	return { lat: a.lat + t * (b.lat - a.lat), lon: a.lon + t * (b.lon - a.lon) };
}

/** Height in metres, or undefined if the course has no heights. */
export function heightAt({ heights, stepM }: CoursePath, atM: number): number | undefined {
	if (heights.length < 2) return undefined;
	const x = Math.min(heights.length - 1, Math.max(0, atM / stepM));
	const i = Math.min(heights.length - 2, Math.floor(x));
	return heights[i] + (x - i) * (heights[i + 1] - heights[i]);
}

/** Grade of the road in percent.  It's flat past the finish, and if the course has no heights. */
export function gradeAt(path: CoursePath, atM: number): number {
	if (atM >= path.totalM || path.heights.length < 2) return 0;
	const from = Math.max(0, atM - GRADE_REACH_M);
	const to = Math.min(path.totalM, atM + GRADE_REACH_M);
	const grade = ((heightAt(path, to) - heightAt(path, from)) / (to - from)) * 100;
	return Math.min(MAX_GRADE_PCT, Math.max(-MAX_GRADE_PCT, grade));
}

/** The climb the rider is on, or else the next one. */
export function climbAhead({ climbs }: CoursePath, atM: number): { climb: Climb; onIt: boolean } | null {
	const climb = climbs.find((c) => c.endM > atM);
	return climb ? { climb, onIt: climb.startM <= atM } : null;
}
