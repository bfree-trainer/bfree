// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import IconTimelapse from '@mui/icons-material/Timelapse';
import { getElapsedTimeStr } from 'lib/format';
import { useGlobalState } from 'lib/global';
import { smartDistanceUnitFormat } from 'lib/units';
import RecordCard, { recordFont } from 'components/record/RecordCard';

function RideStat({ label, value, lapValue }: { label: string; value: string; lapValue: string }) {
	return (
		<Box component="dl" sx={{ m: 0, minWidth: 0, fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}>
			<Box component="dt" sx={{ fontSize: recordFont.small, color: 'text.secondary' }}>
				{label}
			</Box>
			<Box
				component="dd"
				sx={{
					m: 0,
					fontSize: recordFont.heroPair,
					fontWeight: 700,
					whiteSpace: 'nowrap',
					overflow: 'hidden',
					textOverflow: 'ellipsis',
				}}
			>
				{value}
			</Box>
			<Box component="dt" sx={{ fontSize: recordFont.small, color: 'text.secondary', display: 'inline' }}>
				Lap{' '}
			</Box>
			<Box component="dd" sx={{ m: 0, fontSize: recordFont.small, fontWeight: 500, display: 'inline' }}>
				{lapValue}
			</Box>
		</Box>
	);
}

export default function Ride() {
	const distanceUnit = useGlobalState('unitDistance')[0];
	const [elapsedTime] = useGlobalState('elapsedTime');
	const [elapsedLapTime] = useGlobalState('elapsedLapTime');
	const [rideDistance] = useGlobalState('rideDistance');
	const [lapDistance] = useGlobalState('lapDistance');

	return (
		<RecordCard title="Time & Distance" icon={IconTimelapse}>
			<Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: 1 }}>
				<RideStat
					label="Time"
					value={getElapsedTimeStr(elapsedTime)}
					lapValue={getElapsedTimeStr(elapsedLapTime)}
				/>
				<RideStat
					label="Distance"
					value={smartDistanceUnitFormat(distanceUnit, rideDistance)}
					lapValue={smartDistanceUnitFormat(distanceUnit, lapDistance)}
				/>
			</Box>
		</RecordCard>
	);
}
