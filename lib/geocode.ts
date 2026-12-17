// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Looks up places and addresses by name with Nominatim, OpenStreetMap's
 * search service (NEXT_PUBLIC_GEOCODER_URL).
 *
 * The text typed is sent to that service, so only search when the user asks
 * for it, never while they're typing; the public server doesn't allow the
 * latter either (https://operations.osmfoundation.org/policies/nominatim/).
 */

export type Place = {
	id: string;
	/** Short name, e.g. of a street or town. */
	name: string;
	/** The rest of the address. */
	address: string;
	lat: number;
	lon: number;
	/** The area it covers. */
	bounds?: { s: number; w: number; n: number; e: number };
};

type NominatimPlace = {
	place_id: number;
	name?: string;
	display_name: string;
	lat: string;
	lon: string;
	/** South, north, west, east. */
	boundingbox?: [string, string, string, string];
};

const MAX_RESULTS = 6;
const TIMEOUT_MS = 15_000;

function toPlace(p: NominatimPlace): Place {
	const parts = p.display_name.split(', ');
	// House numbers have no name, and come before the street or after it.
	const nameParts = p.name ? p.name.split(', ').length : /^\d/.test(parts[0]) ? 2 : 1;
	const [s, n, w, e] = p.boundingbox?.map(Number) ?? [];
	return {
		id: String(p.place_id),
		name: p.name || parts.slice(0, nameParts).join(' '),
		address: (p.name && !p.display_name.startsWith(p.name) ? parts : parts.slice(nameParts)).join(', '),
		lat: Number(p.lat),
		lon: Number(p.lon),
		...(p.boundingbox && { bounds: { s, w, n, e } }),
	};
}

/**
 * Find places by name or address, best match first.  Places within `near`,
 * the area on the map, are preferred.
 *
 * @throws Error if the search service can't be reached, or when aborted.
 */
export async function searchPlaces(
	query: string,
	near?: { s: number; w: number; n: number; e: number },
	signal?: AbortSignal
): Promise<Place[]> {
	const url = new URL(process.env.NEXT_PUBLIC_GEOCODER_URL);
	url.searchParams.set('q', query);
	url.searchParams.set('format', 'jsonv2');
	url.searchParams.set('limit', String(MAX_RESULTS));
	if (near) {
		// Rounded outwards to about a kilometre: precise enough to prefer
		// places nearby, and never an empty area, which is refused.
		const down = (v: number) => (Math.floor(v * 100) / 100).toFixed(2);
		const up = (v: number) => (Math.ceil(v * 100) / 100).toFixed(2);
		url.searchParams.set('viewbox', [down(near.w), up(near.n), up(near.e), down(near.s)].join(','));
	}
	const timeout = AbortSignal.timeout(TIMEOUT_MS);
	const res = await fetch(url, {
		// Don't leave a record of searches in the browser.  The service
		// worker doesn't store requests marked this way either.
		cache: 'no-store',
		signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
	});
	if (!res.ok) throw new Error(`The search service answered with status ${res.status}.`);
	return ((await res.json()) as NominatimPlace[]).map(toPlace);
}
