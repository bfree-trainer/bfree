// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import type { Climb } from 'lib/climbs';
import { useGlobalState } from 'lib/global';
import type { CourseData } from 'lib/gpx_parser';
import haversine from 'lib/haversine';
import { chartColors, climbColors, metricColors } from 'lib/tokens';
import { smartDistanceUnitFormat } from 'lib/units';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type ChartPoint = {
	distance: number;
	elevation: number;
	position: [number, number];
};

const formatElevation = (value: number) => `${value.toFixed(0)} m`;

/** Maximum number of data-points fed into Recharts.
 *  Large GPX files can easily contain 10k+ points; rendering all of them
 *  makes the SVG very heavy.  We subsample to keep the chart responsive. */
const MAX_CHART_POINTS = 500;

const CHART_MARGIN = { top: 8, right: 12, bottom: 0, left: 0 } as const;

const EMPTY_DATA: ChartPoint[] = [
	{ distance: 0, elevation: 0, position: [0, 0] },
	{ distance: 1, elevation: 0, position: [0, 0] },
];

function CustomTooltip({
	active,
	payload,
	onHover,
	formatDistance,
}: {
	active?: boolean;
	payload?: Array<{ payload: ChartPoint }>;
	onHover: (point: ChartPoint | null) => void;
	formatDistance: (m: number) => string;
}) {
	const point = active && payload?.[0]?.payload;

	useEffect(() => {
		onHover(point || null);
	}, [point, onHover]);

	if (!point) return null;

	return (
		<Paper variant="outlined" sx={{ px: 1.25, py: 0.75 }}>
			<Typography variant="body2" sx={{ fontWeight: 700 }}>
				{formatElevation(point.elevation)}
			</Typography>
			<Typography variant="caption" color="text.secondary">
				at {formatDistance(point.distance)}
			</Typography>
		</Paper>
	);
}

export default function Ele({
	course,
	climbs = [],
	showMarker,
	moveMarker,
	height = 256,
}: {
	course?: CourseData;
	/** Climbs to shade on the profile. */
	climbs?: readonly Climb[];
	showMarker(en: boolean): void;
	moveMarker(pos: [number, number]): void;
	/** Chart height (CSS length or px). */
	height?: number | string;
}) {
	const [unitDistance] = useGlobalState('unitDistance');
	const formatDistance = useCallback(
		(m: number) => (m === 0 ? '0' : smartDistanceUnitFormat(unitDistance, m)),
		[unitDistance]
	);
	const data = useMemo(() => {
		if (!course || !course.tracks || course.tracks.length === 0) {
			return EMPTY_DATA;
		}

		const allTp = course.tracks.flatMap((track) => track.segments.flatMap((seg) => seg.trackpoints));

		if (allTp.length < 2) {
			return EMPTY_DATA;
		}

		const points = allTp.reduce<ChartPoint[]>((acc, tp, i) => {
			const prevDist = i === 0 ? 0 : acc[i - 1].distance;
			const segDist = i === 0 ? 0 : haversine([allTp[i - 1].lat, allTp[i - 1].lon], [tp.lat, tp.lon]);
			acc.push({
				distance: prevDist + segDist,
				elevation: tp.ele ?? 0,
				position: [tp.lat, tp.lon],
			});
			return acc;
		}, []);

		if (points.length > MAX_CHART_POINTS) {
			const step = (points.length - 1) / (MAX_CHART_POINTS - 1);
			return Array.from({ length: MAX_CHART_POINTS }, (_, i) => points[Math.round(i * step)]);
		}

		return points;
	}, [course]);

	// Track the latest hovered point so we can update the marker in an effect
	// rather than during the render phase of CustomTooltip.
	const [hoveredPoint, setHoveredPoint] = useState<ChartPoint | null>(null);

	useEffect(() => {
		if (hoveredPoint?.position) {
			moveMarker(hoveredPoint.position);
			showMarker(true);
		}
	}, [hoveredPoint, moveMarker, showMarker]);

	const handleMouseLeave = useCallback(() => {
		setHoveredPoint(null);
		showMarker(false);
	}, [showMarker]);

	const handleTooltipHover = useCallback((point: ChartPoint | null) => {
		setHoveredPoint(point);
	}, []);

	return (
		<Box sx={{ width: '100%', height }} role="img" aria-label="Elevation profile chart">
			<ResponsiveContainer>
				<AreaChart data={data} margin={CHART_MARGIN} onMouseLeave={handleMouseLeave}>
					<CartesianGrid vertical={false} stroke={chartColors.grid} />
					<XAxis
						dataKey="distance"
						type="number"
						domain={['dataMin', 'dataMax']}
						tickFormatter={formatDistance}
						tickCount={4}
						minTickGap={24}
						tick={{ fill: chartColors.tickLabel, fontSize: 11 }}
						tickLine={false}
						stroke={chartColors.axis}
					/>
					<YAxis
						dataKey="elevation"
						tickFormatter={formatElevation}
						width={44}
						tickCount={4}
						tick={{ fill: chartColors.tickLabel, fontSize: 11 }}
						tickLine={false}
						axisLine={false}
					/>
					{climbs.map((climb) => {
						const color = climbColors[climb.category ?? 'none'];
						return (
							<ReferenceArea
								key={climb.startM}
								x1={climb.startM}
								x2={climb.endM}
								fill={color}
								fillOpacity={0.18}
								ifOverflow="hidden"
								label={
									climb.category && {
										value: climb.category,
										position: 'insideTop',
										fill: color,
										fontSize: 11,
										fontWeight: 700,
									}
								}
							/>
						);
					})}
					<Tooltip content={<CustomTooltip onHover={handleTooltipHover} formatDistance={formatDistance} />} />
					<defs>
						<linearGradient id="elevationGradient" x1="0" y1="0" x2="0" y2="1">
							<stop offset="5%" stopColor={metricColors.elevation} stopOpacity={0.8} />
							<stop offset="95%" stopColor={metricColors.elevation} stopOpacity={0.2} />
						</linearGradient>
					</defs>
					<Area
						type="monotone"
						dataKey="elevation"
						stroke={metricColors.elevation}
						fill="url(#elevationGradient)"
						dot={false}
						animationDuration={300}
					/>
				</AreaChart>
			</ResponsiveContainer>
		</Box>
	);
}

export type EleArg = Parameters<typeof Ele>[0];
