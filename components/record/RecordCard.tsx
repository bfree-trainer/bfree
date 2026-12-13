// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Typography from '@mui/material/Typography';
import { ReactNode } from 'react';
import SxPropsTheme from 'lib/SxPropsTheme';
import Title from 'components/Title';
import { recordCardRibbonHeight, recordBottomBarHeight } from 'lib/tokens';

/*
 * Ride recording screen layout.
 *
 * The dashboard always fits between the app bar and the bottom action bar.
 * Nothing on it scrolls. Sizes come from the space actually available, not
 * from viewport breakpoints:
 *
 * - RecordDashboard is a size container. Container queries pick the number of
 *   columns from its width and drop the graph when it is too short.
 * - Grid rows share the height equally, so every card in a row is the same size.
 * - Each RecordCard is a size container too. Text inside is sized with
 *   cqi/cqb units, so values grow and shrink with the card.
 */

/** Fluid font sizes for card content. Each is bounded by the card's width (cqi) and height (cqb). */
export const recordFont = {
	title: 'clamp(0.875rem, min(7.5cqi, 12cqb), 1.5rem)',
	/** Small labels and secondary values. */
	small: 'clamp(0.6875rem, min(5.5cqi, 9cqb), 1.125rem)',
	/** The main value of a single-value card. */
	hero: 'clamp(1.25rem, min(24cqi, 30cqb), 4.5rem)',
	/** Main values when a card shows two side by side. */
	heroPair: 'clamp(1rem, min(10.5cqi, 20cqb), 2.75rem)',
} as const;

const gap = 1.5; // theme spacing units

export default function RecordCard({
	title,
	icon,
	titleId,
	titleAside,
	ribbonColor,
	cardSx,
	children,
}: {
	/** Card heading. It ellipsizes instead of wrapping. */
	title: ReactNode;
	/** Icon component shown before the title, e.g. `IconSpeed`. */
	icon?: React.ElementType;
	/** id for the heading, so controls inside the card can reference it with aria-labelledby. */
	titleId?: string;
	/** Shown at the right end of the heading row, e.g. the current setpoint. */
	titleAside?: ReactNode;
	/** Colour of the thin bar across the top of the card. Every card reserves the space so titles line up. */
	ribbonColor?: string;
	/** Extra styles for the Card itself (e.g. alert animations). */
	cardSx?: SxPropsTheme;
	/** The card body. It fills the space below the heading. */
	children?: ReactNode;
}) {
	const Icon = icon;

	return (
		<Card
			variant="outlined"
			sx={[
				{
					containerType: 'size',
					height: '100%',
					minWidth: 0,
					display: 'flex',
					flexDirection: 'column',
					overflow: 'hidden',
				},
				...(Array.isArray(cardSx) ? cardSx : [cardSx]),
			]}
		>
			<Box
				aria-hidden
				sx={{ height: recordCardRibbonHeight, flexShrink: 0, bgcolor: ribbonColor ?? 'transparent' }}
			/>
			<Box
				sx={{
					flex: 1,
					minHeight: 0,
					display: 'flex',
					flexDirection: 'column',
					px: 'clamp(0.5rem, 5cqi, 1rem)',
					py: 'clamp(0.25rem, 4cqb, 0.75rem)',
				}}
			>
				<Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, fontSize: recordFont.title }}>
					<Typography
						id={titleId}
						component="h2"
						noWrap
						sx={{
							flex: 1,
							minWidth: 0,
							fontSize: 'inherit',
							lineHeight: 1.3,
							display: 'flex',
							alignItems: 'center',
							gap: '0.35em',
						}}
					>
						{Icon ? <Icon aria-hidden sx={{ fontSize: '0.85em', flexShrink: 0 }} /> : null}
						<Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
							{title}
						</Box>
					</Typography>
					{titleAside ? (
						<Box sx={{ flexShrink: 0, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
							{titleAside}
						</Box>
					) : null}
				</Box>
				<Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
					{children}
				</Box>
			</Box>
		</Card>
	);
}

/**
 * Full-height frame for a recording dashboard: app bar, a grid of cards and
 * an optional graph, sized to fit above the bottom action bar without scrolling.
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
				<Box
					sx={{
						height: '100%',
						display: 'flex',
						flexDirection: 'column',
						gap,
						// Cards get most of the height. Phones show three rows of cards, so the graph gets less.
						'--cards-share': 3,
						'--graph-share': 1.5,
						'@container (min-width: 34rem)': {
							'--cards-share': 2,
							'--graph-share': 1.6,
						},
					}}
				>
					<Box
						sx={{
							flex: 'var(--cards-share) 1 0',
							minHeight: 0,
							display: 'grid',
							gap,
							gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
							gridAutoRows: 'minmax(0, 1fr)',
							'@container (min-width: 34rem)': {
								gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
							},
							// Wide but very short (e.g. a phone held sideways): one row of cards.
							'@container (min-width: 48rem) and (max-height: 15rem)': {
								gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
							},
						}}
					>
						{children}
					</Box>
					{graph ? (
						<Box
							sx={{
								flex: 'var(--graph-share) 1 0',
								minHeight: 0,
								// Not enough height for a readable graph: give the space to the cards.
								'@container (max-height: 26rem)': { display: 'none' },
							}}
						>
							{graph}
						</Box>
					) : null}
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
