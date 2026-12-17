// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconLoop from '@mui/icons-material/Loop';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import Popover from '@mui/material/Popover';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Slider from '@mui/material/Slider';
import type { SxProps, Theme } from '@mui/material/styles';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useGlobalState } from 'lib/global';
import type { RoundTripRequest, WayBack } from 'lib/round_trip';
import { distanceUnitConv } from 'lib/units';
import { type FormEvent, useId, useRef, useState } from 'react';

const MIN_DISTANCE = 5;
const MAX_DISTANCE = { km: 150, mi: 90 };
const DEFAULT_DISTANCE = { km: 30, mi: 20 };
const MAX_CLIMB_M = 5000;

type Choice = WayBack | 'new';

const CHOICES: { value: Choice; label: string }[] = [
	{ value: 'shortest', label: 'Return by the shortest way' },
	{ value: 'same', label: 'Return the same way' },
	{ value: 'new', label: 'Plan a new round trip' },
];

/**
 * Button for making the route end where it starts: by leading the planned route
 * back, or by planning a new trip of a given distance and, optionally, climbing.
 */
export default function RoundTripButton({
	onRequest,
	hasRoute,
	canReturn,
	compact = false,
	sx = [],
}: {
	onRequest: (request: RoundTripRequest) => void;
	/** Whether there's a route on the map, which a new trip replaces. */
	hasRoute: boolean;
	/** Whether that route goes somewhere, so that it can be led back to its start. */
	canReturn: boolean;
	/** Show an icon-only button (for narrow toolbars). */
	compact?: boolean;
	/** Styles for the button, e.g. its place in a toolbar. */
	sx?: SxProps<Theme>;
}) {
	const buttonRef = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(false);
	const [unitDistance] = useGlobalState('unitDistance');
	const unit = unitDistance === 'mi' ? 'mi' : 'km';
	const [distance, setDistance] = useState<number | null>(null);
	const value = distance ?? DEFAULT_DISTANCE[unit];
	/** What was last picked, or null for whatever suits the route on the map. */
	const [picked, setPicked] = useState<Choice | null>(null);
	const choice: Choice = canReturn ? (picked ?? 'shortest') : 'new';
	const [climb, setClimb] = useState('');
	const climbM = climb.trim() === '' ? undefined : Number(climb);
	const climbValid = climbM === undefined || (climbM >= 0 && climbM <= MAX_CLIMB_M);
	const distanceId = useId();
	const panelId = useId();

	const handleSubmit = (e: FormEvent) => {
		e.preventDefault();
		if (choice === 'new' && !climbValid) return;
		setOpen(false);
		// Keep the choice, so that creating another trip doesn't need picking again.
		setPicked(choice);
		onRequest(
			choice === 'new'
				? { target: { distanceM: distanceUnitConv[unit].convToBase(value), climbM } }
				: { wayBack: choice }
		);
	};

	const buttonProps = {
		ref: buttonRef,
		onClick: () => setOpen(true),
		'aria-haspopup': 'dialog',
		'aria-expanded': open,
		'aria-controls': open ? panelId : undefined,
	} as const;

	return (
		<>
			{compact ? (
				<Tooltip title="Plan a round trip">
					<IconButton {...buttonProps} aria-label="Plan a round trip" sx={sx}>
						<IconLoop />
					</IconButton>
				</Tooltip>
			) : (
				<Button
					{...buttonProps}
					variant="outlined"
					startIcon={<IconLoop />}
					sx={[
						{ whiteSpace: 'nowrap', '@media (pointer: coarse)': { minHeight: 44 } },
						...(Array.isArray(sx) ? sx : [sx]),
					]}
				>
					Round trip
				</Button>
			)}
			<Popover
				open={open}
				anchorEl={buttonRef.current}
				onClose={() => setOpen(false)}
				anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
				slotProps={{
					paper: {
						id: panelId,
						role: 'dialog',
						'aria-label': 'Round trip',
						sx: { mt: 0.5, p: 2, width: 320 },
					},
				}}
			>
				<form onSubmit={handleSubmit} style={{ display: 'grid', rowGap: 16 }}>
					{canReturn && (
						<RadioGroup
							aria-label="Kind of round trip"
							value={choice}
							onChange={(_e, v) => setPicked(v as Choice)}
						>
							{CHOICES.map(({ value, label }) => (
								<FormControlLabel
									key={value}
									value={value}
									label={label}
									control={<Radio />}
									sx={{ mr: 0, '@media (pointer: coarse)': { minHeight: 48 } }}
								/>
							))}
						</RadioGroup>
					)}
					{choice === 'new' && (
						<>
							<div>
								<Typography
									id={distanceId}
									variant="body2"
									sx={{ display: 'flex', justifyContent: 'space-between', fontWeight: 500 }}
								>
									Distance
									<span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>
										{value} {unit}
									</span>
								</Typography>
								<Slider
									value={value}
									onChange={(_e, v) => setDistance(v as number)}
									min={MIN_DISTANCE}
									max={MAX_DISTANCE[unit]}
									step={5}
									aria-labelledby={distanceId}
									getAriaValueText={(v) => `${v} ${unit}`}
									sx={{ display: 'block', mx: 'auto', width: 'calc(100% - 20px)' }}
								/>
							</div>
							<TextField
								label="Climbing (optional)"
								size="small"
								type="number"
								value={climb}
								onChange={(e) => setClimb(e.target.value)}
								error={!climbValid}
								helperText={
									climbValid
										? 'Leave empty to use your Hills setting.'
										: `Enter 0 to ${MAX_CLIMB_M} m.`
								}
								InputProps={{ endAdornment: <InputAdornment position="end">m</InputAdornment> }}
								inputProps={{ min: 0, max: MAX_CLIMB_M, step: 'any' }}
							/>
						</>
					)}
					<Button
						type="submit"
						variant="contained"
						disabled={choice === 'new' && !climbValid}
						sx={{ minHeight: 48 }}
					>
						{choice === 'new' ? 'Create round trip' : 'Add way back'}
					</Button>
					<Typography variant="caption" color="text.secondary">
						{choice !== 'new'
							? 'Keeps your route and adds the way back to its end.'
							: hasRoute
								? 'Starts where your route starts, and replaces the route. Create another to get a different trip.'
								: 'Starts in the middle of the map. To start somewhere else, click the map first.'}
					</Typography>
				</form>
			</Popover>
		</>
	);
}
