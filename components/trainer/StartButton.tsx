// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import IconStart from '@mui/icons-material/PlayArrow';
import IconStartDisabled from '@mui/icons-material/PlayDisabled';
import BottomNavigationAction from '@mui/material/BottomNavigationAction';
import BottomNavi from 'components/BottomNavi';
import WarningDialog from 'components/WarningDialog';
import { useGlobalState } from 'lib/global';
import { useRouter } from 'next/router';
import { useState } from 'react';

export default function StartButton({
	disabled,
	href,
	label = 'Start',
}: {
	disabled?: boolean;
	/** Where the ride starts, or a function that gets it ready; null means it couldn't. */
	href: string | (() => Promise<string | null>);
	label?: string;
}) {
	const router = useRouter();
	const [showWarning, setShowWarning] = useState(false);
	const [btDevice_smart_trainer] = useGlobalState('btDevice_smart_trainer');
	const [smartTrainerControl] = useGlobalState('smart_trainer_control');
	const hasTrainer = !!btDevice_smart_trainer || !!smartTrainerControl;

	const start = async () => {
		const url = typeof href === 'string' ? href : await href();
		if (url) router.push(url);
	};

	const handleOnClick = (e: React.MouseEvent<HTMLElement>) => {
		if (disabled) {
			e.preventDefault();
		} else if (!hasTrainer) {
			e.preventDefault();
			setShowWarning(true);
		} else {
			e.preventDefault();
			start();
		}
	};

	const handleCancel = () => {
		setShowWarning(false);
	};
	const handleContinue = () => {
		setShowWarning(false);
		start();
	};

	return (
		<BottomNavi>
			<BottomNavigationAction
				sx={
					disabled
						? { color: 'action.disabled', cursor: 'not-allowed' }
						: {
								'&:hover': {
									color: 'action.disabled',
								},
							}
				}
				label={label}
				icon={disabled ? <IconStartDisabled /> : <IconStart />}
				onClick={handleOnClick}
			/>
			<WarningDialog
				title={'Continue without a smart trainer?'}
				show={showWarning}
				handleCancel={handleCancel}
				handleContinue={handleContinue}
			>
				You won&apos;t be able to control resistance or track power without a trainer connected.
			</WarningDialog>
		</BottomNavi>
	);
}
