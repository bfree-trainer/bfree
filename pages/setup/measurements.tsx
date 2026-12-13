// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconCadence from '@mui/icons-material/FlipCameraAndroid';
import IconArrowDown from '@mui/icons-material/KeyboardArrowDown';
import IconArrowUp from '@mui/icons-material/KeyboardArrowUp';
import IconPower from '@mui/icons-material/OfflineBolt';
import IconSpeed from '@mui/icons-material/Speed';
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Container from '@mui/material/Container';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import MyHead from 'components/MyHead';
import Title from 'components/Title';
import {
	cadenceSourceTypes,
	powerSourceTypes,
	type SensorSourceType,
	speedSourceTypes,
	useGlobalState,
} from 'lib/global';
import { metricAccentColors, recordCardBorder, recordCardRadius } from 'lib/tokens';
import { speedUnitConv } from 'lib/units';
import { type ReactNode, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

type SourcesConfigName = 'speedSources' | 'cadenceSources' | 'powerSources';
type MetricKind = 'speed' | 'cadence' | 'power';

type MetricDef = {
	kind: MetricKind;
	title: string;
	description: string;
	icon: ReactNode;
	color: string;
	tint: string;
	configName: SourcesConfigName;
	sourceTypes: SensorSourceType[];
};

const metrics: MetricDef[] = [
	{
		kind: 'speed',
		title: 'Speed',
		description: 'Speed and distance',
		icon: <IconSpeed />,
		color: metricAccentColors.speed,
		tint: '#e3f2fb',
		configName: 'speedSources',
		sourceTypes: speedSourceTypes,
	},
	{
		kind: 'cadence',
		title: 'Cadence',
		description: 'Pedalling rate',
		icon: <IconCadence />,
		color: metricAccentColors.cadence,
		tint: '#ede7f6',
		configName: 'cadenceSources',
		sourceTypes: cadenceSourceTypes,
	},
	{
		kind: 'power',
		title: 'Power',
		description: 'Power output',
		icon: <IconPower />,
		color: metricAccentColors.power,
		tint: '#eef7e4',
		configName: 'powerSources',
		sourceTypes: powerSourceTypes,
	},
];

function capitalize(s: string) {
	return s.charAt(0).toUpperCase() + s.slice(1);
}

type SensorValues = { [k in SensorSourceType['id']]?: unknown };

/** Latest measurement of every sensor that can be a measurement source. */
function useSensorValues(): SensorValues {
	const [cycling_cadence] = useGlobalState('cycling_cadence');
	const [cycling_power] = useGlobalState('cycling_power');
	const [cycling_speed] = useGlobalState('cycling_speed');
	const [cycling_speed_and_cadence] = useGlobalState('cycling_speed_and_cadence');
	const [smart_trainer] = useGlobalState('smart_trainer');

	return { cycling_cadence, cycling_power, cycling_speed, cycling_speed_and_cadence, smart_trainer };
}

/**
 * The value of the given metric kind from a single source,
 * or null if the source has no reading for it.
 */
function readingOf(
	values: SensorValues,
	kind: MetricKind,
	source: SensorSourceType,
	unitSpeed: keyof typeof speedUnitConv
): number | null {
	// Every measurement type names the field after the metric, if it has one.
	const m = values[source.id] as { [k in MetricKind]?: number | null } | null | undefined;
	const value = m ? m[kind] : null;

	if (value === null || value === undefined || Number.isNaN(value)) {
		return null;
	}
	if (kind === 'speed') {
		return Number(speedUnitConv[unitSpeed].convTo(value).toFixed(1));
	}
	return Math.round(value);
}

function useUnit(kind: MetricKind) {
	const [unitSpeed] = useGlobalState('unitSpeed');

	switch (kind) {
		case 'speed':
			return speedUnitConv[unitSpeed].name;
		case 'cadence':
			return 'rpm';
		case 'power':
			return 'W';
	}
}

function Reading({ value, unit, large }: { value: number | null; unit: string; large?: boolean }) {
	return (
		<Typography
			component="span"
			sx={{
				fontWeight: large ? 700 : 500,
				fontSize: large ? { xs: '1.5rem', sm: '1.75rem' } : '0.95rem',
				lineHeight: 1.1,
				fontVariantNumeric: 'tabular-nums',
				color: value === null ? 'text.disabled' : 'text.primary',
				whiteSpace: 'nowrap',
			}}
		>
			{value === null ? '--' : value}
			<Typography
				component="span"
				sx={{ ml: 0.5, fontSize: large ? '0.9rem' : '0.8rem', fontWeight: 400, color: 'text.secondary' }}
			>
				{unit}
			</Typography>
		</Typography>
	);
}

function SourceRow({
	kind,
	source,
	rank,
	count,
	reading,
	onToggle,
	onMove,
}: {
	kind: MetricKind;
	source: SensorSourceType;
	reading: number | null;
	rank: number | null; // null = not used
	count: number;
	onToggle: () => void;
	onMove: (delta: -1 | 1) => void;
}) {
	const [btDevice] = useGlobalState(`btDevice_${source.id}`);
	const [measurement] = useGlobalState(source.id);
	const connected = !!btDevice || !!measurement;
	const unit = useUnit(kind);
	const enabled = rank !== null;
	const name = capitalize(source.name);
	const switchId = `${kind}-${source.id}-switch`;

	return (
		<Box
			sx={{
				display: 'flex',
				alignItems: 'center',
				gap: { xs: 1, sm: 1.5 },
				px: { xs: 1.5, sm: 2 },
				py: 0.5,
				minHeight: 56,
			}}
		>
			<Box
				aria-hidden
				sx={{
					flex: '0 0 auto',
					width: 24,
					height: 24,
					borderRadius: '50%',
					display: 'grid',
					placeItems: 'center',
					fontSize: '0.75rem',
					fontWeight: 700,
					bgcolor: enabled ? 'primary.main' : 'transparent',
					color: enabled ? 'primary.contrastText' : 'text.disabled',
					border: enabled ? 'none' : '1px dashed',
					borderColor: 'text.disabled',
				}}
			>
				{enabled ? rank + 1 : ''}
			</Box>
			<Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
				<Typography
					component="label"
					htmlFor={switchId}
					sx={{
						display: 'block',
						fontWeight: 500,
						color: enabled ? 'text.primary' : 'text.secondary',
						overflow: 'hidden',
						textOverflow: 'ellipsis',
						whiteSpace: 'nowrap',
						cursor: 'pointer',
					}}
				>
					{name}
				</Typography>
				<Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
					<Box
						aria-hidden
						sx={{
							width: 8,
							height: 8,
							borderRadius: '50%',
							bgcolor: connected ? 'success.main' : 'grey.400',
						}}
					/>
					<Typography variant="caption" color="text.secondary">
						{connected ? 'Connected' : 'Not connected'}
					</Typography>
				</Box>
			</Box>
			<Box sx={{ flex: '0 0 auto', display: { xs: 'none', sm: 'block' }, minWidth: '6em', textAlign: 'right' }}>
				<Reading value={reading} unit={unit} />
			</Box>
			<Box sx={{ flex: '0 0 auto', display: 'flex', alignItems: 'center' }}>
				{!enabled && <Box aria-hidden sx={{ width: 96, display: { xs: 'none', sm: 'block' } }} />}
				{enabled && (
					<>
						<Tooltip title="Higher priority">
							<span>
								<IconButton
									aria-label={`Move ${name} up`}
									disabled={rank === 0}
									onClick={() => onMove(-1)}
									sx={{ width: 48, height: 48 }}
								>
									<IconArrowUp />
								</IconButton>
							</span>
						</Tooltip>
						<Tooltip title="Lower priority">
							<span>
								<IconButton
									aria-label={`Move ${name} down`}
									disabled={rank === count - 1}
									onClick={() => onMove(1)}
									sx={{ width: 48, height: 48 }}
								>
									<IconArrowDown />
								</IconButton>
							</span>
						</Tooltip>
					</>
				)}
				<Switch
					id={switchId}
					checked={enabled}
					onChange={onToggle}
					inputProps={{ 'aria-label': `Use ${name}` }}
				/>
			</Box>
		</Box>
	);
}

/**
 * Slide list items from their old position to the new one when the order
 * changes, so the user can follow where a source went (FLIP technique).
 * Returns a ref callback factory to attach to each item by a stable key.
 */
function useReorderAnimation(duration = 150) {
	const nodes = useRef(new Map<string, HTMLElement>());
	const lastTops = useRef(new Map<string, number>());

	// Runs after every render, before paint: compare each item's layout
	// position with the previous one and animate the difference away.
	useLayoutEffect(() => {
		const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		const tops = new Map<string, number>();

		nodes.current.forEach((el, key) => {
			// offsetTop ignores transforms, so a running animation doesn't skew it.
			const top = el.offsetTop;
			const prev = lastTops.current.get(key);
			tops.set(key, top);

			if (!reduceMotion && prev !== undefined && prev !== top) {
				el.animate([{ transform: `translateY(${prev - top}px)` }, { transform: 'translateY(0)' }], {
					duration,
					easing: 'cubic-bezier(0.2, 0, 0, 1)',
				});
			}
		});
		lastTops.current = tops;
	});

	return (key: string) => (el: HTMLElement | null) => {
		if (el) {
			nodes.current.set(key, el);
		} else {
			nodes.current.delete(key);
		}
	};
}

function MetricCard({ metric }: { metric: MetricDef }) {
	const [selected, setSelected] = useGlobalState(metric.configName);
	const unused = metric.sourceTypes.filter((s) => !selected.find((v) => v.id === s.id));
	const rows = [...selected, ...unused];
	const unit = useUnit(metric.kind);
	const animateRef = useReorderAnimation();

	// The live value is whatever the first enabled source with a reading provides,
	// matching how the recorder picks a value.
	const values = useSensorValues();
	const [unitSpeed] = useGlobalState('unitSpeed');
	const reading = (s: SensorSourceType) => readingOf(values, metric.kind, s, unitSpeed);
	const live = selected.map(reading).find((v) => v !== null) ?? null;

	const toggle = (source: SensorSourceType) => {
		if (selected.find((s) => s.id === source.id)) {
			setSelected(selected.filter((s) => s.id !== source.id));
		} else {
			setSelected([...selected, source]);
		}
	};
	const move = (index: number, delta: -1 | 1) => {
		const next = [...selected];
		const target = index + delta;
		if (target < 0 || target >= next.length) return;
		[next[index], next[target]] = [next[target], next[index]];
		setSelected(next);
	};

	return (
		<Card
			component="section"
			aria-labelledby={`${metric.kind}-title`}
			elevation={0}
			sx={{ border: recordCardBorder, borderRadius: recordCardRadius }}
		>
			<Box sx={{ display: 'flex', alignItems: 'center', gap: 2, px: { xs: 1.5, sm: 2 }, py: 2 }}>
				<Box
					aria-hidden
					sx={{
						flex: '0 0 auto',
						width: 44,
						height: 44,
						borderRadius: '10px',
						display: 'grid',
						placeItems: 'center',
						bgcolor: metric.tint,
						color: metric.color,
					}}
				>
					{metric.icon}
				</Box>
				<Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
					<Typography
						id={`${metric.kind}-title`}
						variant="h6"
						component="h2"
						sx={{ fontWeight: 700, lineHeight: 1.2 }}
					>
						{metric.title}
					</Typography>
					<Typography variant="body2" color="text.secondary">
						{metric.description}
					</Typography>
				</Box>
				<Box sx={{ flex: '0 0 auto', textAlign: 'right' }}>
					<Reading value={live} unit={unit} large />
					<Typography variant="caption" component="div" color="text.secondary">
						Current
					</Typography>
				</Box>
			</Box>
			<Divider />
			<Box sx={{ px: { xs: 1.5, sm: 2 }, pt: 1.5, pb: 0.5 }}>
				<Typography
					variant="overline"
					component="h3"
					color="text.secondary"
					sx={{ lineHeight: 1.5, fontWeight: 500, letterSpacing: '0.08em' }}
				>
					Sources by priority
				</Typography>
				{selected.length === 0 && (
					<Typography variant="body2" sx={{ color: 'warning.dark', mt: 0.5 }}>
						{`No source selected. ${metric.title} won’t be recorded.`}
					</Typography>
				)}
			</Box>
			<Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, pb: 1, position: 'relative' }}>
				{rows.map((source) => {
					const index = selected.findIndex((s) => s.id === source.id);
					return (
						<li key={source.id} ref={animateRef(source.id)}>
							<SourceRow
								kind={metric.kind}
								source={source}
								reading={reading(source)}
								rank={index >= 0 ? index : null}
								count={selected.length}
								onToggle={() => toggle(source)}
								onMove={(delta) => move(index, delta)}
							/>
						</li>
					);
				})}
			</Box>
		</Card>
	);
}

const noopSubscribe = () => () => {};

export default function SetupMeasurements() {
	// The configuration lives in the browser's local storage, so render it only on
	// the client to avoid a hydration mismatch with the server-rendered defaults.
	const mounted = useSyncExternalStore(
		noopSubscribe,
		() => true,
		() => false
	);

	return (
		<Container maxWidth="md">
			<MyHead title="Measurements" />
			<Box sx={{ pb: 4 }}>
				<Title href="/setup">Measurements</Title>
				<Typography variant="body1" color="text.primary" sx={{ mt: 2, mb: 3, maxWidth: '60ch' }}>
					Choose which sensors provide each measurement while recording. When several are on, the first one
					with a reading is used.
				</Typography>
				{mounted && (
					<Stack spacing={2}>
						{metrics.map((metric) => (
							<MetricCard key={metric.kind} metric={metric} />
						))}
					</Stack>
				)}
			</Box>
		</Container>
	);
}
