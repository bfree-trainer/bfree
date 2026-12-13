// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Coord } from '../gpx_parser';

/**
 * Get a routed path between two or more waypoints using OSRM with the bicycle
 * profile.  The bicycle profile respects one-way streets and prefers bike
 * lanes based on OpenStreetMap data.
 *
 * Only used when NEXT_PUBLIC_OSRM_BASE_URL points to a self-hosted OSRM
 * instance (https://project-osrm.org/); by default Bfree routes locally.
 * Don't point this at the public demo server: it's rate limited and not meant
 * for applications.
 *
 * @param baseUrl - OSRM route service base URL, e.g. `https://osrm.example.org/route/v1`.
 * @param waypoints - At least two coordinates to route between.
 * @returns Array of route coordinates (including all intermediate points).
 * @throws Error if the routing request fails or returns no routes.
 */
export async function getOsrmRoute(baseUrl: string, waypoints: Coord[]): Promise<Coord[]> {
	if (waypoints.length < 2) {
		return waypoints;
	}

	const coords = waypoints.map(({ lat, lon }) => `${lon},${lat}`).join(';');
	const url = `${baseUrl}/bicycle/${coords}?overview=full&geometries=geojson`;

	const response = await fetch(url);
	if (!response.ok) {
		throw new Error(`OSRM routing request failed: ${response.status} ${response.statusText}`);
	}

	const data = await response.json();
	if (data.code !== 'Ok' || !data.routes?.length) {
		throw new Error(`OSRM routing failed: ${data.message ?? data.code}`);
	}

	return (data.routes[0].geometry.coordinates as [number, number][]).map(([lon, lat]) => ({
		lat,
		lon,
	}));
}
