// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconHourglass from '@mui/icons-material/HourglassEmpty';
import Typography from '@mui/material/Typography';
import RecordCard, { recordFont } from 'components/record/RecordCard';

/** Placeholder shown in the control slot until the ride logger is ready. */
export default function DummyCard() {
	return (
		<RecordCard
			title="Starting"
			icon={IconHourglass}
			iconColor="primary.main"
			bodySx={{ justifyContent: 'center' }}
		>
			<Typography sx={{ fontSize: recordFont.small, color: 'text.secondary' }}>
				Getting your ride ready…
			</Typography>
		</RecordCard>
	);
}
