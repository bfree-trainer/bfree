// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconCadence from '@mui/icons-material/FlipCameraAndroid';
import IconHeart from '@mui/icons-material/Favorite';
import IconPower from '@mui/icons-material/OfflineBolt';
import IconSpeed from '@mui/icons-material/Speed';
import { Measurement, CscMeasurements, HrmMeasurements, useMeasurementByType } from 'lib/measurements';
import { useState, useEffect, useMemo } from 'react';
import { UnitConv, speedUnitConv } from 'lib/units';
import { useGlobalState } from 'lib/global';
import { metricColors } from 'lib/tokens';
import RecordCard, { RecordCardSize, RecordStatTable } from 'components/record/RecordCard';

type DisplayValue = {
	value: number;
	unit: string;
};

type ContentSpec = {
	title: string;
	icon: React.ElementType;
	ribbonColor?: string;
	fn: (m: any) => DisplayValue;
	digits: number;
};

function getContentByType(speedUnit: UnitConv[''], type: Measurement): ContentSpec {
	const contentByType: { [K in Measurement]: ContentSpec } = {
		cycling_cadence: {
			title: 'Cadence',
			icon: IconCadence,
			fn: (m: CscMeasurements) => ({ value: m ? m.cadence : NaN, unit: 'RPM' }),
			digits: 0,
		},
		cycling_power: {
			title: 'Power',
			icon: IconPower,
			ribbonColor: metricColors.power,
			fn: (m: any) => ({ value: m ? m.power : NaN, unit: 'W' }),
			digits: 0,
		},
		cycling_speed: {
			title: 'Speed',
			icon: IconSpeed,
			ribbonColor: metricColors.speed,
			fn: (m: CscMeasurements) => ({ value: m && m.speed ? speedUnit.convTo(m.speed) : NaN, unit: speedUnit.name }),
			digits: 1,
		},
		heart_rate: {
			title: 'Heart Rate',
			icon: IconHeart,
			ribbonColor: metricColors.heartRate,
			fn: (m: HrmMeasurements) => ({ value: m ? m.heartRate : NaN, unit: 'BPM' }),
			digits: 1,
		},
	};

	return contentByType[type];
}

export default function MeasurementCard({ type, size }: { type: Measurement; size?: RecordCardSize }) {
	const speedUnit = speedUnitConv[useGlobalState('unitSpeed')[0]];
	const maxHr = useGlobalState('rider')[0].heartRate.max; // TODO Avoid having this for every meas
	const [lapReset] = useGlobalState('lapResetsAgg');
	const [lapTime] = useGlobalState('elapsedLapTime');
	const { title, icon, ribbonColor, fn, digits } = useMemo(
		() => getContentByType(speedUnit, type),
		[speedUnit, type]
	);
	const m = useMeasurementByType(type);
	const { value, unit } = fn(m);
	const [{ avg, max }, setAgg] = useState({ avg: 0, max: NaN, n: 0 });

	useEffect(() => {
		const { value: v } = fn(m);

		setAgg((prev) => {
			const newValue = { ...prev };

			if (lapReset && lapTime == 0) {
				newValue.avg = 0;
				newValue.n = 0;
				newValue.max = 0;
				return newValue;
			}

			if (Number.isNaN(prev.avg) || prev.avg === Infinity) {
				// RFE Sometimes avg goes NaN, this should sort of fix it.
				// Issue #49
				newValue.avg = 0;
				newValue.n = 0;
			} else if (!Number.isNaN(v)) {
				// This works because the sample interval is fixed.
				if (!(v === 0 && type === 'cycling_cadence')) {
					newValue.avg = prev.avg + (v - prev.avg) / (prev.n + 1);
					newValue.n++;
				}
			}

			if (Number.isNaN(prev.max) || (v > prev.max && v < Infinity)) {
				newValue.max = v;
			}

			return newValue;
		});
	}, [fn, m, lapReset && lapTime == 0, setAgg]);

	const fmt = (v: number) => (Number.isNaN(v) ? '--' : v.toFixed(digits));

	return (
		<RecordCard
			title={title}
			icon={icon}
			ribbonColor={ribbonColor}
			size={size}
			cardSx={
				type === 'heart_rate' && value > maxHr // TODO Could be more generic
					? {
							animation: 'blinker 1s linear infinite',
							'@keyframes blinker': {
								'50%': {
									backgroundColor: metricColors.heartRate,
								},
							},
							'@media (prefers-reduced-motion: reduce)': {
								animation: 'none',
								backgroundColor: metricColors.heartRate,
							},
						}
					: undefined
			}
		>
			<RecordStatTable
				rows={[
					{ label: 'Current:', value: fmt(value), unit },
					{ label: 'Avg:', value: avg.toFixed(digits) },
					{ label: 'Max:', value: fmt(max) },
				]}
			/>
		</RecordCard>
	);
}
