// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconTerrain from '@mui/icons-material/Terrain';
import Box from '@mui/material/Box';
import RecordCard, { recordFont, recordNumberSx } from 'components/record/RecordCard';
import { type CoursePath, climbAhead, gradeAt } from 'lib/course_path';
import { useGlobalState } from 'lib/global';
import { smartDistanceUnitFormat } from 'lib/units';

/** The grade under the rider, and the climb they're on or the next one. */
export default function GradientCard({ path, atM }: { path: CoursePath; atM: number }) {
	const [unitDistance] = useGlobalState('unitDistance');
	const distance = (m: number) => smartDistanceUnitFormat(unitDistance, m);

	const finished = atM >= path.totalM;
	// Adding 0 turns -0 into 0.
	const grade = Math.round(gradeAt(path, atM) * 10) / 10 + 0;
	const ahead = climbAhead(path, atM);

	let note: string;
	if (finished) {
		note = 'Course complete. Flat road until you end the ride.';
	} else if (!ahead) {
		note = path.climbs.length > 0 ? 'No more climbs' : 'No climbs on this course';
	} else if (ahead.onIt) {
		note = `${distance(ahead.climb.endM - atM)} to the top`;
	} else {
		note = `Climb in ${distance(ahead.climb.startM - atM)}: ${distance(
			ahead.climb.endM - ahead.climb.startM
		)} at ${ahead.climb.gradePct.toFixed(1)}%`;
	}

	return (
		<RecordCard title="Gradient" icon={IconTerrain} iconColor="primary.main">
			<Box sx={{ ...recordNumberSx, fontSize: recordFont.hero }}>
				{grade.toFixed(1).replace('-', '−')}
				<Box
					component="span"
					sx={{ fontSize: '0.36em', fontWeight: 600, letterSpacing: 0, ml: '0.3em', color: 'text.secondary' }}
				>
					%
				</Box>
			</Box>
			<Box sx={{ mt: '0.35em', fontSize: recordFont.small, fontWeight: 600, lineHeight: 1.25 }}>{note}</Box>
		</RecordCard>
	);
}
