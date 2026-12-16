// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type { Climb } from 'lib/climbs';
import { useGlobalState } from 'lib/global';
import { climbColors } from 'lib/tokens';
import { smartDistanceUnitFormat } from 'lib/units';
import { useState } from 'react';

/** A longer list starts out collapsed to this many climbs. */
const MAX_COLLAPSED = 5;

function categoryName(category: Climb['category']): string {
	if (!category) return 'Uncategorised climb';
	return category === 'HC' ? 'Beyond category climb' : `Category ${category} climb`;
}

/** The climbs on a route, in riding order. */
export default function ClimbList({ climbs }: { climbs: readonly Climb[] }) {
	const [unitDistance] = useGlobalState('unitDistance');
	const [expanded, setExpanded] = useState(false);
	if (climbs.length === 0) return null;

	const collapsible = climbs.length > MAX_COLLAPSED;
	const shown = collapsible && !expanded ? climbs.slice(0, MAX_COLLAPSED) : climbs;
	const distance = (m: number) => smartDistanceUnitFormat(unitDistance, m);

	return (
		<Box sx={{ mt: 1.5 }}>
			<Box
				component="ul"
				aria-label="Climbs"
				sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', rowGap: 1.25 }}
			>
				{shown.map((climb) => (
					<Box component="li" key={climb.startM} sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
						<Box
							role="img"
							aria-label={categoryName(climb.category)}
							sx={{
								flex: 'none',
								width: 32,
								height: 32,
								borderRadius: 1,
								display: 'grid',
								placeItems: 'center',
								bgcolor: climbColors[climb.category ?? 'none'],
								color: '#fff',
								fontSize: 14,
								fontWeight: 700,
							}}
						>
							{climb.category ?? '–'}
						</Box>
						<Box sx={{ minWidth: 0 }}>
							<Typography variant="body2" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
								{distance(climb.endM - climb.startM)} at {climb.gradePct.toFixed(1)}%
							</Typography>
							<Typography variant="caption" color="text.secondary" component="div">
								{Math.round(climb.gainM)} m up,{' '}
								{climb.startM < 50 ? 'from the start' : `starts at ${distance(climb.startM)}`}
							</Typography>
						</Box>
					</Box>
				))}
			</Box>
			{collapsible && (
				<Button
					size="small"
					onClick={() => setExpanded(!expanded)}
					aria-expanded={expanded}
					sx={{ mt: 0.5, ml: -0.5, '@media (pointer: coarse)': { minHeight: 48 } }}
				>
					{expanded ? 'Show fewer' : `Show all ${climbs.length} climbs`}
				</Button>
			)}
		</Box>
	);
}
