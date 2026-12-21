// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Place } from 'lib/geocode';
import { useEffect } from 'react';
import { Marker, Tooltip, useMap } from 'react-leaflet';
import { createMarkerIcon } from './Marker';

/** Closest zoom when going to a place, so a single house still shows its surroundings. */
const MAX_ZOOM = 16;

/** Moves the map to a place that was searched for and marks it. */
export default function PlacePin({ place, animate = true }: { place: Place; animate?: boolean }) {
	const map = useMap();
	useEffect(() => {
		const { s, w, n, e } = place.bounds ?? { s: place.lat, w: place.lon, n: place.lat, e: place.lon };
		map.fitBounds(
			[
				[s, w],
				[n, e],
			],
			{ maxZoom: MAX_ZOOM, animate }
		);
	}, [map, place, animate]);

	// Not interactive: a click goes to the map below, so that a waypoint can
	// be added right at the place.
	const markerProps = {
		position: [place.lat, place.lon] as [number, number],
		icon: createMarkerIcon(),
		interactive: false,
		keyboard: false,
	};
	return (
		<Marker key={place.id} {...markerProps}>
			<Tooltip {...({ permanent: true, direction: 'bottom' } as object)}>{place.name}</Tooltip>
		</Marker>
	);
}

export type PlacePinArg = Parameters<typeof PlacePin>[0];
