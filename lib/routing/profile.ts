// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Bicycle routing profile.
 *
 * A deliberately small port of the core ideas in OSRM's `bicycle.lua`:
 * every OSM way gets a riding speed (how fast you'd actually go on it) and a
 * preference factor (how much we'd rather avoid it).  The routing cost of an
 * edge is `length / speed * factor`, i.e. "perceived seconds".
 */

import type { RoadSurface } from '../gpx_parser';

export type WayTags = Record<string, string>;

export enum SurfaceClass {
	Paved = 0,
	/** Footways and paths that may or may not be smooth: tagged paved, or not tagged at all. */
	Doubtful = 1,
	/** Gravel, dirt, rough trails and the like. */
	Unpaved = 2,
}

export type WayProfile = {
	/** Cost multiplier per metre going along the way's node order, or 0 if forbidden. */
	forward: number;
	/** Cost multiplier per metre going against the node order, or 0 if forbidden. */
	backward: number;
	/** What riding on it is like, for avoiding gravel on request. */
	surface: SurfaceClass;
	/** The surface as mapped, without guessing. */
	mappedSurface: RoadSurface;
	/** On a bridge or in a tunnel, where the terrain height isn't the road's. */
	brunnel: boolean;
	/** A main road (tertiary or bigger), built to a moderate grade. */
	mainRoad: boolean;
};

export type HillPreference = 'avoid' | 'neutral' | 'seek';

/** Options that can change per routing request without rebuilding the graph. */
export type RouteOptions = {
	/** Stay off gravel, dirt and other unpaved surfaces wherever possible. */
	avoidUnpaved?: boolean;
	/**
	 * How to treat climbing: `avoid` takes long detours around hills, `seek`
	 * prefers roads that go uphill, and the default `neutral` only counts the
	 * time climbing takes.
	 */
	hills?: HillPreference;
	/**
	 * Steepest grade, in percent, the route should ride up or down; steeper
	 * roads and paths are used only when there's no other way.  Defaults to
	 * `DEFAULT_MAX_GRADE_PCT` for the hill preference.
	 */
	maxGradePct?: number;
	/** Prefer staying on the same road over a slightly shorter way with more turns. */
	fewerTurns?: boolean;
	/** A* heuristic weight; see `HEURISTIC_WEIGHT`.  For tuning and tests. */
	heuristicWeight?: number;
	/**
	 * The point the rider came from just before the start of this leg, when
	 * the start is a waypoint in the middle of a route.  The leg then avoids
	 * turning back the way the rider came, and rides on to a junction instead.
	 */
	approach?: { lat: number; lon: number };
	/**
	 * Points of a route ridden before.  Its roads are used again only when
	 * the way round is much longer.  For round trips.
	 */
	avoidRoads?: { lat: number; lon: number }[];
};

/**
 * Cost of a turn at a junction when routes should have fewer of them, in
 * perceived seconds: a turn is worth riding about 300 m further on an
 * ordinary street to avoid.  It grows from nothing at `TURN_MIN_ANGLE`
 * degrees, which is still just following the road, to all of it at
 * `TURN_FULL_ANGLE`.
 */
export const TURN_COST_S = 60;
export const TURN_MIN_ANGLE = 30;
export const TURN_FULL_ANGLE = 60;

/** Cost multiplier for roads that were ridden before. */
export const RIDDEN_PENALTY = 4;

/**
 * Cost multiplier for unpaved ways when they should be avoided.  A penalty
 * rather than a ban: if gravel is the only way to reach a waypoint, the
 * route still uses it instead of failing.
 */
export const UNPAVED_PENALTY = 50;
/**
 * The same for doubtful surfaces: mild, so crossings and park paths remain
 * usable, but enough to prefer a real road of reasonable length.
 */
export const DOUBTFUL_PENALTY = 3;

/**
 * Neutral hill cost, in perceived seconds per metre climbed: roughly the
 * extra time a metre of climbing takes at a moderate effort.
 */
export const CLIMB_NEUTRAL_S_PER_M = 3;
/**
 * When avoiding hills, an uphill road costs `1 + AVOID_LINEAR * grade +
 * AVOID_QUADRATIC * grade²` times as much as a flat one: 3.5× at 5 %, 7× at
 * 10 %.  A multiplier keeps a hilly route within a few times the cost of a
 * flat one, so in mountains, where every way climbs, the search still
 * settles instead of exploring for tens of kilometres.
 */
export const AVOID_LINEAR = 40;
export const AVOID_QUADRATIC = 200;
/**
 * When seeking hills, roads that don't climb cost this many times more; the
 * extra fades out as the grade rises to `SEEK_FULL_GRADE`.  A multiplier
 * rather than a discount keeps costs at or above the plain profile, so the
 * A* heuristic stays a lower bound.
 */
export const SEEK_FLAT_FACTOR = 2.5;
export const SEEK_FULL_GRADE = 0.06;

/**
 * Steepest grades routes use by default, in percent.  Long road climbs such
 * as Alpe d'Huez or Mont Ventoux average 8–9 % with stretches near 12 %;
 * much beyond that is usually a footpath or track that few riders could
 * climb, and that a trainer course shouldn't ask them to.
 */
export const DEFAULT_MAX_GRADE_PCT: Record<HillPreference, number> = { avoid: 8, neutral: 12, seek: 12 };
/** Grade choices offered when seeking climbs. */
export const MAX_GRADE_CHOICES_PCT = [8, 10, 12, 15, 20] as const;
/** Maximum grade for no limit at all. */
export const ANY_GRADE_PCT = Number.POSITIVE_INFINITY;
/**
 * Cost, in perceived seconds, of each metre climbed or descended beyond what
 * the maximum grade allows over the same distance.  Charging the excess
 * height, rather than flagging steep segments, adds up over a long steep path
 * but stays small on a hairpin bend, where a few metres of road look steep
 * in the coarse terrain data.  Not a ban, so a waypoint that can only be
 * reached that way still gets a route.
 */
export const TOO_STEEP_S_PER_M = 30;
/**
 * Share of that cost charged on main roads.  They are rarely steeper than
 * the limit; where one is cut into a mountainside, the ~30 m terrain data
 * picks up the slope beside it and reads 15-25 % on a 10 % road.
 */
export const TOO_STEEP_MAIN_ROAD_SHARE = 0.2;
const MAIN_ROADS = new Set(
	['trunk', 'primary', 'secondary', 'tertiary'].flatMap((highway) => [highway, `${highway}_link`])
);

/** Highway types requested from OSM.  Everything else is ignored. */
export const ROUTABLE_HIGHWAYS = [
	'trunk',
	'trunk_link',
	'primary',
	'primary_link',
	'secondary',
	'secondary_link',
	'tertiary',
	'tertiary_link',
	'unclassified',
	'residential',
	'living_street',
	'road',
	'service',
	'track',
	'path',
	'cycleway',
	'footway',
	'pedestrian',
	'bridleway',
	'steps',
] as const;

/** Tags the router reads.  The OSM loader drops all others to save memory. */
export const RELEVANT_TAGS = [
	'highway',
	'access',
	'bicycle',
	'foot',
	'vehicle',
	'motorroad',
	'oneway',
	'oneway:bicycle',
	'junction',
	'cycleway',
	'cycleway:left',
	'cycleway:right',
	'cycleway:both',
	'surface',
	'tracktype',
	'smoothness',
	'mtb:scale',
	'area',
];

/** Riding speeds in km/h. */
const HIGHWAY_SPEED: Record<string, number> = {
	cycleway: 18,
	trunk: 18,
	trunk_link: 18,
	primary: 18,
	primary_link: 18,
	secondary: 18,
	secondary_link: 18,
	tertiary: 18,
	tertiary_link: 18,
	unclassified: 17,
	residential: 17,
	road: 15,
	service: 14,
	living_street: 10,
	track: 13,
	path: 13,
	bridleway: 8,
};

/** Speed when the bike has to be pushed (footways without bicycle access, steps, …). */
const WALKING_SPEED = 5;
/** Preference factor for pushing the bike against a one-way. */
const PUSH_FACTOR = 2;
/** Roads where pushing against the traffic is never an option. */
const NO_PUSHING = new Set(['trunk', 'trunk_link', 'primary', 'primary_link']);
const STEPS_SPEED = 2;

/**
 * Preference factors: < 1 attracts, > 1 repels.  Mirrors OSRM's "safety"
 * penalties that steer cyclists away from busy arterial roads.
 */
const HIGHWAY_FACTOR: Record<string, number> = {
	cycleway: 0.8,
	trunk: 2.5,
	trunk_link: 2.5,
	primary: 1.8,
	primary_link: 1.8,
	secondary: 1.4,
	secondary_link: 1.4,
	tertiary: 1.15,
	tertiary_link: 1.15,
	unclassified: 1.0,
	residential: 1.0,
	road: 1.1,
	service: 1.2,
	living_street: 1.0,
	track: 1.2,
	path: 1.1,
	bridleway: 1.5,
	footway: 1.3,
	pedestrian: 1.3,
	steps: 1.5,
};

/** Speed caps for unpaved or rough surfaces, km/h. */
const SURFACE_SPEED: Record<string, number> = {
	compacted: 15,
	fine_gravel: 14,
	gravel: 11,
	unpaved: 11,
	pebblestone: 10,
	dirt: 10,
	earth: 10,
	ground: 10,
	grass: 7,
	grass_paver: 8,
	mud: 5,
	sand: 5,
	cobblestone: 10,
	sett: 12,
	unhewn_cobblestone: 8,
	wood: 12,
};

const TRACKTYPE_SPEED: Record<string, number> = {
	grade1: 16,
	grade2: 12,
	grade3: 9,
	grade4: 7,
	grade5: 5,
};

const SMOOTHNESS_SPEED: Record<string, number> = {
	bad: 10,
	very_bad: 6,
	horrible: 4,
	very_horrible: 3,
	impassable: 0,
};

/**
 * Speed caps by mountain bike difficulty (`mtb:scale`, first digit).  Grade 0
 * is easy riding; from 1 up there are roots, stones and steps, whatever the
 * surface is called: ancient Roman roads, for one, are "paving stones".
 */
const MTB_SCALE_SPEED = [Infinity, 9, 6, 4, 3, 3, 3];

function mtbScale(tags: WayTags): number {
	const scale = Number.parseInt(tags['mtb:scale'], 10);
	return Number.isNaN(scale) ? 0 : Math.max(0, Math.min(scale, MTB_SCALE_SPEED.length - 1));
}

/** Surfaces that count as paved even though they slow you down. */
const PAVED_SURFACES = new Set([
	'paved',
	'asphalt',
	'concrete',
	'concrete:plates',
	'concrete:lanes',
	'paving_stones',
	'sett',
	'cobblestone',
	'unhewn_cobblestone',
	'metal',
	'wood',
	'chipseal',
]);

/** Highway types that are usually unpaved when the surface isn't tagged. */
const USUALLY_UNPAVED = new Set(['track', 'path', 'bridleway']);

/** Highway types where "paved" or no surface tag says little about how it rides. */
const DOUBTFUL_WHEN_PAVED = new Set(['footway', 'path', 'steps']);

function surfaceClass(tags: WayTags): SurfaceClass {
	if (mtbScale(tags) >= 1) return SurfaceClass.Unpaved;
	const { surface, tracktype, highway } = tags;
	let unpaved: boolean;
	if (surface) unpaved = !PAVED_SURFACES.has(surface);
	else if (tracktype) unpaved = tracktype !== 'grade1';
	else unpaved = USUALLY_UNPAVED.has(highway);
	if (unpaved) return SurfaceClass.Unpaved;
	// Signed cycle routes are built for riding.
	if (DOUBTFUL_WHEN_PAVED.has(highway) && tags.bicycle !== 'designated') return SurfaceClass.Doubtful;
	return SurfaceClass.Paved;
}

/**
 * The surface the map data states.  Unlike `surfaceClass` this doesn't guess
 * from the kind of road, as it's shown to the user as a fact.
 */
function mappedSurface(tags: WayTags): RoadSurface {
	if (tags.surface) return PAVED_SURFACES.has(tags.surface) ? 'paved' : 'unpaved';
	if (tags.tracktype) return tags.tracktype === 'grade1' ? 'paved' : 'unpaved';
	// Mountain bike trails are only graded when they're not paved.
	return mtbScale(tags) >= 1 ? 'unpaved' : 'unknown';
}

const YES = new Set(['yes', 'designated', 'permissive', 'destination']);
const NO = new Set(['no', 'private', 'agricultural', 'forestry', 'delivery', 'use_sidepath']);

/** Fastest speed (m/s) and smallest factor any edge can get; used for the A* heuristic. */
export const MAX_SPEED_MS = Math.max(...Object.values(HIGHWAY_SPEED)) / 3.6;
export const MIN_FACTOR = Math.min(...Object.values(HIGHWAY_FACTOR), 0.8);

function hasCycleLane(tags: WayTags): boolean {
	for (const key of ['cycleway', 'cycleway:left', 'cycleway:right', 'cycleway:both']) {
		const v = tags[key];
		if (v && v !== 'no' && v !== 'none' && v !== 'separate' && !v.startsWith('opposite')) return true;
	}
	return false;
}

function onewayAllowsContraflow(tags: WayTags): boolean {
	if (tags['oneway:bicycle'] === 'no') return true;
	const cw = [tags.cycleway, tags['cycleway:left'], tags['cycleway:right'], tags['cycleway:both']];
	return cw.some((v) => v?.startsWith('opposite'));
}

/**
 * Compute the per-metre cost multipliers of a way in both directions.
 * Returns `null` if bicycles can't use the way at all.
 */
export function wayProfile(tags: WayTags): WayProfile | null {
	const highway = tags.highway;
	if (!highway || tags.area === 'yes') return null;
	if (tags.motorroad === 'yes') return null;

	const bicycle = tags.bicycle;
	if (bicycle === 'no' || bicycle === 'use_sidepath') return null;
	const bikeExplicitlyAllowed = bicycle !== undefined && YES.has(bicycle);
	if (!bikeExplicitlyAllowed) {
		if (NO.has(tags.access) || NO.has(tags.vehicle)) return null;
	}
	// Trunk roads are frequently closed to cyclists in practice; only use them
	// when bikes are explicitly allowed.
	if ((highway === 'trunk' || highway === 'trunk_link') && !bikeExplicitlyAllowed) return null;

	let speed: number;
	if (highway === 'steps') {
		speed = STEPS_SPEED;
	} else if (highway === 'footway' || highway === 'pedestrian') {
		// Ridable only when signed for bikes, otherwise push.
		speed = bikeExplicitlyAllowed ? 15 : WALKING_SPEED;
	} else if (bicycle === 'dismount') {
		speed = WALKING_SPEED;
	} else {
		speed = HIGHWAY_SPEED[highway];
		if (speed === undefined) return null;
	}

	const surfaceCap = Math.min(
		SURFACE_SPEED[tags.surface] ?? Infinity,
		TRACKTYPE_SPEED[tags.tracktype] ?? Infinity,
		SMOOTHNESS_SPEED[tags.smoothness] ?? Infinity,
		MTB_SCALE_SPEED[mtbScale(tags)]
	);
	if (surfaceCap === 0) return null;
	if (speed > surfaceCap) speed = surfaceCap;

	let factor = HIGHWAY_FACTOR[highway] ?? 1.2;
	if (bicycle === 'designated' && highway !== 'cycleway') factor = Math.min(factor, 0.85);
	if (hasCycleLane(tags)) factor = Math.max(0.85, factor * 0.75);

	const ride = factor / (speed / 3.6);

	// Against a one-way you can still get off and push, like OSRM's bicycle
	// profile allows: slow and penalised so it's only used to get out of a
	// one-way trap or over a short gap, never on busy roads or roundabouts.
	// This also covers one-way streets whose bike exemption
	// (`oneway:bicycle=no`) the map data doesn't carry.
	const oneway = tags.oneway;
	const isRoundabout = tags.junction === 'roundabout' || tags.junction === 'circular';
	const canPush = !NO_PUSHING.has(highway) && !isRoundabout && tags.foot !== 'no';
	const push = canPush ? Math.max(ride, PUSH_FACTOR / (WALKING_SPEED / 3.6)) : 0;
	let forward = ride;
	let backward = ride;
	if (oneway === 'yes' || oneway === '1' || oneway === 'true' || (isRoundabout && oneway !== 'no')) {
		if (!onewayAllowsContraflow(tags)) backward = push;
	} else if (oneway === '-1' || oneway === 'reverse') {
		if (!onewayAllowsContraflow(tags)) forward = push;
	}
	if (tags['oneway:bicycle'] === 'yes') backward = push;

	const brunnel = (!!tags.bridge && tags.bridge !== 'no') || (!!tags.tunnel && tags.tunnel !== 'no');
	return {
		forward,
		backward,
		surface: surfaceClass(tags),
		mappedSurface: mappedSurface(tags),
		brunnel,
		mainRoad: MAIN_ROADS.has(highway),
	};
}
