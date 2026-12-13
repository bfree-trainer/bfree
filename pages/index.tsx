// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import Box from '@mui/system/Box';
import MenuCard from 'components/MenuCard';
import MyHead from 'components/MyHead';
import Title from 'components/Title';
import Image from 'next/image';
import bfreeImg from 'public/images/bfree.jpg';

export default function Home() {
	return (
		<Container maxWidth="md" sx={{ pb: 6 }}>
			<MyHead title="Cycling App" />
			<Box
				sx={{ width: '100%', height: { xs: '100vh', md: '764px' }, left: '0px', top: '0px' }}
				overflow="hidden"
				position="absolute"
			>
				<Image
					src={bfreeImg}
					alt="Bfree forever"
					loading="lazy"
					placeholder="blur"
					fill
					style={{
						maxWidth: '100%',
						objectFit: 'cover',
					}}
				/>
			</Box>
			<Box position="relative" zIndex={1}>
				<Title disableBack>Bfree</Title>
				<Box display="flex" justifyContent="center" sx={{ py: { xs: 3, md: 4 } }}>
					<Image
						src="/logo.png"
						alt="Bfree"
						width={160}
						height={178}
						priority
						style={{ filter: 'drop-shadow(0 6px 16px rgba(0, 0, 0, 0.35))' }}
					/>
				</Box>

				<Grid container direction="row" alignItems="center" spacing={2}>
					<MenuCard title="Ride" href="/ride">
						Start riding.
					</MenuCard>
					<MenuCard title="Previous Rides" href="/history">
						Manage and export previous rides.
					</MenuCard>
					<MenuCard title="Progress" href="/progress">
						Training load, fitness score, and best efforts.
					</MenuCard>
					<MenuCard title="Heatmap" href="/heatmap">
						View a heatmap of all your rides with GPS data.
					</MenuCard>
					<MenuCard title="Setup" href="/setup">
						Configure parameters and connect to a trainer and sensors.
					</MenuCard>
				</Grid>
			</Box>

			<Box
				position="fixed"
				left={0}
				bottom={0}
				width="100%"
				zIndex={0}
				py={2}
				display="flex"
				justifyContent="center"
				alignItems="center"
				gap={1}
			>
				<Image src="/icon-192x192.png" alt="" width={20} height={20} />
				<b>Bfree</b>&nbsp;2026
			</Box>
		</Container>
	);
}
