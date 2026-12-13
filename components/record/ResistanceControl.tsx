// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import IconResistance from '@mui/icons-material/FitnessCenter';
import Slider from '@mui/material/Slider';
import { useEffect, useState, useMemo } from 'react';
import { useGlobalState, ControlParams } from 'lib/global';
import {
	stdBikeFrontalArea,
	stdBikeDragCoefficient,
	rollingResistanceCoeff,
	calcWindResistanceCoeff,
} from 'lib/virtual_params';
import { PowerLimits } from 'components/ride/PowerResistance';
import RecordCard, { recordFont } from 'components/record/RecordCard';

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

/** Scale marks at both ends of the slider's actual range. */
function rangeMarks(min: number, max: number, unit: string): { value: number; label: string }[] {
	return [
		{ value: min, label: `${min} ${unit}` },
		{ value: max, label: `${max} ${unit}` },
	];
}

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
	const marks = rangeMarks(minResistance, maxResistance, resistanceUnit);
	// Shown in the card heading; follows the thumb while dragging.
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
	}, []); // eslint-disable-line react-hooks/exhaustive-deps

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
			titleAside={`${displayValue} ${resistanceUnit}`}
		>
			{/* Side padding keeps the thumb and end marks inside the card. */}
			<Box sx={{ px: 'clamp(0.5rem, 5cqi, 1rem)' }}>
				<Slider
					valueLabelDisplay="auto"
					aria-labelledby="resistance-control"
					getAriaValueText={valuetext}
					disabled={!enabled}
					marks={marks}
					min={minResistance}
					step={resistanceStep}
					max={maxResistance}
					defaultValue={defaultResistance}
					onChange={(_ev, value) => setDisplayValue(value as number)}
					onChangeCommitted={handleChange}
					sx={{
						// Marks get 20px of bottom margin by default; the card padding is enough.
						mb: 0,
						'& .MuiSlider-markLabel': { fontSize: recordFont.small, top: '1.75rem' },
						'& .MuiSlider-markLabel[data-index="0"]': { transform: 'translateX(-25%)' },
						'& .MuiSlider-markLabel[data-index="1"]': { transform: 'translateX(-75%)' },
						// Too short for the scale labels: keep just the slider.
						'@container (max-height: 6.5rem)': { '& .MuiSlider-markLabel': { display: 'none' } },
					}}
				/>
			</Box>
		</RecordCard>
	);
}
