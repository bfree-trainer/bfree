// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Box from '@mui/material/Box';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import { styled, useTheme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import ExportCard from 'components/ExportCard';
import MyHead from 'components/MyHead';
import Title from 'components/Title';
import type { createActivityLog } from 'lib/activity_log';
import downloadBlob from 'lib/download_blob';
import { setGlobalState, useGlobalState } from 'lib/global';
import { getDayPeriod } from 'lib/locale';
import { rideRepository } from 'lib/orm';
import { useEffect, useMemo } from 'react';

const PREFIX = 'results';
const classes = {
	exportCard: `${PREFIX}-exportCard`,
};

const StyledContainer = styled(Container)(({ theme }) => ({
	[`& .${classes.exportCard}`]: {
		height: '16.3em',
	},
}));

function maybeSetDefaults(logger: ReturnType<typeof createActivityLog>): { name?: string; notes?: string } {
	if (!logger) {
		return {};
	}

	if (logger.getName().length === 0) {
		logger.setName(`Training ${getDayPeriod(new Date(logger.getStartTime() || Date.now()))}`);
	}
	if (logger.getNotes().length === 0) {
		logger.setNotes('This is just an example.');
	}

	return {
		name: logger.getName(),
		notes: logger.getNotes(),
	};
}

export default function RideResults() {
	const theme = useTheme();
	const isBreakpoint = useMediaQuery(theme.breakpoints.up('md'));
	const [logger, setLogger] = useGlobalState('currentActivityLog');
	const { name: defaultName, notes: defaultNotes } = useMemo(() => maybeSetDefaults(logger), [logger]);

	const handleTCXExport = () => {
		const name = logger.getName();
		const filename = `${logger.getStartTimeISO().slice(0, 10)}_${name}.tcx`;
		const xmlLines: string[] = [];

		logger.tcx((line: string) => xmlLines.push(line));
		const blob = new Blob(xmlLines, { type: 'application/vnd.garmin.tcx+xml' });

		downloadBlob(blob, filename);
	};
	const handleNameChange = (e) => {
		if (logger) {
			logger.setName(e.target.value);
			rideRepository.save(logger);
		}
	};
	const handleNotesChange = (e) => {
		if (logger) {
			logger.setNotes(e.target.value);
			rideRepository.save(logger);
		}
	};

	// Cleanup the logger after the user exists this page.
	useEffect(() => {
		return () => {
			setLogger(() => null);

			// Make sure the user won't see old time values at the beginning
			// of the next recording session.
			setGlobalState('elapsedTime', 0);
			setGlobalState('elapsedLapTime', 0);
			setGlobalState('rideDistance', 0);
			setGlobalState('lapDistance', 0);
		};
	}, [setLogger]);

	// TODO Show an error if logger is missing
	return (
		<StyledContainer maxWidth="md">
			<MyHead title="Ride Results" />
			<Box>
				<Title href="/">Results</Title>
				<Typography variant="body1" color="text.primary" sx={{ mt: 2, mb: 2 }}>
					Review and export your ride.
				</Typography>

				<Grid container direction={isBreakpoint ? 'row' : 'column'} alignItems="center" spacing={2}>
					<ExportCard
						defaultName={defaultName}
						onChangeName={handleNameChange}
						defaultNotes={defaultNotes}
						onChangeNotes={handleNotesChange}
						onClickTCX={handleTCXExport}
					/>
				</Grid>
			</Box>
		</StyledContainer>
	);
}
