// SPDX-FileCopyrightText: Olli Vanhoja <olli.vanhoja@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Terrain elevation for the router, from Terrarium-encoded elevation tiles:
 * 256×256 PNGs where each pixel's height is `R * 256 + G + B / 256 - 32768`
 * metres.  They are static files, so they can be self-hosted like the road
 * tiles; the default is the public AWS Open Data copy.
 *
 * Zoom 12 is ~30 m per pixel at mid latitudes, about the resolution of the
 * SRTM data behind most of the world's tiles.
 */

import { cacheGet, cachePut, forEachLimited } from './tile_cache';

export const DEFAULT_DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const DEM_ZOOM = 12;
const SIZE = 256;
const MAX_PARALLEL = 4;

/** Heights in metres, row-major, or null when the tile couldn't be loaded. */
type Grid = Float32Array | null;

export class ElevationTiles {
	private grids = new Map<string, Grid>();
	/** Downloads in flight, so concurrent callers share them. */
	private loading = new Map<string, Promise<void>>();

	constructor(private url: string) {}

	/**
	 * Load the tiles covering a box, if not loaded yet.  Never throws: tiles
	 * that fail to load just have no elevation.
	 */
	async ensure(s: number, w: number, n: number, e: number): Promise<void> {
		const [x0, y0] = tileXY(n, w);
		const [x1, y1] = tileXY(s, e);
		const keys: string[] = [];
		for (let x = Math.floor(x0); x <= Math.floor(x1); x++) {
			for (let y = Math.floor(y0); y <= Math.floor(y1); y++) keys.push(`${DEM_ZOOM}/${x}/${y}`);
		}
		await this.load(keys);
	}

	/** Load the tiles under a set of points (not their whole bounding box). */
	async ensurePoints(points: readonly { lat: number; lon: number }[]): Promise<void> {
		const keys = new Set<string>();
		for (const { lat, lon } of points) {
			const [fx, fy] = tileXY(lat, lon);
			keys.add(`${DEM_ZOOM}/${Math.floor(fx)}/${Math.floor(fy)}`);
		}
		await this.load([...keys]);
	}

	private async load(wanted: string[]): Promise<void> {
		const keys: string[] = [];
		const waits: Promise<void>[] = [];
		for (const key of wanted) {
			const inFlight = this.loading.get(key);
			if (inFlight) waits.push(inFlight);
			else if (!this.grids.has(key)) keys.push(key);
		}
		const mine = new Map<string, () => void>();
		for (const key of keys) {
			this.loading.set(key, new Promise((resolve) => mine.set(key, resolve)));
		}
		await forEachLimited(keys, MAX_PARALLEL, async (key) => {
			this.grids.set(key, await this.loadTile(key).catch(() => null));
			this.loading.delete(key);
			mine.get(key)?.();
		});
		await Promise.all(waits);
	}

	/** Height at a point in metres (bilinear), or NaN if its tile isn't loaded. */
	at(lat: number, lon: number): number {
		const [fx, fy] = tileXY(lat, lon);
		const tx = Math.floor(fx);
		const ty = Math.floor(fy);
		const grid = this.grids.get(`${DEM_ZOOM}/${tx}/${ty}`);
		if (!grid) return Number.NaN;
		// Pixel centres are at +0.5; clamp at the tile border.
		const px = Math.min(SIZE - 1, Math.max(0, (fx - tx) * SIZE - 0.5));
		const py = Math.min(SIZE - 1, Math.max(0, (fy - ty) * SIZE - 0.5));
		const x0 = Math.floor(px);
		const y0 = Math.floor(py);
		const x1 = Math.min(SIZE - 1, x0 + 1);
		const y1 = Math.min(SIZE - 1, y0 + 1);
		const ax = px - x0;
		const ay = py - y0;
		const top = grid[y0 * SIZE + x0] * (1 - ax) + grid[y0 * SIZE + x1] * ax;
		const bottom = grid[y1 * SIZE + x0] * (1 - ax) + grid[y1 * SIZE + x1] * ax;
		return top * (1 - ay) + bottom * ay;
	}

	private async loadTile(key: string): Promise<Grid> {
		const cacheKey = `dem:${this.url}:${key}`;
		let png = await cacheGet<ArrayBuffer>(cacheKey);
		if (!png) {
			const [z, x, y] = key.split('/');
			const res = await fetch(this.url.replace('{z}', z).replace('{x}', x).replace('{y}', y));
			// Outside the data's coverage: treat as unknown, and don't retry.
			if (res.status === 404) return null;
			if (!res.ok) throw new Error(`Elevation tile ${key}: HTTP ${res.status}`);
			png = await res.arrayBuffer();
			await cachePut(cacheKey, png);
		}
		const { width, height, channels, pixels } = await decodePng(new Uint8Array(png));
		if (width !== SIZE || height !== SIZE) return null;
		const raw = new Float32Array(SIZE * SIZE);
		for (let i = 0; i < raw.length; i++) {
			const p = i * channels;
			raw[i] = pixels[p] * 256 + pixels[p + 1] + pixels[p + 2] / 256 - 32768;
		}
		return blur3x3(raw);
	}
}

/**
 * 3×3 box blur, clamped at the tile border.  The data is noisy at the pixel
 * level (buildings and trees show up in it), which on short road segments
 * reads as many small climbs; averaging over ~90 m keeps real slopes and
 * removes most of that.
 */
function blur3x3(src: Float32Array): Float32Array {
	const out = new Float32Array(src.length);
	for (let y = 0; y < SIZE; y++) {
		for (let x = 0; x < SIZE; x++) {
			let sum = 0;
			let n = 0;
			for (let dy = -1; dy <= 1; dy++) {
				const yy = y + dy;
				if (yy < 0 || yy >= SIZE) continue;
				for (let dx = -1; dx <= 1; dx++) {
					const xx = x + dx;
					if (xx < 0 || xx >= SIZE) continue;
					sum += src[yy * SIZE + xx];
					n++;
				}
			}
			out[y * SIZE + x] = sum / n;
		}
	}
	return out;
}

/** Fractional web-mercator tile coordinates at DEM_ZOOM. */
function tileXY(lat: number, lon: number): [number, number] {
	const n = 2 ** DEM_ZOOM;
	const r = (lat * Math.PI) / 180;
	return [((lon + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n];
}

/**
 * Minimal PNG decoder for 8-bit, non-interlaced RGB or RGBA images, which is
 * what elevation tiles are.  Decoding the bytes ourselves, instead of drawing
 * to a canvas, avoids colour management and the canvas noise some browsers
 * add against fingerprinting, either of which would corrupt the heights.
 */
export async function decodePng(
	data: Uint8Array
): Promise<{ width: number; height: number; channels: number; pixels: Uint8Array }> {
	const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
	if (view.getUint32(0) !== 0x89504e47) throw new Error('Not a PNG');
	let width = 0;
	let height = 0;
	let channels = 0;
	const idat: Uint8Array[] = [];
	for (let pos = 8; pos + 8 <= data.length; ) {
		const len = view.getUint32(pos);
		const type = String.fromCharCode(...data.subarray(pos + 4, pos + 8));
		const body = data.subarray(pos + 8, pos + 8 + len);
		if (type === 'IHDR') {
			width = view.getUint32(pos + 8);
			height = view.getUint32(pos + 12);
			const depth = body[8];
			const colorType = body[9];
			if (depth !== 8 || body[12] !== 0 || (colorType !== 2 && colorType !== 6)) {
				throw new Error('Unsupported PNG format');
			}
			channels = colorType === 2 ? 3 : 4;
		} else if (type === 'IDAT') {
			idat.push(body);
		} else if (type === 'IEND') {
			break;
		}
		pos += 12 + len;
	}

	// PNG image data is a zlib stream, which DecompressionStream calls 'deflate'.
	const stream = new Blob(idat as BlobPart[]).stream().pipeThrough(new DecompressionStream('deflate'));
	const raw = new Uint8Array(await new Response(stream).arrayBuffer());

	const stride = width * channels;
	const pixels = new Uint8Array(stride * height);
	for (let y = 0; y < height; y++) {
		const filter = raw[y * (stride + 1)];
		const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
		const out = y * stride;
		for (let i = 0; i < stride; i++) {
			const a = i >= channels ? pixels[out + i - channels] : 0;
			const b = y > 0 ? pixels[out - stride + i] : 0;
			const c = y > 0 && i >= channels ? pixels[out - stride + i - channels] : 0;
			let v = src[i];
			switch (filter) {
				case 1:
					v += a;
					break;
				case 2:
					v += b;
					break;
				case 3:
					v += (a + b) >> 1;
					break;
				case 4: {
					const p = a + b - c;
					const pa = Math.abs(p - a);
					const pb = Math.abs(p - b);
					const pc = Math.abs(p - c);
					v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
					break;
				}
			}
			pixels[out + i] = v & 0xff;
		}
	}
	return { width, height, channels, pixels };
}
