// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import { useTheme } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';
import SensorList from 'components/setup/Sensors';

/**
 * Lets the rider pair, re-pair or unpair BLE sensors without leaving the ride.
 * Recording keeps running while the dialog is open.
 */
export default function SensorsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
	const theme = useTheme();
	const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));

	return (
		<Dialog
			open={open}
			onClose={onClose}
			fullScreen={fullScreen}
			fullWidth
			maxWidth="md"
			aria-labelledby="sensors-dialog-title"
			aria-describedby="sensors-dialog-description"
		>
			<DialogTitle id="sensors-dialog-title">Sensors</DialogTitle>
			<DialogContent>
				<DialogContentText id="sensors-dialog-description" sx={{ mb: 2 }}>
					Connect or reconnect sensors. Your ride keeps recording while this is open.
				</DialogContentText>
				<SensorList />
			</DialogContent>
			<DialogActions>
				<Button onClick={onClose} size="large" autoFocus>
					Back to ride
				</Button>
			</DialogActions>
		</Dialog>
	);
}
