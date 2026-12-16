// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useMemo, useState } from 'react';
import type { CourseData, RoadSurface } from './gpx_parser';
import { getSurfaces } from './routing';
import {
	type SurfaceLengths,
	type SurfaceLookup,
	stretchesWithoutSurface,
	stretchKey,
	surfaceLengths,
} from './surfaces';

/**
 * How much of a course is on each kind of surface.  Planned routes carry
 * their surfaces; for anything else, such as imported GPX files, they're
 * looked up in the map.  `lengths` is null until that's done, or `failed`.
 */
export default function useSurfaceLengths(course: CourseData | null): {
	lengths: SurfaceLengths | null;
	failed: boolean;
} {
	const [lookup, setLookup] = useState<SurfaceLookup>(new Map());
	const [failedCourse, setFailedCourse] = useState<CourseData | null>(null);
	const missing = useMemo(() => (course ? stretchesWithoutSurface(course, lookup) : []), [course, lookup]);

	useEffect(() => {
		if (missing.length === 0) return;
		const abort = new AbortController();
		(async () => {
			const found = new Map<string, RoadSurface>();
			for (const stretch of missing) {
				const surfaces = await getSurfaces(stretch, abort.signal);
				for (let i = 1; i < stretch.length; i++) found.set(stretchKey(stretch[i - 1], stretch[i]), surfaces[i]);
			}
			if (!abort.signal.aborted) setLookup((known) => new Map([...known, ...found]));
		})().catch((err) => {
			if (abort.signal.aborted) return;
			console.warn('Looking up road surfaces failed:', err);
			setFailedCourse(course);
		});
		return () => abort.abort();
	}, [missing, course]);

	return useMemo(
		() => ({
			lengths: course && missing.length === 0 ? surfaceLengths(course, lookup) : null,
			failed: course !== null && course === failedCourse,
		}),
		[course, missing, lookup, failedCourse]
	);
}
