// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import ArrowOutwardIcon from '@mui/icons-material/ArrowOutward';
import ArrowRightAltIcon from '@mui/icons-material/ArrowRightAlt';
import Modal from '@mui/material/Modal';
import Slider from '@mui/material/Slider';
import { styled, type Theme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import SensorValue from 'components/SensorValue';
import { useGlobalState } from 'lib/global';
import { modalBorder } from 'lib/tokens';
import { speedUnitConv } from 'lib/units';
import { useEffect, useRef, useState } from 'react';

const PREFIX = 'TrainerControl';
const classes = {
	root: `${PREFIX}-root`,
	paper: `${PREFIX}-paper`,
	trainerControl: `${PREFIX}-trainerControl`,
};

const makeStyles = ({ theme }: { theme: Theme }) => ({
	[`& .${classes.root}`]: {
		marginTop: '1em',
		width: '80%',
	},
	[`& .${classes.paper}`]: {
		position: 'absolute',
		width: '90vw',
		maxWidth: 400,
		backgroundColor: theme.palette.background.paper,
		border: modalBorder,
		boxShadow: theme.shadows[5],
		padding: theme.spacing(2, 4, 3),
	},
	[`& .${classes.trainerControl}`]: {
		marginTop: '1em',
		margin: 'auto',
		width: '80%',
	},
});

const StyledModal = styled(Modal)(makeStyles);
const StyledDiv = styled('div')(makeStyles);

function getModalStyle() {
	const top = 50;
	const left = 50;

	return {
		top: `${top}%`,
		left: `${left}%`,
		transform: `translate(-${top}%, -${left}%)`,
	};
}

function valueText(value: number) {
	return `${value} %`;
}

export function TrainerControlBasicResistance({ className }) {
	const [smartTrainerControl] = useGlobalState('smart_trainer_control');

	const setBasicResistance = (_ev: any, value: number) => {
		if (smartTrainerControl) {
			smartTrainerControl.setBasicResistance(value).catch(console.error);
		}
	};

	return (
		<StyledDiv className={className || classes.root}>
			<Typography id="discrete-slider" gutterBottom>
				Basic Resistance
			</Typography>
			<Slider
				defaultValue={0}
				getAriaValueText={valueText}
				aria-labelledby="discrete-slider"
				valueLabelDisplay="auto"
				step={10}
				marks
				min={0}
				max={100}
				disabled={!(smartTrainerControl && smartTrainerControl.setBasicResistance)}
				onChangeCommitted={setBasicResistance}
			/>
		</StyledDiv>
	);
}

export function TrainerTestModal({ open, onClose }) {
	const modalStyle = getModalStyle();
	const [btDevice] = useGlobalState(`btDevice_smart_trainer`);

	const handleClose = () => {
		onClose();
	};

	const body = (
		<div style={modalStyle} className={classes.paper}>
			<h2 id="trainer-test-modal-title">Test {(btDevice && btDevice.device.name) || 'trainer'}</h2>
			<TrainerControlBasicResistance className={classes.trainerControl} />
			<p id="trainer-test-modal-description">Drag the slider to adjust resistance.</p>
		</div>
	);

	return (
		<StyledModal
			open={open}
			onClose={handleClose}
			aria-labelledby="trainer-test-modal-title"
			aria-describedby="trainer-test-modal-description"
		>
			{body}
		</StyledModal>
	);
}

function TemperatureCondition({ tempCond }: { tempCond: number }) {
	switch (tempCond) {
		case 1:
			return (
				<p>
					<b>Temperature:</b> Too low
				</p>
			);
		case 2:
			return (
				<p>
					<b>Temperature:</b> OK
				</p>
			);
		case 3:
			return (
				<p>
					<b>Temperature:</b> Too high
				</p>
			);
		default:
			return <p></p>;
	}
}

function SpeedCondArrow({ speedCond }: { speedCond: number }) {
	switch (speedCond) {
		case 1:
			return <ArrowOutwardIcon />;
		case 2:
			return <ArrowRightAltIcon />;
		default:
			return <></>;
	}
}

export function TrainerCalibrationModal({ open, onClose }) {
	const modalStyle = getModalStyle();
	const [unitSpeed] = useGlobalState('unitSpeed');
	const speedUnit = speedUnitConv[unitSpeed];
	const [btDevice] = useGlobalState(`btDevice_smart_trainer`);
	const [smartTrainerStatus] = useGlobalState('smart_trainer');
	const [smartTrainerControl] = useGlobalState('smart_trainer_control');
	const [targetSpeed, setTargetSpeed] = useState('');
	const [speedCond, setSpeedCond] = useState<number>(0);
	const [tempCond, setTempCond] = useState<number>(0);
	const [calResult, _setCalResult] = useState<'PENDING' | 'PASSED' | 'FAILED'>('PENDING');
	// The effect cleanup below runs long after the render it was created in, so
	// it needs the current result, not the one captured when the modal opened.
	const calResultRef = useRef(calResult);
	const setCalResult = (v: typeof calResult) => {
		calResultRef.current = v;
		_setCalResult(v);
	};

	const handleClose = () => {
		onClose();
	};

	useEffect(() => {
		let tim: ReturnType<typeof setTimeout> | null = null;
		if (calResult === 'PASSED') {
			tim = setTimeout(handleClose, 1000);
		}
		return () => {
			if (tim) {
				clearTimeout(tim);
			}
		};
	}, [calResult]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: intentionally limited deps (carried over from ESLint).
	useEffect(
		() => {
			let tim: ReturnType<typeof setTimeout>;
			let cancelled = false;
			const statusListener = (data) => {
				if (data.targetSpeed) {
					if (data.targetSpeed == -1) {
						setTargetSpeed('slowly');
					} else {
						const targetSpeed = speedUnit.convTo(data.targetSpeed);
						setTargetSpeed(`around ${targetSpeed.toFixed(0)} ${speedUnit.name}`);
					}
				}
				setTempCond(data.tempCond);
				setSpeedCond(data.speedCond);

				if (data.spinDownCalRes !== undefined) {
					setTargetSpeed('');
					clearTimeout(tim);
					setCalResult(data.spinDownCalRes ? 'PASSED' : 'FAILED');
				}
			};

			if (open && smartTrainerControl) {
				setCalResult('PENDING');
				const cal = async () => {
					//await smartTrainerControl.sendCalibrationReset();
					await smartTrainerControl.sendCalibrationReq();
					if (cancelled) return;

					// Calibration response page
					smartTrainerControl.addPageListener(1, statusListener);
					// Calibration in progress page
					smartTrainerControl.addPageListener(2, statusListener);

					// Timeout if we never receive anything conclusive.
					tim = setTimeout(() => {
						setCalResult('FAILED');
						smartTrainerControl.sendCalibrationCancel().catch(console.error);
					}, 30000); // TODO const for this
				};
				cal().catch((err) => {
					console.error(err);
					setCalResult('FAILED');
				});
			}

			return () => {
				cancelled = true;
				if (open && smartTrainerControl) {
					if (tim) {
						clearTimeout(tim);
					}
					if (calResultRef.current === 'PENDING') {
						smartTrainerControl.sendCalibrationCancel().catch(console.error);
					}
					smartTrainerControl.removePageListener(1, statusListener);
					smartTrainerControl.removePageListener(2, statusListener);
					tim = null;
				}
			};
		},
		// We don't actually care if smartTrainerControl changes because the user
		// in that case the user should just reopen the modal.
		[open]
	);

	const body = (
		<div style={modalStyle} className={classes.paper}>
			<h2 id="calibration-modal-title">Calibrate {(btDevice && btDevice.device.name) || 'trainer'}</h2>
			<p id="calibration-modal-description">
				{targetSpeed !== '' ? `Pedal ${targetSpeed} to start calibration.` : ''}
			</p>
			<TemperatureCondition tempCond={tempCond} />
			<p>
				<b>Calibration status:</b> {calResult}
			</p>
			<SensorValue sensorType={'smart_trainer'} sensorValue={smartTrainerStatus} />
			<SpeedCondArrow speedCond={speedCond} />
		</div>
	);

	return (
		<StyledModal
			open={open}
			onClose={handleClose}
			aria-labelledby="calibration-modal-title"
			aria-describedby="calibration-modal-description"
		>
			{body}
		</StyledModal>
	);
}
