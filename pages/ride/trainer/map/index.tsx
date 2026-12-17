// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import MyHead from 'components/MyHead';
import RoutePlannerPanel from 'components/RoutePlannerPanel';
import Title from 'components/Title';
import StartButton from 'components/trainer/StartButton';
import { coursePoints } from 'lib/course_path';
import { addNotification } from 'lib/global';
import type { CourseData } from 'lib/gpx_parser';
import { courseRepository } from 'lib/orm';
import { useCallback, useState } from 'react';

type Selection = { course: CourseData | null; name: string; savedId: string | null };

export default function RideMap() {
	const [editMode, setEditMode] = useState(false);
	const [{ course, name, savedId }, setSelection] = useState<Selection>({ course: null, name: '', savedId: null });
	const canRide = course !== null && coursePoints(course).length > 1;

	const handleCourseChange = useCallback(
		(course: CourseData | null, name: string, savedId: string | null) => setSelection({ course, name, savedId }),
		[]
	);

	/** The ride opens the course from storage, so an unsaved one is saved first. */
	const getRideHref = async () => {
		try {
			const id = savedId ?? (await courseRepository.save(name.trim() || 'Untitled', '', course));
			return `/ride/trainer/record?type=map&mapId=${encodeURIComponent(id)}`;
		} catch (err) {
			console.error('Failed to save the course:', err);
			addNotification({ severity: 'error', text: 'Couldn’t save the course, so the ride can’t start.' });
			return null;
		}
	};

	return (
		<>
			<MyHead title="Map Ride" />
			<Box sx={{ pb: '56px' }}>
				<Title href="/ride/trainer">Map Ride</Title>
				<RoutePlannerPanel onCourseChange={handleCourseChange} onEditModeChange={setEditMode} />
			</Box>
			<StartButton
				disabled={editMode || !canRide}
				href={getRideHref}
				label={!canRide ? 'Choose a course to start' : editMode ? 'Switch to View to start' : 'Start'}
			/>
		</>
	);
}
