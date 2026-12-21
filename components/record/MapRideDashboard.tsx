// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import type { OpenStreetMapArg } from 'components/map/OpenStreetMap';
import type { RideProgressArg } from 'components/map/RideProgress';
import CourseProfile from 'components/record/CourseProfile';
import GradientCard from 'components/record/GradientCard';
import MeasurementCard from 'components/record/MeasurementCard';
import { RecordDashboard } from 'components/record/RecordCard';
import Ride from 'components/record/Ride';
import { type CoursePath, gradeAt, heightAt, positionAt, stretchAt } from 'lib/course_path';
import { setGlobalState, useGlobalState } from 'lib/global';
import type { CourseData } from 'lib/gpx_parser';
import { courseRepository, type PersistedCourse } from 'lib/orm';
import { stretchKey } from 'lib/surfaces';
import { recordCardBorder, recordCardRadius } from 'lib/tokens';
import useCoursePath from 'lib/use_course_path';
import { useSurfaceLookup } from 'lib/use_surface_lengths';
import useInterval from 'lib/use-interval';
import {
	calcWindResistanceCoeff,
	rollingResistanceCoeff,
	stdBikeDragCoefficient,
	stdBikeFrontalArea,
} from 'lib/virtual_params';
import dynamic from 'next/dynamic';
import DefaultErrorPage from 'next/error';
import { useRouter } from 'next/router';
import { useEffect, useMemo, useRef, useState } from 'react';

const DynamicMap = dynamic<OpenStreetMapArg>(() => import('components/map/OpenStreetMap'), { ssr: false });
const DynamicRideProgress = dynamic<RideProgressArg>(() => import('components/map/RideProgress'), { ssr: false });

function findCourse(id: string | string[] | undefined): PersistedCourse | null {
	try {
		return typeof id === 'string' ? courseRepository.findById(id) : null;
	} catch (err) {
		console.error('Failed to open the course:', err);
		return null;
	}
}

export default function MapRideDashboard() {
	const { mapId } = useRouter().query;
	const saved = useMemo(() => findCourse(mapId), [mapId]);
	const path = useCoursePath(saved?.course ?? null);

	if (!saved || !path) {
		return <DefaultErrorPage statusCode={404} title="This course could not be found" />;
	}
	return <CourseRide name={saved.name} course={saved.course} path={path} />;
}

/** Makes the trainer feel like the road: its grade, its surface and the air. */
function useRoadFeel(path: CoursePath, course: CourseData, atM: number) {
	const [control] = useGlobalState('smart_trainer_control');
	const [ridePaused] = useGlobalState('ridePaused');
	const [bike] = useGlobalState('bike');
	const { lookup } = useSurfaceLookup(course);

	const windResistanceCoeff = useMemo(
		() => calcWindResistanceCoeff(stdBikeFrontalArea[bike.type], stdBikeDragCoefficient[bike.type], 0),
		[bike]
	);
	// The trainer needs the wind resistance before the first slope.
	useEffect(() => {
		control?.sendWindResistance(windResistanceCoeff, 0, 1.0).catch(console.error);
	}, [control, windResistanceCoeff]);

	useInterval(async () => {
		if (!control || ridePaused !== 0) return;
		const i = stretchAt(path, atM);
		const surface = path.points[i].surface ?? lookup.get(stretchKey(path.points[i - 1], path.points[i]));
		const rolling = surface === 'unpaved' ? rollingResistanceCoeff.rough : rollingResistanceCoeff.asphalt;
		await control.sendSlope(gradeAt(path, atM), rolling);
	}, 1000);

	// Leave the trainer on a flat road after the ride.
	useEffect(() => {
		return () => {
			control?.sendSlope(0, rollingResistanceCoeff.asphalt).catch(console.error);
		};
	}, [control]);
}

function CourseRide({ name, course, path }: { name: string; course: CourseData; path: CoursePath }) {
	const [logger] = useGlobalState('currentActivityLog');
	const [rideDistance] = useGlobalState('rideDistance');
	const [, setMap] = useState(null);
	// Until the recorder is ready, the distance is that of the previous ride.
	const atM = logger ? rideDistance : 0;

	useRoadFeel(path, course, atM);

	// For the recorder, so the ride is logged with its track and heights.
	useEffect(() => {
		setGlobalState('virtualPosition', { ...positionAt(path, atM), ele: heightAt(path, atM) });
	}, [path, atM]);
	useEffect(() => () => setGlobalState('virtualPosition', null), []);

	const namedRef = useRef(false);
	useEffect(() => {
		if (logger && !namedRef.current) {
			namedRef.current = true;
			logger.setName(name);
		}
	}, [logger, name]);

	const { lat, lon } = positionAt(path, atM);
	const route = useMemo(() => path.points.map((p): [number, number] => [p.lat, p.lon]), [path]);
	const panelSx = {
		minWidth: 0,
		minHeight: 0,
		overflow: 'hidden',
		border: recordCardBorder,
		borderRadius: recordCardRadius,
		bgcolor: 'background.paper',
	} as const;

	return (
		<RecordDashboard
			title={name}
			graph={
				<Box
					sx={{
						height: '100%',
						display: 'grid',
						gap: 1.5,
						gridTemplateRows: 'minmax(0, 1fr) clamp(5.5rem, 22cqb, 9rem)',
						// Side by side where there's width, so the map isn't a thin strip.
						'@container (min-width: 48rem)': {
							gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)',
							gridTemplateRows: 'minmax(0, 1fr)',
						},
					}}
				>
					<Box sx={panelSx}>
						<DynamicMap
							center={route[0]}
							width="100%"
							height="100%"
							setMap={setMap}
							ariaLabel="Your position on the course"
							scrollWheelZoom
						>
							<DynamicRideProgress route={route} passed={stretchAt(path, atM)} position={[lat, lon]} />
						</DynamicMap>
					</Box>
					<Box sx={{ ...panelSx, px: 2, py: 1 }}>
						<CourseProfile path={path} atM={atM} />
					</Box>
				</Box>
			}
		>
			<Ride />
			<GradientCard path={path} atM={atM} />
			<MeasurementCard type="cycling_cadence" />
			<MeasurementCard type="cycling_speed" />
			<MeasurementCard type="cycling_power" />
			<MeasurementCard type="heart_rate" />
		</RecordDashboard>
	);
}
