// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

import Head from 'next/head';

export default function MyHead({ title }: { title: string }) {
	return (
		<Head>
			<title>{`Bfree ${title}`}</title>
			<link rel="icon" href="/favicon.ico" sizes="48x48" />
			<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
		</Head>
	);
}
