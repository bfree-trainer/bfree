// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

'use client';
import type { LatLngBoundsExpression } from 'leaflet';
import { useEffect } from 'react';
import { Pane, Polyline, useMap } from 'react-leaflet';

/**
 * Renders all ride tracks as semi-transparent polylines so that
 * frequently ridden routes appear more vivid — a simple heatmap effect.
 */
export default function RideHeatmapLayer({
	tracks,
	fitBounds = true,
	color = '#1976D2',
	weight = 3,
	opacity = 0.35,
}: {
	tracks: [number, number][][];
	/** Zoom the map to show all tracks. Off where the map view belongs to something else. */
	fitBounds?: boolean;
	color?: string;
	/** Line width in pixels. */
	weight?: number;
	/** Per-track opacity; overlapping tracks build up to a stronger colour. */
	opacity?: number;
}) {
	const map = useMap();

	useEffect(() => {
		if (!map || !fitBounds || tracks.length === 0) return;

		const allPositions: [number, number][] = tracks.flat();
		if (allPositions.length === 0) return;

		let minLat = allPositions[0][0];
		let maxLat = allPositions[0][0];
		let minLon = allPositions[0][1];
		let maxLon = allPositions[0][1];
		for (const [lat, lon] of allPositions) {
			if (lat < minLat) minLat = lat;
			if (lat > maxLat) maxLat = lat;
			if (lon < minLon) minLon = lon;
			if (lon > maxLon) maxLon = lon;
		}
		const bounds: LatLngBoundsExpression = [
			[minLat, minLon],
			[maxLat, maxLon],
		];
		map.fitBounds(bounds, { padding: [24, 24] });
	}, [map, fitBounds, tracks]);

	// Own pane below the default overlay pane (z-index 400), so routes and
	// courses always draw on top of the heatmap whichever was added first.
	return (
		<Pane name="ride-heatmap" style={{ zIndex: 350 }}>
			{tracks.map((positions, i) => {
				// Build a stable key from the index and the first coordinate so React
				// can identify each track even if the list is re-ordered.
				const firstPt = positions[0];
				const key = firstPt ? `${i}_${firstPt[0]}_${firstPt[1]}` : `${i}`;
				return (
					<Polyline
						key={key}
						positions={positions}
						// Not interactive, so clicks reach the map (e.g. to add route waypoints).
						// react-leaflet passes this Leaflet option through but doesn't type it.
						{...({ interactive: false } as object)}
						pathOptions={{ color, weight, opacity }}
					/>
				);
			})}
		</Pane>
	);
}

export type RideHeatmapLayerArgs = Parameters<typeof RideHeatmapLayer>[0];
