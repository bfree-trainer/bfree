// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconHeart from '@mui/icons-material/Favorite';
import IconCadence from '@mui/icons-material/FlipCameraAndroid';
import IconPower from '@mui/icons-material/OfflineBolt';
import IconSpeed from '@mui/icons-material/Speed';
import Box from '@mui/material/Box';
import { visuallyHidden } from '@mui/utils';
import RecordCard, { recordFont, recordInlineLabelSx, recordNumberSx } from 'components/record/RecordCard';
import { useGlobalState } from 'lib/global';
import { type CscMeasurements, type HrmMeasurements, type Measurement, useMeasurementByType } from 'lib/measurements';
import { metricAccentColors, metricColors } from 'lib/tokens';
import { speedUnitConv, type UnitConv } from 'lib/units';
import { useEffect, useMemo, useState } from 'react';

type DisplayValue = {
	value: number;
	unit: string;
};

type ContentSpec = {
	title: string;
	icon: React.ElementType;
	iconColor: string;
	fn: (m: any) => DisplayValue;
	digits: number;
};

function getContentByType(speedUnit: UnitConv[''], type: Measurement): ContentSpec {
	const contentByType: { [K in Measurement]: ContentSpec } = {
		cycling_cadence: {
			title: 'Cadence',
			icon: IconCadence,
			iconColor: metricAccentColors.cadence,
			fn: (m: CscMeasurements) => ({ value: m ? m.cadence : NaN, unit: 'RPM' }),
			digits: 0,
		},
		cycling_power: {
			title: 'Power',
			icon: IconPower,
			iconColor: metricAccentColors.power,
			fn: (m: any) => ({ value: m ? m.power : NaN, unit: 'W' }),
			digits: 0,
		},
		cycling_speed: {
			title: 'Speed',
			icon: IconSpeed,
			iconColor: metricAccentColors.speed,
			fn: (m: CscMeasurements) => ({
				value: m && m.speed ? speedUnit.convTo(m.speed) : NaN,
				unit: speedUnit.name,
			}),
			digits: 1,
		},
		heart_rate: {
			title: 'Heart Rate',
			icon: IconHeart,
			iconColor: metricAccentColors.heartRate,
			fn: (m: HrmMeasurements) => ({ value: m ? m.heartRate : NaN, unit: 'BPM' }),
			// Heart rate is a whole number of beats per minute.
			digits: 0,
		},
	};

	return contentByType[type];
}

export default function MeasurementCard({ type }: { type: Measurement }) {
	const speedUnit = speedUnitConv[useGlobalState('unitSpeed')[0]];
	const maxHr = useGlobalState('rider')[0].heartRate.max; // TODO Avoid having this for every meas
	const [lapReset] = useGlobalState('lapResetsAgg');
	const [lapTime] = useGlobalState('elapsedLapTime');
	const { title, icon, iconColor, fn, digits } = useMemo(() => getContentByType(speedUnit, type), [speedUnit, type]);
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

	const hasValue = (v: number) => !Number.isNaN(v) && v !== Infinity;
	// An en dash in a muted colour reads as "no reading" without shouting.
	const fmt = (v: number) => (hasValue(v) ? v.toFixed(digits) : '\u2013');

	return (
		<RecordCard
			title={title}
			icon={icon}
			iconColor={iconColor}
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
			<Box component="dl" sx={{ m: 0 }}>
				<div>
					<Box component="dt" sx={visuallyHidden}>
						Current
					</Box>
					<Box
						component="dd"
						sx={{
							...recordNumberSx,
							m: 0,
							fontSize: recordFont.hero,
							// No reading: a light-weight muted dash instead of a heavy bar.
							color: hasValue(value) ? 'text.primary' : 'text.disabled',
							fontWeight: hasValue(value) ? 700 : 300,
						}}
					>
						{fmt(value)}
						<Box
							component="span"
							sx={{
								fontSize: '0.36em',
								fontWeight: 600,
								letterSpacing: 0,
								ml: '0.3em',
								color: 'text.secondary',
							}}
						>
							{unit}
						</Box>
					</Box>
				</div>
				<Box
					sx={{
						display: 'flex',
						gap: '1.25em',
						mt: '0.35em',
						fontSize: recordFont.small,
						fontVariantNumeric: 'tabular-nums',
						whiteSpace: 'nowrap',
						'& > div': { display: 'flex', alignItems: 'baseline', gap: '0.4em' },
						'& dt': recordInlineLabelSx,
						'& dd': { m: 0, fontWeight: 600 },
					}}
				>
					<div>
						<dt>Avg</dt>
						<dd>{avg.toFixed(digits)}</dd>
					</div>
					<div>
						<dt>Max</dt>
						<dd>{fmt(max)}</dd>
					</div>
				</Box>
			</Box>
		</RecordCard>
	);
}
