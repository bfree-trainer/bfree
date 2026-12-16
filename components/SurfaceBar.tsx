// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useGlobalState } from 'lib/global';
import { type SurfaceLengths, wholePercentages } from 'lib/surfaces';
import { routeColors } from 'lib/tokens';
import { smartDistanceUnitFormat } from 'lib/units';

const COLOR = routeColors.routeLine;

/** One colour, told apart by pattern: solid, striped and hollow. */
const SURFACES = [
	{ key: 'paved', label: 'Paved', background: COLOR },
	{
		key: 'unpaved',
		label: 'Unpaved',
		background: `repeating-linear-gradient(90deg, ${COLOR} 0 2px, transparent 2px 5px)`,
	},
	{ key: 'unknown', label: 'Not specified', background: 'transparent' },
] as const;

/** How much of a route is paved, unpaved, or on roads whose surface isn't mapped. */
export default function SurfaceBar({ lengths }: { lengths: SurfaceLengths }) {
	const [unitDistance] = useGlobalState('unitDistance');
	const percentages = wholePercentages(SURFACES.map(({ key }) => lengths[key]));
	const parts = SURFACES.map((surface, i) => {
		const length = lengths[surface.key];
		return {
			...surface,
			length,
			percentage: length > 0 && percentages[i] === 0 ? '<1%' : `${percentages[i]}%`,
			distance: smartDistanceUnitFormat(unitDistance, length),
		};
	});

	return (
		<>
			{/* The legend below says the same in words. */}
			<Box aria-hidden sx={{ display: 'flex', gap: '2px', mb: 1 }}>
				{parts
					.filter(({ length }) => length > 0)
					.map(({ key, label, length, distance, background }) => (
						<Tooltip key={key} title={`${label}: ${distance}`} placement="top" enterTouchDelay={0}>
							{/* Taller than the bar it shows, to be easier to point at. */}
							<Box sx={{ flex: `${length} 1 0`, minWidth: 8, py: 1 }}>
								<Box sx={{ height: 10, border: `2px solid ${COLOR}`, background }} />
							</Box>
						</Tooltip>
					))}
			</Box>
			<Box
				component="ul"
				sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2, rowGap: 0.5, m: 0, p: 0, listStyle: 'none' }}
			>
				{parts.map(({ key, label, percentage, background }) => (
					<Box component="li" key={key} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
						<Box
							aria-hidden
							sx={{ width: 14, height: 14, flexShrink: 0, border: `2px solid ${COLOR}`, background }}
						/>
						<Typography variant="body2" component="span">
							<strong>{percentage}</strong> {label}
						</Typography>
					</Box>
				))}
			</Box>
		</>
	);
}
