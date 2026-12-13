// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import type { ParsedFit } from './fit_parser';
import type { CourseData } from './gpx_parser';
import haversine from './haversine';

export type TrackPoint = {
	time: number;
	position?: {
		lat: number;
		lon: number;
	}; // Used for map courses
	alt?: number; // Altitude in meters
	dist?: number; // Distance in meters
	speed?: number; // Speed in m/s
	cadence?: number;
	power?: number;
	hr?: number;
	temp?: number; // Air temperature in °C
};
export type LapTriggerMethod = 'Manual' | 'Distance' | 'Location' | 'Time' | 'HeartRate';
export type Intensity = 'Active' | 'Resting';
export type ActivityType = 'trainerFreeRide' | 'trainerWorkout' | 'trainerMap' | 'trainerVirtual' | 'road';
export type Lap = {
	trackPoints: TrackPoint[];
	startTime: number;
	totalTime: number; // ms
	distanceMeters?: number;
	maxSpeed?: number;
	calories?: number;
	avgHR?: number; // Heart rate BPM
	maxHR?: number; // Heart rate BPM
	intensity: Intensity;
	cadence?: number;
	triggerMethod?: LapTriggerMethod;
};

const PRODUCT_NAME = 'Bfree App';
const UNIT_ID = 0;
const PRODUCT_ID = 0;
const VERSION = [0, 1];
const BUILD = [0, 0];
const LANG_ID = 'en';
const PART_NUMBER = '000-00000-00';
const tcxHeader =
	'<?xml version="1.0" encoding="utf-8"?>\n<TrainingCenterDatabase xsi:schemaLocation="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2 https://www8.garmin.com/xmlschemas/TrainingCenterDatabasev2.xsd" xmlns:ns5="http://www.garmin.com/xmlschemas/ActivityGoals/v1" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2" xmlns:ns2="http://www.garmin.com/xmlschemas/UserProfile/v2" xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:ns4="http://www.garmin.com/xmlschemas/ProfileExtension/v1" xmlns:xsd="http://www.w3.org/2001/XMLSchema">\n<Activities><Activity Sport="Biking">\n';
const createNote = (text: string) => `<Notes>${text}</Notes>\n`;
const createTcxFooter = (name: string) =>
	`<Training VirtualPartner="false"><Plan Type="Course" IntervalWorkout="false"><Name>${name}</Name></Plan></Training>\n<Creator xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="Device_t"><Name>${PRODUCT_NAME}</Name><UnitId>${UNIT_ID}</UnitId><ProductID>${PRODUCT_ID}</ProductID><Version><VersionMajor>${VERSION[0]}</VersionMajor><VersionMinor>${VERSION[1]}</VersionMinor><BuildMajor>${BUILD[0]}</BuildMajor><BuildMinor>${BUILD[1]}</BuildMinor></Version></Creator>\n</Activity></Activities>\n<Author xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="Application_t"><Name>${PRODUCT_NAME}</Name><Build><Version><VersionMajor>${VERSION[0]}</VersionMajor><VersionMinor>${VERSION[1]}</VersionMinor><BuildMajor>${BUILD[0]}</BuildMajor><BuildMinor>${BUILD[1]}</BuildMinor></Version></Build><LangID>${LANG_ID}</LangID><PartNumber>${PART_NUMBER}</PartNumber></Author>\n</TrainingCenterDatabase>\n`;

const convTs = (ts: number) => new Date(ts).toISOString();

export function createActivityLog(activityType: ActivityType) {
	let name: string = '';
	let notes: string = '';
	let avatar: string = 'R';
	let type: ActivityType = activityType;
	const laps: Lap[] = [];

	const calcLapStats = (lap: Lap, time: number, triggerMethod: LapTriggerMethod) => {
		const { trackPoints } = lap;

		lap.totalTime = time - lap.startTime;
		lap.triggerMethod = triggerMethod;

		const { maxSpeed, avgHR, maxHR } = trackPoints.reduce<any>(
			(acc, cur: TrackPoint, i, arr) => {
				if (acc.maxSpeed < cur.speed) {
					acc.maxSpeed = cur.speed;
				}
				if (acc.maxHR < cur.hr) {
					acc.maxHR = cur.hr;
				}

				acc.avgHR += cur.hr;
				if (i === arr.length - 1) {
					acc.avgHR /= arr.length;
				}

				return acc;
			},
			{
				maxSpeed: null,
				avgHR: null,
				maxHR: null,
			}
		);

		if (maxSpeed !== null) {
			lap.maxSpeed = maxSpeed;
		}
		if (avgHR !== null) {
			lap.avgHR = avgHR;
		}
		if (maxHR !== null) {
			lap.maxHR = maxHR;
		}

		lap.distanceMeters = trackPoints.length > 0 ? trackPoints[trackPoints.length - 1].dist || 0 : 0;
		lap.calories = 0; // TODO not supported yet.
	};

	return {
		importJson: (json: string) => {
			const parsed = JSON.parse(json);

			name = parsed.name || '';
			notes = parsed.notes || '';
			avatar = parsed.avatar || 'R';
			type = parsed.activityType || 'trainerFreeRide';

			laps.length = 0;
			for (const lap of parsed.laps) {
				laps.push(lap);
			}

			// TODO Attempt to recover incomplete log e.g. summaries missing
		},
		setName: (s: string) => (name = s || ''),
		getName: () => name,
		setNotes: (s: string) => (notes = s || ''),
		getNotes: () => notes,
		setAvatar: (s: string) => (avatar = s || 'R'),
		getAvatar: () => avatar,
		setActivityType: (t: ActivityType) => (type = t),
		getActivityType: (): ActivityType => type,
		getLapStartTime: (lapIndex?: number): number => {
			const lap = typeof lapIndex === 'number' ? laps[lapIndex] : laps[laps.length - 1];

			if (!lap) {
				return NaN;
			}

			return lap.startTime;
		},
		getStartTime: (): number => {
			const lap = laps[0];

			if (!lap) {
				return null;
			}

			return lap.startTime;
		},
		getStartTimeISO: (): string | null => {
			const lap = laps[0];

			if (!lap) {
				return null;
			}

			return new Date(lap.startTime).toISOString();
		},
		getLaps: (): Lap[] => {
			return laps;
		},
		getLap: (id: number): undefined | Lap => {
			return laps[id];
		},
		getCurrentLap: (): undefined | Lap => {
			return laps[laps.length - 1];
		},
		/**
		 * Total time in ms. Clamped to 0 to guard against negative totalTime
		 * values that can arise from import files with mismatched timestamps.
		 */
		getTotalTime: (): number => {
			return Math.max(
				0,
				laps.reduce((t, lap) => t + lap.totalTime, 0)
			);
		},
		/**
		 * Total distance in meters.
		 */
		getTotalDistance: (): number => {
			return laps.reduce((t, lap) => t + (lap.distanceMeters ?? 0), 0);
		},
		getTotalCalories: (): number => {
			return laps.reduce((t, lap) => t + lap.calories, 0);
		},
		lapSplit: (time: number, triggerMethod: LapTriggerMethod, intensity?: Intensity) => {
			if (laps.length > 0) {
				calcLapStats(laps[laps.length - 1], time, triggerMethod);
			}

			laps.push({
				trackPoints: [],
				startTime: time,
				totalTime: 0, // placeholder
				intensity: intensity || 'Active',
			});
		},
		addTrackPoint: (trackPoint: TrackPoint) => {
			laps[laps.length - 1].trackPoints.push(trackPoint);
		},
		endActivityLog: (time: number, triggerMethod: LapTriggerMethod) => {
			if (laps.length > 0) {
				calcLapStats(laps[laps.length - 1], time, triggerMethod);
			}
		},
		tcx: (outputCb: (line: string) => void) => {
			outputCb(tcxHeader);
			outputCb(`<Id>${convTs(laps[0].trackPoints[0].time)}</Id>\n`);
			laps.forEach((lap) => {
				outputCb(`<Lap StartTime="${convTs(lap.startTime)}">\n`);
				outputCb(`<TotalTimeSeconds>${lap.totalTime / 1000}</TotalTimeSeconds>\n`);
				outputCb(`<DistanceMeters>${lap.distanceMeters || 0}</DistanceMeters>\n`);
				outputCb(`<MaximumSpeed>${lap.maxSpeed || 0}</MaximumSpeed>\n`);
				if (typeof lap.calories === 'number') outputCb(`<Calories>${lap.calories}</Calories>\n`);
				if (typeof lap.avgHR === 'number')
					outputCb(`<AverageHeartRateBpm><Value>${lap.avgHR.toFixed(0)}</Value></AverageHeartRateBpm>\n`);
				if (typeof lap.maxHR === 'number')
					outputCb(`<MaximumHeartRateBpm><Value>${lap.maxHR.toFixed(0)}</Value></MaximumHeartRateBpm>\n`);
				outputCb(`<Intensity>${lap.intensity}</Intensity>\n`);
				if (typeof lap.cadence === 'number') outputCb(`<Cadence>${lap.cadence}</Cadence>\n`);
				outputCb(`<TriggerMethod>${lap.triggerMethod || 'Manual'}</TriggerMethod>\n`);

				outputCb('<Track>\n');
				lap.trackPoints.forEach((point) => {
					outputCb(`<Trackpoint><Time>${convTs(point.time)}</Time>\n`);
					if (point.position)
						outputCb(
							`<Position><LatitudeDegrees>${point.position.lat}</LatitudeDegrees><LongitudeDegrees>${point.position.lon}</LongitudeDegrees></Position>\n`
						);
					if (typeof point.alt === 'number')
						outputCb(`<AltitudeMeters>${point.alt.toFixed(3)}</AltitudeMeters>\n`);
					if (typeof point.dist === 'number')
						outputCb(`<DistanceMeters>${point.dist.toFixed(1)}</DistanceMeters>\n`);
					if (typeof point.hr === 'number')
						outputCb(`<HeartRateBpm><Value>${point.hr.toFixed(0)}</Value></HeartRateBpm>\n`);
					if (typeof point.cadence === 'number') outputCb(`<Cadence>${point.cadence.toFixed(0)}</Cadence>\n`);
					if (typeof point.speed === 'number' || typeof point.power === 'number') {
						outputCb(`<Extensions><ns2:TPX>\n`);
						if (typeof point.speed === 'number') outputCb(`<ns2:Speed>${point.speed}</ns2:Speed>\n`);
						if (typeof point.power === 'number') outputCb(`<ns2:Watts>${point.power}</ns2:Watts>\n`);
						outputCb(`</ns2:TPX></Extensions>\n`);
					}
					outputCb(`</Trackpoint>\n`);
				});
				outputCb('</Track>\n');
				outputCb('</Lap>\n');
			});
			if (notes && notes.length > 0) {
				outputCb(createNote(notes));
			}
			outputCb(createTcxFooter(name));
		},
		json: () => JSON.stringify({ name, notes, avatar, activityType: type, laps }),
	};
}

export type { RideEntry } from './orm/ride_repository';
// Re-export the ORM repository and its types for convenience.
export { rideRepository } from './orm/ride_repository';

// ---------------------------------------------------------------------------
// Legacy convenience wrappers — delegate to the ORM repository so all callers
// that still use these functions continue to work.  New code should prefer
// importing from 'lib/orm' directly.
// ---------------------------------------------------------------------------

import { rideRepository } from './orm/ride_repository';

export function saveActivityLog(logger: ReturnType<typeof createActivityLog>) {
	rideRepository.save(logger);
}

export function getActivityLogs() {
	return rideRepository.findAll();
}

export function deleteActivityLog(id: string) {
	rideRepository.delete(id);
}

/**
 * Convert parsed GPX data into a new activity log entry.
 * Returns null if no trackpoints are found in the GPX data.
 */
export function gpxToActivityLog(gpxData: CourseData, name?: string): ReturnType<typeof createActivityLog> | null {
	const allTrackpoints = gpxData.tracks.flatMap((track) => track.segments.flatMap((segment) => segment.trackpoints));

	if (allTrackpoints.length === 0) {
		return null;
	}

	const firstWithTime = allTrackpoints.find((tp) => tp.time);
	const startTime = firstWithTime ? firstWithTime.time.getTime() : Date.now();
	const hasTimestamps = Boolean(firstWithTime);

	const logName = name || gpxData.tracks[0]?.name || gpxData.routes[0]?.name || 'Imported Ride';

	const logger = createActivityLog('road');
	logger.setName(logName);
	logger.lapSplit(startTime, 'Manual');

	let cumulativeDist = 0;
	let prevTp: (typeof allTrackpoints)[0] | null = null;

	for (let i = 0; i < allTrackpoints.length; i++) {
		const tp = allTrackpoints[i];

		if (prevTp) {
			cumulativeDist += haversine([prevTp.lat, prevTp.lon], [tp.lat, tp.lon]);
		}

		const time = hasTimestamps && tp.time ? tp.time.getTime() : startTime + i * 1000;

		let speed: number | undefined;
		if (prevTp && prevTp.time && tp.time) {
			const dt = (tp.time.getTime() - prevTp.time.getTime()) / 1000;
			if (dt > 0) {
				const dist = haversine([prevTp.lat, prevTp.lon], [tp.lat, tp.lon]);
				speed = dist / dt;
			}
		}

		const trackPoint: TrackPoint = {
			time,
			position: { lat: tp.lat, lon: tp.lon },
			dist: cumulativeDist,
		};

		if (typeof tp.ele === 'number') {
			trackPoint.alt = tp.ele;
		}
		if (typeof speed === 'number') {
			trackPoint.speed = speed;
		}
		if (typeof tp.hr === 'number') {
			trackPoint.hr = tp.hr;
		}
		if (typeof tp.cadence === 'number') {
			trackPoint.cadence = tp.cadence;
		}
		if (typeof tp.power === 'number') {
			trackPoint.power = tp.power;
		}
		if (typeof tp.temp === 'number') {
			trackPoint.temp = tp.temp;
		}

		logger.addTrackPoint(trackPoint);
		prevTp = tp;
	}

	const lastTp = allTrackpoints[allTrackpoints.length - 1];
	const endTime = hasTimestamps && lastTp.time ? lastTp.time.getTime() : startTime + allTrackpoints.length * 1000;
	logger.endActivityLog(endTime, 'Manual');

	return logger;
}

const VALID_TRIGGER_METHODS: LapTriggerMethod[] = ['Manual', 'Distance', 'Location', 'Time', 'HeartRate'];
const VALID_INTENSITIES: Intensity[] = ['Active', 'Resting'];

/**
 * Convert a parsed TCX document into a new activity log entry.
 * Returns null if no trackpoints are found.
 * Preserves lap structure, HR, power, cadence, speed, altitude, and GPS data.
 */
export function tcxToActivityLog(xmlDoc: Document, name?: string): ReturnType<typeof createActivityLog> | null {
	const activityEl = xmlDoc.getElementsByTagName('Activity')[0];
	if (!activityEl) return null;

	const lapEls = activityEl.getElementsByTagName('Lap');
	if (lapEls.length === 0) return null;

	// Count total trackpoints across all laps
	let totalTrackPoints = 0;
	for (let i = 0; i < lapEls.length; i++) {
		totalTrackPoints += lapEls[i].getElementsByTagName('Trackpoint').length;
	}
	if (totalTrackPoints === 0) return null;

	// Derive activity name from <Training><Plan><Name>, or fall back
	let logName = name;
	if (!logName) {
		const trainingEl = activityEl.getElementsByTagName('Training')[0];
		const planEl = trainingEl?.getElementsByTagName('Plan')[0];
		const nameEl = planEl?.getElementsByTagName('Name')[0];
		logName = nameEl?.textContent?.trim() || 'Imported Ride';
	}

	// Collect notes that are direct children of <Activity>
	let notes = '';
	const activityChildren = activityEl.children;
	for (let i = 0; i < activityChildren.length; i++) {
		if (activityChildren[i].tagName === 'Notes') {
			notes = activityChildren[i].textContent?.trim() ?? '';
			break;
		}
	}

	const logger = createActivityLog('road');
	logger.setName(logName);
	if (notes) logger.setNotes(notes);

	for (let i = 0; i < lapEls.length; i++) {
		const lapEl = lapEls[i];
		const startTimeStr = lapEl.getAttribute('StartTime');
		const startTime = startTimeStr ? new Date(startTimeStr).getTime() : NaN;
		if (Number.isNaN(startTime)) continue;

		const rawTrigger = lapEl.getElementsByTagName('TriggerMethod')[0]?.textContent?.trim() ?? 'Manual';
		const triggerMethod: LapTriggerMethod = VALID_TRIGGER_METHODS.includes(rawTrigger as LapTriggerMethod)
			? (rawTrigger as LapTriggerMethod)
			: 'Manual';

		const rawIntensity = lapEl.getElementsByTagName('Intensity')[0]?.textContent?.trim() ?? 'Active';
		const intensity: Intensity = VALID_INTENSITIES.includes(rawIntensity as Intensity)
			? (rawIntensity as Intensity)
			: 'Active';

		logger.lapSplit(startTime, triggerMethod, intensity);

		const trackpointEls = lapEl.getElementsByTagName('Trackpoint');
		for (let j = 0; j < trackpointEls.length; j++) {
			const tpEl = trackpointEls[j];

			const timeStr = tpEl.getElementsByTagName('Time')[0]?.textContent?.trim();
			if (!timeStr) continue;
			const time = new Date(timeStr).getTime();
			if (Number.isNaN(time)) continue;

			const trackPoint: TrackPoint = { time };

			// GPS position
			const posEl = tpEl.getElementsByTagName('Position')[0];
			if (posEl) {
				const lat = parseFloat(posEl.getElementsByTagName('LatitudeDegrees')[0]?.textContent ?? '');
				const lon = parseFloat(posEl.getElementsByTagName('LongitudeDegrees')[0]?.textContent ?? '');
				if (!Number.isNaN(lat) && !Number.isNaN(lon)) {
					trackPoint.position = { lat, lon };
				}
			}

			// Altitude
			const alt = parseFloat(tpEl.getElementsByTagName('AltitudeMeters')[0]?.textContent ?? '');
			if (!Number.isNaN(alt)) trackPoint.alt = alt;

			// Distance
			const dist = parseFloat(tpEl.getElementsByTagName('DistanceMeters')[0]?.textContent ?? '');
			if (!Number.isNaN(dist)) trackPoint.dist = dist;

			// Heart rate
			const hrValueEl = tpEl.getElementsByTagName('HeartRateBpm')[0]?.getElementsByTagName('Value')[0];
			if (hrValueEl) {
				const hr = parseFloat(hrValueEl.textContent ?? '');
				if (!Number.isNaN(hr)) trackPoint.hr = hr;
			}

			// Cadence
			const cadEl = tpEl.getElementsByTagName('Cadence')[0];
			if (cadEl) {
				const cadence = parseFloat(cadEl.textContent ?? '');
				if (!Number.isNaN(cadence)) trackPoint.cadence = cadence;
			}

			// Extensions: Speed (ns2:Speed, ns3:Speed, etc.) and Watts
			const extEl = tpEl.getElementsByTagName('Extensions')[0];
			if (extEl) {
				const allExt = extEl.getElementsByTagName('*');
				for (let k = 0; k < allExt.length; k++) {
					const el = allExt[k];
					if (el.localName === 'Speed') {
						const speed = parseFloat(el.textContent ?? '');
						if (!Number.isNaN(speed)) trackPoint.speed = speed;
					} else if (el.localName === 'Watts') {
						const power = parseFloat(el.textContent ?? '');
						if (!Number.isNaN(power)) trackPoint.power = power;
					}
				}
			}

			logger.addTrackPoint(trackPoint);
		}
	}

	// Determine the end time from the last trackpoint in the last non-empty lap
	let lastTime = NaN;
	for (let i = lapEls.length - 1; i >= 0 && Number.isNaN(lastTime); i--) {
		const tpEls = lapEls[i].getElementsByTagName('Trackpoint');
		for (let j = tpEls.length - 1; j >= 0; j--) {
			const timeStr = tpEls[j].getElementsByTagName('Time')[0]?.textContent?.trim();
			if (timeStr) {
				const t = new Date(timeStr).getTime();
				if (!Number.isNaN(t)) {
					lastTime = t;
					break;
				}
			}
		}
	}
	logger.endActivityLog(Number.isNaN(lastTime) ? Date.now() : lastTime, 'Manual');

	return logger;
}

/**
 * Convert parsed FIT data into a new activity log entry.
 * Returns null if no data records are found.
 * Preserves HR, power, cadence and speed data present in the FIT file.
 */
export function fitToActivityLog(fitData: ParsedFit, name?: string): ReturnType<typeof createActivityLog> | null {
	const records = fitData.records ?? [];
	if (records.length === 0) {
		return null;
	}

	// Derive a sensible name: prefer explicit arg, then session sport, then fallback
	const session = fitData.sessions?.[0];
	const sport = session?.sport;
	const defaultName =
		sport && sport !== 'generic'
			? `Imported ${sport.charAt(0).toUpperCase()}${sport.slice(1)} Ride`
			: 'Imported Ride';
	const logName = name || defaultName;

	const firstTs = new Date(records[0].timestamp).getTime();
	const lastTs = new Date(records[records.length - 1].timestamp).getTime();

	const logger = createActivityLog('road');
	logger.setName(logName);
	logger.lapSplit(firstTs, 'Manual');

	for (const rec of records) {
		const time = new Date(rec.timestamp).getTime();
		if (Number.isNaN(time)) continue;

		const trackPoint: TrackPoint = { time };

		const lat = rec.position_lat;
		const lon = rec.position_long;
		if (typeof lat === 'number' && typeof lon === 'number') {
			trackPoint.position = { lat, lon };
		}

		// Prefer enhanced values when available (higher precision on newer Garmin devices)
		const alt = rec.enhanced_altitude ?? rec.altitude;
		if (typeof alt === 'number') {
			trackPoint.alt = alt;
		}

		const spd = rec.enhanced_speed ?? rec.speed;
		if (typeof spd === 'number') {
			trackPoint.speed = spd;
		}

		if (typeof rec.distance === 'number') {
			trackPoint.dist = rec.distance;
		}

		if (typeof rec.heart_rate === 'number') {
			trackPoint.hr = rec.heart_rate;
		}

		if (typeof rec.cadence === 'number') {
			trackPoint.cadence = rec.cadence;
		}

		if (typeof rec.power === 'number') {
			trackPoint.power = rec.power;
		}

		if (typeof rec.temperature === 'number') {
			trackPoint.temp = rec.temperature;
		}

		logger.addTrackPoint(trackPoint);
	}

	logger.endActivityLog(lastTs, 'Manual');

	return logger;
}
