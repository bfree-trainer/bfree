// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Typography from '@mui/material/Typography';
import Title from 'components/Title';
import type SxPropsTheme from 'lib/SxPropsTheme';
import { recordBottomBarHeight, recordCardBorder, recordCardRadius } from 'lib/tokens';
import type { ReactNode } from 'react';

/*
 * Ride recording screen layout.
 *
 * The dashboard always fits between the app bar and the bottom action bar.
 * Nothing on it scrolls. Sizes come from the space actually available, not
 * from viewport breakpoints:
 *
 * - RecordDashboard is a size container. Container queries pick the number of
 *   columns from its width. Card rows get a height relative to the dashboard
 *   height, and the graph takes all the height that is left. When the
 *   dashboard is too short for a readable graph, the cards take all of it.
 * - Every card in a row is the same size, because the grid sets row heights.
 * - Each RecordCard is a size container too. Text inside is sized with
 *   cqi/cqb units, so values grow and shrink with the card.
 */

/** Fluid font sizes for card content. Each is bounded by the card's width (cqi) and height (cqb). */
export const recordFont = {
	/** Card label (uppercase). Fixed, so labels match across cards of different sizes. */
	label: '0.75rem',
	/** Value shown at the right of the card label, e.g. a setpoint. */
	aside: 'clamp(0.875rem, min(7cqi, 13cqb), 1.375rem)',
	/** Secondary values. */
	small: 'clamp(0.75rem, min(5cqi, 9cqb), 1rem)',
	/** The main value of a single-value card. */
	hero: 'clamp(1.5rem, min(26cqi, 36cqb), 5rem)',
	/** Main values when a card shows two side by side. */
	heroPair: 'clamp(1.125rem, min(12cqi, 30cqb), 3.25rem)',
} as const;

/** Style for a secondary label next to a value (e.g. "AVG", "LAP"). */
export const recordInlineLabelSx = {
	textTransform: 'uppercase',
	letterSpacing: '0.06em',
	fontWeight: 500,
	fontSize: '0.8em',
	color: 'text.secondary',
} as const;

/** Style for a large number: bold, tight and with fixed-width digits so it doesn't jitter. */
export const recordNumberSx = {
	fontWeight: 700,
	letterSpacing: '-0.02em',
	lineHeight: 1.05,
	fontVariantNumeric: 'tabular-nums',
	whiteSpace: 'nowrap',
	overflow: 'hidden',
	textOverflow: 'ellipsis',
} as const;

const gap = 1.5; // theme spacing units

export default function RecordCard({
	title,
	icon,
	iconColor,
	titleId,
	titleAside,
	cardSx,
	bodySx,
	children,
}: {
	/** Card label. Shown in small caps; it ellipsizes instead of wrapping. */
	title: ReactNode;
	/** Icon component shown before the label, e.g. `IconSpeed`. */
	icon?: React.ElementType;
	/** Icon colour; use the metric's accent colour. */
	iconColor?: string;
	/** id for the heading, so controls inside the card can reference it with aria-labelledby. */
	titleId?: string;
	/** Shown at the right end of the label row, e.g. the current setpoint. */
	titleAside?: ReactNode;
	/** Extra styles for the Card itself (e.g. alert animations). */
	cardSx?: SxPropsTheme;
	/** Extra styles for the body below the label. By default content sits at the bottom. */
	bodySx?: SxPropsTheme;
	children?: ReactNode;
}) {
	const Icon = icon;

	return (
		<Card
			elevation={0}
			sx={[
				{
					containerType: 'size',
					height: '100%',
					minWidth: 0,
					display: 'flex',
					flexDirection: 'column',
					overflow: 'hidden',
					border: recordCardBorder,
					borderRadius: recordCardRadius,
					px: 'clamp(0.625rem, 6cqi, 1.25rem)',
					py: 'clamp(0.5rem, 7cqb, 1rem)',
					gap: 'clamp(0.25rem, 4cqb, 0.75rem)',
				},
				...(Array.isArray(cardSx) ? cardSx : [cardSx]),
			]}
		>
			<Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 0 }}>
				<Typography
					id={titleId}
					component="h2"
					noWrap
					sx={{
						flex: 1,
						minWidth: 0,
						display: 'flex',
						alignItems: 'center',
						gap: '0.5em',
						fontSize: recordFont.label,
						fontWeight: 600,
						letterSpacing: '0.08em',
						textTransform: 'uppercase',
						lineHeight: 1.4,
						color: 'text.secondary',
					}}
				>
					{Icon ? (
						<Icon
							aria-hidden
							sx={{ fontSize: '1.35em', flexShrink: 0, color: iconColor ?? 'text.secondary' }}
						/>
					) : null}
					<Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
						{title}
					</Box>
				</Typography>
				{titleAside ? (
					<Box
						sx={{
							flexShrink: 0,
							fontSize: recordFont.aside,
							fontWeight: 700,
							lineHeight: 1.2,
							fontVariantNumeric: 'tabular-nums',
						}}
					>
						{titleAside}
					</Box>
				) : null}
			</Box>
			<Box
				sx={[
					{
						flex: 1,
						minHeight: 0,
						display: 'flex',
						flexDirection: 'column', // "safe": if content is ever taller than the body, it overflows downward instead of over the label.
						justifyContent: 'safe flex-end',
					},
					...(Array.isArray(bodySx) ? bodySx : [bodySx]),
				]}
			>
				{children}
			</Box>
		</Card>
	);
}

/**
 * Full-height frame for a recording dashboard: app bar, a grid of cards and
 * a graph that fills the remaining height, all above the bottom action bar
 * without scrolling.
 */
export function RecordDashboard({
	title,
	graph,
	children,
}: {
	title: ReactNode;
	graph?: ReactNode;
	/** RecordCards, one per grid cell. */
	children: ReactNode;
}) {
	// Below this dashboard height the graph would be too small to read.
	const noGraph = '@container (max-height: 24rem)';

	return (
		<Box
			sx={{
				height: '100dvh',
				display: 'flex',
				flexDirection: 'column',
				pb: `${recordBottomBarHeight}px`,
			}}
		>
			<Box sx={{ flex: 'none' }}>
				<Title disableBack={true}>{title}</Title>
			</Box>
			<Box sx={{ flex: 1, minHeight: 0, containerType: 'size', py: gap }}>
				<Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', gap }}>
					<Box
						sx={{
							flex: 'none',
							display: 'grid',
							gap,
							gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
							gridAutoRows: 'clamp(6rem, 19cqb, 10rem)',
							// Two rows instead of three: each row can take a bigger share of the height.
							'@container (min-width: 34rem)': {
								gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
								gridAutoRows: 'clamp(6rem, 23cqb, 11rem)',
							},
							[noGraph]: {
								flex: 1,
								minHeight: 0,
								gridAutoRows: 'minmax(0, 1fr)',
							},
							// Wide but very short (e.g. a phone held sideways): one row of cards.
							'@container (min-width: 48rem) and (max-height: 15rem)': {
								gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
							},
						}}
					>
						{children}
					</Box>
					{graph ? <Box sx={{ flex: 1, minHeight: 0, [noGraph]: { display: 'none' } }}>{graph}</Box> : null}
				</Box>
			</Box>
		</Box>
	);
}

/**
 * Rows of record cards with a fixed, viewport-relative row height, for
 * overlays (e.g. on top of a video) where there is no dashboard frame.
 * As many cards as fit at a readable width go on a row (at most `maxColumns`);
 * the rest wrap to the next row.
 */
export function RecordCardRow({ maxColumns, children }: { maxColumns: number; children: ReactNode }) {
	return (
		<Box
			sx={{
				display: 'grid',
				gap: 1,
				// Column width: at least 9rem, and never more than 1/maxColumns of the row.
				gridTemplateColumns: `repeat(auto-fill, minmax(max(9rem, calc((100% - ${maxColumns - 1} * 8px) / ${maxColumns})), 1fr))`,
				gridAutoRows: 'clamp(5.5rem, 17vh, 9rem)',
			}}
		>
			{children}
		</Box>
	);
}
