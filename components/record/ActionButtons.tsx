// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconBluetooth from '@mui/icons-material/Bluetooth';
import IconPause from '@mui/icons-material/Pause';
import IconStop from '@mui/icons-material/Stop';
import IconSplit from '@mui/icons-material/Timer';
import BottomNavigationAction from '@mui/material/BottomNavigationAction';
import BottomNavi from 'components/BottomNavi';

const buttonStyle = {
	'&:hover': {
		color: 'action.disabled',
	},
};

export function RecordActionButtons({
	onClickPause,
	onClickSplit,
	onClickEnd,
	onClickSensors,
}: {
	onClickPause: (e?: React.MouseEvent<HTMLElement>) => void;
	onClickSplit: (e?: React.MouseEvent<HTMLElement>) => void;
	onClickEnd: (e?: React.MouseEvent<HTMLElement>) => void;
	onClickSensors: (e?: React.MouseEvent<HTMLElement>) => void;
}) {
	return (
		<BottomNavi>
			<BottomNavigationAction sx={buttonStyle} label="Pause" icon={<IconPause />} onClick={onClickPause} />
			<BottomNavigationAction sx={buttonStyle} label="Split" icon={<IconSplit />} onClick={onClickSplit} />
			<BottomNavigationAction
				sx={buttonStyle}
				label="Sensors"
				icon={<IconBluetooth />}
				onClick={onClickSensors}
			/>
			<BottomNavigationAction sx={buttonStyle} label="End" icon={<IconStop />} onClick={onClickEnd} />
		</BottomNavi>
	);
}
