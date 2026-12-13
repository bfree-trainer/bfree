// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import Typography from '@mui/material/Typography';
import MenuCard from 'components/MenuCard';
import MyHead from 'components/MyHead';
import Title from 'components/Title';

export default function Ride() {
	return (
		<Container maxWidth="md">
			<MyHead title="Ride" />
			<Box>
				<Title href="/">Ride</Title>
				<Typography variant="body1" color="text.primary" sx={{ mt: 2, mb: 2 }}>
					Choose how you want to ride.
				</Typography>

				<Grid container direction="row" alignItems="center" spacing={2}>
					<MenuCard title="Indoor Trainer" href="/ride/trainer">
						Indoor smart trainer ride.
					</MenuCard>
					<MenuCard title="Road" href="/ride/road">
						Ride outdoors on a road.
					</MenuCard>
				</Grid>
			</Box>
		</Container>
	);
}
