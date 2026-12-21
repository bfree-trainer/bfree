// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Alert from '@mui/material/Alert';
import CardActions from '@mui/material/CardActions';
import CardContent from '@mui/material/CardContent';
import { ActionButton, SensorCard } from 'components/SensorCard';
import { type Paired, pairDevice, readBatteryLevel, startBatteryLevelNotifications } from 'lib/ble';
import { type GlobalState, getGlobalState, useGlobalState } from 'lib/global';
import { type ReactNode, useEffect, useRef, useState } from 'react';

type Severity = 'error' | 'info' | 'success' | 'warning';

type InfoMessage = {
	message: string;
	severity: Severity;
};

function DeviceStatus({ wait, severity, children }: { wait?: boolean; severity: Severity; children: any }) {
	return (
		<CardContent>
			<Alert severity={severity}>{children}</Alert>
		</CardContent>
	);
}

export default function Ble({
	icon,
	title,
	globalBtDeviceName,
	filter,
	optionalServices,
	connectCb,
	disconnectCb,
	extraAction,
	children,
}: {
	icon: ReactNode;
	title: string;
	globalBtDeviceName: keyof GlobalState;
	filter?: Parameters<typeof pairDevice>[0];
	optionalServices?: Parameters<typeof pairDevice>[1];
	connectCb: (server: BluetoothRemoteGATTServer) => Promise<void>;
	disconnectCb: (btd: Paired) => void;
	extraAction?: ReturnType<typeof ActionButton>;
	children?: ReactNode;
}) {
	const btDeviceKey = `btDevice_${globalBtDeviceName}` as keyof GlobalState;
	const battKey = `batt_${globalBtDeviceName}` as keyof GlobalState;
	const pairedWithMessage = (btd: Paired | null): InfoMessage => ({
		message: btd ? `Paired with\n${btd.device.name}` : 'No sensor connected',
		severity: 'info',
	});
	const [btAvailable, setBtAvailable] = useState(false);
	const [isPairing, setIsPairing] = useState(false);
	const [btDevice, setBtDevice] = useGlobalState(btDeviceKey) as [Paired | null, (v: Paired | null) => void];
	// Battery level is kept in the global state so that it survives leaving and
	// coming back to this page.
	const [batteryLevel, setBatteryLevel] = useGlobalState(battKey) as [number, (v: number) => void];
	const [info, setInfo] = useState<InfoMessage>(() => pairedWithMessage(btDevice));

	// The BLE callbacks registered in pairDevice() outlive the render (and even
	// the mount) they were created in, so they must never capture state or
	// props directly. Everything they need is read through this ref instead.
	const latest = useRef({ connectCb, disconnectCb });
	latest.current = { connectCb, disconnectCb };
	const mounted = useRef(false);
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	// Keep the status message in sync if the device changes behind our back,
	// e.g. it was unpaired because a reconnect failed while on another page.
	// biome-ignore lint/correctness/useExhaustiveDependencies: only re-run when the device changes.
	useEffect(() => {
		if (!isPairing) {
			setInfo((prev) => (prev.severity === 'info' ? pairedWithMessage(btDevice) : prev));
		}
	}, [btDevice]);

	/**
	 * Unpair a specific device. Operates on the device given as an argument and
	 * the current global state, never on a value captured in an old render.
	 */
	const unpair = (dev: Paired | null) => {
		if (!dev) return;
		dev.disconnect();
		// Only clear the global slot if it still holds this device; a newer
		// device might have been paired in the meantime.
		if (getGlobalState(btDeviceKey) === dev) {
			setBtDevice(null);
			setBatteryLevel(-1);
		}
		latest.current.disconnectCb(dev);
	};

	const unpairDevice = () => {
		unpair(getGlobalState(btDeviceKey) as Paired | null);
		setInfo(pairedWithMessage(null));
		setIsPairing(false);
	};

	useEffect(() => {
		navigator.bluetooth
			.getAvailability()
			.then((v) => setBtAvailable(v))
			.catch(() => {});
	}, []);

	const scanDevices = async () => {
		if (isPairing) return;
		setIsPairing(true);

		// Drop the old device first, connected or not, so that its reconnect
		// handler can't interfere with the new one.
		unpair(getGlobalState(btDeviceKey) as Paired | null);

		try {
			setInfo({ message: 'Searching for sensor\u2026', severity: 'info' });

			let newBtDevice: Paired | null = null;
			newBtDevice = await pairDevice(
				filter || null,
				['battery_service', ...(optionalServices ?? [])],
				async ({ device, server }) => {
					try {
						try {
							setBatteryLevel(await readBatteryLevel(server));
							await startBatteryLevelNotifications(server, setBatteryLevel);
						} catch (err) {
							console.log(`Device ${device.name} doesn't support battery_level`);
						}

						await latest.current.connectCb(server);
					} catch (err) {
						console.error(err);
						if (mounted.current) {
							setInfo({ message: `${err}`, severity: 'error' });
						}
					}
				},
				() => {
					// Unpair if we can't reconnect.
					unpair(newBtDevice);
					if (mounted.current) {
						setInfo({ message: 'Connection lost', severity: 'warning' });
					}
				}
			);

			setBtDevice(newBtDevice);
			if (mounted.current) {
				setInfo(pairedWithMessage(newBtDevice));
			}
		} catch (err) {
			const msg = `${err}`;
			if (!mounted.current) {
				// Nothing to show.
			} else if (msg.startsWith('NotFoundError: User cancelled')) {
				setInfo({ message: 'Pairing cancelled', severity: 'warning' });
			} else {
				setInfo({ message: msg, severity: 'error' });
			}
		} finally {
			if (mounted.current) {
				setIsPairing(false);
			}
		}
	};

	return (
		<SensorCard
			icon={icon}
			title={title}
			batteryLevel={batteryLevel}
			actions={
				<CardActions>
					<ActionButton wait={isPairing} disabled={!btAvailable} onClick={scanDevices}>
						Scan
					</ActionButton>
					<ActionButton wait={false} disabled={!btDevice} onClick={unpairDevice}>
						Unpair
					</ActionButton>
					{extraAction || ''}
				</CardActions>
			}
		>
			{children}
			<DeviceStatus wait={isPairing} severity={info.severity}>
				{info.message.split('\n').map((line, i) => (
					<span key={i}>
						{`${line}`}
						<br />
					</span>
				))}
			</DeviceStatus>
		</SensorCard>
	);
}
