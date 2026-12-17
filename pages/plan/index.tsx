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

export default function Plan() {
	return (
		<Container maxWidth="md">
			<MyHead title="Plan" />
			<Box>
				<Title href="/">Road</Title>
				<Typography variant="body1" color="text.primary" sx={{ mt: 2, mb: 2 }}>
					Ride planning.
				</Typography>

				<Grid container direction="row" alignItems="center" spacing={2}>
					<MenuCard title="Course" href="/plan/course">
						Find or plan a course.
					</MenuCard>
				</Grid>
			</Box>
		</Container>
	);
}
