// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { StyledParam } from 'components/SetupComponents';
import { clearMapData, countMapData } from 'lib/map_data';
import { useEffect, useState } from 'react';

/** Setting to delete the map data stored in the browser. */
export default function MapDataCard() {
	/** Number of stored map tiles, or null while unknown. */
	const [count, setCount] = useState<number | null>(null);
	const [state, setState] = useState<'idle' | 'clearing' | 'cleared' | 'failed'>('idle');

	useEffect(() => {
		countMapData()
			.then(setCount)
			.catch((err) => console.warn('Counting the stored map data failed:', err));
	}, []);

	const handleClear = async () => {
		setState('clearing');
		try {
			await clearMapData();
			setCount(0);
			setState('cleared');
		} catch (err) {
			console.error('Clearing the map data failed:', err);
			setState('failed');
		}
	};

	let status = ' '; // keeps the line's height while counting
	if (state === 'failed') status = 'Couldn’t clear the map data.';
	else if (state === 'cleared') status = 'Map data cleared.';
	else if (count === 0) status = 'No map data stored.';
	else if (count !== null) status = `${count.toLocaleString()} map ${count === 1 ? 'tile' : 'tiles'} stored.`;

	return (
		<StyledParam
			title="Map Data"
			image="/images/cards/dirt_road.jpg"
			info="Maps you’ve used are stored in this browser, so they load faster and work offline. They’re downloaded again when needed. Your rides, courses and settings aren’t affected."
		>
			<Typography variant="body2" color="text.secondary" role="status" sx={{ mb: 1.5 }}>
				{status}
			</Typography>
			<Button
				variant="outlined"
				onClick={handleClear}
				disabled={count === 0 || state === 'clearing'}
				sx={{ minHeight: 48 }}
			>
				Clear map data
			</Button>
		</StyledParam>
	);
}
