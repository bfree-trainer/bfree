// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Container from '@mui/material/Container';
import { styled } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { getElapsedTimeStr } from 'lib/format';
import { chartColors } from 'lib/tokens';
import useContainerMediaQuery, { SizeTo } from 'lib/useContainerMediaQuery';
import { Area, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { CurveType } from 'recharts/types/shape/Curve';

const PREFIX = 'Graph';
const classes = {
	graphContainer: `${PREFIX}-graphContainer`,
};
const StyledCard = styled(Card)(({ theme }) => ({
	[`& .${classes.graphContainer}`]: {
		display: 'flex',
		height: 'clamp(140px, 25vh, 300px)',
		width: '100%',
		background: theme.palette.background.paper,
		transition: '0.3s',
		'@media (prefers-reduced-motion: reduce)': {
			transition: 'none',
		},
	},
}));

// Map Nivo curve types to Recharts
const getCurveType = (curveType: string): CurveType => {
	const curveMap: { [key: string]: string } = {
		linear: 'linear',
		natural: 'monotoneX',
		step: 'stepAfter',
		stepAfter: 'stepAfter',
		stepBefore: 'stepBefore',
		monotoneX: 'monotoneX',
		monotoneY: 'monotoneY',
		basis: 'basis',
		cardinal: 'cardinal',
		catmullRom: 'monotoneX',
	};
	return (curveMap[curveType] as CurveType) || 'monotoneX';
};

export type SeriesDataPoint = {
	x: number;
	y: number;
};

export type Series = {
	id: string;
	data: SeriesDataPoint[];
}[];

// Convert series data to Recharts format
const convertData = (series: Series) => {
	if (!series.length || !series[0].data.length) return [];

	// Create data points for each x value
	return series[0].data.map((point, index) => {
		const dataPoint: any = { x: point.x };
		// Add y values from each series
		series.forEach((s) => {
			dataPoint[s.id] = s.data[index]?.y ?? null;
		});
		return dataPoint;
	});
};

export default function Graph({
	series,
	colors,
	curve = 'natural',
	enableArea = false,
	enableLegends = false,
	isInteractive = false,
	fill = false,
}: {
	series: Series;
	colors: string[];
	curve?:
		| 'linear'
		| 'step'
		| 'natural'
		| 'basis'
		| 'cardinal'
		| 'catmullRom'
		| 'monotoneX'
		| 'monotoneY'
		| 'stepAfter'
		| 'stepBefore';
	enableArea?: boolean;
	enableLegends?: boolean;
	isInteractive?: boolean;
	/** Fill the parent's height, without the card frame (the parent provides it). */
	fill?: boolean;
}) {
	const [setRef, isWide] = useContainerMediaQuery(400, SizeTo.UP);
	const data = convertData(series);

	if (fill) {
		const tick = { fontSize: 11, fill: chartColors.tickLabel };

		return (
			<Box sx={{ position: 'relative', width: '100%', height: '100%', minHeight: 0 }}>
				<ResponsiveContainer ref={setRef}>
					<LineChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
						<CartesianGrid vertical={false} stroke={chartColors.grid} />
						<XAxis
							dataKey="x"
							tickFormatter={getElapsedTimeStr}
							tick={tick}
							tickLine={false}
							axisLine={{ stroke: chartColors.axis }}
							minTickGap={32}
							interval="preserveStartEnd"
						/>
						<YAxis
							yAxisId="left"
							orientation="left"
							hide={!isWide}
							allowDecimals={false}
							tick={tick}
							tickLine={false}
							axisLine={false}
							width={36}
						/>
						<YAxis
							yAxisId="right"
							orientation="right"
							hide={!isWide}
							allowDecimals={false}
							tick={tick}
							tickLine={false}
							axisLine={false}
							width={36}
						/>
						{series.map((s, index) => (
							<Line
								key={s.id}
								type={getCurveType(curve)}
								dataKey={s.id}
								stroke={colors[index]}
								strokeWidth={2}
								dot={false}
								yAxisId={index === 0 ? 'left' : 'right'}
								isAnimationActive={false}
							/>
						))}
					</LineChart>
				</ResponsiveContainer>
				{data.length === 0 ? (
					<Typography
						sx={{
							position: 'absolute',
							inset: 0,
							display: 'grid',
							placeItems: 'center',
							fontSize: '0.875rem',
							color: 'text.secondary',
						}}
					>
						Waiting for the first data points…
					</Typography>
				) : null}
			</Box>
		);
	}

	return (
		<StyledCard variant="outlined">
			<CardContent>
				<Container className={classes.graphContainer}>
					<ResponsiveContainer ref={setRef}>
						<LineChart
							data={data}
							margin={{ top: 10, right: isWide ? 30 : 6, bottom: isWide ? 50 : 15, left: 30 }}
						>
							<CartesianGrid strokeDasharray="3 3" />
							<XAxis
								dataKey="x"
								tickFormatter={getElapsedTimeStr}
								angle={-45}
								textAnchor="end"
								interval={Math.floor(data.length / (isWide ? 20 : 5))}
							/>
							{isWide && (
								<YAxis yAxisId="left" orientation="left" tickFormatter={(v) => Number(v).toFixed(2)} />
							)}
							{isWide && (
								<YAxis
									yAxisId="right"
									orientation="right"
									tickFormatter={(v) => Number(v).toFixed(2)}
								/>
							)}
							{isInteractive && (
								<Tooltip
									formatter={(value: number) => Number(value).toFixed(2)}
									labelFormatter={getElapsedTimeStr}
								/>
							)}
							{enableLegends && (
								<Legend
									align="right"
									verticalAlign="bottom"
									iconType="circle"
									wrapperStyle={{ paddingTop: '20px' }}
								/>
							)}
							{series.map((s, index) => (
								<Line
									key={s.id}
									type={getCurveType(curve)}
									dataKey={s.id}
									stroke={colors[index]}
									dot={false}
									yAxisId={index === 0 ? 'left' : 'right'}
									isAnimationActive={false}
								/>
							))}
							{enableArea
								? series.map((s, index) => (
										<Area key={s.id} dataKey={s.id} fill={enableArea ? colors[index] : undefined} />
									))
								: ''}
						</LineChart>
					</ResponsiveContainer>
				</Container>
			</CardContent>
		</StyledCard>
	);
}
