// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import type { CoursePath } from 'lib/course_path';
import { heightAt } from 'lib/course_path';
import { useGlobalState } from 'lib/global';
import { climbColors, metricColors, routeColors } from 'lib/tokens';
import { smartDistanceUnitFormat } from 'lib/units';
import { useMemo } from 'react';

/** The chart is drawn in these units and stretched to fit. */
const W = 1000;
const H = 100;
const MAX_POINTS = 500;
/** A flatter course than this isn't stretched to the full height, so it looks flat. */
const MIN_RANGE_M = 60;

/** Elevation profile of the whole course with the rider on it. */
export default function CourseProfile({ path, atM }: { path: CoursePath; atM: number }) {
	const [unitDistance] = useGlobalState('unitDistance');
	const distance = (m: number) => smartDistanceUnitFormat(unitDistance, m);
	const { line, low, high, y } = useMemo(() => {
		const low = path.heights.reduce((a, b) => Math.min(a, b), Infinity);
		const high = path.heights.reduce((a, b) => Math.max(a, b), -Infinity);
		// Some room above and below, so the line never touches the edges.
		const range = Math.max(MIN_RANGE_M, (high - low) * 1.2);
		const y = (height: number) => H * 0.92 - ((height - low) / range) * H;
		const n = Math.min(MAX_POINTS, path.heights.length);
		const line = Array.from({ length: n }, (_, i) => {
			const t = i / (n - 1);
			return `${(t * W).toFixed(1)},${y(heightAt(path, t * path.totalM)).toFixed(2)}`;
		}).join(' L');
		return { line, low, high, y };
	}, [path]);

	if (path.heights.length < 2) {
		return (
			<Box sx={{ m: 'auto', color: 'text.secondary', fontSize: '0.875rem', textAlign: 'center' }}>
				This course has no elevation data, so it rides as a flat road.
			</Box>
		);
	}

	const share = Math.min(1, atM / path.totalM);
	const left = `${share * 100}%`;

	return (
		<Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', fontSize: '0.75rem' }}>
			<Box
				role="img"
				aria-label={`Elevation profile from ${Math.round(low)} to ${Math.round(high)} m. ${Math.round(share * 100)}% ridden.`}
				sx={{ position: 'relative', flex: 1, minHeight: 0 }}
			>
				<svg
					aria-hidden="true"
					viewBox={`0 0 ${W} ${H}`}
					preserveAspectRatio="none"
					style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
				>
					<clipPath id="course-ridden">
						<rect x={0} y={0} width={share * W} height={H} />
					</clipPath>
					{path.climbs.map((climb) => (
						<rect
							key={climb.startM}
							x={(climb.startM / path.totalM) * W}
							width={((climb.endM - climb.startM) / path.totalM) * W}
							y={0}
							height={H}
							fill={climbColors[climb.category ?? 'none']}
							fillOpacity={0.14}
						/>
					))}
					<path d={`M0,${H} L${line} L${W},${H} Z`} fill={metricColors.elevation} fillOpacity={0.35} />
					<path
						d={`M0,${H} L${line} L${W},${H} Z`}
						fill={routeColors.ridden}
						fillOpacity={0.55}
						clipPath="url(#course-ridden)"
					/>
					<path
						d={`M${line}`}
						fill="none"
						stroke={metricColors.elevation}
						strokeWidth={2}
						vectorEffect="non-scaling-stroke"
					/>
				</svg>
				{path.climbs.map(
					(climb) =>
						climb.category && (
							<Box
								key={climb.startM}
								aria-hidden
								sx={{
									position: 'absolute',
									top: 2,
									left: `${((climb.startM + climb.endM) / 2 / path.totalM) * 100}%`,
									transform: 'translateX(-50%)',
									color: climbColors[climb.category],
									fontWeight: 700,
								}}
							>
								{climb.category}
							</Box>
						)
				)}
				<Box
					aria-hidden
					sx={{
						position: 'absolute',
						top: 0,
						bottom: 0,
						left,
						borderLeft: '2px solid',
						borderColor: 'primary.main',
						ml: '-1px',
					}}
				/>
				<Box
					aria-hidden
					sx={{
						position: 'absolute',
						left,
						top: `${y(heightAt(path, atM))}%`,
						width: 16,
						height: 16,
						m: '-8px',
						borderRadius: '50%',
						bgcolor: 'primary.main',
						border: '3px solid #fff',
						boxShadow: 1,
					}}
				/>
			</Box>
			<Box
				sx={{
					flex: 'none',
					display: 'flex',
					justifyContent: 'space-between',
					alignItems: 'baseline',
					pt: 0.5,
					color: 'text.secondary',
					fontVariantNumeric: 'tabular-nums',
				}}
			>
				<span>
					{Math.round(low)}–{Math.round(high)} m
				</span>
				<Box component="span" sx={{ fontSize: '0.875rem', fontWeight: 700, color: 'text.primary' }}>
					{atM < path.totalM ? `${distance(path.totalM - atM)} to go` : 'Finished'}
				</Box>
			</Box>
		</Box>
	);
}
