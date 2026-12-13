// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconHourglass from '@mui/icons-material/HourglassEmpty';
import Typography from '@mui/material/Typography';
import RecordCard from 'components/record/RecordCard';

/** Placeholder shown in the control slot until the ride logger is ready. */
export default function DummyCard() {
	return (
		<RecordCard title="Loading..." icon={IconHourglass} size={{ xs: 12, md: 4 }}>
			<Typography variant="body1">Starting your ride...</Typography>
		</RecordCard>
	);
}
