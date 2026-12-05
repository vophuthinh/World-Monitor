import { crc32, deflateSync, inflateSync } from 'node:zlib';
import type { WeatherRadarFrame, WeatherRadarSnapshot } from '@shared/types';
import { setBounded } from '../lib/bounded-map';
import { DEFAULT_BROWSER_UA, fetchJsonWithTimeout } from '../lib/http';

const RAINVIEWER_MAPS_URL = 'https://api.rainviewer.com/public/weather-maps.json';

export interface RainViewerPayload {
  host?: string;
  generated?: number;
  radar?: {
    past?: Array<{ time?: number; path?: string }>;
    nowcast?: Array<{ time?: number; path?: string }>;
  };
}

export function normalizeRainViewerRadar(
  payload: RainViewerPayload,
  now = Date.now(),
): WeatherRadarSnapshot {
  const host = (payload?.host || 'https://tilecache.rainviewer.com').replace(/\/+$/, '');
  const pastRaw = payload?.radar?.past;
  if (!Array.isArray(pastRaw) || pastRaw.length === 0) {
    throw new Error('RainViewer payload missing radar.past frames');
  }

  const pastFrames: WeatherRadarFrame[] = pastRaw
    .filter((f): f is { time: number; path: string } => typeof f?.time === 'number' && typeof f?.path === 'string' && f.path.length > 0)
    .map((f) => ({
      time: f.time,
      path: f.path,
      tileUrlTemplate: `${host}${f.path}/256/{z}/{x}/{y}/6/1_1.png`,
      isForecast: false,
    }));

  if (pastFrames.length === 0) {
    throw new Error('RainViewer radar.past contained no valid frames');
  }

  const nowcastFrames: WeatherRadarFrame[] = (payload?.radar?.nowcast ?? [])
    .filter((f): f is { time: number; path: string } => typeof f?.time === 'number' && typeof f?.path === 'string' && f.path.length > 0)
    .slice(0, 3)
    .map((f) => ({
      time: f.time,
      path: f.path,
      tileUrlTemplate: `${host}${f.path}/256/{z}/{x}/{y}/6/1_1.png`,
      isForecast: true,
    }));

  const latest = pastFrames[pastFrames.length - 1];
  const timelineFrames = [...pastFrames.slice(-8), ...nowcastFrames];

  return {
    host,
    path: latest.path,
    tileUrlTemplate: latest.tileUrlTemplate,
    frameTime: latest.time,
    generatedAt: payload.generated ? payload.generated * 1000 : now,
    pastFrames: timelineFrames,
  };
}

// ---------------------------------------------------------------------------------------------
// Glitch guard. RainViewer composites occasionally contain a frame where one radar's processing
// error paints a solid, straight-edged block of the top-of-scale colour (a ~500 km dark-red slab
// over Thailand/Cambodia on 2026-11-23 13:00 UTC, gone in the next frame). Real echoes of that
// intensity are small, ragged cores, never wide solid blocks, so such frames are dropped.
// ---------------------------------------------------------------------------------------------

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

/** Decode an 8-bit RGBA, non-interlaced PNG (what RainViewer serves). Returns null for anything else. */
export function decodePngRgba(png: Uint8Array): RgbaImage | null {
  const buf = Buffer.from(png);
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  let width = 0;
  let height = 0;
  let supported = false;
  const idat: Buffer[] = [];
  for (let i = 8; i + 8 <= buf.length; ) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString('latin1', i + 4, i + 8);
    const body = buf.subarray(i + 8, i + 8 + len);
    if (type === 'IHDR' && body.length >= 13) {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      supported = body[8] === 8 && body[9] === 6 && body[12] === 0; // 8-bit, RGBA, no interlace
    } else if (type === 'IDAT') {
      idat.push(body);
    } else if (type === 'IEND') {
      break;
    }
    i += 12 + len;
  }
  if (!supported || idat.length === 0 || width <= 0 || height <= 0 || width * height > 4_000_000) return null;
  const stride = width * 4;
  const expectedRawBytes = (stride + 1) * height;
  let raw: Buffer;
  try {
    // Cap the output at the declared geometry so a tiny IDAT cannot inflate into hundreds of MB.
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expectedRawBytes });
  } catch {
    return null;
  }
  if (raw.length < expectedRawBytes) return null;
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const a = x >= 4 ? out[dst + x - 4] : 0;
      const b = y > 0 ? out[dst - stride + x] : 0;
      const c = x >= 4 && y > 0 ? out[dst - stride + x - 4] : 0;
      let predictor: number;
      switch (filter) {
        case 0:
          predictor = 0;
          break;
        case 1:
          predictor = a;
          break;
        case 2:
          predictor = b;
          break;
        case 3:
          predictor = (a + b) >> 1;
          break;
        case 4: {
          const pa = Math.abs(b - c);
          const pb = Math.abs(a - c);
          const pc = Math.abs(a + b - 2 * c);
          predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          break;
        }
        default:
          return null;
      }
      out[dst + x] = (raw[src + x] + predictor) & 255;
    }
  }
  return { width, height, data: out };
}

/** RainViewer colour scheme 6 (NEXRAD): the top-of-scale dark red, RGB (93, 0, 0). */
function isTopOfScale(r: number, g: number, b: number, a: number): boolean {
  return a > 200 && r >= 85 && r <= 101 && g <= 8 && b <= 8;
}

/**
 * True when the image has a solid block of the top-of-scale colour: at least `minRows` consecutive
 * rows that each contain a horizontal run of `minRun` such pixels. Calibrated on zoom-4 tiles:
 * over 156 clean tiles the longest natural run was 5 px, the glitch had 58 px over 4 rows.
 */
export function hasSolidExtremeBlock(img: RgbaImage, minRun = 20, minRows = 3): boolean {
  let streak = 0;
  for (let y = 0; y < img.height; y += 1) {
    let run = 0;
    let best = 0;
    for (let x = 0; x < img.width; x += 1) {
      const i = (y * img.width + x) * 4;
      if (isTopOfScale(img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3])) {
        run += 1;
        if (run > best) best = run;
      } else {
        run = 0;
      }
    }
    streak = best >= minRun ? streak + 1 : 0;
    if (streak >= minRows) return true;
  }
  return false;
}

export type Rect = readonly [x0: number, y0: number, x1: number, y1: number];

/**
 * A radar's map graticule can leak into the composite as echoes (2026-12-05, over southern Vietnam,
 * for hours): several thin straight lines in BOTH directions, plus range rings inside them. A line
 * pixel is opaque with transparent pixels 3 px to each side. Calibrated on 512 px zoom-4 tiles: the
 * glitch had 11 columns and 11 rows with 45+ line pixels, clean tiles at most 1 and 0.
 * Once confirmed, weaker lines (25+ pixels, broken up by rain or fading with the radar) widen the
 * box. Returns the pixel box spanned by the graticule, or null.
 */
export function findGridBox(img: RgbaImage, minPixels = 45, minLines = 4, extentPixels = 25): Rect | null {
  const { width, height, data } = img;
  const opaque = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3] > 0;
  const gridLines = (vertical: boolean): number[] | null => {
    const lines: number[] = [];
    let strong = 0;
    for (let a = 0; a < (vertical ? width : height); a += 1) {
      let count = 0;
      for (let b = 0; b < (vertical ? height : width); b += 1) {
        const at = (o: number) => (vertical ? opaque(a + o, b) : opaque(b, a + o));
        if (at(0) && !at(-3) && !at(3)) count += 1;
      }
      if (count >= extentPixels) lines.push(a);
      if (count >= minPixels) strong += 1;
    }
    return strong >= minLines ? lines : null;
  };
  const cols = gridLines(true);
  const rows = gridLines(false);
  if (!cols || !rows) return null;
  return [cols[0], rows[0], cols[cols.length - 1] + 1, rows[rows.length - 1] + 1];
}

export function hasGridLines(img: RgbaImage): boolean {
  return findGridBox(img) !== null;
}

export function encodePngRgba({ width, height, data }: RgbaImage): Uint8Array<ArrayBuffer> {
  const chunk = (type: string, body: Buffer) => {
    const out = Buffer.alloc(body.length + 12);
    out.writeUInt32BE(body.length, 0);
    out.write(type, 4, 'latin1');
    body.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height); // filter byte 0 on every row
  for (let y = 0; y < height; y += 1) raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

const RADAR_TILE_HOST = /^([a-z0-9-]+\.)*rainviewer\.com$/i;
/** A real radar tile is ~1-20 KB; anything near this is not one. */
const MAX_RADAR_TILE_BYTES = 1_000_000;

/**
 * The tile host comes from RainViewer's JSON, so it is untrusted input for a server-side request:
 * only https on *.rainviewer.com (default port, no credentials) may be probed.
 */
export function isAllowedRadarTileUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.username && !u.password && u.port === '' && RADAR_TILE_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

/** Zoom-4 tiles covering the monitored theatre (lon 90-146E, lat -14..48N): x 12..14, y 5..8. */
const RADAR_SAMPLE_TILES: ReadonlyArray<readonly [number, number, number]> = [12, 13, 14].flatMap((x) =>
  [5, 6, 7, 8].map((y) => [4, x, y] as const),
);

async function fetchRadarTile(url: string): Promise<RgbaImage | null> {
  try {
    if (!isAllowedRadarTileUrl(url)) return null;
    const resp = await fetch(url, {
      headers: { 'User-Agent': DEFAULT_BROWSER_UA },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) return null;
    const declared = Number(resp.headers.get('content-length') ?? 0);
    if (declared > MAX_RADAR_TILE_BYTES) return null;
    const body = new Uint8Array(await resp.arrayBuffer());
    if (body.length > MAX_RADAR_TILE_BYTES) return null;
    return decodePngRgba(body);
  } catch {
    return null;
  }
}

/**
 * true = glitch found, false = every sample tile checked and clean,
 * null = some tile could not be checked and none showed a glitch (inconclusive).
 */
async function radarFrameHasGlitch(frame: WeatherRadarFrame): Promise<boolean | null> {
  const results = await Promise.all(
    RADAR_SAMPLE_TILES.map(async ([z, x, y]): Promise<boolean | null> => {
      // 512 px: the glitch thresholds are checked against this rendering.
      const url = frame.tileUrlTemplate.replace('/256/', '/512/').replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
      const img = await fetchRadarTile(url);
      if (!img) return null;
      if (findGridBox(img)) setBounded(gridFramePaths, frame.path, true, 128);
      return hasSolidExtremeBlock(img);
    }),
  );
  if (results.some((r) => r === true)) return true;
  return results.every((r) => r === false) ? false : null;
}

const glitchVerdictByPath = new Map<string, boolean>();
/** Frames whose sample tiles carry a graticule, so the legend can say an area is erased. */
const gridFramePaths = new Map<string, boolean>();

async function cachedRadarGlitchVerdict(frame: WeatherRadarFrame): Promise<boolean | null> {
  const known = glitchVerdictByPath.get(frame.path);
  if (known !== undefined) return known;
  const verdict = await radarFrameHasGlitch(frame);
  if (verdict !== null) setBounded(glitchVerdictByPath, frame.path, verdict, 128); // inconclusive is retried next run
  return verdict;
}

/** Remove frames that fail the glitch check; the newest clean past frame becomes the "latest". */
export async function dropGlitchedRadarFrames(
  snapshot: WeatherRadarSnapshot,
  isGlitched: (frame: WeatherRadarFrame) => Promise<boolean | null>,
): Promise<WeatherRadarSnapshot> {
  // One frame at a time (its 12 tiles still load in parallel): firing every tile of every frame at
  // once starves slow links, tiles time out, and the check becomes inconclusive.
  const verdicts: Array<boolean | null> = [];
  for (const frame of snapshot.pastFrames) verdicts.push(await isGlitched(frame));
  const clean = snapshot.pastFrames.filter((_, i) => verdicts[i] !== true);
  const latest = clean.findLast((f) => !f.isForecast);
  if (!latest) {
    throw new Error('RainViewer radar: every recent frame failed the glitch check');
  }
  return {
    ...snapshot,
    path: latest.path,
    tileUrlTemplate: latest.tileUrlTemplate,
    frameTime: latest.time,
    pastFrames: clean,
  };
}

// ---------------------------------------------------------------------------------------------
// Tile proxy: a graticule glitch lasts for hours, so dropping frames would blank the radar
// everywhere. Instead only the gridded area is erased; untouched tiles redirect to RainViewer.
// ---------------------------------------------------------------------------------------------

const RADAR_ORIGIN = 'https://tilecache.rainviewer.com';
const radarTileUrl = (id: string, size: number, z: number, x: number, y: number) =>
  `${RADAR_ORIGIN}/v2/radar/${id}/${size}/${z}/${x}/${y}/6/1_1.png`;

const gridBoxByTile = new Map<string, Promise<Rect | null>>();

/** Gridded area of one zoom-4 tile, as world fractions (0..1). Throws when the tile cannot be read. */
function gridArea(id: string, x: number, y: number): Promise<Rect | null> {
  const key = `${id}/${x}/${y}`;
  let area = gridBoxByTile.get(key);
  if (!area) {
    area = fetchRadarTile(radarTileUrl(id, 512, 4, x, y)).then((img) => {
      if (!img) throw new Error('radar probe tile unavailable');
      // ponytail: a grid straddling two zoom-4 tiles is only erased where each side has 4+ lines.
      const box = findGridBox(img);
      if (!box) return null;
      const pad = 8; // faint outer lines fall below the line threshold
      const fx = (px: number) => (x + Math.min(img.width, Math.max(0, px)) / img.width) / 16;
      const fy = (py: number) => (y + Math.min(img.height, Math.max(0, py)) / img.height) / 16;
      return [fx(box[0] - pad), fy(box[1] - pad), fx(box[2] + pad), fy(box[3] + pad)] as const;
    });
    area.catch(() => gridBoxByTile.delete(key)); // retry next request
    setBounded(gridBoxByTile, key, area, 512);
  }
  return area;
}

/** Throws instead of serving an unchecked tile. */
export async function radarTile(
  id: string,
  size: 256 | 512,
  z: number,
  x: number,
  y: number,
): Promise<{ redirect?: string; png?: Uint8Array<ArrayBuffer> }> {
  const scale = 2 ** z;
  const [left, top, right, bottom] = [x / scale, y / scale, (x + 1) / scale, (y + 1) / scale];
  // Zoomed in: check the one zoom-4 parent. World view: only the monitored theatre.
  const parents: ReadonlyArray<readonly [number, number]> =
    z >= 4
      ? [[x >> (z - 4), y >> (z - 4)]]
      : RADAR_SAMPLE_TILES.map(([, px, py]) => [px, py] as const).filter(
          ([px, py]) => px >> (4 - z) === x && py >> (4 - z) === y,
        );
  // An unreadable probe fails the tile only inside the monitored theatre; elsewhere serve it as is.
  const probe = (px: number, py: number) =>
    gridArea(id, px, py).catch((error: unknown) => {
      if (RADAR_SAMPLE_TILES.some(([, sx, sy]) => sx === px && sy === py)) throw error;
      return null;
    });
  const areas = (await Promise.all(parents.map(([px, py]) => probe(px, py)))).filter(
    (a): a is Rect => a !== null && a[0] < right && a[2] > left && a[1] < bottom && a[3] > top,
  );
  const url = radarTileUrl(id, size, z, x, y);
  if (areas.length === 0) return { redirect: url };
  const img = await fetchRadarTile(url);
  if (!img) throw new Error('radar tile unavailable');
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
  for (const [x0, y0, x1, y1] of areas) {
    const from = clamp(Math.floor((x0 - left) * scale * img.width), img.width);
    const to = clamp(Math.ceil((x1 - left) * scale * img.width), img.width);
    const rowEnd = clamp(Math.ceil((y1 - top) * scale * img.height), img.height);
    for (let row = clamp(Math.floor((y0 - top) * scale * img.height), img.height); row < rowEnd; row += 1) {
      img.data.fill(0, (row * img.width + from) * 4, (row * img.width + to) * 4);
    }
  }
  return { png: encodePngRgba(img) };
}

export async function fetchWeatherRadar(): Promise<WeatherRadarSnapshot> {
  const payload = await fetchJsonWithTimeout<RainViewerPayload>(RAINVIEWER_MAPS_URL, {
    timeoutMs: 10_000,
    retries: 1,
    userAgent: DEFAULT_BROWSER_UA,
  });
  const snapshot = await dropGlitchedRadarFrames(normalizeRainViewerRadar(payload, Date.now()), cachedRadarGlitchVerdict);
  // Clients load tiles through /api/radar-tile (see radarTile).
  const proxied = (path: string) => `/api/radar-tile${path}/256/{z}/{x}/{y}.png`;
  return {
    ...snapshot,
    tileUrlTemplate: proxied(snapshot.path),
    pastFrames: snapshot.pastFrames.map((f) => ({ ...f, tileUrlTemplate: proxied(f.path), masked: gridFramePaths.has(f.path) })),
  };
}
