// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconResistance from '@mui/icons-material/FitnessCenter';
import Box from '@mui/material/Box';
import Slider from '@mui/material/Slider';
import RecordCard, { recordFont, recordNumberSx } from 'components/record/RecordCard';
import type { PowerLimits } from 'components/ride/PowerResistance';
import { type ControlParams, useGlobalState } from 'lib/global';
import {
	calcWindResistanceCoeff,
	rollingResistanceCoeff,
	stdBikeDragCoefficient,
	stdBikeFrontalArea,
} from 'lib/virtual_params';
import { useEffect, useMemo, useState } from 'react';

export type Resistance = 'basic' | 'power' | 'slope';
type SendResistanceFunc = (value: number) => Promise<void>;

const valuetext = (value: number) => `${value}`;

type Params = {
	[k in Resistance]: {
		resistanceControlName: string;
		resistanceStep: number;
		minResistance: number;
		maxResistance: number;
		resistanceUnit: string;
		defaultResistance: number;
	};
};

// TODO Could split this into three somehow
export default function ResistanceControl({
	resistance,
	rollingResistance,
	powerLimits,
}: {
	resistance: Resistance;
	rollingResistance?: number;
	powerLimits: PowerLimits;
}) {
	const params: Params = {
		basic: {
			resistanceControlName: 'Basic Resistance',
			resistanceStep: 5,
			minResistance: 0,
			maxResistance: 100,
			resistanceUnit: '%',
			defaultResistance: 15,
		},
		power: {
			resistanceControlName: 'Target Power',
			resistanceStep: 25,
			minResistance: powerLimits.min,
			maxResistance: powerLimits.max,
			resistanceUnit: 'W',
			defaultResistance: Math.max(powerLimits.min, Math.round(0.15 * powerLimits.max)),
		},
		slope: {
			resistanceControlName: 'Slope',
			resistanceStep: 0.5,
			minResistance: 0,
			maxResistance: 40,
			resistanceUnit: '%',
			defaultResistance: 5,
		},
	};
	const { resistanceControlName, resistanceStep, minResistance, maxResistance, resistanceUnit, defaultResistance } =
		params[resistance];
	// Shown above the slider; follows the thumb while dragging.
	const [displayValue, setDisplayValue] = useState(defaultResistance);
	const [smartTrainerControl] = useGlobalState('smart_trainer_control');
	const [_controlParams, setControlParams] = useGlobalState('control_params');
	const [bike] = useGlobalState('bike');
	const [enabled, setEnabled] = useState(false);
	const altitude = 0;
	const windSpeed = 0; // head/tail component.
	const draftingFactor = 1.0; // 0.0 would be no air resistance simulation, where as 1.0 means no drafting effect.
	const windResistanceCoeff = useMemo(
		() => calcWindResistanceCoeff(stdBikeFrontalArea[bike.type], stdBikeDragCoefficient[bike.type], altitude),
		[bike]
	);
	const sendResistance = useMemo((): SendResistanceFunc => {
		if (!smartTrainerControl) {
			return async (_value: number) => {
				console.warn('sendResistance failed: No smart trainer connected');
			};
		}
		switch (resistance) {
			case 'basic':
				return async (value: number) => await smartTrainerControl.sendBasicResistance(value);
			case 'power':
				return async (value: number) => await smartTrainerControl.sendTargetPower(value);
			case 'slope':
				return async (value: number) => {
					await smartTrainerControl.sendWindResistance(windResistanceCoeff, windSpeed, draftingFactor);
					await smartTrainerControl.sendSlope(value, rollingResistance || rollingResistanceCoeff.asphalt);
					setControlParams((prev: ControlParams) => ({ ...prev, slope: value }));
				};
			default:
				throw new Error('Unknown resistance mode');
		}
	}, [resistance, rollingResistance, smartTrainerControl, windResistanceCoeff, setControlParams]);

	// Set the initial resistance and mode + register a cleanup.
	// Note: defaultResistance is not in the deps because we don't care
	//       if it changes.
	// TODO sendResistance could change in theory
	// biome-ignore lint/correctness/useExhaustiveDependencies: intentionally limited deps (carried over from ESLint).
	useEffect(() => {
		sendResistance(defaultResistance)
			.catch(console.error)
			.then(() => setEnabled(true));

		return () => {
			// Reset resistance to zero.
			sendResistance(0).catch(console.error);
			setControlParams((prev: ControlParams) => {
				const newParams = { ...prev };

				delete newParams.slope;

				return newParams;
			});
		};
	}, []);

	const handleChange = (_ev: never, value: number) => {
		setEnabled(false);
		sendResistance(value)
			.catch(console.error)
			.then(() => setEnabled(true));
	};

	return (
		<RecordCard
			title={resistanceControlName}
			titleId="resistance-control"
			icon={IconResistance}
			iconColor="primary.main"
		>
			<Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 1 }}>
				<Box component="output" aria-live="polite" sx={{ ...recordNumberSx, fontSize: recordFont.heroPair }}>
					{displayValue}
					<Box
						component="span"
						sx={{
							fontSize: '0.5em',
							fontWeight: 600,
							letterSpacing: 0,
							ml: '0.3em',
							color: 'text.secondary',
						}}
					>
						{resistanceUnit}
					</Box>
				</Box>
				<Box
					sx={{
						fontSize: recordFont.small,
						color: 'text.secondary',
						whiteSpace: 'nowrap',
						fontVariantNumeric: 'tabular-nums',
					}}
				>
					{minResistance}–{maxResistance}
				</Box>
			</Box>
			{/* Side padding keeps the thumb inside the card. */}
			<Box sx={{ px: 1 }}>
				<Slider
					valueLabelDisplay="off"
					aria-labelledby="resistance-control"
					getAriaValueText={valuetext}
					disabled={!enabled}
					min={minResistance}
					step={resistanceStep}
					max={maxResistance}
					defaultValue={defaultResistance}
					onChange={(_ev, value) => setDisplayValue(value as number)}
					onChangeCommitted={handleChange}
					sx={{
						display: 'block',
						// MUI adds 20px above and below on touch screens. The thumb's own 42px
						// touch area is enough, and the extra padding doesn't fit short cards.
						py: '10px',
						'@media (pointer: coarse)': { py: '10px' },
					}}
				/>
			</Box>
		</RecordCard>
	);
}
