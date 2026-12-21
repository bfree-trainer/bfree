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
 * Surfaces of the parts of a course that don't carry them.  Planned routes
 * do; for anything else, such as imported GPX files, they're looked up in the
 * map.  `lookup` covers the whole course once `complete`, unless it `failed`.
 */
export function useSurfaceLookup(course: CourseData | null): {
	lookup: SurfaceLookup;
	complete: boolean;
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

	return { lookup, complete: missing.length === 0, failed: course !== null && course === failedCourse };
}

/** How much of a course is on each kind of surface.  `lengths` is null until that's known, or if it `failed`. */
export default function useSurfaceLengths(course: CourseData | null): {
	lengths: SurfaceLengths | null;
	failed: boolean;
} {
	const { lookup, complete, failed } = useSurfaceLookup(course);
	const lengths = useMemo(
		() => (course && complete ? surfaceLengths(course, lookup) : null),
		[course, complete, lookup]
	);
	return { lengths, failed };
}
