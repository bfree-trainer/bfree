// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import type L from 'leaflet';
import type { Coord, RoadSurface } from 'lib/gpx_parser';
import { routeColors } from 'lib/tokens';
import { useEffect, useRef, useState } from 'react';
import { CircleMarker, Polyline, useMap } from 'react-leaflet';

type EleCoord = Coord & { ele?: number; surface?: RoadSurface };

/** Width of the invisible line that catches the pointer, px: wide enough for a finger. */
const HIT_WIDTH = 24;
/** The pointer has to move this far for a press on the route to be a drag, px. */
const DRAG_THRESHOLD = 4;

/** A leg's full path: the end of the previous segment, which segments omit, and its own points. */
function legPath(segments: EleCoord[][], index: number): EleCoord[] {
	const before = segments[index - 1];
	return [...before.slice(-1), ...segments[index]];
}

/** The spot on a path nearest to a position, and the path before and after it. */
function splitPath(map: L.Map, path: EleCoord[], at: L.LatLng) {
	const target = map.latLngToLayerPoint(at);
	let best = { i: 0, t: 0, d: Infinity };
	let a = map.latLngToLayerPoint([path[0].lat, path[0].lon]);
	for (let i = 0; i + 1 < path.length; i++) {
		const b = map.latLngToLayerPoint([path[i + 1].lat, path[i + 1].lon]);
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const len2 = dx * dx + dy * dy;
		const t = len2 > 0 ? Math.max(0, Math.min(1, ((target.x - a.x) * dx + (target.y - a.y) * dy) / len2)) : 0;
		const d = Math.hypot(a.x + t * dx - target.x, a.y + t * dy - target.y);
		if (d < best.d) best = { i, t, d };
		a = b;
	}
	const { i, t } = best;
	const from = path[i];
	const to = path[i + 1] ?? from;
	const point: EleCoord = {
		lat: from.lat + t * (to.lat - from.lat),
		lon: from.lon + t * (to.lon - from.lon),
		...(from.ele != null && to.ele != null && { ele: from.ele + t * (to.ele - from.ele) }),
		...(to.surface && { surface: to.surface }),
	};
	// As everywhere in the planner, a segment omits the point it starts from.
	return { point, before: [...path.slice(1, i + 1), point], after: path.slice(i + 1) };
}

/**
 * Lets the user add waypoints in the middle of a route: pressing the route
 * and dragging pulls a new waypoint out of it, and clicking (or tapping)
 * adds one on the spot.
 */
export default function RouteInserter({
	segments,
	waypoints,
	disabled,
	onSplit,
	onInsert,
}: {
	segments: EleCoord[][];
	waypoints: Coord[];
	disabled: boolean;
	/** Add a waypoint on the route at `index`, dividing the leg there into two. */
	onSplit: (index: number, waypoint: Coord, prevSegment: EleCoord[], nextSegment: EleCoord[]) => void;
	/** Add a waypoint off the route at `index`; the legs on both sides need routing. */
	onInsert: (index: number, waypoint: Coord) => void;
}) {
	const map = useMap();
	/** Where a waypoint would be added, while the pointer is on the route. */
	const [hover, setHover] = useState<Coord | null>(null);
	const [drag, setDrag] = useState<{ index: number; at: Coord } | null>(null);
	const stopDragRef = useRef<(() => void) | null>(null);

	useEffect(() => () => stopDragRef.current?.(), []);
	useEffect(() => {
		if (disabled) setHover(null);
	}, [disabled]);

	const startDrag = (index: number, e: L.LeafletMouseEvent) => {
		const down = e.originalEvent;
		if (disabled || down.button !== 0) return;
		const container = map.getContainer();
		const couldPan = map.dragging.enabled();
		// Pull on the route: don't pan the map or select text.
		map.dragging.disable();
		down.preventDefault();
		let moved = false;

		const onMove = (ev: MouseEvent) => {
			if (!moved && Math.hypot(ev.clientX - down.clientX, ev.clientY - down.clientY) < DRAG_THRESHOLD) return;
			moved = true;
			const { lat, lng } = map.mouseEventToLatLng(ev);
			setHover(null);
			setDrag({ index, at: { lat, lon: lng } });
		};
		const stop = () => {
			document.removeEventListener('mousemove', onMove);
			document.removeEventListener('mouseup', onUp);
			document.removeEventListener('keydown', onKeyDown);
			if (couldPan) map.dragging.enable();
			stopDragRef.current = null;
			setDrag(null);
		};
		// The browser follows a drag with a click, which would add a waypoint at
		// the end of the route.
		const swallowClick = () => {
			const onClick = (ev: MouseEvent) => ev.stopPropagation();
			window.addEventListener('click', onClick, { capture: true, once: true });
			setTimeout(() => window.removeEventListener('click', onClick, { capture: true }), 0);
		};
		const onUp = (ev: MouseEvent) => {
			stop();
			if (!moved) return; // a click, handled as such
			swallowClick();
			// Letting go outside the map cancels.
			if (!(ev.target instanceof Node) || !container.contains(ev.target)) return;
			const { lat, lng } = map.mouseEventToLatLng(ev);
			onInsert(index, { lat, lon: lng });
		};
		const onKeyDown = (ev: KeyboardEvent) => {
			if (ev.key !== 'Escape') return;
			stop();
			// The button is still down: the click comes when it's released.
			document.addEventListener('mouseup', swallowClick, { once: true });
		};
		document.addEventListener('mousemove', onMove);
		document.addEventListener('mouseup', onUp);
		document.addEventListener('keydown', onKeyDown);
		stopDragRef.current = stop;
	};

	const handle = drag?.at ?? hover;
	const neighbours = drag && [waypoints[drag.index - 1], drag.at, waypoints[drag.index]];

	return (
		<>
			{segments.slice(1).map((_, i) => {
				const index = i + 1;
				const path = legPath(segments, index);
				return (
					<Polyline
						key={index}
						positions={path.map(({ lat, lon }) => [lat, lon] as [number, number])}
						pathOptions={{ weight: HIT_WIDTH, opacity: 0 }}
						// Keep the map from also taking these as its own clicks.
						{...({ bubblingMouseEvents: false } as object)}
						eventHandlers={{
							mousemove: (e: L.LeafletMouseEvent) => {
								if (!disabled && !drag) setHover(splitPath(map, path, e.latlng).point);
							},
							mouseout: () => setHover(null),
							mousedown: (e: L.LeafletMouseEvent) => startDrag(index, e),
							click: (e: L.LeafletMouseEvent) => {
								if (disabled) return;
								const { point, before, after } = splitPath(map, path, e.latlng);
								setHover(null);
								onSplit(index, { lat: point.lat, lon: point.lon }, before, after);
							},
						}}
					/>
				);
			})}
			{neighbours && (
				<Polyline
					positions={neighbours.map(({ lat, lon }) => [lat, lon] as [number, number])}
					// interactive is missing from react-leaflet's PolylineProps typings.
					{...({ interactive: false } as object)}
					pathOptions={{ color: routeColors.routeLine, weight: 3, opacity: 0.7, dashArray: '6 8' }}
				/>
			)}
			{handle && (
				<CircleMarker
					center={[handle.lat, handle.lon]}
					// radius is missing from react-leaflet's CircleMarkerProps typings.
					{...({ radius: 7, interactive: false } as object)}
					pathOptions={{ color: routeColors.routeLine, weight: 3, fillColor: '#fff', fillOpacity: 1 }}
				/>
			)}
		</>
	);
}
