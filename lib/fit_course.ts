// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Encoder for FIT course files.
 * https://developer.garmin.com/fit/file-types/course/
 */

import type { Coord, CourseData, Waypoint } from './gpx_parser';
import haversine from './haversine';

/** Riding speed assumed when the caller doesn't know the rider's own, m/s (20 km/h). */
const DEFAULT_SPEED_MPS = 20 / 3.6;

/** FIT timestamps count seconds from 1989-12-31T00:00:00Z. */
const FIT_EPOCH_S = 631065600;

const HEADER_SIZE = 14;
const PROTOCOL_VERSION = 0x10; // 1.0
const PROFILE_VERSION = 21200; // 21.200

/** Maximum string length in bytes, excluding the terminating null. */
const MAX_NAME_BYTES = 63;

const INVALID_UINT16 = 0xffff;

// Global message numbers
const MESG_FILE_ID = 0;
const MESG_LAP = 19;
const MESG_RECORD = 20;
const MESG_EVENT = 21;
const MESG_COURSE = 31;
const MESG_COURSE_POINT = 32;

// Enum values
const FILE_COURSE = 6;
const MANUFACTURER_DEVELOPMENT = 255;
const SPORT_CYCLING = 2;
const EVENT_TIMER = 0;
const EVENT_TYPE_START = 0;
const EVENT_TYPE_STOP_DISABLE_ALL = 9;
const COURSE_POINT_GENERIC = 0;

/** An encoded field: the base type and the little-endian value. */
type FieldValue = { baseType: number; bytes: number[] };
type Field = [fieldNumber: number, value: FieldValue];

const u16Bytes = (v: number) => [v & 0xff, (v >>> 8) & 0xff];
const u32Bytes = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];

const enum8 = (v: number): FieldValue => ({ baseType: 0x00, bytes: [v] });
const uint16 = (v: number): FieldValue => ({ baseType: 0x84, bytes: u16Bytes(v) });
const sint32 = (v: number): FieldValue => ({ baseType: 0x85, bytes: u32Bytes(v) });
const uint32 = (v: number): FieldValue => ({ baseType: 0x86, bytes: u32Bytes(v) });
const uint32z = (v: number): FieldValue => ({ baseType: 0x8c, bytes: u32Bytes(v) });

/** Null-terminated UTF-8, cut at a character boundary if it's too long. */
function string(s: string): FieldValue {
	const buf = new Uint8Array(MAX_NAME_BYTES);
	const { written } = new TextEncoder().encodeInto(s, buf);
	return { baseType: 0x07, bytes: [...buf.subarray(0, written), 0] };
}

/** Degrees to semicircles. The largest sint32 is reserved for "invalid". */
const semicircles = (deg: number) => sint32(Math.min(Math.round((deg / 180) * 2 ** 31), 0x7ffffffe));
const distance = (m: number) => uint32(Math.round(m * 100));
const duration = (s: number) => uint32(Math.round(s * 1000));
const speed = (mps: number) => uint16(Math.min(Math.round(mps * 1000), INVALID_UINT16 - 1));
const altitude = (m?: number) =>
	uint16(m == null ? INVALID_UINT16 : Math.max(0, Math.min(Math.round((m + 500) * 5), INVALID_UINT16 - 1)));

function crc16(bytes: ArrayLike<number>): number {
	let crc = 0;
	for (let i = 0; i < bytes.length; i++) {
		crc ^= bytes[i];
		for (let bit = 0; bit < 8; bit++) {
			crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
		}
	}
	return crc;
}

class FitWriter {
	private readonly data: number[] = [];
	private lastDefinition = '';

	/** Append a message, preceded by its definition if the previous message had a different one. */
	write(globalMessage: number, fields: Field[]) {
		const definition = [
			0x40, // Definition of local message type 0
			0, // Reserved
			0, // Little-endian
			...u16Bytes(globalMessage),
			fields.length,
			...fields.flatMap(([num, { baseType, bytes }]) => [num, bytes.length, baseType]),
		];
		const key = definition.join();
		if (key !== this.lastDefinition) {
			this.data.push(...definition);
			this.lastDefinition = key;
		}
		this.data.push(0x00); // Data of local message type 0
		for (const [, { bytes }] of fields) {
			this.data.push(...bytes);
		}
	}

	finish(): Uint8Array<ArrayBuffer> {
		const header = [
			HEADER_SIZE,
			PROTOCOL_VERSION,
			...u16Bytes(PROFILE_VERSION),
			...u32Bytes(this.data.length),
			...new TextEncoder().encode('.FIT'),
		];
		const file = new Uint8Array(HEADER_SIZE + this.data.length + 2);
		file.set(header);
		file.set(u16Bytes(crc16(header)), header.length);
		file.set(this.data, HEADER_SIZE);
		file.set(u16Bytes(crc16(file.subarray(0, -2))), file.length - 2);
		return file;
	}
}

type CoursePoint = Coord & { ele?: number };

/** A FIT course is a single line: join all tracks, or the routes if there are no tracks. */
function getCoursePoints(course: CourseData): CoursePoint[] {
	const trackpoints = course.tracks.flatMap(({ segments }) => segments.flatMap((s) => s.trackpoints));
	return trackpoints.length > 0 ? trackpoints : course.routes.flatMap(({ routepoints }) => routepoints);
}

function nearestPointIndex(points: CoursePoint[], { lat, lon }: Waypoint): number {
	let nearest = 0;
	let nearestM = Infinity;
	points.forEach((p, i) => {
		const d = haversine([lat, lon], [p.lat, p.lon]);
		if (d < nearestM) {
			nearest = i;
			nearestM = d;
		}
	});
	return nearest;
}

/**
 * Encode a course as a FIT course file.
 * FIT requires every point to have a timestamp, so the course is timed as if
 * ridden at a constant speed. Bike computers use it for the virtual partner.
 * @param speedMps is the riding speed in m/s.
 */
export function courseData2fit(
	course: CourseData,
	name: string,
	speedMps: number = DEFAULT_SPEED_MPS
): Uint8Array<ArrayBuffer> {
	const points = getCoursePoints(course);
	if (points.length === 0) {
		throw new Error('The course has no points');
	}

	const distances = [0];
	for (let i = 1; i < points.length; i++) {
		const [a, b] = [points[i - 1], points[i]];
		distances.push(distances[i - 1] + haversine([a.lat, a.lon], [b.lat, b.lon]));
	}
	const first = points[0];
	const last = points[points.length - 1];
	const totalDistance = distances[distances.length - 1];
	const totalTime = totalDistance / speedMps;

	const startTime = Math.floor(Date.now() / 1000) - FIT_EPOCH_S;
	const timeAt = (distanceM: number) => uint32(startTime + Math.round(distanceM / speedMps));

	const writer = new FitWriter();

	// The order of the messages is fixed by the specification.
	writer.write(MESG_FILE_ID, [
		[0, enum8(FILE_COURSE)],
		[1, uint16(MANUFACTURER_DEVELOPMENT)],
		[2, uint16(0)], // Product
		[3, uint32z(startTime)], // Serial number, tells apart the courses on a device
		[4, uint32(startTime)],
	]);
	writer.write(MESG_COURSE, [
		[5, string(name)],
		[4, enum8(SPORT_CYCLING)],
	]);
	writer.write(MESG_LAP, [
		[253, timeAt(totalDistance)],
		[2, uint32(startTime)],
		[3, semicircles(first.lat)],
		[4, semicircles(first.lon)],
		[5, semicircles(last.lat)],
		[6, semicircles(last.lon)],
		[7, duration(totalTime)],
		[8, duration(totalTime)],
		[9, distance(totalDistance)],
	]);
	writer.write(MESG_EVENT, [
		[253, uint32(startTime)],
		[0, enum8(EVENT_TIMER)],
		[1, enum8(EVENT_TYPE_START)],
	]);
	points.forEach(({ lat, lon, ele }, i) => {
		writer.write(MESG_RECORD, [
			[253, timeAt(distances[i])],
			[0, semicircles(lat)],
			[1, semicircles(lon)],
			[2, altitude(ele)],
			[5, distance(distances[i])],
			[6, speed(speedMps)],
		]);
	});
	course.waypoints
		.map((waypoint) => ({ waypoint, distanceM: distances[nearestPointIndex(points, waypoint)] }))
		.sort((a, b) => a.distanceM - b.distanceM)
		.forEach(({ waypoint, distanceM }) => {
			writer.write(MESG_COURSE_POINT, [
				[1, timeAt(distanceM)],
				[2, semicircles(waypoint.lat)],
				[3, semicircles(waypoint.lon)],
				[4, distance(distanceM)],
				[5, enum8(COURSE_POINT_GENERIC)],
				[6, string(waypoint.name ?? '')],
			]);
		});
	writer.write(MESG_EVENT, [
		[253, timeAt(totalDistance)],
		[0, enum8(EVENT_TIMER)],
		[1, enum8(EVENT_TYPE_STOP_DISABLE_ALL)],
	]);

	return writer.finish();
}
