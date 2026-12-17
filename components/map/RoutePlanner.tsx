// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import L from 'leaflet';
import { AppUpdatedError } from 'lib/app_update';
import type { Coord, CourseData, RoadSurface } from 'lib/gpx_parser';
import haversine from 'lib/haversine';
import { rideRepository } from 'lib/orm';
import { extractAllGpsPoints, getPopularityWaypoints } from 'lib/popularity_routing';
import { planRoundTrip, type RoundTripRequest, type RoundTripTarget, type WayBack } from 'lib/round_trip';
import { getElevations, getRoute, type HillPreference, type RouteOptions } from 'lib/routing';
import { routeColors } from 'lib/tokens';
import { useEffect, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleMarker, Marker, Polyline, Popup, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import RouteInserter from './RouteInserter';
import 'leaflet/dist/leaflet.css';

// ---------------------------------------------------------------------------
// State management
// ---------------------------------------------------------------------------

/** Coordinate with optional elevation and road surface — flows through the
 *  reducer so existing data (e.g. ele from a GPX import) is preserved. */
type EleCoord = Coord & { ele?: number; surface?: RoadSurface };

type RoutePlannerState = {
	/** User-placed or loaded anchor waypoints. */
	waypoints: Coord[];
	/**
	 * Routed segments:
	 *   segments[0] = [waypoints[0]]  (single-point seed)
	 *   segments[i>0] = routed path from waypoints[i-1] to waypoints[i],
	 *                   with the first coordinate omitted to avoid duplication.
	 */
	segments: EleCoord[][];
	isRouting: boolean;
	/** Snapshots taken before each undoable edit, most recent last. */
	history: RouteSnapshot[];
	/** Snapshots popped by UNDO, most recent last. Cleared by any new edit. */
	future: RouteSnapshot[];
};

type RouteSnapshot = Pick<RoutePlannerState, 'waypoints' | 'segments'>;

/** The user is told when a round trip differs from what they asked for by more than this share. */
const ROUND_TRIP_OFF_SHARE = 0.2;

/** A route that ends this close to its start, in metres, is already back there. */
const AT_START_M = 10;

/** Upper bound on remembered undo steps. */
const MAX_HISTORY = 100;

type RoutePlannerAction =
	| { type: 'ADD_POINT'; waypoint: Coord; segment: EleCoord[] }
	| { type: 'MOVE_WAYPOINT'; index: number; waypoint: Coord; prevSegment?: EleCoord[]; nextSegment?: EleCoord[] }
	| { type: 'INSERT_WAYPOINT'; index: number; waypoint: Coord; prevSegment: EleCoord[]; nextSegment: EleCoord[] }
	| { type: 'DELETE_WAYPOINT'; index: number; newSegment?: EleCoord[] }
	| { type: 'REPLACE_ROUTE'; waypoints: Coord[]; segments: EleCoord[][] }
	| { type: 'REVERSE' }
	| { type: 'UNDO' }
	| { type: 'REDO' }
	| { type: 'CLEAR' }
	| { type: 'SET_ROUTING'; value: boolean };

/**
 * Wraps the edit reducer with an undo/redo history: every edit (add, insert,
 * move, delete, replace, reverse, clear) stores a snapshot of the route before it, UNDO restores
 * the most recent snapshot and REDO re-applies an undone one.
 */
function routePlannerReducer(state: RoutePlannerState, action: RoutePlannerAction): RoutePlannerState {
	const current: RouteSnapshot = { waypoints: state.waypoints, segments: state.segments };
	switch (action.type) {
		case 'UNDO': {
			// Don't undo underneath an in-flight routing request; its result
			// would be applied on top of the restored state.
			if (state.isRouting || state.history.length === 0) return state;
			const prev = state.history[state.history.length - 1];
			return {
				...prev,
				isRouting: false,
				history: state.history.slice(0, -1),
				future: [...state.future, current],
			};
		}
		case 'REDO': {
			if (state.isRouting || state.future.length === 0) return state;
			const next = state.future[state.future.length - 1];
			return {
				...next,
				isRouting: false,
				history: [...state.history, current].slice(-MAX_HISTORY),
				future: state.future.slice(0, -1),
			};
		}
		case 'SET_ROUTING':
			return { ...state, isRouting: action.value };
		// biome-ignore lint/suspicious/noFallthroughSwitchClause: CLEAR falls through to editReducer to record history.
		case 'CLEAR':
			if (state.waypoints.length === 0) return state;
		default: {
			const next = editReducer(state, action);
			if (next === state) return state;
			return { ...next, history: [...state.history, current].slice(-MAX_HISTORY), future: [] };
		}
	}
}

/** The same route ridden the other way, split at the same waypoints. */
function reverseSegments(segments: EleCoord[][]): EleCoord[][] {
	const path = segments.flat();
	// Each point carries the surface of the road leading up to it, which is
	// now the road that used to lead away from it.
	const reversed = path.map(({ surface: _, ...p }, i): EleCoord => {
		const surface = path[i + 1]?.surface;
		return surface ? { ...p, surface } : p;
	});
	let end = -1;
	/** Index in `path` of each waypoint: the last point of its segment. */
	const at = segments.map((segment) => {
		end += segment.length;
		return end;
	});
	return at.map((from, i) => reversed.slice(from, at[i + 1] ?? from + 1).reverse()).reverse();
}

function editReducer(state: RoutePlannerState, action: RoutePlannerAction): RoutePlannerState {
	switch (action.type) {
		case 'ADD_POINT':
			return {
				...state,
				waypoints: [...state.waypoints, action.waypoint],
				segments: [...state.segments, action.segment],
				isRouting: false,
			};
		case 'MOVE_WAYPOINT': {
			const newWaypoints = [...state.waypoints];
			const newSegments = [...state.segments];
			newWaypoints[action.index] = action.waypoint;
			// When the first waypoint moves, update its seed segment too.
			if (action.index === 0) {
				newSegments[0] = [action.waypoint];
			}
			// Segment coming INTO this waypoint from the previous one.
			if (action.prevSegment !== undefined && action.index > 0) {
				newSegments[action.index] = action.prevSegment;
			}
			// Segment going OUT from this waypoint to the next one.
			if (action.nextSegment !== undefined && action.index + 1 < state.segments.length) {
				newSegments[action.index + 1] = action.nextSegment;
			}
			return { ...state, waypoints: newWaypoints, segments: newSegments, isRouting: false };
		}
		case 'INSERT_WAYPOINT': {
			// Between waypoints index - 1 and index: two legs replace the one there was.
			const { index, waypoint, prevSegment, nextSegment } = action;
			return {
				...state,
				waypoints: [...state.waypoints.slice(0, index), waypoint, ...state.waypoints.slice(index)],
				segments: [
					...state.segments.slice(0, index),
					prevSegment,
					nextSegment,
					...state.segments.slice(index + 1),
				],
				isRouting: false,
			};
		}
		case 'DELETE_WAYPOINT': {
			const { index } = action;
			const newWaypoints = [...state.waypoints.slice(0, index), ...state.waypoints.slice(index + 1)];
			if (newWaypoints.length === 0) {
				return { ...state, waypoints: [], segments: [], isRouting: false };
			}
			let newSegments: EleCoord[][];
			if (index === 0) {
				// Deleting the first waypoint: make the next waypoint the new seed.
				newSegments = [[{ lat: newWaypoints[0].lat, lon: newWaypoints[0].lon }], ...state.segments.slice(2)];
			} else if (index === state.waypoints.length - 1) {
				// Deleting the last waypoint: drop its incoming segment.
				newSegments = state.segments.slice(0, -1);
			} else {
				// Middle waypoint: replace segments[index] and segments[index+1]
				// with the newly-routed segment bridging the gap.
				newSegments = [
					...state.segments.slice(0, index),
					action.newSegment ?? [{ lat: newWaypoints[index].lat, lon: newWaypoints[index].lon }],
					...state.segments.slice(index + 2),
				];
			}
			return { ...state, waypoints: newWaypoints, segments: newSegments, isRouting: false };
		}
		case 'REPLACE_ROUTE':
			return { ...state, waypoints: action.waypoints, segments: action.segments, isRouting: false };
		case 'REVERSE':
			if (state.isRouting || state.waypoints.length < 2) return state;
			return {
				...state,
				waypoints: state.waypoints.toReversed(),
				segments: reverseSegments(state.segments),
			};
		case 'CLEAR':
			return { ...state, waypoints: [], segments: [], isRouting: false };
		default:
			return state;
	}
}

// ---------------------------------------------------------------------------
// Helper utilities
// ---------------------------------------------------------------------------

/**
 * Build an initial planner state from an existing course by sampling up to
 * MAX_WAYPOINTS evenly-spaced anchor points from the course's trackpoints.
 * All segments of the first track are combined so that a GPX activity with
 * pause/resume gaps (multiple `<trkseg>` elements) is handled correctly.
 */
const MAX_INITIAL_WAYPOINTS = 15;

function courseToInitialState(course: CourseData | null | undefined): RoutePlannerState {
	// Collect all trackpoints across every segment of the first track so that
	// multi-segment activities (GPS paused/resumed) are fully represented.
	const trackpoints = course?.tracks[0]?.segments.flatMap((s) => s.trackpoints) ?? [];
	if (trackpoints.length === 0) return { waypoints: [], segments: [], isRouting: false, history: [], future: [] };

	if (trackpoints.length === 1) {
		const wp: Coord = { lat: trackpoints[0].lat, lon: trackpoints[0].lon };
		return { waypoints: [wp], segments: [[wp]], isRouting: false, history: [], future: [] };
	}

	// Sample evenly-spaced indices, always including the last trackpoint.
	const samplingInterval = Math.max(1, Math.floor((trackpoints.length - 1) / (MAX_INITIAL_WAYPOINTS - 1)));
	const indices: number[] = [];
	for (let i = 0; i < trackpoints.length - 1; i += samplingInterval) {
		indices.push(i);
	}
	indices.push(trackpoints.length - 1);
	const uniqueIndices = [...new Set(indices)];

	const waypoints: Coord[] = uniqueIndices.map((i) => ({
		lat: trackpoints[i].lat,
		lon: trackpoints[i].lon,
	}));

	// segments[0] = seed.
	// segments[i>0] = trackpoints from (prevIdx + 1) to currIdx inclusive,
	//   which matches the ADD_POINT convention (first coord = prevWp is omitted).
	// Preserve ele when available so we don't re-fetch known elevation data.
	const segments: EleCoord[][] = [
		[{ ...waypoints[0], ele: trackpoints[uniqueIndices[0]].ele }],
		...uniqueIndices.slice(1).map((endIdx, j) => {
			const startIdx = uniqueIndices[j] + 1;
			return trackpoints
				.slice(startIdx, endIdx + 1)
				.map(({ lat, lon, ele, surface }) => ({ lat, lon, ele, surface }));
		}),
	];

	return { waypoints, segments, isRouting: false, history: [], future: [] };
}

/** Size of the area that reacts to the pointer around a waypoint's dot, px. */
const WAYPOINT_HIT_SIZE = 28;

function createWaypointIcon(type: 'start' | 'end' | 'via') {
	const colors: Record<typeof type, string> = {
		start: routeColors.start,
		end: routeColors.end,
		via: routeColors.via,
	};
	const color = colors[type];
	const size = type === 'via' ? 10 : 14;
	// The dot sits in a larger transparent box that's easier to grab, and keeps
	// a near miss from adding another waypoint on the route next to it.
	return L.divIcon({
		className: '',
		html: `<div style="
			width:${WAYPOINT_HIT_SIZE}px;height:${WAYPOINT_HIT_SIZE}px;
			display:grid;place-items:center;
			cursor:grab;
		"><div style="
			width:${size}px;height:${size}px;
			background:${color};
			border:2px solid #fafafa;
			border-radius:50%;
			box-shadow:0 1px 4px rgba(0,0,0,0.5);
		"></div></div>`,
		iconSize: [WAYPOINT_HIT_SIZE, WAYPOINT_HIT_SIZE],
		iconAnchor: [WAYPOINT_HIT_SIZE / 2, WAYPOINT_HIT_SIZE / 2],
	});
}

// ---------------------------------------------------------------------------
// Sub-components rendered inside the Leaflet map
// ---------------------------------------------------------------------------

/**
 * Adds a custom Leaflet toolbar with Undo / Redo / Reverse / Clear buttons to the map.
 * Uses stable refs for callbacks so the control is only created once.
 */
function RoutePlannerControls({
	onUndo,
	onRedo,
	onReverse,
	onClear,
}: {
	onUndo: () => void;
	onRedo: () => void;
	onReverse: () => void;
	onClear: () => void;
}) {
	const map = useMap();
	const onUndoRef = useRef(onUndo);
	const onRedoRef = useRef(onRedo);
	const onReverseRef = useRef(onReverse);
	const onClearRef = useRef(onClear);
	// Keep refs fresh after every render so the Leaflet control never holds stale callbacks.
	useEffect(() => {
		onUndoRef.current = onUndo;
		onRedoRef.current = onRedo;
		onReverseRef.current = onReverse;
		onClearRef.current = onClear;
	});

	useEffect(() => {
		const RoutePlannerCtrl = L.Control.extend({
			onAdd() {
				const container = L.DomUtil.create('div', 'leaflet-bar leaflet-control');

				const undoBtn = L.DomUtil.create('a', '', container);
				undoBtn.title = 'Undo';
				undoBtn.href = '#';
				undoBtn.setAttribute('role', 'button');
				undoBtn.setAttribute('aria-label', 'Undo last change');
				undoBtn.innerHTML = '&#8617;'; // ↩
				L.DomEvent.on(undoBtn, 'click', (e) => {
					L.DomEvent.stopPropagation(e);
					L.DomEvent.preventDefault(e);
					onUndoRef.current();
				});

				const redoBtn = L.DomUtil.create('a', '', container);
				redoBtn.title = 'Redo';
				redoBtn.href = '#';
				redoBtn.setAttribute('role', 'button');
				redoBtn.setAttribute('aria-label', 'Redo last undone change');
				redoBtn.innerHTML = '&#8618;'; // ↪
				L.DomEvent.on(redoBtn, 'click', (e) => {
					L.DomEvent.stopPropagation(e);
					L.DomEvent.preventDefault(e);
					onRedoRef.current();
				});

				const reverseBtn = L.DomUtil.create('a', '', container);
				reverseBtn.title = 'Reverse route';
				reverseBtn.href = '#';
				reverseBtn.setAttribute('role', 'button');
				reverseBtn.setAttribute('aria-label', 'Reverse route');
				reverseBtn.innerHTML = '&#8645;'; // ⇅
				L.DomEvent.on(reverseBtn, 'click', (e) => {
					L.DomEvent.stopPropagation(e);
					L.DomEvent.preventDefault(e);
					onReverseRef.current();
				});

				const clearBtn = L.DomUtil.create('a', '', container);
				clearBtn.title = 'Clear route';
				clearBtn.href = '#';
				clearBtn.setAttribute('role', 'button');
				clearBtn.setAttribute('aria-label', 'Clear route');
				clearBtn.innerHTML = '&#x2715;'; // ✕
				L.DomEvent.on(clearBtn, 'click', (e) => {
					L.DomEvent.stopPropagation(e);
					L.DomEvent.preventDefault(e);
					onClearRef.current();
				});

				return container;
			},
		});

		const ctrl = new RoutePlannerCtrl({ position: 'topleft' });
		ctrl.addTo(map);
		return () => {
			ctrl.remove();
		};
	}, [map]);

	return null;
}

/** Shows a "Finding route…" status badge while the router is working. */
/** After this long, the status says that long or hilly routes take a while. */
const SLOW_ROUTING_S = 4;

/**
 * A spinner over the top of the map while a route is being calculated, with
 * the elapsed time once it takes a while, so a slow route doesn't look like
 * a click that did nothing.
 */
function RoutingStatus({ isRouting, label }: { isRouting: boolean; label: string }) {
	const map = useMap();
	const [elapsed, setElapsed] = useState(0);

	useEffect(() => {
		if (!isRouting) return;
		setElapsed(0);
		const started = Date.now();
		const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
		const container = map.getContainer();
		container.style.cursor = 'progress';
		return () => {
			clearInterval(timer);
			container.style.cursor = 'crosshair';
		};
	}, [map, isRouting]);

	if (!isRouting) return null;
	const slow = elapsed >= SLOW_ROUTING_S;
	return createPortal(
		<Box
			role="status"
			aria-live="polite"
			sx={{
				position: 'absolute',
				top: 12,
				left: '50%',
				transform: 'translateX(-50%)',
				zIndex: 1000,
				pointerEvents: 'none',
				display: 'flex',
				alignItems: 'center',
				gap: 1.25,
				px: 2,
				py: 1,
				borderRadius: 999,
				bgcolor: routeColors.routeLine,
				color: '#fff',
				boxShadow: 3,
				fontSize: 14,
				fontWeight: 500,
				whiteSpace: 'nowrap',
			}}
		>
			<CircularProgress
				size={18}
				thickness={5}
				sx={{
					color: 'inherit',
					// Keep a still ring for reduced motion; the elapsed time
					// still shows that work is going on.
					'@media (prefers-reduced-motion: reduce)': {
						animation: 'none',
						'& circle': { animation: 'none', strokeDasharray: '60px, 200px' },
					},
				}}
			/>
			<span>
				{label}…{slow && ` ${elapsed} s`}
			</span>
			{slow && (
				<Box component="span" sx={{ fontWeight: 400, opacity: 0.85, display: { xs: 'none', sm: 'inline' } }}>
					Long or hilly routes take longer
				</Box>
			)}
		</Box>,
		map.getContainer()
	);
}

/** Changes the map cursor to a crosshair while the route planner is active. */
function MapCursorCrosshair() {
	const map = useMap();

	useEffect(() => {
		const container = map.getContainer();
		container.style.cursor = 'crosshair';
		return () => {
			container.style.cursor = '';
		};
	}, [map]);

	return null;
}

/**
 * Whether a map click really landed on the map itself.  Clicks on a popup
 * button (e.g. "Delete waypoint"), a marker or a map control must not add a
 * waypoint.  The target may also already be gone from the page: deleting a
 * waypoint re-renders and removes its marker and popup while the click is
 * still bubbling up to the map.
 */
function isPlainMapClick(e: L.LeafletMouseEvent): boolean {
	const target = e.originalEvent?.target;
	if (!(target instanceof Element)) return true;
	if (!target.isConnected) return false;
	return !target.closest('.leaflet-popup, .leaflet-marker-icon, .leaflet-control, button, a, input');
}

/** Stable React keys for waypoint markers, so a marker keeps its popup when others are removed. */
function waypointKeys(waypoints: Coord[]): string[] {
	const seen = new Map<string, number>();
	return waypoints.map(({ lat, lon }) => {
		const base = `${lat},${lon}`;
		const n = seen.get(base) ?? 0;
		seen.set(base, n + 1);
		return n === 0 ? base : `${base}#${n}`;
	});
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export default function RoutePlanner({
	setCourse,
	initialCourse,
	popularityRouting = false,
	avoidUnpaved = false,
	fewerTurns = false,
	hills = 'neutral',
	maxGradePct,
	roundTripRequest,
	onRoutingError,
	onNotice,
}: {
	setCourse: (c: CourseData) => void;
	initialCourse?: CourseData | null;
	/** When true, routing calls inject popular intermediate waypoints derived
	 *  from the user's historical ride data. */
	popularityRouting?: boolean;
	/** When true, routes stay off gravel and other unpaved surfaces where possible. */
	avoidUnpaved?: boolean;
	/** When true, routes stay on the same road rather than save a little distance. */
	fewerTurns?: boolean;
	/** Whether routes avoid hills, seek climbs, or just count climbing time. */
	hills?: HillPreference;
	/** Steepest grade to route over, in percent; defaults to one suiting `hills`. */
	maxGradePct?: number;
	/** A new object here makes the planner plan a round trip, or lead the route back to its start. */
	roundTripRequest?: RoundTripRequest | null;
	/** Called with something worth telling the user that isn't an error. */
	onNotice?: (message: string) => void;
	/** Called with a user-facing message when a leg can't be routed. */
	onRoutingError?: (message: string) => void;
}) {
	const [state, dispatch] = useReducer(routePlannerReducer, initialCourse, courseToInitialState);

	// Keep setCourse in a ref so the sync effect never goes stale.
	const setCourseRef = useRef(setCourse);
	useEffect(() => {
		setCourseRef.current = setCourse;
	});

	// Tell the user why a leg fell back to a straight line instead of
	// failing silently.
	const onRoutingErrorRef = useRef(onRoutingError);
	onRoutingErrorRef.current = onRoutingError;
	const onNoticeRef = useRef(onNotice);
	onNoticeRef.current = onNotice;
	const reportRoutingError = (err: unknown, outcome: string) => {
		const reason = err instanceof Error ? err.message : String(err);
		// An expected outcome (e.g. a point far from any road) that the user is
		// told about, not a bug: a warning, so Next.js's dev overlay doesn't
		// present it as a crash.
		console.warn(`Routing failed, ${outcome}: ${reason}`);
		onRoutingErrorRef.current?.(`${reason.replace(/\.?$/, '.')} ${outcome[0].toUpperCase()}${outcome.slice(1)}.`);
	};

	/**
	 * Drop an edit that can't be routed until the page is reloaded, leaving the
	 * route as it was.  The user is told by whoever listens to `onAppUpdated`.
	 * Returns false for other errors.
	 */
	const abandonEdit = (err: unknown): boolean => {
		if (!(err instanceof AppUpdatedError)) return false;
		dispatch({ type: 'SET_ROUTING', value: false });
		return true;
	};

	// Keep a stable ref to state for async drag/click handlers.
	const stateRef = useRef(state);
	useEffect(() => {
		stateRef.current = state;
	});

	// ---------------------------------------------------------------------------
	// Popularity routing: historical GPS points loaded from the ride repository.
	// ---------------------------------------------------------------------------
	const historicalPointsRef = useRef<Coord[]>([]);
	const popularityRoutingRef = useRef(popularityRouting);
	useEffect(() => {
		popularityRoutingRef.current = popularityRouting;
	});

	useEffect(() => {
		if (!popularityRouting) {
			historicalPointsRef.current = [];
			return;
		}

		let cancelled = false;
		rideRepository.ready
			.then(() => {
				if (cancelled) return;
				const rides = rideRepository.findAll();
				historicalPointsRef.current = extractAllGpsPoints(rides.map((e) => e.logger));
			})
			.catch((err) => {
				console.warn('Failed to load historical rides for popularity routing:', err);
			});

		return () => {
			cancelled = true;
		};
	}, [popularityRouting]);

	/**
	 * The point just before the end of `segments[idx]`: where the rider comes
	 * from as they reach waypoint `idx`.  The next leg uses it to ride on
	 * instead of turning back.
	 */
	const approachTo = (segments: Coord[][], idx: number): Coord | undefined => {
		if (idx < 1) return undefined;
		const path = segments.slice(0, idx + 1).flat();
		const end = path[path.length - 1];
		for (let i = path.length - 2; i >= 0; i--) {
			if (path[i].lat !== end.lat || path[i].lon !== end.lon) return path[i];
		}
		return undefined;
	};

	/**
	 * Route between two waypoints, optionally injecting popular intermediate
	 * waypoints when popularity routing is enabled.
	 */
	const routeSegment = async (
		from: Coord,
		to: Coord,
		approach?: Coord,
		extra?: Pick<RouteOptions, 'hills' | 'avoidRoads'>
	): Promise<EleCoord[]> => {
		let waypoints: Coord[] = [from, to];
		if (popularityRoutingRef.current && historicalPointsRef.current.length > 0) {
			const popularWps = getPopularityWaypoints(from, to, historicalPointsRef.current);
			if (popularWps.length > 0) {
				waypoints = [from, ...popularWps, to];
			}
		}
		return getRoute(waypoints, {
			avoidUnpaved: avoidUnpavedRef.current,
			fewerTurns: fewerTurnsRef.current,
			hills: hillsRef.current,
			maxGradePct: maxGradeRef.current,
			approach,
			...extra,
		});
	};

	// Routing preferences apply to legs routed from now on (new waypoints,
	// and legs re-routed by moving or deleting a waypoint). Legs already
	// planned are kept as they are.
	/** Straight lines standing in for the legs being routed, drawn until they're done. */
	const [pendingLegs, setPendingLegs] = useState<Coord[][]>([]);
	/** A newly clicked waypoint, shown until its leg is routed and it's added for real. */
	const [pendingPoint, setPendingPoint] = useState<Coord | null>(null);
	const [planningRoundTrip, setPlanningRoundTrip] = useState(false);
	useEffect(() => {
		if (state.isRouting) return;
		setPendingLegs([]);
		setPendingPoint(null);
		setPlanningRoundTrip(false);
	}, [state.isRouting]);

	const avoidUnpavedRef = useRef(avoidUnpaved);
	const fewerTurnsRef = useRef(fewerTurns);
	const hillsRef = useRef(hills);
	const maxGradeRef = useRef(maxGradePct);
	useEffect(() => {
		avoidUnpavedRef.current = avoidUnpaved;
		fewerTurnsRef.current = fewerTurns;
		hillsRef.current = hills;
		maxGradeRef.current = maxGradePct;
	});

	// Track whether this is the initial mount — skip the first sync so that
	// loading an existing course doesn't mark it as unsaved immediately.
	const isMountedRef = useRef(false);

	// Sync the parent course whenever the accumulated segments change.
	// Elevation is fetched asynchronously and patched in once available.
	const elevationRequestRef = useRef(0);
	const elevationAbortRef = useRef<AbortController | null>(null);

	// Elevation cache: stores previously-fetched elevation keyed by
	// "lat,lon" (rounded to 6 dp).  The reducer's segment data never
	// receives the API-enriched ele values (they flow only to the parent
	// via setCourse), so without this cache every subsequent edit would
	// emit an all-zero elevation profile while waiting for the API.
	const eleCacheRef = useRef<Map<string, number>>(new Map());
	const coordKey = (c: { lat: number; lon: number }) => `${c.lat.toFixed(6)},${c.lon.toFixed(6)}`;

	// Whether the parent currently holds a non-empty course from us.
	const hasEmittedRouteRef = useRef(false);

	useEffect(() => {
		if (!isMountedRef.current) {
			isMountedRef.current = true;
			hasEmittedRouteRef.current = state.segments.length > 0;
			return;
		}
		if (state.segments.length === 0) {
			// Undo can remove the last waypoint; tell the parent the route is gone.
			if (hasEmittedRouteRef.current) {
				elevationAbortRef.current?.abort();
				setCourseRef.current({ tracks: [], routes: [], waypoints: [] });
				hasEmittedRouteRef.current = false;
			}
			return;
		}
		hasEmittedRouteRef.current = true;

		// Abort any in-flight elevation request from a previous render.
		elevationAbortRef.current?.abort();
		const abortCtrl = new AbortController();
		elevationAbortRef.current = abortCtrl;

		// Flatten all segments. Each segment[i>0] already excludes the
		// preceding waypoint (stored via routeCoords.slice(1) in ADD_POINT),
		// so a plain flat() produces the complete, non-duplicated path.
		const fullPath = state.segments.flat();

		// Pre-fill elevation from cache for points the reducer doesn't know.
		const cache = eleCacheRef.current;
		for (const pt of fullPath) {
			if (pt.ele == null) {
				const cached = cache.get(coordKey(pt));
				if (cached !== undefined) pt.ele = cached;
			}
		}

		// Emit immediately with whatever elevation data we already have.
		const emitCourse = (path: EleCoord[]) => {
			setCourseRef.current({
				tracks: [
					{
						segments: [
							{
								trackpoints: path.map(({ lat, lon, ele, surface }) => ({
									lat,
									lon,
									ele: ele ?? 0,
									...(surface && { surface }),
								})),
							},
						],
					},
				],
				routes: [],
				waypoints: [],
			});
		};

		emitCourse(fullPath);

		// Identify points that are missing elevation data.
		const missingIndices = fullPath.map((pt, i) => (pt.ele == null ? i : -1)).filter((i) => i !== -1);

		// If all points already have elevation, nothing to fetch.
		if (missingIndices.length === 0) return;

		// Routed legs come with heights; look up the rest (straight-line legs,
		// imported tracks without heights) in the same elevation tiles.  It's
		// local and cached, so every missing point is looked up directly.
		const requestId = ++elevationRequestRef.current;
		getElevations(missingIndices.map((i) => fullPath[i]))
			.then((elevations) => {
				if (requestId !== elevationRequestRef.current) return;
				if (abortCtrl.signal.aborted) return;

				const enrichedPath: EleCoord[] = fullPath.map((pt) => ({ ...pt }));
				missingIndices.forEach((idx, j) => {
					const ele = elevations[j];
					if (ele != null) enrichedPath[idx].ele = ele;
				});

				// Populate the cache so the next immediate emit already has
				// elevation for these coordinates.
				for (const pt of enrichedPath) {
					if (pt.ele != null) {
						cache.set(coordKey(pt), pt.ele);
					}
				}

				emitCourse(enrichedPath);
			})
			.catch((err) => {
				if (abortCtrl.signal.aborted) return;
				console.warn('Elevation lookup failed, continuing without elevation:', err);
			});

		return () => {
			abortCtrl.abort();
		};
	}, [state.segments]);

	const handleUndo = () => dispatch({ type: 'UNDO' });
	const handleRedo = () => dispatch({ type: 'REDO' });

	const handleReverse = () => {
		const { waypoints, isRouting } = stateRef.current;
		if (isRouting || waypoints.length < 2) return;
		dispatch({ type: 'REVERSE' });
		// The route stays on the same roads, rather than being routed again,
		// so that an imported or hand-shaped route keeps its shape.
		onNoticeRef.current?.('Route reversed on the same roads. Check it for one-way streets before riding outdoors.');
	};

	const handleClear = () => {
		dispatch({ type: 'CLEAR' });
		eleCacheRef.current.clear();
		setCourseRef.current({ tracks: [], routes: [], waypoints: [] });
	};

	/** Re-route the segment bridging the gap left by a deleted waypoint. */
	const handleDeleteWaypoint = async (index: number) => {
		const { waypoints, segments, isRouting } = stateRef.current;
		if (isRouting) return;

		const n = waypoints.length;

		// First, last, or only waypoint: no re-routing needed.
		if (n <= 1 || index === 0 || index === n - 1) {
			dispatch({ type: 'DELETE_WAYPOINT', index });
			return;
		}

		// Middle waypoint: re-route from the previous waypoint to the next one.
		setPendingLegs([[waypoints[index - 1], waypoints[index + 1]]]);
		dispatch({ type: 'SET_ROUTING', value: true });
		let newSegment: EleCoord[];
		try {
			const routeCoords = await routeSegment(
				waypoints[index - 1],
				waypoints[index + 1],
				approachTo(segments, index - 1)
			);
			newSegment = routeCoords.slice(1);
		} catch (err) {
			if (abandonEdit(err)) return;
			reportRoutingError(err, 'drew a straight line instead');
			newSegment = [{ lat: waypoints[index + 1].lat, lon: waypoints[index + 1].lon }];
		}

		dispatch({ type: 'DELETE_WAYPOINT', index, newSegment });
	};

	/** A leg's path without its first point, or a straight line if it can't be routed. */
	const routeOrLine = async (from: Coord, to: Coord, approach?: Coord): Promise<EleCoord[]> => {
		try {
			return (await routeSegment(from, to, approach)).slice(1);
		} catch (err) {
			if (err instanceof AppUpdatedError) throw err;
			reportRoutingError(err, 'drew a straight line instead');
			return [to];
		}
	};

	/**
	 * Route the legs on either side of a waypoint; a side without a neighbour
	 * is left undefined.  `before` is the route up to the previous waypoint.
	 */
	const routeBothSides = async (before: Coord[][], prev: Coord | undefined, wp: Coord, next: Coord | undefined) => {
		setPendingLegs([prev && [prev, wp], next && [wp, next]].filter((leg): leg is Coord[] => !!leg));
		dispatch({ type: 'SET_ROUTING', value: true });
		const prevSegment = prev && (await routeOrLine(prev, wp, approachTo(before, before.length - 1)));
		const nextSegment =
			next && (await routeOrLine(wp, next, prevSegment && approachTo([...before, prevSegment], before.length)));
		return { prevSegment, nextSegment };
	};

	/** Re-route the segments adjacent to a dragged waypoint. */
	const handleMoveWaypoint = async (index: number, newWp: Coord) => {
		const { waypoints, segments, isRouting } = stateRef.current;
		if (isRouting) return;
		try {
			const legs = await routeBothSides(
				segments.slice(0, index),
				waypoints[index - 1],
				newWp,
				waypoints[index + 1]
			);
			dispatch({ type: 'MOVE_WAYPOINT', index, waypoint: newWp, ...legs });
		} catch (err) {
			if (!abandonEdit(err)) throw err;
		}
	};

	/** Add a waypoint pulled out of the route, and route the legs on both sides of it. */
	const handleInsertWaypoint = async (index: number, newWp: Coord) => {
		const { waypoints, segments, isRouting } = stateRef.current;
		if (isRouting) return;
		setPendingPoint(newWp);
		try {
			const { prevSegment, nextSegment } = await routeBothSides(
				segments.slice(0, index),
				waypoints[index - 1],
				newWp,
				waypoints[index]
			);
			dispatch({ type: 'INSERT_WAYPOINT', index, waypoint: newWp, prevSegment, nextSegment });
		} catch (err) {
			if (!abandonEdit(err)) throw err;
		}
	};

	/** Add a waypoint on the route itself, which stays as it is. */
	const handleSplitLeg = (index: number, waypoint: Coord, prevSegment: EleCoord[], nextSegment: EleCoord[]) => {
		if (stateRef.current.isRouting) return;
		dispatch({ type: 'INSERT_WAYPOINT', index, waypoint, prevSegment, nextSegment });
	};

	// Keyboard shortcuts: Ctrl/Cmd+Z → undo; Ctrl/Cmd+Shift+Z or Ctrl+Y → redo.
	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (!(e.ctrlKey || e.metaKey)) return;
			// Leave text fields their own native undo/redo.
			const target = e.target as HTMLElement | null;
			if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
			const key = e.key.toLowerCase();
			if (key === 'z' && !e.shiftKey) {
				e.preventDefault();
				dispatch({ type: 'UNDO' });
			} else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) {
				e.preventDefault();
				dispatch({ type: 'REDO' });
			}
		};
		document.addEventListener('keydown', onKeyDown);
		return () => document.removeEventListener('keydown', onKeyDown);
	}, []);

	const map = useMapEvents({
		click: async (e) => {
			if (!isPlainMapClick(e)) return;
			// Use stateRef to avoid stale-closure issues in async handlers.
			const { isRouting, waypoints, segments } = stateRef.current;
			if (isRouting) return;

			const newWp: Coord = { lat: e.latlng.lat, lon: e.latlng.lng };

			if (waypoints.length === 0) {
				// First waypoint – seed the first segment with a single point.
				dispatch({ type: 'ADD_POINT', waypoint: newWp, segment: [newWp] });
				return;
			}

			const prevWp = waypoints[waypoints.length - 1];
			setPendingLegs([[prevWp, newWp]]);
			setPendingPoint(newWp);
			dispatch({ type: 'SET_ROUTING', value: true });

			try {
				const routeCoords = await routeSegment(prevWp, newWp, approachTo(segments, waypoints.length - 1));
				// Drop the first coordinate (it equals prevWp) to avoid duplication.
				dispatch({ type: 'ADD_POINT', waypoint: newWp, segment: routeCoords.slice(1) });
			} catch (err) {
				if (abandonEdit(err)) return;
				reportRoutingError(err, 'drew a straight line instead');
				dispatch({ type: 'ADD_POINT', waypoint: newWp, segment: [newWp] });
			}
		},
	});

	/** Replace the route with a round trip from its start, or from the middle of the map. */
	const handleRoundTrip = async (target: RoundTripTarget) => {
		const { waypoints, isRouting } = stateRef.current;
		if (isRouting) return;
		const { lat, lng } = map.getCenter().wrap();
		const start = waypoints[0] ?? { lat, lon: lng };
		setPendingPoint(start);
		setPlanningRoundTrip(true);
		dispatch({ type: 'SET_ROUTING', value: true });
		try {
			const trip = await planRoundTrip(start, target, (from, to, { approach, avoidRoads, hills }) =>
				routeSegment(from, to, approach, { avoidRoads, ...(hills && { hills }) })
			);
			dispatch({ type: 'REPLACE_ROUTE', waypoints: trip.waypoints, segments: trip.segments });
			map.fitBounds(L.latLngBounds(trip.segments.flat().map(({ lat, lon }) => [lat, lon])), {
				padding: [32, 32],
			});
			const tooFar = Math.abs(trip.distanceM / target.distanceM - 1) > ROUND_TRIP_OFF_SHARE;
			const climbOffM = target.climbM === undefined ? 0 : Math.abs(trip.climbM - target.climbM);
			if (tooFar || climbOffM > Math.max(50, target.climbM * ROUND_TRIP_OFF_SHARE)) {
				onNoticeRef.current?.('This is the closest round trip found. Create another to try a different way.');
			}
		} catch (err) {
			if (abandonEdit(err)) return;
			reportRoutingError(err, 'no round trip was made');
			dispatch({ type: 'SET_ROUTING', value: false });
		}
	};

	/** Add a leg from the end of the route back to its start. */
	const handleWayBack = async (way: WayBack) => {
		const { waypoints, segments, isRouting } = stateRef.current;
		if (isRouting || waypoints.length < 2) return;
		const start = waypoints[0];
		const end = waypoints[waypoints.length - 1];
		if (haversine([end.lat, end.lon], [start.lat, start.lon]) < AT_START_M) {
			onNoticeRef.current?.('The route already ends at its start.');
			return;
		}

		if (way === 'same') {
			// One leg, so that deleting the end takes the whole way back off again.
			const segment = reverseSegments(segments).flat().slice(1);
			dispatch({ type: 'ADD_POINT', waypoint: start, segment });
			onNoticeRef.current?.(
				'The way back uses the same roads. Check it for one-way streets before riding outdoors.'
			);
			return;
		}

		setPendingLegs([[end, start]]);
		dispatch({ type: 'SET_ROUTING', value: true });
		try {
			// Straight home: no detours for climbs, flat roads, fewer turns or
			// popular roads, and turning round at the end is fine.  Gravel is
			// still avoided if the user wants that.
			const path = await getRoute([end, start], { avoidUnpaved: avoidUnpavedRef.current });
			dispatch({ type: 'ADD_POINT', waypoint: start, segment: path.slice(1) });
		} catch (err) {
			if (abandonEdit(err)) return;
			reportRoutingError(err, 'no way back was added');
			dispatch({ type: 'SET_ROUTING', value: false });
		}
	};

	const handleRequest = (request: RoundTripRequest) =>
		'wayBack' in request ? handleWayBack(request.wayBack) : handleRoundTrip(request.target);

	// Start on each new request, but not on one from before this planner was opened.
	const handleRequestRef = useRef(handleRequest);
	handleRequestRef.current = handleRequest;
	const lastRoundTripRef = useRef(roundTripRequest);
	useEffect(() => {
		if (roundTripRequest === lastRoundTripRef.current) return;
		lastRoundTripRef.current = roundTripRequest;
		if (roundTripRequest) handleRequestRef.current(roundTripRequest);
	}, [roundTripRequest]);

	// Flatten segments into a single [lat, lon][] array for the polyline.
	// Each segment[i>0] already excludes its preceding waypoint, so .flat()
	// produces the complete path without duplicating boundary coordinates.
	const routedPath: [number, number][] = state.segments.flat().map(({ lat, lon }) => [lat, lon]);
	const markerKeys = waypointKeys(state.waypoints);

	return (
		<>
			<MapCursorCrosshair />
			<RoutePlannerControls
				onUndo={handleUndo}
				onRedo={handleRedo}
				onReverse={handleReverse}
				onClear={handleClear}
			/>
			<RoutingStatus
				isRouting={state.isRouting}
				label={planningRoundTrip ? 'Finding a round trip' : 'Finding route'}
			/>
			{pendingLegs.map((leg, i) => (
				<Polyline
					// biome-ignore lint/suspicious/noArrayIndexKey: a short, fixed list redrawn as a whole
					key={i}
					positions={leg.map(({ lat, lon }) => [lat, lon] as [number, number])}
					pathOptions={{ color: routeColors.routeLine, weight: 3, opacity: 0.7, dashArray: '6 8' }}
				/>
			))}
			{pendingPoint && (
				<CircleMarker
					center={[pendingPoint.lat, pendingPoint.lon]}
					// radius is missing from react-leaflet's CircleMarkerProps typings.
					{...({ radius: 7 } as object)}
					pathOptions={{ color: routeColors.routeLine, weight: 3, fillColor: '#fff', fillOpacity: 1 }}
				/>
			)}

			{routedPath.length > 1 && (
				<Polyline
					positions={routedPath}
					pathOptions={{ color: routeColors.routeLine, weight: 4, opacity: 0.85 }}
				/>
			)}
			<RouteInserter
				segments={state.segments}
				waypoints={state.waypoints}
				disabled={state.isRouting}
				onSplit={handleSplitLeg}
				onInsert={handleInsertWaypoint}
			/>

			{state.waypoints.map(({ lat, lon }, i) => {
				const isStart = i === 0;
				const isEnd = i === state.waypoints.length - 1;
				const type = isStart ? 'start' : isEnd ? 'end' : 'via';
				const label = isStart ? 'Start' : isEnd ? 'End' : `Waypoint ${i + 1}`;
				// draggable and icon are not in react-leaflet's MarkerProps typings.
				const markerProps = {
					position: [lat, lon] as [number, number],
					draggable: true,
					icon: createWaypointIcon(type),
					eventHandlers: {
						dragend: (e: { target: L.Marker }) => {
							const latlng = e.target.getLatLng();
							handleMoveWaypoint(i, { lat: latlng.lat, lon: latlng.lng });
						},
					},
				};
				return (
					<Marker key={markerKeys[i]} {...markerProps}>
						<Tooltip>{label}</Tooltip>
						<Popup>
							<div style={{ textAlign: 'center', minWidth: 100 }}>
								<div style={{ marginBottom: 8, fontWeight: 500, fontSize: 13 }}>{label}</div>
								{/* red.A400 (#ff1744) — matches the project's error accent token */}
								<button
									type="button"
									onClick={(e) => {
										e.stopPropagation();
										map.closePopup();
										handleDeleteWaypoint(i);
									}}
									style={{
										background: '#ff1744',
										color: '#fff',
										border: 'none',
										borderRadius: 4,
										padding: '4px 12px',
										cursor: 'pointer',
										fontWeight: 500,
										fontSize: 12,
									}}
								>
									Delete waypoint
								</button>
							</div>
						</Popup>
					</Marker>
				);
			})}
		</>
	);
}

export type RoutePlannerArg = Parameters<typeof RoutePlanner>[0];
