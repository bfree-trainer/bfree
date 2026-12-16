// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconArrowDropDown from '@mui/icons-material/ArrowDropDown';
import IconTune from '@mui/icons-material/Tune';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Popover from '@mui/material/Popover';
import Switch from '@mui/material/Switch';
import type { SxProps, Theme } from '@mui/material/styles';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { ANY_GRADE_PCT, type HillPreference, MAX_GRADE_CHOICES_PCT } from 'lib/routing';
import { useId, useRef, useState } from 'react';

export type RoutingMode = 'roads' | 'popular';

const HILL_LABELS: Record<HillPreference, string> = {
	neutral: 'Any hills',
	avoid: 'Avoid hills',
	seek: 'Seek climbs',
};

/** A labelled row of mutually exclusive choices. */
function Choice<T extends string | number>({
	label,
	hint,
	value,
	options,
	onChange,
	disabled = false,
}: {
	label: string;
	hint?: string;
	value: T;
	options: readonly { value: T; label: string }[];
	onChange: (value: T) => void;
	disabled?: boolean;
}) {
	const labelId = useId();
	return (
		<Box>
			<Box
				sx={{
					display: 'flex',
					alignItems: 'baseline',
					justifyContent: 'space-between',
					gap: 1,
					mb: 0.5,
					height: 20,
				}}
			>
				<Typography
					id={labelId}
					variant="body2"
					color={disabled ? 'text.secondary' : 'text.primary'}
					sx={{ fontWeight: 500 }}
				>
					{label}
				</Typography>
				{hint && (
					<Typography variant="caption" color="text.secondary">
						{hint}
					</Typography>
				)}
			</Box>
			<ToggleButtonGroup
				exclusive
				fullWidth
				size="small"
				color="primary"
				// A choice that isn't in effect isn't shown as made.
				value={disabled ? null : value}
				disabled={disabled}
				// Clicking the selected choice again reports null: keep it selected.
				onChange={(_e, v: T | null) => v !== null && onChange(v)}
				aria-labelledby={labelId}
			>
				{options.map((o) => (
					<ToggleButton
						key={o.value}
						value={o.value}
						sx={{
							px: 0.5,
							textTransform: 'none',
							whiteSpace: 'nowrap',
							'@media (pointer: coarse)': { minHeight: 48 },
						}}
					>
						{o.label}
					</ToggleButton>
				))}
			</ToggleButtonGroup>
		</Box>
	);
}

/** A setting that's on or off. */
function SwitchRow({
	label,
	checked,
	onChange,
}: {
	label: string;
	checked: boolean;
	onChange: (value: boolean) => void;
}) {
	return (
		<FormControlLabel
			control={<Switch checked={checked} onChange={(e) => onChange(e.target.checked)} />}
			label={label}
			labelPlacement="start"
			slotProps={{ typography: { variant: 'body2', sx: { fontWeight: 500 } } }}
			sx={{
				display: 'flex',
				m: 0,
				mr: -1,
				justifyContent: 'space-between',
				'@media (pointer: coarse)': { minHeight: 48 },
			}}
		/>
	);
}

export type RouteOptionsProps = {
	routingMode: RoutingMode;
	onRoutingModeChange: (value: RoutingMode) => void;
	hills: HillPreference;
	onHillsChange: (value: HillPreference) => void;
	/** Steepest grade when seeking climbs, in percent, or `ANY_GRADE_PCT`. */
	maxGradePct: number;
	onMaxGradeChange: (value: number) => void;
	avoidUnpaved: boolean;
	onAvoidUnpavedChange: (value: boolean) => void;
	fewerTurns: boolean;
	onFewerTurnsChange: (value: boolean) => void;
	/** Styles for the button, e.g. its place in a toolbar. */
	sx?: SxProps<Theme>;
};

/**
 * Button that sums up the routing settings and opens a panel to change them.
 * Its size doesn't depend on the settings, so changing them never moves the
 * controls around it.
 */
export default function RouteOptions({
	routingMode,
	onRoutingModeChange,
	hills,
	onHillsChange,
	maxGradePct,
	onMaxGradeChange,
	avoidUnpaved,
	onAvoidUnpavedChange,
	fewerTurns,
	onFewerTurnsChange,
	sx,
}: RouteOptionsProps) {
	const buttonRef = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(false);
	const panelId = useId();

	const summary = [
		hills === 'seek' && maxGradePct !== ANY_GRADE_PCT ? `Climbs to ${maxGradePct}%` : HILL_LABELS[hills],
		avoidUnpaved && 'no gravel',
		fewerTurns && 'fewer turns',
		routingMode === 'popular' && 'my usual roads',
	]
		.filter(Boolean)
		.join(', ');

	return (
		<>
			<Button
				ref={buttonRef}
				variant="outlined"
				color="inherit"
				onClick={() => setOpen(true)}
				startIcon={<IconTune fontSize="small" />}
				endIcon={<IconArrowDropDown />}
				aria-haspopup="dialog"
				aria-expanded={open}
				aria-controls={open ? panelId : undefined}
				aria-label={`Route options: ${summary}`}
				title={summary}
				sx={[
					{
						height: 38,
						minWidth: 0,
						px: 1.25,
						borderColor: 'rgba(0, 0, 0, 0.23)',
						fontWeight: 400,
						textTransform: 'none',
						'& .MuiButton-endIcon': { ml: 'auto' },
					},
					...(Array.isArray(sx) ? sx : [sx]),
				]}
			>
				<Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
					{summary}
				</Box>
			</Button>
			<Popover
				open={open}
				anchorEl={buttonRef.current}
				onClose={() => setOpen(false)}
				anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
				slotProps={{
					paper: {
						id: panelId,
						role: 'dialog',
						'aria-label': 'Route options',
						sx: { mt: 0.5, p: 2, width: 360, display: 'grid', rowGap: 2 },
					},
				}}
			>
				<Choice
					label="Hills"
					value={hills}
					onChange={onHillsChange}
					options={(['neutral', 'avoid', 'seek'] as const).map((value) => ({
						value,
						label: HILL_LABELS[value],
					}))}
				/>
				<Choice
					label="Steepest climb"
					hint={hills === 'seek' ? undefined : 'With Seek climbs'}
					disabled={hills !== 'seek'}
					value={maxGradePct}
					onChange={onMaxGradeChange}
					options={[
						...MAX_GRADE_CHOICES_PCT.map((pct) => ({ value: pct as number, label: `${pct}%` })),
						{ value: ANY_GRADE_PCT, label: 'Any' },
					]}
				/>
				<Choice
					label="Roads"
					value={routingMode}
					onChange={onRoutingModeChange}
					options={[
						{ value: 'roads', label: 'Best route' },
						{ value: 'popular', label: 'My usual roads' },
					]}
				/>
				<Box>
					<SwitchRow label="Avoid gravel" checked={avoidUnpaved} onChange={onAvoidUnpavedChange} />
					<SwitchRow label="Fewer turns" checked={fewerTurns} onChange={onFewerTurnsChange} />
				</Box>
				<Typography variant="caption" color="text.secondary">
					Changes apply to the parts you plan next.
				</Typography>
			</Popover>
		</>
	);
}
