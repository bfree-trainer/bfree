// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import Container from '@mui/material/Container';
import Typography from '@mui/material/Typography';
import MyHead from 'components/MyHead';
import SensorList from 'components/setup/Sensors';
import Title from 'components/Title';

export default function SetupSensors() {
	return (
		<Container maxWidth="md">
			<MyHead title="Sensors" />
			<Box>
				<Title href="/setup">Sensors</Title>
				<Typography variant="body1" color="text.primary" sx={{ mt: 2, mb: 2 }}>
					Connect your smart trainer, heart rate monitor, and other sensors.
				</Typography>

				<SensorList />
			</Box>
		</Container>
	);
}
