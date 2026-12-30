// The websites of KWS16 as folders of files: `site.json` (the host, and the size and colour of each
// picture), `expected.json`, `robots.txt`, perhaps `sitemap.xml.txt`, pages `<name>.html.txt` and
// sheets `<name>.css.txt`. `--` in the name of a page is a `/` of its address, `index` the start
// page, and an address may end in `.html`, `.htm` or `.php`. A sheet and only a sheet is found by
// the last part of its address. The pictures are made here.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TestReply } from '@erp/egress/testing';
import { BASELINE, jpegOf, pngOfRaster, type Raster, webpOf } from '../../images/files.ts';
import type { Expected } from './count.ts';

export const SITES_DIR = fileURLToPath(new URL('.', import.meta.url));
/** Made by a later step to see whether the readers were fitted to the measure; counted apart. */
const HOLDOUT = 'holdout-';

interface SiteFile {
  host: string;
  trade: string;
  /** The address of a picture: its width, height and main colour. */
  pictures: Record<string, [number, number, string]>;
}
export interface RecordedSite extends SiteFile {
  name: string;
  group: 'measure' | 'holdout';
  expected: Expected;
  /** Name to text, without the ending. */
  pages: Map<string, string>;
  sheets: Map<string, string>;
  robots: string;
  sitemap: string | null;
}

function siteOfFolder(name: string): RecordedSite {
  const dir = join(SITES_DIR, name);
  const files = readdirSync(dir).sort();
  const read = (file: string) => readFileSync(join(dir, file), 'utf8');
  const texts = (ending: string) =>
    new Map(
      files.filter((f) => f.endsWith(ending)).map((f) => [f.slice(0, -ending.length), read(f)]),
    );
  return {
    ...(JSON.parse(read('site.json')) as SiteFile),
    name,
    group: name.startsWith(HOLDOUT) ? 'holdout' : 'measure',
    expected: JSON.parse(read('expected.json')) as Expected,
    pages: texts('.html.txt'),
    sheets: texts('.css.txt'),
    robots: read('robots.txt'),
    sitemap: existsSync(join(dir, 'sitemap.xml.txt')) ? read('sitemap.xml.txt') : null,
  };
}

/** Every folder is a site. */
export const recordedSites = (): RecordedSite[] =>
  readdirSync(SITES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map(siteOfFolder);

// ---------- the pictures ----------

const mix = (a: number, b: number, part: number) => Math.round(a + (b - a) * part);

/** A picture that is neither plain nor noise: a soft fall of light with a band of `color`. */
function drawing(width: number, height: number, color: string): Raster {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16)) as [
    number,
    number,
    number,
  ];
  const data = new Uint8ClampedArray(width * height * 4);
  const pixels = new Uint32Array(data.buffer);
  for (let y = 0, i = 0; y < height; y += 1) {
    const light = (y / height) * 0.5;
    for (let x = 0; x < width; x += 1, i += 1) {
      const band = Math.abs(x / width - y / height) < 0.12 ? 0 : light + (x / width) * 0.3;
      pixels[i] =
        ((255 << 24) | (mix(b, 255, band) << 16) | (mix(g, 255, band) << 8) | mix(r, 255, band)) >>>
        0;
    }
  }
  return { data, width, height };
}

/** A GIF of two colours. Its codes stay nine bits wide because the table is cleared in time. */
function gifOf(width: number, height: number, color: string): Buffer {
  const rgb = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  const head = Buffer.alloc(13);
  head.write('GIF89a', 0, 'latin1');
  head.writeUInt16LE(width, 6);
  head.writeUInt16LE(height, 8);
  head[10] = 0xf7; // A table of 256 colours.
  const table = Buffer.alloc(768, 255);
  table.set(rgb, 0);
  const frame = Buffer.alloc(11);
  frame[0] = 0x2c;
  frame.writeUInt16LE(width, 5);
  frame.writeUInt16LE(height, 7);
  frame[10] = 8;
  const bits: number[] = [];
  let hold = 0;
  let held = 0;
  const put = (code: number) => {
    hold |= code << held;
    held += 9;
    while (held >= 8) {
      bits.push(hold & 255);
      hold >>= 8;
      held -= 8;
    }
  };
  for (let i = 0; i < width * height; i += 1) {
    if (i % 200 === 0) put(256);
    const [x, y] = [i % width, Math.floor(i / width)];
    put(Math.abs(x / width - y / height) < 0.2 ? 1 : 0);
  }
  put(257);
  if (held > 0) bits.push(hold & 255);
  const blocks: Buffer[] = [];
  for (let at = 0; at < bits.length; at += 255) {
    const part = bits.slice(at, at + 255);
    blocks.push(Buffer.from([part.length, ...part]));
  }
  return Buffer.concat([head, table, frame, ...blocks, Buffer.from([0, 0x3b])]);
}

async function pictureReply([width, height, color]: [number, number, string], ending: string) {
  const reply = (type: string, body: Uint8Array | string): TestReply => ({
    status: 200,
    headers: { 'content-type': type },
    body,
  });
  const soft = () => drawing(width, height, color);
  if (ending === 'png') return reply('image/png', pngOfRaster(soft()));
  if (ending === 'webp') return reply('image/webp', await webpOf(soft(), { method: 0 }));
  if (ending === 'gif') return reply('image/gif', gifOf(width, height, color));
  if (ending === 'svg') {
    const [w, h] = [width, height];
    return reply(
      'image/svg+xml',
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><path fill="${color}" d="M0 ${h}L${w / 4} 0L${w / 2} ${h}zM${w / 2} 0H${w}V${h / 3}H${w / 2}z"/></svg>`,
    );
  }
  return reply('image/jpeg', await jpegOf(soft(), { ...BASELINE, quality: 70 }));
}

// ---------- the answers ----------

const text = (type: string, body: string): TestReply => ({
  status: 200,
  headers: { 'content-type': `${type}; charset=utf-8` },
  body,
});
const NOT_FOUND: TestReply = { status: 404, headers: { 'content-type': 'text/html' }, body: '404' };

/** The page an address without its query names, or undefined. */
export function pageOfPath(site: RecordedSite, path: string): string | undefined {
  const name = path
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.(?:html?|php)$/, '')
    .replaceAll('/', '--');
  return site.pages.has(name || 'index') ? name || 'index' : undefined;
}

export async function answer(site: RecordedSite, path: string): Promise<TestReply> {
  if (path === '/robots.txt') return text('text/plain', site.robots);
  if (path === '/sitemap.xml') {
    return site.sitemap === null ? NOT_FOUND : text('application/xml', site.sitemap);
  }
  const picture = site.pictures[path];
  if (picture !== undefined) return pictureReply(picture, path.slice(path.lastIndexOf('.') + 1));
  if (path.endsWith('.css')) {
    const sheet = site.sheets.get(basename(path, '.css'));
    return sheet === undefined ? NOT_FOUND : text('text/css', sheet);
  }
  const page = pageOfPath(site, path);
  return page === undefined ? NOT_FOUND : text('text/html', site.pages.get(page) as string);
}
