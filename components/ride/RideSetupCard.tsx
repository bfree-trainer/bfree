// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardMedia from '@mui/material/CardMedia';
import FormControl from '@mui/material/FormControl';
import Grid from '@mui/material/Grid';
import { styled } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

const PREFIX = 'ResistanceCard';

const classes = {
	setupCard: `${PREFIX}-setupCard`,
	media: `${PREFIX}-media`,
	formControl: `${PREFIX}-formControl`,
};

const StyledGrid = styled(Grid)(({ theme }) => ({
	[`& .${classes.setupCard}`]: {
		height: '15em',
	},

	[`& .${classes.media}`]: {
		height: 120,
	},

	[`& .${classes.formControl}`]: {
		'& > *': {
			width: '25ch',
			marginBottom: '2ex',
		},
	},
}));

export function SetupFormControl({ children }: { children: ReactNode }) {
	return <FormControl className={classes.formControl}>{children}</FormControl>;
}

export default function RideSetupCard({
	title,
	image,
	imageAlt,
	children,
}: {
	title: string;
	image: string;
	imageAlt?: string;
	children: ReactNode;
}) {
	return (
		<StyledGrid item>
			<Card variant="outlined">
				<CardMedia className={classes.media} image={image} title={imageAlt ?? 'Filler image'} />
				<Typography gutterBottom variant="h5" component="h2">
					{title}
				</Typography>
				<CardContent className={classes.setupCard}>{children}</CardContent>
			</Card>
		</StyledGrid>
	);
}
