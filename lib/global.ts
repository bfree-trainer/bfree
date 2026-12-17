// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { useCallback } from 'react';
import { createGlobalState } from 'react-hooks-global-state';
import type { createActivityLog } from './activity_log';
import type { BtDevice } from './ble';
import type { CppMeasurements, CscMeasurements, HrmMeasurements, TrainerMeasurements } from './measurements';

export type SensorType =
	| 'cycling_cadence'
	| 'cycling_power'
	| 'cycling_speed'
	| 'cycling_speed_and_cadence'
	| 'heart_rate'
	| 'smart_trainer';

export type SensorSourceType = {
	id: SensorType;
	name: string;
};

export type Rider = {
	weight: number;
	ftp: number;
	heartRate: {
		rest: number;
		max: number;
	};
};

// All the control params that we need to know globally for logging.
export type ControlParams = {
	slope?: number;
};

export const sensorNames: { [k in SensorType]: string } = {
	cycling_cadence: 'cadence sensor',
	cycling_power: 'power sensor',
	cycling_speed: 'speed sensor',
	cycling_speed_and_cadence: 'speed and cadence sensor',
	heart_rate: 'heart rate sensor',
	smart_trainer: 'smart trainer',
};

export const cadenceSourceTypes: SensorSourceType[] = [
	{
		id: 'cycling_cadence',
		name: sensorNames['cycling_cadence'],
	},
	{
		id: 'cycling_speed_and_cadence',
		name: sensorNames['cycling_speed_and_cadence'],
	},
	{
		id: 'cycling_power',
		name: sensorNames['cycling_power'],
	},
	{
		id: 'smart_trainer',
		name: 'trainer',
	},
];

export const speedSourceTypes: SensorSourceType[] = [
	{
		id: 'cycling_power',
		name: sensorNames['cycling_power'],
	},
	{
		id: 'cycling_speed',
		name: sensorNames['cycling_speed'],
	},
	{
		id: 'cycling_speed_and_cadence',
		name: sensorNames['cycling_speed_and_cadence'],
	},
	{
		id: 'smart_trainer',
		name: 'trainer',
	},
];

export const powerSourceTypes: SensorSourceType[] = [
	{
		id: 'cycling_power',
		name: sensorNames['cycling_power'],
	},
	{
		id: 'smart_trainer',
		name: 'trainer',
	},
];

export type AppNotification = {
	id?: number;
	severity: 'success' | 'info' | 'warning' | 'error';
	text: string;
};

let _notificationId = 0;

export type GlobalState = {
	// Config
	samplingRate: number;
	cadenceSources: SensorSourceType[];
	speedSources: SensorSourceType[];
	powerSources: SensorSourceType[];
	unitDistance: 'km' | 'm' | 'mi';
	unitSpeed: 'kmph' | 'mph';
	rider: Rider;
	bike: {
		wheelCircumference: number;
		weight: number;
		type: 'atb' | 'commuter' | 'road' | 'racing';
	};
	lapResetsAgg: boolean;
	dateLocale: string;
	// Sensors
	btDevice_cycling_cadence: null | BtDevice;
	btDevice_cycling_power: null | BtDevice;
	btDevice_cycling_speed: null | BtDevice;
	btDevice_cycling_speed_and_cadence: null | BtDevice;
	btDevice_heart_rate: null | BtDevice;
	btDevice_smart_trainer: null | BtDevice;
	// Battery Levels
	batt_cycling_cadence: number;
	batt_cycling_power: number;
	batt_cycling_speed: number;
	batt_cycling_speed_and_cadence: number;
	batt_heart_rate: number;
	batt_smart_trainer: number;
	// Measurements
	cycling_cadence: null | CscMeasurements;
	cycling_power: null | CppMeasurements;
	cycling_speed: null | CscMeasurements;
	cycling_speed_and_cadence: null | CscMeasurements;
	heart_rate: null | HrmMeasurements;
	smart_trainer: null | TrainerMeasurements;
	// Control
	control_params: ControlParams;
	smart_trainer_control: any; // TODO This breaks typing of the whole global null | ReturnType<typeof createSmartTrainerController>;
	// Recording state
	currentActivityLog: null | ReturnType<typeof createActivityLog>;
	ridePaused: number; // -1 = not started; 0 = not paused; anything else is a timestamp
	/** Current GPS position for virtual rides, updated every recording tick. Null in all other ride modes. */
	virtualPosition: null | { lat: number; lon: number };
	elapsedTime: number;
	elapsedLapTime: number;
	rideDistance: number;
	lapDistance: number;
	// Transient notifications (not persisted)
	pendingNotifications: AppNotification[];
};

const LOCAL_STORAGE_KEY = 'settings';

export const configKeys = [
	'samplingRate',
	'cadenceSources',
	'speedSources',
	'powerSources',
	'unitDistance',
	'unitSpeed',
	'rider',
	'bike',
	'lapResetsAgg',
	'dateLocale',
] as const;
export type ConfigKey = (typeof configKeys)[number];
type Config = Pick<GlobalState, ConfigKey>;

/** Human-readable names of the settings, for messages. */
const configLabels: { [k in ConfigKey]: string } = {
	samplingRate: 'sampling rate',
	cadenceSources: 'cadence sources',
	speedSources: 'speed sources',
	powerSources: 'power sources',
	unitDistance: 'distance unit',
	unitSpeed: 'speed unit',
	rider: 'rider profile',
	bike: 'bike',
	lapResetsAgg: 'lap resets',
	dateLocale: 'date format',
};

const defaultConfig: Config = {
	samplingRate: 1, // s
	cadenceSources: [],
	speedSources: [],
	powerSources: [],
	unitDistance: 'km',
	unitSpeed: 'kmph',
	rider: {
		weight: 70,
		ftp: 200,
		heartRate: {
			rest: 50,
			max: 200,
		},
	},
	bike: {
		wheelCircumference: 2097, // mm
		weight: 10, // kg
		type: 'road',
	},
	lapResetsAgg: false,
	dateLocale: '',
};

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
	return allowed.includes(v as T) ? (v as T) : fallback;
}

function positiveNumber(v: unknown, fallback: number): number {
	return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback;
}

/**
 * Keep only known sources, in the stored order, without duplicates.
 * The names are taken from the current source list, so renamed sources stay consistent.
 */
function sources(v: unknown, allowed: SensorSourceType[], fallback: SensorSourceType[]): SensorSourceType[] {
	if (!Array.isArray(v)) {
		return fallback;
	}
	const ids = v.map((s) => (isRecord(s) ? s.id : undefined));
	return allowed.filter((a) => ids.includes(a.id)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}

/**
 * Whether the validated value is what was stored. Object key order, extra and
 * missing stored keys are ignored, and sources are compared by id only.
 */
function matchesStored(stored: unknown, value: unknown): boolean {
	if (Array.isArray(value)) {
		return (
			Array.isArray(stored) &&
			stored.length === value.length &&
			value.every((v, i) =>
				isRecord(v) && 'id' in v ? isRecord(stored[i]) && stored[i].id === v.id : matchesStored(stored[i], v)
			)
		);
	}
	if (isRecord(value)) {
		// Fields missing from the stored object (e.g. saved by an older version) just get defaults.
		return (
			isRecord(stored) && Object.keys(value).every((k) => !(k in stored) || matchesStored(stored[k], value[k]))
		);
	}
	return stored === value;
}

/**
 * Validate configuration read from storage or an imported file.
 * Every value that is missing or invalid falls back to the value in `base`,
 * so a partial or older settings object never leaves the app with a broken config.
 * `invalid` lists the keys whose stored value was present but (partly) unusable.
 */
function sanitizeConfig(raw: unknown, base: Config): { config: Config; invalid: ConfigKey[] } {
	const d = isRecord(raw) ? raw : {};
	const rider = isRecord(d.rider) ? d.rider : {};
	const heartRate = isRecord(rider.heartRate) ? rider.heartRate : {};
	const bike = isRecord(d.bike) ? d.bike : {};

	const config: Config = {
		samplingRate: positiveNumber(d.samplingRate, base.samplingRate),
		cadenceSources: sources(d.cadenceSources, cadenceSourceTypes, base.cadenceSources),
		speedSources: sources(d.speedSources, speedSourceTypes, base.speedSources),
		powerSources: sources(d.powerSources, powerSourceTypes, base.powerSources),
		unitDistance: oneOf(d.unitDistance, ['km', 'm', 'mi'] as const, base.unitDistance),
		unitSpeed: oneOf(d.unitSpeed, ['kmph', 'mph'] as const, base.unitSpeed),
		rider: {
			weight: positiveNumber(rider.weight, base.rider.weight),
			ftp: positiveNumber(rider.ftp, base.rider.ftp),
			heartRate: {
				rest: positiveNumber(heartRate.rest, base.rider.heartRate.rest),
				max: positiveNumber(heartRate.max, base.rider.heartRate.max),
			},
		},
		bike: {
			wheelCircumference: positiveNumber(bike.wheelCircumference, base.bike.wheelCircumference),
			weight: positiveNumber(bike.weight, base.bike.weight),
			type: oneOf(bike.type, ['atb', 'commuter', 'road', 'racing'] as const, base.bike.type),
		},
		lapResetsAgg: typeof d.lapResetsAgg === 'boolean' ? d.lapResetsAgg : base.lapResetsAgg,
		dateLocale: typeof d.dateLocale === 'string' ? d.dateLocale : base.dateLocale,
	};

	// A key is invalid if it was stored but didn't survive validation as-is.
	const invalid = configKeys.filter((k) => k in d && !matchesStored(d[k], config[k]));

	return { config, invalid };
}

/**
 * Read the saved configuration. Never throws: storage may be unavailable
 * (e.g. blocked by the browser) or hold data from an older or broken version.
 */
function loadConfig(): { config: Config; notification?: AppNotification } {
	if (typeof window === 'undefined') {
		return { config: defaultConfig };
	}

	let raw: string | null;
	try {
		raw = localStorage.getItem(LOCAL_STORAGE_KEY);
	} catch (err) {
		console.warn('Could not access saved settings:', err);
		return {
			config: defaultConfig,
			notification: {
				id: ++_notificationId,
				severity: 'warning',
				text: 'Your browser blocked access to saved settings. Defaults are used and changes won’t be saved.',
			},
		};
	}
	if (raw === null) {
		return { config: defaultConfig };
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch (err) {
		console.warn('Saved settings are not valid JSON, using defaults:', err);
		return {
			config: defaultConfig,
			notification: {
				id: ++_notificationId,
				severity: 'warning',
				text: 'Saved settings could not be read and were reset to defaults.',
			},
		};
	}

	const { config, invalid } = sanitizeConfig(parsed, defaultConfig);
	if (invalid.length > 0) {
		console.warn('Some saved settings were invalid and were reset:', invalid);
		return {
			config,
			notification: {
				id: ++_notificationId,
				severity: 'warning',
				text: `Some saved settings were invalid and were reset to defaults: ${invalid
					.map((k) => configLabels[k])
					.join(', ')}.`,
			},
		};
	}
	return { config };
}

const loaded = loadConfig();

const initialState: GlobalState = {
	...loaded.config,
	// Sensors
	btDevice_cycling_cadence: null,
	btDevice_cycling_power: null,
	btDevice_cycling_speed: null,
	btDevice_cycling_speed_and_cadence: null,
	btDevice_heart_rate: null,
	btDevice_smart_trainer: null,
	// Battery Levels
	batt_cycling_cadence: -1,
	batt_cycling_power: -1,
	batt_cycling_speed: -1,
	batt_cycling_speed_and_cadence: -1,
	batt_heart_rate: -1,
	batt_smart_trainer: -1,
	// Measurements
	cycling_cadence: null,
	cycling_power: null,
	cycling_speed: null,
	cycling_speed_and_cadence: null,
	heart_rate: null,
	smart_trainer: null,
	// Control
	control_params: {},
	smart_trainer_control: null,
	// Recording state
	currentActivityLog: null,
	ridePaused: -1,
	virtualPosition: null,
	elapsedTime: 0,
	elapsedLapTime: 0,
	rideDistance: 0,
	lapDistance: 0,
	pendingNotifications: loaded.notification ? [loaded.notification] : [],
};

const { useGlobalState: _useGlobalState, getGlobalState, setGlobalState } = createGlobalState(initialState);

// Store the repaired settings so the user is warned only once.
if (loaded.notification) {
	saveConfig();
}

function useGlobalState(key: keyof GlobalState) {
	const [value, setValue] = _useGlobalState(key);

	// Must be referentially stable, otherwise effects depending on the setter
	// would rerun on every render.
	const setAndSaveValue = useCallback(
		(value: Parameters<typeof setValue>[0]) => {
			setValue(value);

			// Defer saving to not disturb the render loop.
			setTimeout(() => {
				saveConfig();
			}, 0);
		},
		[setValue]
	);

	return [value, setAndSaveValue] as const;
}

function currentConfig(): Config {
	return Object.fromEntries(configKeys.map((k) => [k, getGlobalState(k)])) as Config;
}

function saveConfig() {
	try {
		localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(currentConfig()));
	} catch (err) {
		console.error('Could not save settings:', err);
	}
}

/**
 * Import settings from a JSON string. Keys missing from the file keep their
 * current value, and invalid values are ignored.
 * Throws if the file isn't a JSON object with at least one known setting.
 */
function importConfig(json: string): void {
	const d = JSON.parse(json);
	if (!isRecord(d) || !configKeys.some((k) => k in d)) {
		throw new Error('Not a settings file');
	}

	const { config } = sanitizeConfig(d, currentConfig());
	for (const k of configKeys) {
		setGlobalState(k, config[k]);
	}
	saveConfig();
}

function exportConfig(): string {
	return localStorage.getItem(LOCAL_STORAGE_KEY);
}

function addNotification(notification: Omit<AppNotification, 'id'>): void {
	const current = getGlobalState('pendingNotifications');
	setGlobalState('pendingNotifications', [...current, { ...notification, id: ++_notificationId }]);
}

export { addNotification, exportConfig, getGlobalState, importConfig, saveConfig, setGlobalState, useGlobalState };
