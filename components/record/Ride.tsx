// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconTimelapse from '@mui/icons-material/Timelapse';
import { getElapsedTimeStr } from 'lib/format';
import { useGlobalState } from 'lib/global';
import { smartDistanceUnitFormat } from 'lib/units';
import RecordCard, { RecordCardSize, RecordStatTable } from 'components/record/RecordCard';

export default function Ride({ size = { xs: 12, md: 4 } }: { size?: RecordCardSize }) {
	const distanceUnit = useGlobalState('unitDistance')[0];
	const [elapsedTime] = useGlobalState('elapsedTime');
	const [elapsedLapTime] = useGlobalState('elapsedLapTime');
	const [rideDistance] = useGlobalState('rideDistance');
	const [lapDistance] = useGlobalState('lapDistance');

	return (
		<RecordCard title="Time & Distance" icon={IconTimelapse} size={size}>
			<RecordStatTable
				rows={[
					{ label: 'Time:', value: getElapsedTimeStr(elapsedTime) },
					{ label: 'Lap time:', value: getElapsedTimeStr(elapsedLapTime) },
					{ label: 'Distance:', value: smartDistanceUnitFormat(distanceUnit, rideDistance) },
					{ label: 'Lap dist.:', value: smartDistanceUnitFormat(distanceUnit, lapDistance) },
				]}
			/>
		</RecordCard>
	);
}
