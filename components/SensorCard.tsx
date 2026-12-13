// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import type CardActions from '@mui/material/CardActions';
import CardContent from '@mui/material/CardContent';
import CircularProgress from '@mui/material/CircularProgress';
import { green } from '@mui/material/colors';
import Grid from '@mui/material/Grid';
import Typography from '@mui/material/Typography';
import BatteryLevel from 'components/BatteryLevel';
import type SxPropsTheme from 'lib/SxPropsTheme';
import { inlineIconFontSize } from 'lib/tokens';
import type { ReactNode } from 'react';

const buttonProgressStyle: SxPropsTheme = {
	color: green[500],
	position: 'absolute',
	top: '50%',
	left: '50%',
	marginTop: -12,
	marginLeft: -12,
};

export const settingsCardStyle: SxPropsTheme = {
	minHeight: '19em',
	width: '100%',
	maxWidth: '20em',
};

export const iconStyle: SxPropsTheme = {
	fontSize: inlineIconFontSize,
};

export function ActionButton({
	wait,
	onClick,
	disabled,
	children,
}: {
	wait?: boolean;
	onClick?: () => void;
	disabled?: boolean;
	children: any;
}) {
	return (
		<Box>
			<Button disabled={wait || disabled} variant="contained" onClick={onClick}>
				{children}
				{wait && <CircularProgress size={24} sx={buttonProgressStyle} />}
			</Button>
		</Box>
	);
}

export function SensorCard({
	icon,
	title,
	batteryLevel,
	actions,
	children,
}: {
	icon: ReactNode;
	title: string;
	batteryLevel: number;
	actions?: ReturnType<typeof CardActions>;
	children: ReactNode;
}) {
	return (
		<Grid item xs="auto">
			<Card variant="outlined" sx={settingsCardStyle}>
				<CardContent sx={{ minHeight: '15em' }}>
					<Box sx={{ position: 'relative' }}>
						<Box sx={{ position: 'absolute', width: '1em', right: 0.5, zIndex: 10 }}>
							{batteryLevel >= 0 ? <BatteryLevel batteryLevel={batteryLevel} /> : ''}
						</Box>
					</Box>
					<Typography gutterBottom variant="h5" component="h2">
						{icon} {`${title}`}
					</Typography>
					<Box>{children}</Box>
				</CardContent>
				{actions || ''}
			</Card>
		</Grid>
	);
}
