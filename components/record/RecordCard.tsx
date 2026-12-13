// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Grid, { GridProps } from '@mui/material/Grid';
import Typography from '@mui/material/Typography';
import { ReactNode } from 'react';
import SxPropsTheme from 'lib/SxPropsTheme';
import { recordCardMinHeight, inlineIconFontSize, recordCardRibbonHeight } from 'lib/tokens';

/**
 * Default column spans for a record card: two per row on phones and tablets,
 * three per row from `md` up.
 */
const defaultSize = { xs: 6, md: 4 } as const;

export type RecordCardSize = Pick<GridProps, 'xs' | 'sm' | 'md' | 'lg' | 'xl'>;

/**
 * Shared shell for the cards on the ride recording screen.
 *
 * Every card in a row stretches to the height of the tallest one. The grid
 * item is a flex container and the card fills it, so a card never needs its
 * own height tweaks to line up with its neighbours.
 *
 * Use it as a direct child of a `<Grid container>`. Leave the container's
 * `alignItems` at its default (`stretch`).
 */
export default function RecordCard({
	title,
	icon,
	titleId,
	ribbonColor,
	size = defaultSize,
	cardSx,
	children,
}: {
	/** Card heading. Stays readable on narrow screens: it shrinks and ellipsizes instead of wrapping. */
	title: ReactNode;
	/** Icon component shown before the title, e.g. `IconSpeed`. */
	icon?: React.ElementType;
	/** id for the heading, so controls inside the card can reference it with aria-labelledby. */
	titleId?: string;
	/** Colour of the thin bar across the top of the card. Every card reserves the space so titles line up. */
	ribbonColor?: string;
	size?: RecordCardSize;
	/** Extra styles for the Card itself (e.g. alert animations). */
	cardSx?: SxPropsTheme;
	children?: ReactNode;
}) {
	const Icon = icon;

	return (
		<Grid item {...size} sx={{ display: 'flex' }}>
			<Card
				variant="outlined"
				sx={[
					{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' },
					...(Array.isArray(cardSx) ? cardSx : [cardSx]),
				]}
			>
				<Box
					aria-hidden
					sx={{ height: recordCardRibbonHeight, flexShrink: 0, bgcolor: ribbonColor ?? 'transparent' }}
				/>
				<CardContent
					sx={{
						flex: 1,
						// A shared floor keeps the three-column desktop rows steady while values change.
						minHeight: { md: recordCardMinHeight },
						px: { xs: 1.5, sm: 2 },
						'&:last-child': { pb: { xs: 1.5, sm: 2 } },
					}}
				>
					<Typography
						id={titleId}
						variant="h5"
						component="h2"
						noWrap
						sx={{
							display: 'flex',
							alignItems: 'center',
							gap: 0.75,
							mb: 1,
							fontSize: { xs: '1.125rem', sm: '1.5rem' },
						}}
					>
						{Icon ? <Icon aria-hidden sx={{ fontSize: inlineIconFontSize, flexShrink: 0 }} /> : null}
						<Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
							{title}
						</Box>
					</Typography>
					{children}
				</CardContent>
			</Card>
		</Grid>
	);
}

export type StatRow = {
	label: ReactNode;
	value: ReactNode;
	unit?: ReactNode;
};

/**
 * Label/value rows used inside record cards. Values are right-aligned with
 * tabular figures so they don't jitter as they update.
 */
export function RecordStatTable({ rows }: { rows: StatRow[] }) {
	const hasUnits = rows.some((r) => r.unit !== undefined);

	return (
		<Box
			component="table"
			sx={{
				width: '100%',
				borderCollapse: 'collapse',
				fontVariantNumeric: 'tabular-nums',
				'& th, & td': { p: 0, lineHeight: 1.5 },
				'& th': { textAlign: 'left', fontWeight: 'bold', pr: 1, whiteSpace: 'nowrap' },
				'& td': { textAlign: 'right', whiteSpace: 'nowrap' },
				'& td.unit': { textAlign: 'left', pl: 0.5, width: '1%' },
			}}
		>
			<tbody>
				{rows.map((row, i) => (
					<tr key={i}>
						<th scope="row">{row.label}</th>
						<td>{row.value}</td>
						{hasUnits ? <td className="unit">{row.unit}</td> : null}
					</tr>
				))}
			</tbody>
		</Box>
	);
}
