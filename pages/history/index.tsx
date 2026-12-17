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

export default function History() {
	return (
		<Container maxWidth="md">
			<MyHead title="Ride" />
			<Box>
				<Title href="/">History</Title>
				<Typography variant="body1" color="text.primary" sx={{ mt: 2, mb: 2 }}>
					Historical data.
				</Typography>

				<Grid container direction="row" alignItems="center" spacing={2}>
					<MenuCard title="Log" href="/history/log">
						Manage and export previous rides.
					</MenuCard>
					<MenuCard title="Progress" href="/history/progress">
						Training load, fitness score, and best efforts.
					</MenuCard>
					<MenuCard title="Heatmap" href="/history/heatmap">
						View a heatmap of all your rides with GPS data.
					</MenuCard>
				</Grid>
			</Box>
		</Container>
	);
}
