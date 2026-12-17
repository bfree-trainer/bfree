// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useMemo, useState } from 'react';
import { type CoursePath, coursePoints, createCoursePath } from './course_path';
import type { CourseData } from './gpx_parser';
import { getElevations } from './routing';

/**
 * The course as a path to ride.  If it has no heights, they're looked up in
 * the elevation tiles; until then, or if that fails, it's flat.  Gaps in its
 * own heights are bridged instead: the two sources can be metres apart, which
 * would make a false step in the road.
 */
export default function useCoursePath(course: CourseData | null): CoursePath | null {
	const points = useMemo(() => (course ? coursePoints(course) : []), [course]);
	const [found, setFound] = useState<{ points: typeof points; heights: (number | null)[] } | null>(null);

	useEffect(() => {
		if (points.length < 2 || points.some((p) => p.ele != null)) return;
		let cancelled = false;
		getElevations(points)
			.then((heights) => {
				if (!cancelled) setFound({ points, heights });
			})
			.catch((err) => console.warn('Looking up the heights of the course failed:', err));
		return () => {
			cancelled = true;
		};
	}, [points]);

	return useMemo(() => {
		const heights = found?.points === points ? found.heights : null;
		return createCoursePath(heights ? points.map((p, i) => ({ ...p, ele: heights[i] ?? undefined })) : points);
	}, [points, found]);
}
