// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { routeColors } from 'lib/tokens';
import { useEffect, useMemo, useRef } from 'react';
import { CircleMarker, Polyline, useMap, useMapEvents } from 'react-leaflet';

type LatLon = [number, number];

/** After the rider moves the map, it stays put for this long before following them again. */
const FOLLOW_AGAIN_MS = 10_000;
const ZOOM = 15;

/** The route with the ridden part dimmed, and a map that follows the rider along it. */
export default function RideProgress({
	route,
	passed,
	position,
}: {
	route: LatLon[];
	/** How many points of the route are behind the rider. */
	passed: number;
	position: LatLon;
}) {
	const map = useMap();
	const movedAtRef = useRef(0);
	useMapEvents({
		dragstart: () => {
			movedAtRef.current = Date.now();
		},
	});

	const [lat, lon] = position;
	const zoomedRef = useRef(false);
	useEffect(() => {
		if (!zoomedRef.current) {
			zoomedRef.current = true;
			map.setView([lat, lon], ZOOM, { animate: false });
		} else if (Date.now() - movedAtRef.current > FOLLOW_AGAIN_MS) {
			map.panTo([lat, lon], { animate: false });
		}
	}, [map, lat, lon]);

	// The map keeps its old size when its card changes size, e.g. on rotation.
	useEffect(() => {
		const observer = new ResizeObserver(() => map.invalidateSize());
		observer.observe(map.getContainer());
		return () => observer.disconnect();
	}, [map]);

	const ridden = useMemo<LatLon[]>(() => [...route.slice(0, passed), [lat, lon]], [route, passed, lat, lon]);
	const finish = route[route.length - 1];

	return (
		<>
			<Polyline positions={route} pathOptions={{ color: routeColors.routeLine, weight: 6, interactive: false }} />
			<Polyline positions={ridden} pathOptions={{ color: routeColors.ridden, weight: 6, interactive: false }} />
			<CircleMarker
				center={finish}
				// @ts-expect-error
				radius={7}
				pathOptions={{ color: '#fff', weight: 2, fillColor: routeColors.end, fillOpacity: 1 }}
			/>
			<CircleMarker
				center={position}
				// @ts-expect-error
				radius={11}
				pathOptions={{ color: '#fff', weight: 4, fillColor: routeColors.routeLine, fillOpacity: 1 }}
			/>
		</>
	);
}

export type RideProgressArg = Parameters<typeof RideProgress>[0];
