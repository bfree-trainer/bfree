// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconDownload from '@mui/icons-material/GetApp';
import BottomNavigationAction from '@mui/material/BottomNavigationAction';
import Box from '@mui/material/Box';
import BottomNavi from 'components/BottomNavi';
import MyHead from 'components/MyHead';
import RoutePlannerPanel from 'components/RoutePlannerPanel';
import Title from 'components/Title';
import downloadBlob from 'lib/download_blob';
import { courseData2fit } from 'lib/fit_course';
import { formatDuration } from 'lib/format';
import { useGlobalState } from 'lib/global';
import { type CourseData, courseData2gpx, courseDistanceM } from 'lib/gpx_parser';
import { rideRepository } from 'lib/orm';
import { speedUnitConv } from 'lib/units';
import { useCallback, useEffect, useState } from 'react';

/**
 * Compute average speed in m/s from `road` activities in the past 4 weeks.
 * Returns null if no qualifying activities are found.
 */
function computeAvgRoadSpeedMps(): number | null {
	const now = new Date();
	const fourWeeksAgo = new Date(now.getTime() - 28 * 24 * 60 * 60 * 1000);
	const logs = rideRepository.findBetween(fourWeeksAgo, now).filter((e) => e.logger.getActivityType() === 'road');

	const totalDistanceM = logs.reduce((s, e) => s + e.logger.getTotalDistance(), 0);
	const totalTimeMs = logs.reduce((s, e) => s + e.logger.getTotalTime(), 0);

	if (totalDistanceM <= 0 || totalTimeMs <= 0) return null;

	return totalDistanceM / (totalTimeMs / 1000); // m/s
}

export default function RoadCourse() {
	const [course, setCourse] = useState<CourseData | null>(null);
	const [courseName, setCourseName] = useState('Untitled');
	const [avgSpeedMps, setAvgSpeedMps] = useState<number | null>(null);
	const [unitSpeed] = useGlobalState('unitSpeed');

	useEffect(() => {
		rideRepository.ready.then(() => setAvgSpeedMps(computeAvgRoadSpeedMps()));
	}, []);

	const handleCourseChange = useCallback((c: CourseData | null, name: string) => {
		setCourse(c);
		setCourseName(name);
	}, []);

	const handleDownloadGpx = () => {
		if (!course) return;
		const gpx = courseData2gpx(course, courseName);
		const blob = new Blob([gpx], { type: 'application/gpx+xml' });
		const filename = `${courseName || 'course'}.gpx`;
		downloadBlob(blob, filename);
	};

	const handleDownloadFit = () => {
		if (!course) return;
		const fit = courseData2fit(course, courseName || 'course', avgSpeedMps ?? undefined);
		const blob = new Blob([fit], { type: 'application/vnd.ant.fit' });
		const filename = `${courseName || 'course'}.fit`;
		downloadBlob(blob, filename);
	};

	const courseDistM = course ? courseDistanceM(course) : null;
	const estimatedTimeMs =
		courseDistM !== null && avgSpeedMps !== null && avgSpeedMps > 0 ? (courseDistM / avgSpeedMps) * 1000 : null;
	const displaySpeed = avgSpeedMps !== null ? speedUnitConv[unitSpeed].convTo(avgSpeedMps).toFixed(1) : null;
	const speedUnitName = speedUnitConv[unitSpeed].name;

	const extraStats =
		estimatedTimeMs !== null
			? [
					{ label: 'Est. time', value: formatDuration(estimatedTimeMs) },
					{ label: 'Your avg speed', value: `${displaySpeed} ${speedUnitName}` },
				]
			: undefined;
	const statsNote =
		estimatedTimeMs !== null
			? 'Estimate based on your road rides from the past 4 weeks.'
			: 'Complete a road ride to see time estimates.';

	return (
		<>
			<MyHead title="Course" />
			<Box sx={{ pb: '56px' }}>
				<Title href="/plan">Course</Title>
				<RoutePlannerPanel onCourseChange={handleCourseChange} extraStats={extraStats} statsNote={statsNote} />
			</Box>
			<BottomNavi>
				<BottomNavigationAction
					label="Download GPX"
					icon={<IconDownload />}
					disabled={!course || !courseDistM}
					onClick={handleDownloadGpx}
				/>
				<BottomNavigationAction
					label="Download FIT"
					icon={<IconDownload />}
					disabled={!course || !courseDistM}
					onClick={handleDownloadFit}
				/>
			</BottomNavi>
		</>
	);
}
