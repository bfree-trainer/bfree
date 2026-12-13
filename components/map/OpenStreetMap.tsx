// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

'use client';
import Box from '@mui/material/Box';
import { type ReactNode, useEffect, useRef } from 'react';
import { MapContainer, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';

// Intercept trackpad pinch gestures (wheel + ctrlKey) so the browser does not
// zoom the page viewport.  On macOS/Edge/Chrome a two-finger pinch is delivered
// as a wheel event with ctrlKey=true; touch-action:none only covers pointer/touch
// events, so we need a separate non-passive wheel handler.
//
// Leaflet's default wheelPxPerZoomLevel is 60: accumulate that many pixels of
// delta before stepping one zoom level.  Using a ref accumulator (rather than
// adding a tiny fraction each event) means we never lose progress to integer
// snapping — map.getZoom() always returns a snapped integer, so tiny per-event
// deltas would never accumulate if we re-read it every time.
const WHEEL_PX_PER_ZOOM_LEVEL = 60;

function PinchZoomHandler() {
	const map = useMap();
	const accRef = useRef(0);
	useEffect(() => {
		const container = map.getContainer();
		const onWheel = (e: WheelEvent) => {
			if (e.ctrlKey) {
				e.preventDefault();
				e.stopPropagation();
				accRef.current -= e.deltaY; // negative deltaY = zoom in
				const steps = Math.trunc(accRef.current / WHEEL_PX_PER_ZOOM_LEVEL);
				if (steps !== 0) {
					accRef.current -= steps * WHEEL_PX_PER_ZOOM_LEVEL;
					const newZoom = map.getZoom() + steps;
					map.setZoom(Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), newZoom)));
				}
			}
		};
		container.addEventListener('wheel', onWheel, { passive: false });
		return () => container.removeEventListener('wheel', onWheel);
	}, [map]);
	return null;
}

const OpenStreetMap = ({
	children,
	center,
	width,
	height,
	setMap,
	ariaLabel,
	scrollWheelZoom = false,
}: {
	children?: ReactNode;
	center: number[];
	width: string;
	height: string;
	setMap: any;
	ariaLabel?: string;
	/**
	 * Zoom with the mouse wheel / two-finger scroll.  Off by default so maps
	 * embedded in scrolling pages don't trap the page scroll; turn it on for
	 * full-screen map views.
	 */
	scrollWheelZoom?: boolean;
}) => {
	return (
		<Box role="region" aria-label={ariaLabel || 'Map'} sx={{ isolation: 'isolate', width, height }}>
			<MapContainer
				style={{
					width: '100%',
					height: '100%',
					touchAction: 'none',
				}}
				// @ts-expect-error
				center={center}
				zoom={13}
				scrollWheelZoom={scrollWheelZoom}
				wheelPxPerZoomLevel={120}
				touchZoom={true}
				ref={setMap}
			>
				{/* Leaflet's own wheel handler already covers trackpad pinch (ctrl+wheel). */}
				{!scrollWheelZoom && <PinchZoomHandler />}
				<TileLayer
					// @ts-expect-error
					attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
					url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
				/>
				{children}
			</MapContainer>
		</Box>
	);
};

export type OpenStreetMapArg = Parameters<typeof OpenStreetMap>[0];
export default OpenStreetMap;
