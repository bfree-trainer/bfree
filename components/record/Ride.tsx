// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import IconTimelapse from '@mui/icons-material/Timelapse';
import { getElapsedTimeStr } from 'lib/format';
import { useGlobalState } from 'lib/global';
import { smartDistanceUnitFormat } from 'lib/units';
import RecordCard, { recordFont, recordInlineLabelSx, recordNumberSx } from 'components/record/RecordCard';

function RideStat({ label, value, lapValue }: { label: string; value: string; lapValue: string }) {
	return (
		<Box
			component="dl"
			sx={{
				m: 0,
				minWidth: 0,
				display: 'grid',
				gridTemplateColumns: 'auto minmax(0, 1fr)',
				alignItems: 'baseline',
				columnGap: '0.4em',
				fontVariantNumeric: 'tabular-nums',
				'& dt': { ...recordInlineLabelSx, fontSize: `calc(${recordFont.small} * 0.8)` },
				'& dd': { m: 0 },
			}}
		>
			<Box component="dt" sx={{ gridColumn: '1 / -1' }}>
				{label}
			</Box>
			<Box component="dd" sx={{ ...recordNumberSx, gridColumn: '1 / -1', fontSize: recordFont.heroPair }}>
				{value}
			</Box>
			<dt>Lap</dt>
			<Box component="dd" sx={{ fontSize: recordFont.small, fontWeight: 600, whiteSpace: 'nowrap' }}>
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
		<RecordCard title="Ride" icon={IconTimelapse} iconColor="primary.main">
			<Box
				sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: 1.5, rowGap: 0.5 }}
			>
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
