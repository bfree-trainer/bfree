module.exports = {
	allowedDevOrigins: ['127.0.0.1', 'localhost'],
	images: {
		localPatterns: [
			// Statically imported images; in dev Turbopack appends a `?ts=`
			// cache-busting query, which Next 16 rejects by default.
			{ pathname: '/_next/static/media/**' },
			// Everything else: no query strings (Next's default).
			{ pathname: '/**', search: '' },
		],
	},
	env: {
		// URL of a JSON file listing available virtual ride video clips.
		// Each entry should conform to the VideoClip type in lib/virtual_video.ts.
		NEXT_PUBLIC_VIRTUAL_VIDEOS_URL: process.env.NEXT_PUBLIC_VIRTUAL_VIDEOS_URL || '',
		// Route planning runs locally in the browser on OpenStreetMap data
		// fetched from this Overpass API endpoint (and cached in IndexedDB).
		// Point it to your own Overpass instance for heavy use.
		NEXT_PUBLIC_OVERPASS_URL: process.env.NEXT_PUBLIC_OVERPASS_URL || 'https://overpass-api.de/api/interpreter',
		// Optional: base URL of a self-hosted OSRM route service with the
		// bicycle profile (e.g. https://osrm.example.org/route/v1). When set,
		// it is used instead of the local router.
		NEXT_PUBLIC_OSRM_BASE_URL: process.env.NEXT_PUBLIC_OSRM_BASE_URL || '',
		// Set to '1' to enable the trainer emulator (opt-in, build-time flag).
		NEXT_PUBLIC_TRAINER_EMULATOR: process.env.NEXT_PUBLIC_TRAINER_EMULATOR || '',
	},
	async headers() {
		return [
			{
				// The service worker script must never be served from a cache so
				// browsers always pick up the latest version on each page load.
				source: '/sw.js',
				headers: [
					{
						key: 'Cache-Control',
						value: 'no-cache, no-store, must-revalidate',
					},
					{ key: 'Pragma', value: 'no-cache' },
				],
			},
		];
	},
};
