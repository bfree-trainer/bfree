// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconHeart from '@mui/icons-material/Favorite';
import NotificationsIcon from '@mui/icons-material/Notifications';
import Alert from '@mui/material/Alert';
import AppBar from '@mui/material/AppBar';
import Badge from '@mui/material/Badge';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Popover from '@mui/material/Popover';
import Stack from '@mui/material/Stack';
import { styled } from '@mui/material/styles';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import {
	type AppNotification,
	type GlobalState,
	type SensorType,
	sensorNames,
	setGlobalState,
	useGlobalState,
} from 'lib/global';
import { type TrainerMeasurements, useHeartRateMeasurement } from 'lib/measurements';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/router';
import React, { type ReactNode, useState } from 'react';
import BatteryLevel from './BatteryLevel';

type Notification = AppNotification & {
	icon?: React.ReactNode;
	permanent?: boolean; // can't be cleared with X, i.e. action is mandatory
};

const sxArrowEnabled = {
	'&:hover': {
		color: 'grey',
		cursor: 'pointer',
	},
};

const sxArrowDisabled = {
	visibility: 'hidden',
};

const Offset = styled('div')(({ theme }) => theme.mixins.toolbar);

function BackButton({ disable, onClick }: { disable: boolean; onClick?: (e?: React.MouseEvent<HTMLElement>) => void }) {
	return (
		<IconButton
			aria-label="Go back"
			disabled={disable}
			onClick={onClick}
			sx={disable ? sxArrowDisabled : { color: 'inherit', ...sxArrowEnabled }}
			size="small"
		>
			<Typography component="span" aria-hidden>
				&larr;
			</Typography>
		</IconButton>
	);
}

function HomeLogo() {
	return (
		<Link href="/" aria-label="Bfree home" style={{ display: 'flex', alignItems: 'center', marginRight: 12 }}>
			<Image src="/icon-192x192.png" alt="" width={32} height={32} priority />
		</Link>
	);
}

function getSmartTrainerWarns(smartTrainerStatus: null | TrainerMeasurements): Notification[] {
	const warns: Notification[] = [];

	if (!smartTrainerStatus) {
		return [
			{
				severity: 'error',
				permanent: true,
				text: 'Smart trainer not connected \u2014 go to Setup > Sensors to connect',
			},
		];
	}

	const { calStatus } = smartTrainerStatus;
	if (calStatus.powerCalRequired) {
		warns.push({
			severity: 'warning',
			permanent: true,
			text: 'Your trainer needs power calibration before riding',
		});
	}
	if (calStatus.resistanceCalRequired) {
		warns.push({ severity: 'warning', permanent: true, text: 'Your trainer needs resistance calibration' });
	}
	if (calStatus.userConfigRequired) {
		warns.push({
			severity: 'warning',
			permanent: true,
			text: 'Trainer needs rider settings \u2014 update weight and bike info in Setup',
		});
	}

	return warns;
}

const batteryPoweredSensors: SensorType[] = [
	'cycling_cadence',
	'cycling_power',
	'cycling_speed',
	'cycling_speed_and_cadence',
	'heart_rate',
	'smart_trainer',
];

function useBatteryLevelAlerts(): Notification[] {
	const sensors: [sensorType: string, battLevel: number][] = batteryPoweredSensors.map((sensorType) => [
		sensorType,
		// biome-ignore lint/correctness/useHookAtTopLevel: batteryPoweredSensors is a constant, so the hook order is stable.
		useGlobalState(`batt_${sensorType}` as keyof GlobalState)[0],
	]);

	const getIcon = (l: number) => <BatteryLevel batteryLevel={l} />;
	return sensors
		.filter(([_, battLevel]) => battLevel >= 0 && battLevel <= 20)
		.map(([sensorType, battLevel]) => ({
			severity: 'warning',
			icon: getIcon(battLevel),
			text: `Low battery: ${sensorNames[sensorType]}`,
		}));
}

function useHeartRateAlerts() {
	const meas = useHeartRateMeasurement();
	const [
		{
			heartRate: { max: maxHeartRate },
		},
	] = useGlobalState('rider');
	const alerts: Notification[] = [];

	if (meas) {
		if (!meas.contactDetected) {
			alerts.push({
				severity: 'error',
				icon: <IconHeart />,
				text: 'Heart rate sensor: no skin contact detected',
			});
		}
		if (meas.heartRate > maxHeartRate) {
			alerts.push({
				severity: 'warning',
				icon: <IconHeart />,
				text: `Heart rate is above your ${maxHeartRate} BPM limit`,
			});
		}
	}

	return alerts;
}

function useNotifications(): [Notification[], (notification: Notification) => void] {
	const [clearedNotifications, setClearedNotifications] = useState<string[]>([]);
	const [smartTrainerStatus] = useGlobalState('smart_trainer');
	const [pendingNotifications] = useGlobalState('pendingNotifications');
	const batteryLevelAlerts = useBatteryLevelAlerts();
	const heartRateAlerts = useHeartRateAlerts();
	const notifications: Notification[] = [
		...getSmartTrainerWarns(smartTrainerStatus),
		...batteryLevelAlerts,
		...heartRateAlerts,
		...pendingNotifications,
	].filter(({ text }) => !clearedNotifications.includes(text));
	const clearNotification = (notification: Notification) => {
		if ('id' in notification && pendingNotifications.some((n) => n.id === notification.id)) {
			setGlobalState(
				'pendingNotifications',
				pendingNotifications.filter((n) => n.id !== notification.id)
			);
		} else {
			setClearedNotifications([...clearedNotifications, notification.text]);
		}
	};

	return [notifications, clearNotification];
}

function Notifications({
	notifications,
	clearNotification,
}: {
	notifications: Notification[];
	clearNotification: (notifications: Notification) => void;
}) {
	const [anchorEl, setAnchorEl] = React.useState<HTMLButtonElement | null>(null);

	const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
		setAnchorEl(event.currentTarget);
	};

	const handleClose = () => {
		setAnchorEl(null);
	};

	const open = Boolean(anchorEl);
	const id = open ? 'simple-popover' : undefined;

	return (
		<Box>
			<IconButton
				size="large"
				aria-label={
					notifications.length > 0
						? `${notifications.length} notification${notifications.length !== 1 ? 's' : ''}`
						: 'No notifications'
				}
				color="inherit"
				onClick={handleClick}
			>
				<Badge badgeContent={notifications.length} color="error">
					<NotificationsIcon />
				</Badge>
			</IconButton>
			<Popover
				id={id}
				open={open}
				anchorEl={anchorEl}
				onClose={handleClose}
				anchorOrigin={{
					vertical: 'bottom',
					horizontal: 'left',
				}}
			>
				<Stack sx={{ width: '100%' }} spacing={1}>
					{notifications.length ? (
						notifications.map((msg, i) => (
							<Alert
								icon={msg.icon}
								severity={msg.severity}
								onClose={msg.permanent ? undefined : () => clearNotification(msg)}
								key={`notification_${i}`}
							>
								{msg.text}
							</Alert>
						))
					) : (
						<Typography sx={{ p: 2 }}>No notifications</Typography>
					)}
				</Stack>
			</Popover>
		</Box>
	);
}

export default function Title({
	disableBack,
	href,
	className,
	children,
}: {
	disableBack?: boolean;
	href?: string;
	className?: string;
	children: ReactNode;
}) {
	const router = useRouter();
	const [notifications, clearNotification] = useNotifications();

	const goBack = (e: React.MouseEvent<HTMLElement>) => {
		if (disableBack) {
			e.preventDefault();
		} else if (href) {
			router.push(href);
		} else {
			router.back();
		}
	};

	return (
		<Box sx={{ flexGrow: 1 }}>
			<AppBar position="fixed" elevation={0} sx={{ left: 0, width: '100%' }}>
				<Toolbar>
					<BackButton disable={disableBack} onClick={goBack} />
					<HomeLogo />
					<Typography variant="h6" noWrap component="div">
						{children}
					</Typography>
					<Box sx={{ flexGrow: 1 }} />
					<Box>
						<Notifications notifications={notifications} clearNotification={clearNotification} />
					</Box>
				</Toolbar>
			</AppBar>
			<Offset />
		</Box>
	);
}
