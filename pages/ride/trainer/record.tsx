// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconBluetooth from '@mui/icons-material/Bluetooth';
import IconShowChart from '@mui/icons-material/ShowChart';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import { styled } from '@mui/material/styles';
import DataGraph from 'components/DataGraph';
import MyHead from 'components/MyHead';
import { RecordActionButtons } from 'components/record/ActionButtons';
import DummyCard from 'components/record/DummyCard';
import FlightRecorder from 'components/record/FlightRecorder';
import MeasurementCard from 'components/record/MeasurementCard';
import PauseModal from 'components/record/PauseModal';
import RecordCard, { RecordCardRow, RecordDashboard } from 'components/record/RecordCard';
import ResistanceControl, { type Resistance } from 'components/record/ResistanceControl';
import Ride from 'components/record/Ride';
import SensorsDialog from 'components/record/SensorsDialog';
import Stopwatch from 'components/record/Stopwatch';
import WorkoutController from 'components/record/WorkoutController';
import YouTubeSidePane from 'components/record/YouTubeSidePane';
import type { PowerLimits } from 'components/ride/PowerResistance';
import type { ActivityType, LapTriggerMethod } from 'lib/activity_log';
import { type ControlParams, setGlobalState, useGlobalState } from 'lib/global';
import { gpxDocument2obj } from 'lib/gpx_parser';
import { getCyclingSpeedMeasurement, useHeartRateMeasurement } from 'lib/measurements';
import { metricColors } from 'lib/tokens';
import useInterval from 'lib/use-interval';
import { calcWindResistanceCoeff, stdBikeDragCoefficient, stdBikeFrontalArea } from 'lib/virtual_params';
import {
	calcAveragePlaybackRate,
	calcGpsPlaybackRate,
	calcPositionAtVideoTime,
	calcSlopeAtVideoTime,
	getRollingResistanceCoeff,
	getTimedTrackpoints,
} from 'lib/virtual_video';
import { parseXmlText } from 'lib/xml_parser';
import DefaultErrorPage from 'next/error';
import { useRouter } from 'next/router';
import { useEffect, useMemo, useRef, useState } from 'react';

const EMULATOR_ENABLED = process.env.NEXT_PUBLIC_TRAINER_EMULATOR === '1';
// Conditionally import the overlay so it is excluded from non-emulator builds.
let TrainerEmulatorOverlay: () => JSX.Element | null = () => null;
if (EMULATOR_ENABLED) {
	// This dynamic require is intentional: when the env flag is false the
	// bundler tree-shakes this branch away.
	TrainerEmulatorOverlay = require('components/trainer/TrainerEmulator').TrainerEmulatorOverlay;
}

const PREFIX = 'record';

const classes = {
	pauseStopwatch: `${PREFIX}-pauseStopwatch`,
};

const StyledContainer = styled(Container)(({ theme }) => ({
	[`& .${classes.pauseStopwatch}`]: {
		textAlign: 'center',
	},
}));

type RideType = 'free' | 'workout' | 'map' | 'virtual';

const graphLegend = [
	{ label: 'HR', color: metricColors.heartRate },
	{ label: 'Power', color: metricColors.power },
	{ label: 'Speed', color: metricColors.speed },
];

function DataGraphCard() {
	const [logger] = useGlobalState('currentActivityLog');

	return (
		<RecordCard
			title="Current lap"
			icon={IconShowChart}
			iconColor="primary.main"
			titleAside={
				<Box
					component="ul"
					aria-label="Graph legend"
					sx={{
						display: 'flex',
						gap: 1.5,
						m: 0,
						p: 0,
						listStyle: 'none',
						fontSize: '0.75rem',
						fontWeight: 500,
						color: 'text.secondary',
					}}
				>
					{graphLegend.map(({ label, color }) => (
						<Box component="li" key={label} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
							<Box aria-hidden sx={{ width: 10, height: 3, borderRadius: 2, bgcolor: color }} />
							{label}
						</Box>
					))}
				</Box>
			}
			bodySx={{ justifyContent: 'stretch' }}
		>
			<DataGraph logger={logger} type="lap" fill />
		</RecordCard>
	);
}

function FreeRideDashboard() {
	const router = useRouter();
	const [logger] = useGlobalState('currentActivityLog');
	const { resistance } = router.query;
	const rollingResistance = Number(router.query.rollingResistance);
	const powerLimits: PowerLimits = {
		min: Number(router.query.minPower) || 0,
		max: Number(router.query.maxPower) || 0,
	};

	if (typeof resistance !== 'string' || !['basic', 'power', 'slope'].includes(resistance)) {
		return <DefaultErrorPage statusCode={400} />;
	}

	return (
		<RecordDashboard title="Free Ride" graph={<DataGraphCard />}>
			<Ride />
			{logger ? (
				<ResistanceControl
					resistance={resistance as Resistance}
					rollingResistance={rollingResistance}
					powerLimits={powerLimits}
				/>
			) : (
				<DummyCard />
			)}
			<MeasurementCard type="cycling_cadence" />
			<MeasurementCard type="cycling_speed" />
			<MeasurementCard type="cycling_power" />
			<MeasurementCard type="heart_rate" />
		</RecordDashboard>
	);
}

function WorkoutDashboard({
	setMeta,
	doSplit,
	endRide,
}: {
	setMeta: (avatar: string, name: string) => void;
	doSplit: (time: number, triggerMethod: LapTriggerMethod) => void;
	endRide: (notes?: string) => void;
}) {
	const router = useRouter();

	const [logger] = useGlobalState('currentActivityLog');
	const { id } = router.query;

	// TODO should also check if router.isReady
	if (typeof id !== 'string') {
		return <DefaultErrorPage statusCode={400} />;
	}

	return (
		<RecordDashboard title="Workout" graph={<DataGraphCard />}>
			<Ride />
			{logger ? <WorkoutController setMeta={setMeta} doSplit={doSplit} endRide={endRide} /> : <DummyCard />}
			<MeasurementCard type="cycling_cadence" />
			<MeasurementCard type="cycling_speed" />
			<MeasurementCard type="cycling_power" />
			<MeasurementCard type="heart_rate" />
		</RecordDashboard>
	);
}

/** Return true only when url is a safe HTTP(S) URL, preventing open-redirect/XSS. */
function isSafeUrl(url: string): boolean {
	try {
		const parsed = new URL(url);
		return parsed.protocol === 'https:' || parsed.protocol === 'http:';
	} catch {
		return false;
	}
}

function VirtualRideDashboard() {
	const router = useRouter();
	const { videoUrl, gpxUrl, syncMethod, avgSpeedKmh, roadSurface } = router.query;
	const videoRef = useRef<HTMLVideoElement>(null);
	const [ridePaused] = useGlobalState('ridePaused');
	const [gpxError, setGpxError] = useState<string | null>(null);
	// True when the video was auto-paused because the rider's speed dropped to zero.
	const speedPausedRef = useRef(false);

	// Smart trainer – used for slope resistance mode
	const [smartTrainerControl] = useGlobalState('smart_trainer_control');
	const [bike] = useGlobalState('bike');
	const [, setControlParams] = useGlobalState('control_params');

	// Keep a ref so the cleanup effect always sees the latest trainer control.
	const smartTrainerControlRef = useRef(smartTrainerControl);
	useEffect(() => {
		smartTrainerControlRef.current = smartTrainerControl;
	}, [smartTrainerControl]);

	const rollingResistanceValue = getRollingResistanceCoeff(typeof roadSurface === 'string' ? roadSurface : undefined);
	const windResistanceCoeff = useMemo(
		() => calcWindResistanceCoeff(stdBikeFrontalArea[bike.type], stdBikeDragCoefficient[bike.type], 0),
		[bike]
	);

	// Low-pass filter for slope: smoothed value stored in a ref to persist across ticks.
	// α = 0.2 keeps ~80 % of the previous smoothed value each second → ~5 s time constant.
	const smoothedSlopeRef = useRef<number | null>(null);
	const SLOPE_LPF_ALPHA = 0.2;

	// GPX timed trackpoints – loaded whenever gpxUrl is present (used for both GPS sync and slope)
	const [gpxPoints, setGpxPoints] = useState<ReturnType<typeof getTimedTrackpoints>>([]);

	useEffect(() => {
		if (typeof gpxUrl !== 'string' || !gpxUrl) return;
		if (!isSafeUrl(gpxUrl)) {
			console.error('Invalid GPX URL – must be HTTP or HTTPS.');
			return;
		}

		fetch(gpxUrl)
			.then((r) => {
				if (!r.ok) throw new Error(`HTTP ${r.status}`);
				return r.text();
			})
			.then((text) => {
				const doc = parseXmlText(text);
				const gpxData = gpxDocument2obj(doc);
				smoothedSlopeRef.current = null; // reset LPF state for the new route
				setGpxPoints(getTimedTrackpoints(gpxData));
			})
			.catch((err: Error) => {
				console.error('Failed to load GPX for virtual ride:', err);
				setGpxError(`Failed to load GPS data: ${err.message}. Video will play at constant speed.`);
			});
	}, [gpxUrl]);

	// Send wind resistance to the trainer once whenever the coefficient changes (i.e. on
	// mount or when the user changes bike type).  Slope mode requires wind resistance to be
	// set before the slope command is issued.
	useEffect(() => {
		if (!smartTrainerControl) return;
		smartTrainerControl.sendWindResistance(windResistanceCoeff, 0, 1.0).catch(console.error);
	}, [smartTrainerControl, windResistanceCoeff]);

	// Pause / resume the video when the ride is paused
	useEffect(() => {
		const video = videoRef.current;
		if (!video) return;
		if (ridePaused !== 0) {
			video.pause();
		} else {
			// User manually resumed – clear the speed-pause flag so the interval can
			// restart playback once speed is non-zero.
			speedPausedRef.current = false;
			video.play().catch((err: Error) => {
				console.log('Autoplay blocked, user gesture required:', err.message);
			});
		}
	}, [ridePaused]);

	// Reset slope to zero and clear virtual position when the dashboard unmounts.
	// biome-ignore lint/correctness/useExhaustiveDependencies: intentionally limited deps (carried over from ESLint).
	useEffect(() => {
		return () => {
			if (smartTrainerControlRef.current) {
				smartTrainerControlRef.current.sendSlope(0, rollingResistanceValue).catch(console.error);
			}
			setControlParams((prev: ControlParams) => {
				const next = { ...prev };
				delete next.slope;
				return next;
			});
			setGlobalState('virtualPosition', null);
		};
	}, []);

	// Adjust playback rate, slope resistance, and virtual GPS position every second
	useInterval(async () => {
		const video = videoRef.current;
		if (!video || ridePaused !== 0) return;

		const speedMeas = getCyclingSpeedMeasurement();
		const currentSpeedMs = speedMeas?.speed ?? 0;

		// Pause when the rider is stationary; auto-resume when they start moving again.
		if (currentSpeedMs === 0) {
			if (!video.paused) {
				video.pause();
				speedPausedRef.current = true;
			}
			return;
		}
		if (speedPausedRef.current && video.paused) {
			speedPausedRef.current = false;
			video.play().catch((err: Error) => {
				console.log('Could not resume video after speed-pause:', err.message);
			});
		}

		if (video.paused) return;

		if (syncMethod === 'gps' && gpxPoints.length >= 2) {
			const rate = calcGpsPlaybackRate(gpxPoints, video.currentTime, currentSpeedMs);
			if (rate !== null) video.playbackRate = rate;
		} else if (syncMethod === 'average' && typeof avgSpeedKmh === 'string') {
			const avg = parseFloat(avgSpeedKmh);
			if (!Number.isNaN(avg) && avg > 0) {
				video.playbackRate = calcAveragePlaybackRate(avg, currentSpeedMs);
			}
		}

		// Apply slope resistance from GPX elevation when available
		if (gpxPoints.length >= 2 && smartTrainerControl) {
			const rawSlope = calcSlopeAtVideoTime(gpxPoints, video.currentTime);
			if (rawSlope !== null) {
				// Exponential moving average to smooth out abrupt grade changes.
				const prev = smoothedSlopeRef.current;
				const slope = prev === null ? rawSlope : prev + SLOPE_LPF_ALPHA * (rawSlope - prev);
				smoothedSlopeRef.current = slope;
				smartTrainerControl.sendSlope(slope, rollingResistanceValue).catch(console.error);
				setControlParams((prev: ControlParams) => ({ ...prev, slope }));
			}
		}

		// Publish the current interpolated GPS position so FlightRecorder can log it
		if (gpxPoints.length >= 2) {
			const pos = calcPositionAtVideoTime(gpxPoints, video.currentTime);
			setGlobalState('virtualPosition', pos);
		}
	}, 1000);

	if (typeof videoUrl !== 'string' || !videoUrl || !isSafeUrl(videoUrl)) {
		return <DefaultErrorPage statusCode={400} />;
	}

	return (
		<Box
			sx={{
				position: 'relative',
				width: '100%',
				height: 'calc(100vh - 56px)', // 56px = MUI BottomNavigation height
				background: '#000',
				display: 'flex',
				alignItems: 'center',
				overflow: 'hidden',
			}}
		>
			{/* biome-ignore lint/a11y/useMediaCaption: silent scenery footage with no speech to caption. */}
			<video
				ref={videoRef}
				src={videoUrl}
				style={{ width: '100%', height: '100%', display: 'block', objectFit: 'contain' }}
				playsInline
			/>
			{gpxError && (
				<Box
					sx={{
						position: 'absolute',
						top: 8,
						left: 0,
						width: '100%',
						textAlign: 'center',
						color: 'warning.main',
						bgcolor: 'rgba(0,0,0,0.6)',
						px: 2,
						py: 0.5,
						fontSize: '0.85rem',
					}}
				>
					{gpxError}
				</Box>
			)}
			{/* Overlay: top-left — time/distance and cadence */}
			<Box
				sx={{
					position: 'absolute',
					top: gpxError ? 48 : 0,
					left: 0,
					width: '100%',
					pointerEvents: 'none',
					padding: 1,
					'& .MuiCard-root': {
						opacity: 0.85,
						backdropFilter: 'blur(4px)',
					},
				}}
			>
				<RecordCardRow maxColumns={3}>
					<Ride />
					<MeasurementCard type="cycling_cadence" />
				</RecordCardRow>
			</Box>
			{/* Overlay: bottom — speed, power, heart rate */}
			<Box
				sx={{
					position: 'absolute',
					bottom: 0,
					left: 0,
					width: '100%',
					pointerEvents: 'none',
					padding: 1,
					'& .MuiCard-root': {
						opacity: 0.85,
						backdropFilter: 'blur(4px)',
					},
				}}
			>
				<RecordCardRow maxColumns={3}>
					<MeasurementCard type="cycling_speed" />
					<MeasurementCard type="cycling_power" />
					<MeasurementCard type="heart_rate" />
				</RecordCardRow>
			</Box>
		</Box>
	);
}

function getActivityType(rideType: RideType): ActivityType {
	switch (rideType) {
		case 'free':
			return 'trainerFreeRide';
		case 'workout':
			return 'trainerWorkout';
		case 'map':
			return 'trainerMap';
		case 'virtual':
			return 'trainerVirtual';
		default: {
			const _exhaustiveCheck: never = rideType;
			return _exhaustiveCheck;
		}
	}
}

function getRideType(rideType: string | string[]): RideType {
	switch (rideType) {
		case 'free':
		case 'workout':
		case 'map':
		case 'virtual':
			return rideType;
		default:
			return undefined;
	}
}

function getDashboardConfig(rideType: RideType) {
	switch (rideType) {
		case 'free':
			return {
				title: 'Free Ride',
				Dashboard: FreeRideDashboard,
			};
		case 'workout':
			return {
				title: 'Workout',
				Dashboard: WorkoutDashboard,
			};
		case 'virtual':
			return {
				title: 'Virtual Ride',
				Dashboard: VirtualRideDashboard,
			};
		default:
			return {};
	}
}

export default function RideRecord() {
	const router = useRouter();
	const rideType = getRideType(router.query.type);
	const autoSplit: string | null = typeof router.query.split === 'string' ? router.query.split : null;
	const [ridePaused, setRidePaused] = useGlobalState('ridePaused');
	const [currentActivityLog] = useGlobalState('currentActivityLog');
	const [rideStartTime, setRideStartTime] = useState(0);
	const [elapsedLapTime, setElapsedLapTime] = useGlobalState('elapsedLapTime');
	const [lapDistance, setLapDistance] = useGlobalState('lapDistance');
	const { heartRate } = useHeartRateMeasurement() ?? { heartRate: 0 };
	const [rideEnded, setRideEnded] = useState<boolean>(false);
	const [showSensors, setShowSensors] = useState<boolean>(false);
	const { title, Dashboard } = useMemo(() => getDashboardConfig(rideType), [rideType]);

	// Prevent screen locking while recording
	useEffect(() => {
		let wakeLock = null;

		(async () => {
			try {
				wakeLock = await navigator.wakeLock.request('screen');
			} catch (err) {
				console.warn(`WakeLock failed: ${err.name}, ${err.message}`);
			}
		})();

		return () => {
			wakeLock?.release().catch(console.error);
			wakeLock = null;
		};
	}, []);

	const pauseRide = () => {
		setRidePaused(Date.now());
	};
	const continueRide = () => {
		if (rideStartTime === 0) {
			const now = Date.now();
			setRideStartTime(now);
		}
		setRidePaused(0);
	};

	const doSplit = (time: number, triggerMethod: LapTriggerMethod) => {
		if (currentActivityLog) {
			currentActivityLog.lapSplit(time, triggerMethod);
			setElapsedLapTime(0);
			setLapDistance(0);
		}
	};
	const handleManualSplit = () => {
		doSplit(Date.now(), 'Manual');
	};

	// auto split handling
	useInterval(async () => {
		if (!rideEnded && !ridePaused && autoSplit) {
			if (autoSplit.endsWith('min') && elapsedLapTime >= parseInt(autoSplit) * 60_000) {
				doSplit(Date.now(), 'Time');
			} else if (autoSplit.endsWith('km') && lapDistance >= parseInt(autoSplit) * 1000) {
				doSplit(Date.now(), 'Distance');
			} else if (autoSplit.endsWith('bpm') && heartRate >= parseInt(autoSplit)) {
				doSplit(Date.now(), 'HeartRate');
			}
		}
	}, 1000);

	const setMeta = (avatar: string, name: string) => {
		currentActivityLog.setAvatar(avatar);
		currentActivityLog.setName(name);
	};
	const endRide = (notes?: string) => {
		if (notes) {
			currentActivityLog.setNotes(notes);
		}
		setRidePaused(-1);
		setRideEnded(true);
		router.push('/ride/trainer/results');
	};
	const handleEndRide = () => {
		if (rideType === 'workout') {
			// Typically a workout would give us some results as notes at the
			// end of the ride.
			endRide('Inconclusive.');
		} else {
			endRide();
		}
	};

	const sensorsButton = (
		<Button
			variant="outlined"
			size="large"
			sx={{ mt: 2 }}
			startIcon={<IconBluetooth />}
			onClick={() => setShowSensors(true)}
		>
			Sensors
		</Button>
	);

	if (!title) {
		return <DefaultErrorPage statusCode={400} />;
	} else {
		return (
			<StyledContainer maxWidth="lg">
				<MyHead title={title} />
				<Dashboard setMeta={setMeta} doSplit={doSplit} endRide={endRide} />
				<FlightRecorder startTime={rideStartTime} activityType={getActivityType(rideType)} />
				<PauseModal show={ridePaused === -1 && !rideEnded} onClose={continueRide}>
					<p id="pause-modal-description">Tap outside of this area to start the ride.</p>
					{sensorsButton}
				</PauseModal>
				<PauseModal show={ridePaused > 0} onClose={continueRide}>
					<p id="pause-modal-description">Tap outside of this area to continue.</p>
					<Stopwatch
						className={classes.pauseStopwatch}
						startTime={ridePaused}
						isPaused={ridePaused === 0 || ridePaused === -1}
					/>
					{sensorsButton}
				</PauseModal>
				<RecordActionButtons
					onClickPause={pauseRide}
					onClickSplit={handleManualSplit}
					onClickEnd={handleEndRide}
					onClickSensors={() => setShowSensors(true)}
				/>
				<SensorsDialog open={showSensors} onClose={() => setShowSensors(false)} />
				<YouTubeSidePane />
				{EMULATOR_ENABLED && <TrainerEmulatorOverlay />}
			</StyledContainer>
		);
	}
}
