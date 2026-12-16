// SPDX-FileCopyrightText: 2026 Bfree contributors
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Notices when a new version of Bfree has been deployed while this page was
 * open.  Files the page hasn't loaded yet, such as a worker's, may then be
 * gone from the server, and only reloading the page helps.
 */

export class AppUpdatedError extends Error {
	constructor() {
		super('Bfree has been updated. Reload the page to continue.');
		this.name = 'AppUpdatedError';
	}
}

const listeners = new Set<() => void>();

/** Call `listener` when something fails because the app was updated.  Returns a function to stop. */
export function onAppUpdated(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/**
 * Check whether the server still has the files of the version this page is
 * running, and tell the listeners if not.  False when that can't be found
 * out, e.g. offline.
 */
export async function checkAppUpdated(): Promise<boolean> {
	const buildId = (window as { __NEXT_DATA__?: { buildId?: string } }).__NEXT_DATA__?.buildId;
	if (!buildId) return false;
	try {
		const res = await fetch(`/_next/static/${buildId}/_buildManifest.js`, { method: 'HEAD', cache: 'no-store' });
		if (res.status !== 404) return false;
	} catch {
		return false;
	}
	for (const listener of listeners) listener();
	return true;
}
