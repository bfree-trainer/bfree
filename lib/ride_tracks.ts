// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import type { RideEntry } from 'lib/orm';

/** The GPS track of each ride as [lat, lon] pairs; rides without GPS are left out. */
export function rideTracks(rides: readonly RideEntry[]): [number, number][][] {
	return rides
		.map((ride) =>
			ride.logger
				.getLaps()
				.flatMap((lap) => lap.trackPoints)
				.filter(
					(tp) => tp.position && typeof tp.position.lat === 'number' && typeof tp.position.lon === 'number'
				)
				.map((tp) => [tp.position.lat, tp.position.lon] as [number, number])
		)
		.filter((positions) => positions.length > 0);
}
