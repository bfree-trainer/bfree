// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconLoop from '@mui/icons-material/Loop';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import Popover from '@mui/material/Popover';
import Slider from '@mui/material/Slider';
import type { SxProps, Theme } from '@mui/material/styles';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useGlobalState } from 'lib/global';
import type { RoundTripTarget } from 'lib/round_trip';
import { distanceUnitConv } from 'lib/units';
import { type FormEvent, useId, useRef, useState } from 'react';

const MIN_DISTANCE = 5;
const MAX_DISTANCE = { km: 150, mi: 90 };
const DEFAULT_DISTANCE = { km: 30, mi: 20 };
const MAX_CLIMB_M = 5000;

/** Button that asks for a distance, and optionally climbing, to plan a round trip. */
export default function RoundTripButton({
	onCreate,
	hasRoute,
	compact = false,
	sx = [],
}: {
	onCreate: (target: RoundTripTarget) => void;
	/** Whether there's a route on the map, which the round trip replaces. */
	hasRoute: boolean;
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
	const [climb, setClimb] = useState('');
	const climbM = climb.trim() === '' ? undefined : Number(climb);
	const climbValid = climbM === undefined || (climbM >= 0 && climbM <= MAX_CLIMB_M);
	const distanceId = useId();
	const panelId = useId();

	const handleSubmit = (e: FormEvent) => {
		e.preventDefault();
		if (!climbValid) return;
		setOpen(false);
		onCreate({ distanceM: distanceUnitConv[unit].convToBase(value), climbM });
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
							climbValid ? 'Leave empty to use your Hills setting.' : `Enter 0 to ${MAX_CLIMB_M} m.`
						}
						InputProps={{ endAdornment: <InputAdornment position="end">m</InputAdornment> }}
						inputProps={{ min: 0, max: MAX_CLIMB_M, step: 'any' }}
					/>
					<Button type="submit" variant="contained" disabled={!climbValid} sx={{ minHeight: 48 }}>
						Create round trip
					</Button>
					<Typography variant="caption" color="text.secondary">
						{hasRoute
							? 'Starts where your route starts, and replaces the route. Create another to get a different trip.'
							: 'Starts in the middle of the map. To start somewhere else, click the map first.'}
					</Typography>
				</form>
			</Popover>
		</>
	);
}
