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
import Box from '@mui/material/Box';
import { visuallyHidden } from '@mui/utils';
import RecordCard, { recordFont } from 'components/record/RecordCard';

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
			fn: (m: CscMeasurements) => ({
				value: m && m.speed ? speedUnit.convTo(m.speed) : NaN,
				unit: speedUnit.name,
			}),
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

export default function MeasurementCard({ type }: { type: Measurement }) {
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
			<Box component="dl" sx={{ m: 0, fontVariantNumeric: 'tabular-nums', lineHeight: 1.15 }}>
				<div>
					<Box component="dt" sx={visuallyHidden}>
						Current
					</Box>
					<Box
						component="dd"
						sx={{
							m: 0,
							fontSize: recordFont.hero,
							fontWeight: 700,
							whiteSpace: 'nowrap',
							overflow: 'hidden',
						}}
					>
						{fmt(value)}
						<Box component="span" sx={{ fontSize: '0.4em', fontWeight: 500, ml: '0.25em' }}>
							{unit}
						</Box>
					</Box>
				</div>
				<Box
					sx={{
						display: 'flex',
						gap: '1em',
						fontSize: recordFont.small,
						whiteSpace: 'nowrap',
						'& dt': { color: 'text.secondary', mr: '0.35em' },
						'& dd': { m: 0, fontWeight: 500 },
					}}
				>
					<Box sx={{ display: 'flex' }}>
						<dt>Avg</dt>
						<dd>{avg.toFixed(digits)}</dd>
					</Box>
					<Box sx={{ display: 'flex' }}>
						<dt>Max</dt>
						<dd>{fmt(max)}</dd>
					</Box>
				</Box>
			</Box>
		</RecordCard>
	);
}
