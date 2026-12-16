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
		// Route planning runs locally in the browser on OpenStreetMap road data
		// from OpenMapTiles-schema vector tiles (zoom 14), cached in IndexedDB.
		// TileJSON URL or a {z}/{x}/{y} tile URL template. Defaults to
		// OpenFreeMap; point it to a self-hosted copy to drop that dependency.
		NEXT_PUBLIC_ROUTING_TILES_URL:
			process.env.NEXT_PUBLIC_ROUTING_TILES_URL || 'https://tiles.openfreemap.org/planet',
		// Terrain heights for hill-aware routing: Terrarium-encoded elevation
		// tiles ({z}/{x}/{y} PNG URL template). Defaults to the AWS Open Data
		// copy; point it to a self-hosted copy to drop that dependency.
		NEXT_PUBLIC_ELEVATION_TILES_URL:
			process.env.NEXT_PUBLIC_ELEVATION_TILES_URL ||
			'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
		// Search for places and addresses: the search endpoint of a Nominatim
		// server. What users search for is sent there. Defaults to
		// OpenStreetMap's, which also serves the background map.
		NEXT_PUBLIC_GEOCODER_URL: process.env.NEXT_PUBLIC_GEOCODER_URL || 'https://nominatim.openstreetmap.org/search',
		// Optional: use an Overpass API server for road data instead of vector
		// tiles (full OSM tags, but needs a server that accepts the traffic).
		NEXT_PUBLIC_OVERPASS_URL: process.env.NEXT_PUBLIC_OVERPASS_URL || '',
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
