// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import MyHead from 'components/MyHead';
import RoutePlannerPanel from 'components/RoutePlannerPanel';
import Title from 'components/Title';
import StartButton from 'components/trainer/StartButton';
import { useState } from 'react';

export default function RideMap() {
	const [editMode, setEditMode] = useState(false);

	return (
		<>
			<MyHead title="Map Ride" />
			<Box sx={{ pb: '56px' }}>
				<Title href="/ride/trainer">Map Ride</Title>
				<RoutePlannerPanel onEditModeChange={setEditMode} />
			</Box>
			<StartButton disabled={editMode} href={`/ride/trainer/record?type=map&mapId=todo`} />
		</>
	);
}
