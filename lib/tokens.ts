// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Design tokens for the Bfree application.
 *
 * Centralizes hardcoded values used across components so they can be
 * maintained in one place and consumed consistently.
 */

// ---------------------------------------------------------------------------
// Metric colors — used in charts, cards, and ribbon headers
// ---------------------------------------------------------------------------
export const metricColors = {
	heartRate: '#ffaeae',
	power: '#b1e67b',
	speed: '#57baeb',
	elevation: '#8884d8',
} as const;

// ---------------------------------------------------------------------------
// Route / map colors — used in map markers, polylines, and route planning
// ---------------------------------------------------------------------------
export const routeColors = {
	/** Start waypoint (matches MUI success.main) */
	start: '#4CAF50',
	/** End waypoint (matches MUI error.main) */
	end: '#f44336',
	/** Via / intermediate waypoint (matches MUI primary.main) */
	via: '#1976D2',
	/** Route polyline */
	routeLine: '#1976D2',
	/** Part of the route already ridden */
	ridden: '#78909C',
	/** Course segment start marker */
	segmentStart: '#1976D2',
	/** Course segment end marker */
	segmentEnd: '#f44336',
	/** Ride heatmap overlay on the route planner: distinct from the blue route line. */
	heatmap: '#9C27B0',
} as const;

// ---------------------------------------------------------------------------
// Chart chrome colors — axes, gridlines, tick labels
// ---------------------------------------------------------------------------
export const chartColors = {
	grid: '#e0e0e0',
	axis: '#bdbdbd',
	tickLabel: '#757575',
	axisLabel: '#616161',
} as const;

/**
 * Climb categories on the elevation profile, harder is darker and redder.
 * All carry white text at WCAG AA contrast; the category is always written
 * out too, never shown by colour alone.
 */
export const climbColors = {
	HC: '#6d0019',
	'1': '#c62828',
	'2': '#bf360c',
	'3': '#8d6100',
	'4': '#2e7d32',
	none: '#616161',
} as const;

/**
 * Darker companions to metricColors for icons and small text on white,
 * where the pastel metric colours are too light to read (WCAG AA).
 */
export const metricAccentColors = {
	heartRate: '#c62828',
	power: '#4f7d1f',
	speed: '#0b6fa4',
	cadence: '#5e35b1',
} as const;

/**
 * Ordered array matching the DataGraph series order:
 * [heart_rate, power, speed]
 */
export const metricColorList = [metricColors.heartRate, metricColors.power, metricColors.speed] as const;

// ---------------------------------------------------------------------------
// Modal styling
// ---------------------------------------------------------------------------
export const modalBorder = '2px solid rgba(0, 0, 0, 0.23)' as const;

// ---------------------------------------------------------------------------
// Card dimensions — recording cards on the ride screen
// ---------------------------------------------------------------------------
/** Record card surface: hairline border instead of a shadow. */
export const recordCardBorder = '1px solid #e4e6eb' as const;
export const recordCardRadius = '12px' as const;
/** Height of the fixed bottom action bar (MUI BottomNavigation) on the ride screen, in px. */
export const recordBottomBarHeight = 56;

// ---------------------------------------------------------------------------
// Inline icon sizing — icons placed inline with card titles
// ---------------------------------------------------------------------------
export const inlineIconFontSize = '18px !important' as const;

// ---------------------------------------------------------------------------
// Explorer tiles — Veloviewer-style visited tiles and max-square highlight
// ---------------------------------------------------------------------------
export const explorerColors = {
	/** Visited tile fill and border (matches MUI primary.main). */
	tile: '#1976D2',
	/** Max-square outline — Veloviewer orange. */
	maxSquare: '#ff7700',
} as const;

// ---------------------------------------------------------------------------
// Progress page bar chart colors
// ---------------------------------------------------------------------------
export const progressBarColors = {
	/** Active / current-month bar fill — matches MUI primary.main. */
	active: '#1976D2',
	/** Past-month bar fill — lighter primary blue (MUI primary.light). */
	past: '#90CAF9',
	/** Active / current-month effort bar fill — matches metricColors.power. */
	effortActive: metricColors.power,
	/** Past-month effort bar fill — lighter tint of metricColors.power. */
	effortPast: '#dcedc8',
} as const;

// ---------------------------------------------------------------------------
// YouTube brand colors — side pane tab, header, and load button
// ---------------------------------------------------------------------------
export const youtubeRed = '#FF0000' as const;
export const youtubeRedHover = '#CC0000' as const;
