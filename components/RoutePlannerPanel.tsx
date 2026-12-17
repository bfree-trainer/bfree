// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconBike from '@mui/icons-material/DirectionsBike';
import IconHome from '@mui/icons-material/Home';
import IconClear from '@mui/icons-material/LayersClearOutlined';
import IconMap from '@mui/icons-material/MapOutlined';
import IconMyLocation from '@mui/icons-material/MyLocation';
import IconRoute from '@mui/icons-material/Route';
import IconHeatmap from '@mui/icons-material/Whatshot';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import type { Theme } from '@mui/material/styles';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import type L from 'leaflet';
import { onAppUpdated } from 'lib/app_update';
import { findClimbs } from 'lib/climbs';
import { elevationGainM } from 'lib/elevation_gain';
import type { Place } from 'lib/geocode';
import { useGlobalState } from 'lib/global';
import { type CourseData, courseDistanceM, getMapBounds, gpxDocument2obj } from 'lib/gpx_parser';
import type { PersistedCourse } from 'lib/orm';
import { courseRepository, rideRepository } from 'lib/orm';
import { rideTracks } from 'lib/ride_tracks';
import type { RoundTripRequest } from 'lib/round_trip';
import { ANY_GRADE_PCT, DEFAULT_MAX_GRADE_PCT, type HillPreference, MAX_GRADE_CHOICES_PCT } from 'lib/routing';
import { routeColors } from 'lib/tokens';
import { smartDistanceUnitFormat } from 'lib/units';
import useSurfaceLengths from 'lib/use_surface_lengths';
import { parseXmlFile } from 'lib/xml_parser';
import dynamic from 'next/dynamic';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ClimbList from './ClimbList';
import CourseList from './CourseList';
import ImportCourse from './ImportCourse';
import type { MapCourseArg as CourseArg } from './map/Course';
import type { EleArg } from './map/Ele';
import type { MapMarkerArg } from './map/Marker';
import type { OpenStreetMapArg } from './map/OpenStreetMap';
import type { PlacePinArg } from './map/PlacePin';
import type { RideHeatmapLayerArgs } from './map/RideHeatmapLayer';
import type { RoutePlannerArg } from './map/RoutePlanner';
import PlaceSearch from './PlaceSearch';
import RoundTripButton from './RoundTripButton';
import RouteOptions, { type RoutingMode } from './RouteOptions';
import SurfaceBar from './SurfaceBar';

const DynamicMap = dynamic<OpenStreetMapArg>(() => import('./map/OpenStreetMap'), {
	ssr: false,
});
const DynamicMapMarker = dynamic<MapMarkerArg>(() => import('./map/Marker'), {
	ssr: false,
});
const DynamicCourse = dynamic<CourseArg>(() => import('./map/Course'), {
	ssr: false,
});
const DynamicRoutePlanner = dynamic<RoutePlannerArg>(() => import('./map/RoutePlanner'), {
	ssr: false,
});
const DynamicEle = dynamic<EleArg>(() => import('./map/Ele'), { ssr: false });
const DynamicPlacePin = dynamic<PlacePinArg>(() => import('./map/PlacePin'), { ssr: false });
const DynamicHeatmapLayer = dynamic<RideHeatmapLayerArgs>(() => import('./map/RideHeatmapLayer'), { ssr: false });

const DEFAULT_COURSE_NAME = 'Untitled';
const AVOID_UNPAVED_KEY = 'bfree.routing.avoidUnpaved';
const FEWER_TURNS_KEY = 'bfree.routing.fewerTurns';
const HILLS_KEY = 'bfree.routing.hills';
const MAX_GRADE_KEY = 'bfree.routing.maxGrade';
const HILL_PREFERENCES: readonly HillPreference[] = ['neutral', 'avoid', 'seek'];
const SHOW_HEATMAP_KEY = 'bfree.planner.showHeatmap';

/** Width of the details sidebar on wide screens. */
const SIDEBAR_WIDTH = 360;
/**
 * On wide screens the planner fills the viewport between the fixed app bar
 * (64 px from `sm` up) and the fixed bottom navigation (56 px).
 */
const WORKSPACE_HEIGHT_MD = 'calc(100dvh - 64px - 56px)';

/** Small uppercase section heading used in the sidebar. */
function SectionLabel({ children, action }: { children: ReactNode; action?: ReactNode }) {
	return (
		<Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
			<Typography
				variant="overline"
				component="h2"
				color="text.secondary"
				sx={{ letterSpacing: 1.2, lineHeight: 1.5, fontWeight: 500 }}
			>
				{children}
			</Typography>
			{action}
		</Box>
	);
}

/** A large, glanceable number with a caption. */
function Stat({ value, label }: { value: string; label: string }) {
	return (
		<Box sx={{ minWidth: 0 }}>
			<Typography
				component="div"
				sx={{ fontSize: 24, fontWeight: 700, lineHeight: 1.2, fontVariantNumeric: 'tabular-nums' }}
				noWrap
			>
				{value}
			</Typography>
			<Typography variant="caption" color="text.secondary" noWrap component="div">
				{label}
			</Typography>
		</Box>
	);
}

function MyLocationButton({
	map,
	setPosition,
	onError,
}: {
	map: L.Map | null;
	setPosition: (pos: [number, number]) => void;
	onError: (msg: string) => void;
}) {
	const [loading, setLoading] = useState(false);

	const getMyLocation = () => {
		if (!navigator.geolocation) {
			onError('Geolocation is not supported by this browser.');
			return;
		}
		setLoading(true);
		navigator.geolocation.getCurrentPosition(
			(position) => {
				setLoading(false);
				const pos: [number, number] = [position.coords.latitude, position.coords.longitude];
				setPosition(pos);
				if (map) {
					map.flyTo(pos, Math.max(map.getZoom(), 14));
				}
			},
			(err) => {
				setLoading(false);
				switch (err.code) {
					case err.PERMISSION_DENIED:
						onError('Location access was denied. Please enable location permissions.');
						break;
					case err.POSITION_UNAVAILABLE:
						onError('Location information is unavailable.');
						break;
					case err.TIMEOUT:
						onError('Location request timed out.');
						break;
					default:
						onError('An unknown error occurred while getting your location.');
				}
			},
			{ timeout: 10000 }
		);
	};

	return (
		<Tooltip title="Go to my location">
			<span>
				<IconButton aria-label="Go to my location" onClick={getMyLocation} disabled={loading}>
					{loading ? <CircularProgress size={20} /> : <IconMyLocation />}
				</IconButton>
			</span>
		</Tooltip>
	);
}

export type RouteStat = { label: string; value: string };

export type RoutePlannerPanelProps = {
	/** Called whenever the active course or its name changes. */
	onCourseChange?: (course: CourseData | null, courseName: string) => void;
	/** Called whenever the edit (route planning) mode changes. */
	onEditModeChange?: (editMode: boolean) => void;
	/** Extra figures shown next to distance and climb (e.g. an estimated ride time). */
	extraStats?: RouteStat[];
	/** A short note shown under the route figures. */
	statsNote?: string;
};

export default function RoutePlannerPanel({
	onCourseChange,
	onEditModeChange,
	extraStats,
	statsNote,
}: RoutePlannerPanelProps) {
	const [map, setMap] = useState(null);
	const [editMode, setEditMode] = useState(false);
	/** Increment to force-remount the RoutePlanner (e.g. on "Clear Map"). */
	const [routePlannerKey, setRoutePlannerKey] = useState(0);
	const [routingMode, setRoutingMode] = useState<RoutingMode>('roads');
	const [avoidUnpaved, setAvoidUnpaved] = useState(false);
	const [fewerTurns, setFewerTurns] = useState(false);
	const [hills, setHills] = useState<HillPreference>('neutral');
	/** Steepest grade when seeking climbs, in percent, or ANY_GRADE_PCT. */
	const [maxGradePct, setMaxGradePct] = useState<number>(DEFAULT_MAX_GRADE_PCT.seek);
	const [showHeatmap, setShowHeatmap] = useState(false);
	/** The place last searched for, marked on the map. */
	const [place, setPlace] = useState<Place | null>(null);
	const [roundTripRequest, setRoundTripRequest] = useState<RoundTripRequest | null>(null);
	// Remember the surface preference between visits.  Read after mount so
	// the server-rendered markup matches the first client render.
	useEffect(() => {
		try {
			setAvoidUnpaved(localStorage.getItem(AVOID_UNPAVED_KEY) === '1');
			setFewerTurns(localStorage.getItem(FEWER_TURNS_KEY) === '1');
			const storedHills = localStorage.getItem(HILLS_KEY) as HillPreference | null;
			if (storedHills && HILL_PREFERENCES.includes(storedHills)) setHills(storedHills);
			const storedGrade = Number(localStorage.getItem(MAX_GRADE_KEY));
			if ([...MAX_GRADE_CHOICES_PCT, ANY_GRADE_PCT].includes(storedGrade)) setMaxGradePct(storedGrade);
			setShowHeatmap(localStorage.getItem(SHOW_HEATMAP_KEY) === '1');
		} catch {
			// Storage unavailable (e.g. private mode): keep the default.
		}
	}, []);
	const handleAvoidUnpavedChange = (value: boolean) => {
		setAvoidUnpaved(value);
		try {
			localStorage.setItem(AVOID_UNPAVED_KEY, value ? '1' : '0');
		} catch {
			// Not persisted; the choice still applies to this session.
		}
	};
	const handleFewerTurnsChange = (value: boolean) => {
		setFewerTurns(value);
		try {
			localStorage.setItem(FEWER_TURNS_KEY, value ? '1' : '0');
		} catch {
			// Not persisted; the choice still applies to this session.
		}
	};
	const handleMaxGradeChange = (value: number) => {
		setMaxGradePct(value);
		try {
			localStorage.setItem(MAX_GRADE_KEY, String(value));
		} catch {
			// Not persisted; the choice still applies to this session.
		}
	};
	const handleHillsChange = (value: HillPreference) => {
		setHills(value);
		try {
			localStorage.setItem(HILLS_KEY, value);
		} catch {
			// Not persisted; the choice still applies to this session.
		}
	};
	const handleShowHeatmapChange = (value: boolean) => {
		setShowHeatmap(value);
		try {
			localStorage.setItem(SHOW_HEATMAP_KEY, value ? '1' : '0');
		} catch {
			// Not persisted; the choice still applies to this session.
		}
	};
	const [showMarker, setShowMarker] = useState<boolean>(false);
	const [markerCoord, setMarkerCoord] = useState<[number, number]>([51.505, -0.09]);
	const [homeCoord, setHomeCoord] = useState<[number, number]>([51.505, -0.09]);
	const [course, setCourse] = useState<CourseData | null>(null);
	const [courseName, setCourseName] = useState<string>(DEFAULT_COURSE_NAME);
	const bounds = useMemo(() => course && getMapBounds(course), [course]);
	const [changeCount, setChangeCount] = useState<number>(0);
	/**
	 * Reference to the last saved version of the course.
	 * Used to detect unsaved changes by reference equality.
	 */
	const [lastSavedCourse, setLastSavedCourse] = useState<CourseData | null>(null);
	const [isSaving, setIsSaving] = useState(false);
	const [snack, setSnack] = useState<{ text: string; severity: 'error' | 'info' } | null>(null);
	const showNotice = useCallback((text: string) => setSnack({ text, severity: 'info' }), []);
	const showError = useCallback((text: string) => setSnack({ text, severity: 'error' }), []);
	const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
	/** Too little room beside the sidebar for labels on every tool. */
	const isCompact = useMediaQuery((theme: Theme) => theme.breakpoints.down('lg'));
	const [unitDistance] = useGlobalState('unitDistance');

	const handleShowMarker = useCallback((en: boolean) => setShowMarker(en), []);
	const handleCloseSnack = useCallback(() => setSnack(null), []);
	/** Bfree was updated while this page was open, so it has to be reloaded to plan on. */
	const [appUpdated, setAppUpdated] = useState(false);
	useEffect(() => onAppUpdated(() => setAppUpdated(true)), []);

	// Ride tracks for the heatmap overlay, read from storage the first time
	// the overlay is switched on.
	const [heatmapTracks, setHeatmapTracks] = useState<[number, number][][] | null>(null);
	useEffect(() => {
		if (!showHeatmap || heatmapTracks) return;
		let cancelled = false;
		rideRepository.ready
			.then(() => {
				if (cancelled) return;
				const tracks = rideTracks(rideRepository.findAll());
				setHeatmapTracks(tracks);
				if (tracks.length === 0) {
					setSnack({
						text: 'None of your rides have GPS data yet, so there\u2019s no heatmap to show.',
						severity: 'info',
					});
				}
			})
			.catch((err) => {
				console.error('Failed to load rides for the heatmap:', err);
				showError('Couldn\u2019t load your rides for the heatmap.');
			});
		return () => {
			cancelled = true;
		};
	}, [showHeatmap, heatmapTracks, showError]);

	// Keep callback refs fresh so effects never go stale or trigger extra renders.
	const onCourseChangeRef = useRef(onCourseChange);
	const onEditModeChangeRef = useRef(onEditModeChange);
	useEffect(() => {
		onCourseChangeRef.current = onCourseChange;
	});
	useEffect(() => {
		onEditModeChangeRef.current = onEditModeChange;
	});

	// Notify parent whenever course or name changes.
	useEffect(() => {
		onCourseChangeRef.current?.(course, courseName);
	}, [course, courseName]);

	// Notify parent whenever edit mode changes.
	useEffect(() => {
		onEditModeChangeRef.current?.(editMode);
	}, [editMode]);

	// ---------------------------------------------------------------------------
	// Preview-mode animated bike marker
	// ---------------------------------------------------------------------------
	/** Number of evenly-spaced frames the animation is subsampled to. */
	const ANIM_FRAMES = 200;
	/** Milliseconds between each animation step → ~60 s for a full loop. */
	const ANIM_INTERVAL_MS = 300;
	/** Monotonically increasing counter advanced by the animation interval. */
	const [bikeAnimTick, setBikeAnimTick] = useState(0);

	/**
	 * Subsample course trackpoints to ANIM_FRAMES evenly-spaced positions used
	 * for the looping animation. Empty when there is no course.
	 */
	const animFrames = useMemo<[number, number][]>(() => {
		if (!course) return [];
		const allPoints = course.tracks
			.flatMap((t) => t.segments.flatMap((s) => s.trackpoints))
			.map((tp) => [tp.lat, tp.lon] as [number, number]);
		if (allPoints.length === 0) return [];
		if (allPoints.length <= ANIM_FRAMES) return allPoints;
		const step = (allPoints.length - 1) / (ANIM_FRAMES - 1);
		return Array.from({ length: ANIM_FRAMES }, (_, i) => allPoints[Math.round(i * step)]);
	}, [course]);

	useEffect(() => {
		if (editMode || animFrames.length === 0 || prefersReducedMotion) return;

		const timer = setInterval(() => {
			setBikeAnimTick((t) => t + 1);
		}, ANIM_INTERVAL_MS);

		return () => clearInterval(timer);
	}, [editMode, animFrames, prefersReducedMotion]);

	/**
	 * Current animated bike position derived from the tick counter.
	 * Null when in edit mode or no course is loaded.
	 */
	const bikeAnimPos: [number, number] | null =
		!editMode && animFrames.length > 0 ? animFrames[bikeAnimTick % animFrames.length] : null;

	/**
	 * Displayed bike position: elevation-chart hover takes priority; otherwise
	 * the looping animation drives the marker.
	 */
	const bikeDisplayPos = showMarker && markerCoord ? markerCoord : bikeAnimPos;

	const routeHasData =
		course && (course.tracks[0]?.segments[0]?.trackpoints?.length > 0 || course.routes[0]?.routepoints?.length > 0);
	const hasUnsavedChanges = Boolean(routeHasData && course !== lastSavedCourse);

	const distanceM = useMemo(() => (course ? courseDistanceM(course) : 0), [course]);
	const climbM = useMemo(
		() =>
			course?.tracks.flatMap((t) => t.segments).reduce((sum, seg) => sum + elevationGainM(seg.trackpoints), 0) ??
			0,
		[course]
	);
	const climbs = useMemo(
		() => (course ? findClimbs(course.tracks.flatMap((t) => t.segments.flatMap((s) => s.trackpoints))) : []),
		[course]
	);
	const surfaces = useSurfaceLengths(course);
	const hasTrack = (course?.tracks[0]?.segments[0]?.trackpoints?.length ?? 0) > 1;

	useEffect(() => {
		// Don't auto-zoom while the route planner is active — it would pan/zoom on every waypoint.
		if (editMode) return;
		if (
			map &&
			bounds &&
			[bounds.minlat, bounds.minlon, bounds.maxlat, bounds.maxlon].every((v) => Number.isFinite(v))
		) {
			map.fitBounds(
				[
					[bounds.minlat, bounds.minlon],
					[bounds.maxlat, bounds.maxlon],
				],
				{ padding: [24, 24] }
			);
		}
	}, [map, bounds, editMode]);

	const clearCourseName = () => setCourseName(DEFAULT_COURSE_NAME);
	const importGpx = async (file: File): Promise<CourseData | null> => {
		try {
			const xmlDoc = await parseXmlFile(file);
			return gpxDocument2obj(xmlDoc);
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Unknown error';
			showError(`Failed to import GPX file: ${message}`);
			return null;
		}
	};
	const newCourse = (name: string, file: File) => {
		(async () => {
			let data: CourseData;

			if (file) {
				data = await importGpx(file);
				setCourse(data ?? null);
			} else {
				data = {
					tracks: [],
					routes: [],
					waypoints: [],
				};
				setCourse(null);
			}
			if (name) {
				// NOP
			} else if (data && data.routes.length && data.routes[0].name) {
				name = data.routes[0].name;
			} else if (data && data.tracks.length && data.tracks[0].name) {
				name = data.tracks[0].name;
			} else {
				name = DEFAULT_COURSE_NAME;
			}
			setCourseName(name);

			await courseRepository.save(name, '', data);
			setLastSavedCourse(data ?? null);
			setChangeCount((c) => c + 1);
		})();
	};
	const selectCourse = (persistedCourse: PersistedCourse) => {
		setCourse(persistedCourse.course);
		setLastSavedCourse(persistedCourse.course);
		setCourseName(persistedCourse.name);
		setEditMode(false);
		// Force RoutePlanner to remount so it re-initialises from the newly selected course.
		setRoutePlannerKey((k) => k + 1);
	};

	const handleClearMap = () => {
		setCourse(null);
		setLastSavedCourse(null);
		clearCourseName();
		// Force RoutePlanner to remount so its internal state is cleared too.
		setRoutePlannerKey((k) => k + 1);
	};

	/** Persist the current in-memory route to localStorage. */
	const saveCurrentRoute = async () => {
		if (!course || isSaving) return;

		const trimmedName = courseName.trim();
		if (!trimmedName) {
			showError('Please enter a course name before saving.');
			return;
		}

		setIsSaving(true);
		try {
			await courseRepository.save(trimmedName, '', course);
			setCourseName(trimmedName);
			setLastSavedCourse(course);
			setChangeCount((c) => c + 1);
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Unknown error';
			showError(`Failed to save course: ${message}`);
		} finally {
			setIsSaving(false);
		}
	};

	const saveStatus = !routeHasData ? null : hasUnsavedChanges ? 'Unsaved changes' : 'Saved';

	return (
		<>
			<Box
				sx={{
					display: 'grid',
					gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: `minmax(0, 1fr) ${SIDEBAR_WIDTH}px` },
					height: { md: WORKSPACE_HEIGHT_MD },
					bgcolor: 'background.paper',
				}}
			>
				{/* ── Map column: toolbar + map ── */}
				<Box sx={{ display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 }}>
					<Box
						role="toolbar"
						aria-label="Route planner tools"
						sx={{
							display: 'flex',
							alignItems: 'center',
							// One row, except on phones: the options button shrinks to fit.
							flexWrap: { xs: 'wrap', sm: 'nowrap' },
							gap: 1,
							px: { xs: 1, sm: 2 },
							py: 1,
							borderBottom: 1,
							borderColor: 'divider',
						}}
					>
						<ToggleButtonGroup
							exclusive
							size="small"
							color="primary"
							value={editMode ? 'plan' : 'view'}
							onChange={(_e, v: 'plan' | 'view' | null) => v && setEditMode(v === 'plan')}
							aria-label="Map mode"
							sx={{ flex: 'none', whiteSpace: 'nowrap' }}
						>
							<ToggleButton value="view" sx={{ px: 1.5, gap: 0.75, textTransform: 'none' }}>
								{!isCompact && <IconMap fontSize="small" />} View
							</ToggleButton>
							<ToggleButton value="plan" sx={{ px: 1.5, gap: 0.75, textTransform: 'none' }}>
								{!isCompact && <IconRoute fontSize="small" />} Plan route
							</ToggleButton>
						</ToggleButtonGroup>
						{editMode && (
							<RouteOptions
								routingMode={routingMode}
								onRoutingModeChange={setRoutingMode}
								hills={hills}
								onHillsChange={handleHillsChange}
								maxGradePct={maxGradePct}
								onMaxGradeChange={handleMaxGradeChange}
								avoidUnpaved={avoidUnpaved}
								onAvoidUnpavedChange={handleAvoidUnpavedChange}
								fewerTurns={fewerTurns}
								onFewerTurnsChange={handleFewerTurnsChange}
								// On phones it shares a second row with the round trip button; elsewhere it
								// takes what the other tools leave, up to a set width.
								sx={{
									order: { xs: 10, sm: 0 },
									flex: { xs: '1 0 calc(100% - 48px)', sm: '0 1 240px' },
								}}
							/>
						)}
						{editMode && (
							<RoundTripButton
								onRequest={setRoundTripRequest}
								hasRoute={Boolean(routeHasData)}
								canReturn={(course?.tracks[0]?.segments[0]?.trackpoints?.length ?? 0) > 1}
								compact={isCompact}
								sx={{ flex: 'none', order: { xs: 11, sm: 0 } }}
							/>
						)}
						<Box sx={{ flex: 1 }} />
						<Tooltip title={showHeatmap ? 'Hide my rides' : 'Show where I\u2019ve ridden'}>
							<ToggleButton
								value="my-rides"
								size="small"
								color="primary"
								selected={showHeatmap}
								onChange={() => handleShowHeatmapChange(!showHeatmap)}
								aria-label="My rides"
								sx={{ flex: 'none', gap: 0.75, textTransform: 'none', whiteSpace: 'nowrap' }}
							>
								<IconHeatmap fontSize="small" />
								{!isCompact && 'My rides'}
							</ToggleButton>
						</Tooltip>
						<ImportCourse newCourse={newCourse} compact={isCompact} />
						<MyLocationButton map={map} setPosition={setHomeCoord} onError={showError} />
						<Tooltip title="Clear map">
							<span>
								<IconButton
									aria-label="Clear map"
									onClick={handleClearMap}
									disabled={!editMode || !course}
								>
									<IconClear />
								</IconButton>
							</span>
						</Tooltip>
					</Box>

					<Box
						sx={{ position: 'relative', flex: { md: 1 }, height: { xs: '60vh', md: 'auto' }, minHeight: 0 }}
					>
						<DynamicMap
							center={homeCoord}
							width="100%"
							height="100%"
							setMap={setMap}
							ariaLabel="Route planner map"
							scrollWheelZoom
						>
							{showHeatmap && heatmapTracks && heatmapTracks.length > 0 ? (
								<DynamicHeatmapLayer
									tracks={heatmapTracks}
									fitBounds={false}
									color={routeColors.heatmap}
									weight={5}
									opacity={0.55}
								/>
							) : null}
							<DynamicMapMarker icon={<IconHome />} position={homeCoord}>
								You are here.
							</DynamicMapMarker>
							<DynamicMapMarker
								icon={<IconBike />}
								position={bikeDisplayPos ?? markerCoord}
								hidden={!bikeDisplayPos}
							></DynamicMapMarker>
							{editMode ? (
								<DynamicRoutePlanner
									key={routePlannerKey}
									setCourse={setCourse}
									initialCourse={course}
									popularityRouting={routingMode === 'popular'}
									avoidUnpaved={avoidUnpaved}
									fewerTurns={fewerTurns}
									hills={hills}
									maxGradePct={hills === 'seek' ? maxGradePct : undefined}
									roundTripRequest={roundTripRequest}
									onRoutingError={showError}
									onNotice={showNotice}
								/>
							) : null}
							{course && !editMode ? <DynamicCourse course={course} /> : null}
							{place ? <DynamicPlacePin place={place} animate={!prefersReducedMotion} /> : null}
						</DynamicMap>
						<PlaceSearch map={map} onSelect={setPlace} />
						{editMode && (
							<Paper
								elevation={2}
								sx={{
									position: 'absolute',
									left: '50%',
									bottom: 16,
									transform: 'translateX(-50%)',
									zIndex: 1000, // above Leaflet panes
									px: 2,
									py: 0.75,
									pointerEvents: 'none',
									width: { xs: 'calc(100% - 32px)', sm: 'auto' },
									borderRadius: { xs: 2, sm: 999 },
								}}
							>
								<Typography
									variant="body2"
									color="text.secondary"
									sx={{ textAlign: 'center', whiteSpace: { xs: 'normal', sm: 'nowrap' } }}
								>
									Click the map to add waypoints · drag the route to reshape it · click a waypoint to
									remove it
								</Typography>
							</Paper>
						)}
					</Box>
				</Box>

				{/* ── Sidebar: course details, figures, elevation, saved courses ── */}
				<Box
					component="aside"
					aria-label="Course details"
					sx={{
						display: 'flex',
						flexDirection: 'column',
						minHeight: 0,
						overflowY: { md: 'auto' },
						borderLeft: { md: 1 },
						borderTop: { xs: 1, md: 0 },
						borderColor: 'divider',
					}}
				>
					<Box sx={{ p: 2 }}>
						<TextField
							value={courseName}
							onChange={(e) => setCourseName(e.target.value)}
							size="small"
							label="Course name"
							inputProps={{ maxLength: 200 }}
							fullWidth
						/>
						<Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1.5 }}>
							<Typography
								variant="body2"
								sx={{ flex: 1, color: hasUnsavedChanges ? 'warning.dark' : 'text.secondary' }}
								aria-live="polite"
							>
								{saveStatus}
							</Typography>
							<Button
								variant="contained"
								onClick={saveCurrentRoute}
								disabled={!hasUnsavedChanges || isSaving}
								sx={{ minWidth: 96, '@media (pointer: coarse)': { minHeight: 44 } }}
							>
								{isSaving ? <CircularProgress size={20} color="inherit" /> : 'Save'}
							</Button>
						</Box>
					</Box>

					<Divider />
					<Box sx={{ p: 2 }}>
						<SectionLabel>Route</SectionLabel>
						<Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 2 }}>
							<Stat
								value={hasTrack ? smartDistanceUnitFormat(unitDistance, distanceM) : '–'}
								label="Distance"
							/>
							<Stat value={hasTrack ? `${Math.round(climbM)} m` : '–'} label="Elevation gain" />
							{hasTrack && extraStats?.map((s) => <Stat key={s.label} value={s.value} label={s.label} />)}
						</Box>
						{hasTrack && statsNote && (
							<Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1.5 }}>
								{statsNote}
							</Typography>
						)}
					</Box>

					{hasTrack && (
						<>
							<Divider />
							<Box sx={{ p: 2 }}>
								<SectionLabel>Surface type</SectionLabel>
								{surfaces.lengths ? (
									<SurfaceBar lengths={surfaces.lengths} />
								) : (
									<Typography variant="body2" color="text.secondary" role="status">
										{surfaces.failed
											? 'Couldn’t load the map data to look up the surfaces.'
											: 'Looking up road surfaces…'}
									</Typography>
								)}
							</Box>
						</>
					)}

					<Divider />
					<Box sx={{ p: 2 }}>
						<SectionLabel>Elevation</SectionLabel>
						{hasTrack ? (
							<>
								<DynamicEle
									course={course}
									climbs={climbs}
									showMarker={handleShowMarker}
									moveMarker={setMarkerCoord}
									height={170}
								/>
								<ClimbList climbs={climbs} />
							</>
						) : (
							<Typography variant="body2" color="text.secondary">
								Plan a route or open a saved course to see its elevation profile.
							</Typography>
						)}
					</Box>

					<Divider />
					<Box
						sx={{
							p: 2,
							pb: 1,
							display: 'flex',
							flexDirection: 'column',
							flex: { md: 1 },
							minHeight: { xs: 0, md: 200 },
						}}
					>
						<SectionLabel>Saved courses</SectionLabel>
						<Box sx={{ flex: { md: 1 }, minHeight: 0, height: { xs: 280, md: 'auto' }, mx: -2 }}>
							<CourseList height="100%" changeId={changeCount} onSelectCourse={selectCourse} />
						</Box>
					</Box>
				</Box>
			</Box>
			<Snackbar open={appUpdated} anchorOrigin={{ vertical: 'top', horizontal: 'center' }}>
				<Alert
					severity="info"
					variant="filled"
					action={
						<Button color="inherit" onClick={() => window.location.reload()} sx={{ minHeight: 48 }}>
							Reload
						</Button>
					}
					sx={{ width: '100%', alignItems: 'center' }}
				>
					Bfree has been updated. Reload to plan routes.
					{hasUnsavedChanges && ' Save your route first if you want to keep it.'}
				</Alert>
			</Snackbar>
			<Snackbar
				open={snack !== null}
				autoHideDuration={6000}
				onClose={handleCloseSnack}
				anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
			>
				<Alert
					onClose={handleCloseSnack}
					severity={snack?.severity ?? 'error'}
					variant="filled"
					sx={{ width: '100%' }}
				>
					{snack?.text}
				</Alert>
			</Snackbar>
		</>
	);
}
