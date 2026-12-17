// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconResistance from '@mui/icons-material/FitnessCenter';
import Typography from '@mui/material/Typography';
import RecordCard, { recordFont } from 'components/record/RecordCard';
import type { LapTriggerMethod } from 'lib/activity_log';
import { type ControlParams, getGlobalState, useGlobalState } from 'lib/global';
import { getDayPeriod } from 'lib/locale';
import {
	getCyclingCadenceMeasurement,
	getCyclingPowerMeasurement,
	getCyclingSpeedMeasurement,
	getHeartRateMeasurement,
} from 'lib/measurements';
import { workoutRepository } from 'lib/orm';
import {
	calcWindResistanceCoeff,
	rollingResistanceCoeff,
	stdBikeDragCoefficient,
	stdBikeFrontalArea,
} from 'lib/virtual_params';
import createWorkoutRunner, { type RunnerResponse } from 'lib/workout_runner';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export default function WorkoutController({
	setMeta,
	doSplit,
	endRide,
}: {
	setMeta: (avatar: string, name: string) => void;
	doSplit: (time: number, lapTrigger: LapTriggerMethod) => void;
	endRide: (notes?: string) => void;
}) {
	const router = useRouter();
	const [elapsedTime] = useGlobalState('elapsedTime');
	const [smartTrainerControl] = useGlobalState('smart_trainer_control');
	const [_controlParams, setControlParams] = useGlobalState('control_params');
	const [bike] = useGlobalState('bike');
	const [workoutRunner, setWorkoutRunner] = useState<ReturnType<typeof createWorkoutRunner>>();
	const altitude = 0;
	const windSpeed = 0; // head/tail component.
	const draftingFactor = 1.0; // 0.0 would be no air resistance simulation, where as 1.0 means no drafting effect.
	const windResistanceCoeff = useMemo(
		() => calcWindResistanceCoeff(stdBikeFrontalArea[bike.type], stdBikeDragCoefficient[bike.type], altitude),
		[bike]
	);
	const [message, setMessage] = useState('');
	const { id: workoutId, type: rideType } = router.query;

	// The parent creates new callbacks on every render, i.e. on every tick.
	// Those must not restart the runner because the script would lose its state.
	const callbacksRef = useRef({ setMeta, doSplit, endRide });
	useEffect(() => {
		callbacksRef.current = { setMeta, doSplit, endRide };
	});

	const sendBasic = useCallback(
		async (value: number) => {
			await smartTrainerControl.sendBasicResistance(value);
		},
		[smartTrainerControl]
	);

	const sendPower = useCallback(
		async (value: number) => {
			await smartTrainerControl.sendTargetPower(value);
		},
		[smartTrainerControl]
	);
	const sendSlope = useCallback(
		async (value: number) => {
			await smartTrainerControl.sendWindResistance(windResistanceCoeff, windSpeed, draftingFactor);
			// TODO Configurable rolling resistance
			await smartTrainerControl.sendSlope(value, rollingResistanceCoeff.asphalt);
			setControlParams((prev: ControlParams) => ({ ...prev, slope: value }));
		},
		[setControlParams, smartTrainerControl, windResistanceCoeff]
	);

	// Load workout runner
	useEffect(() => {
		let wr: ReturnType<typeof createWorkoutRunner>;

		if (router.isReady && rideType === 'workout' && typeof workoutId === 'string') {
			let prevType: 'basicLoad' | 'power' | 'slope' | undefined;
			let prevValue: number | undefined;
			setWorkoutRunner((prevRunner) => {
				if (prevRunner) {
					// Hopefully we'll never end up doing this because this
					// could break the running exercise.
					prevRunner.terminate();
				}

				const { avatar, name, script } = workoutRepository.findById(workoutId) || {};
				if (!script) {
					// TODO We should show an error
					return null;
				}

				callbacksRef.current.setMeta(avatar, `${name} ${getDayPeriod(new Date(Date.now()))}`);

				if (!smartTrainerControl) {
					// We cannot continue further on without
					// a smartTrainerControl
					// TODO Show error
					console.error('No smart trainer registered');
					return null;
				}

				wr = createWorkoutRunner(script);
				wr.onMessage((msg: RunnerResponse) => {
					// TODO Technically we should check that msg.time makes sense
					if (+!!msg.basicLoad + +!!msg.power + +!!msg.slope + +msg.doStop > 1) {
						// TODO Better error handling
						console.error('Only one of the three resistance controls can be set at once');
						return;
					}

					if (msg.notes) {
						getGlobalState('currentActivityLog')?.setNotes(msg.notes);
					}
					if (msg.doSplit) {
						// Laps are in wall-clock time, whereas msg.time is elapsed time.
						callbacksRef.current.doSplit(Date.now(), msg.doSplit);
					}

					if (msg.doStop && typeof msg.doStop === 'string') {
						callbacksRef.current.endRide(msg.doStop);
					} else if (msg.doStop) {
						callbacksRef.current.endRide();
					} else if (typeof msg.basicLoad === 'number') {
						if (prevType != 'basicLoad' || prevValue != msg.basicLoad) {
							sendBasic(msg.basicLoad).catch(console.error);
						}
						prevType = 'basicLoad';
						prevValue = msg.basicLoad;
					} else if (typeof msg.power === 'number') {
						if (prevType != 'power' || prevValue != msg.power) {
							sendPower(msg.power).catch(console.error);
						}
						prevType = 'power';
						prevValue = msg.power;
					} else if (typeof msg.slope === 'number') {
						if (prevType != 'slope' || prevValue != msg.slope) {
							sendSlope(msg.slope).catch(console.error);
						}
						prevType = 'slope';
						prevValue = msg.slope;
					}

					if (msg.message) {
						setMessage((_prev) => msg.message);
					}
				});

				return wr;
			});
		}

		return () => {
			if (wr) {
				// Reset resistance to zero.
				sendBasic(0).catch(console.error);
				setControlParams((prev: ControlParams) => {
					const newParams = { ...prev };

					delete newParams.slope;

					return newParams;
				});

				wr.terminate();
			}
		};
	}, [rideType, router.isReady, sendBasic, sendPower, sendSlope, setControlParams, smartTrainerControl, workoutId]);

	// Call the workout script on every tick.
	// How? We sort of cheat a bit, we never registered to any event but we
	// happen to know that elapsedTime is only updated at the tick of the
	// logger.
	useEffect(() => {
		if (!workoutRunner) {
			return;
		}

		const cadence = getCyclingCadenceMeasurement();
		const power = getCyclingPowerMeasurement();
		const speed = getCyclingSpeedMeasurement();
		const heartRate = getHeartRateMeasurement();
		const distance = getGlobalState('rideDistance');

		workoutRunner.sendMessage({
			time: elapsedTime,
			distance,
			speed: speed?.speed,
			cadence: cadence?.cadence,
			heartRate: heartRate?.heartRate,
			power: power?.power,
		});
	}, [workoutRunner, elapsedTime]);

	/* TODO Show the actual workout stats */
	return (
		<RecordCard
			title="Workout"
			icon={IconResistance}
			iconColor="primary.main"
			bodySx={{ justifyContent: 'center' }}
		>
			<Typography sx={{ fontSize: recordFont.small, color: 'text.secondary', overflow: 'hidden' }}>
				{message}
			</Typography>
		</RecordCard>
	);
}
