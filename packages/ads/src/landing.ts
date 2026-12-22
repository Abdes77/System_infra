// The address an ad leads to (design 14.5; Q41.133): the marker goes out in it and is read back when a
// visitor arrives. What arrives was typed or changed by anybody, so reading never throws.
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { CAPABILITIES } from './capabilities.ts';
import type { AdsPlatform } from './model.ts';

export type ClickIdName =
  | 'gclid'
  | 'gbraid'
  | 'wbraid'
  | 'fbclid'
  | 'msclkid'
  | 'ttclid'
  | 'li_fat_id';

export interface Landing {
  clickIds: Partial<Record<ClickIdName, string>>;
  utm: Partial<Record<'source' | 'medium' | 'campaign' | 'term' | 'content', string>>;
  platform: AdsPlatform | null;
  /** From utm_content, when it has the shape of a marker. */
  marker: string | null;
}

const MAX_BYTES = 8192;
/** Counted in code points, as the limits of a plan are. */
const MAX_VALUE = 500;
const MARKER = /^[a-z2-7]{12}$/;

/** In the order they decide the platform; `fbclid` last, because Facebook adds it to unpaid links too. */
const CLICK_IDS: readonly (readonly [ClickIdName, AdsPlatform])[] = [
  ['gclid', 'google'],
  ['gbraid', 'google'],
  ['wbraid', 'google'],
  ['msclkid', 'microsoft'],
  ['ttclid', 'tiktok'],
  ['li_fat_id', 'linkedin'],
  ['fbclid', 'meta'],
];

const UTM = ['source', 'medium', 'campaign', 'term', 'content'] as const;

/** The names `landingUrl` writes, so removes first. */
const OURS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'];

const isPlatform = (value: string): value is AdsPlatform => Object.hasOwn(CAPABILITIES, value);

/** Per name in lower case its first value that is not empty, without control characters. */
function parameters(url: unknown): Map<string, string> {
  const found = new Map<string, string>();
  // A character is at least one byte: a text of any length is refused without being walked.
  if (typeof url !== 'string' || url.length > MAX_BYTES) return found;
  if (utf8ToBytes(url).length > MAX_BYTES) return found;
  let read: URL;
  try {
    read = new URL(url);
  } catch {
    return found;
  }
  for (const [name, raw] of read.searchParams) {
    const value = raw.replace(/\p{Cc}/gu, '');
    const key = name.toLowerCase();
    if (value !== '' && !found.has(key)) found.set(key, value);
  }
  return found;
}

/** Never throws; at most 8 KiB of address; each value at most 500 characters. */
export function parseLanding(url: string): Landing {
  const values = parameters(url);
  const landing: Landing = { clickIds: {}, utm: {}, platform: null, marker: null };
  for (const name of UTM) {
    const value = values.get(`utm_${name}`);
    if (value !== undefined) landing.utm[name] = [...value].slice(0, MAX_VALUE).join('');
  }
  for (const [name, platform] of CLICK_IDS) {
    const value = values.get(name);
    // A cut click id is useless, so one that is too long is no click id at all.
    if (value === undefined || [...value].length > MAX_VALUE) continue;
    landing.clickIds[name] = value;
    landing.platform ??= platform;
  }
  const { source, medium, content } = landing.utm;
  if (source !== undefined && medium === 'paid' && isPlatform(source)) landing.platform = source;
  if (content !== undefined && MARKER.test(content)) landing.marker = content;
  return landing;
}

/** The name of a `name=value` text as `parseLanding` will read it: `UTM%5Fsource` is `utm_source`. */
function parameterName(pair: string): string {
  // `URL` drops tabs and line ends anywhere; `URLSearchParams` drops one `?` at the start.
  const [first] = new URLSearchParams(`?${pair.replace(/[\t\n\r]/g, '')}`).keys();
  return (first ?? '').toLowerCase();
}

function isHttps(url: string): boolean {
  if (!/^https:\/\//i.test(url)) return false;
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
}

/** Adds utm_source=<platform>, utm_medium=paid, utm_campaign=<campaign marker>, utm_content=<ad marker>; keeps the rest. */
export function landingUrl(
  url: string,
  input: { platform: AdsPlatform; campaignMarker: string; adMarker: string },
): string {
  if (!isHttps(url)) throw new TypeError('landingUrl: the address is not a full https address.');
  // On the text, not through `URL`, which would write other parts of the address anew.
  const hash = url.indexOf('#');
  const fragment = hash < 0 ? '' : url.slice(hash);
  const address = hash < 0 ? url : url.slice(0, hash);
  const mark = address.indexOf('?');
  const base = mark < 0 ? address : address.slice(0, mark);
  const query = mark < 0 ? '' : address.slice(mark + 1);
  const kept =
    query === '' ? [] : query.split('&').filter((pair) => !OURS.includes(parameterName(pair)));
  const added = [
    `utm_source=${encodeURIComponent(input.platform)}`,
    'utm_medium=paid',
    `utm_campaign=${encodeURIComponent(input.campaignMarker)}`,
    `utm_content=${encodeURIComponent(input.adMarker)}`,
  ];
  return `${base}?${[...kept, ...added].join('&')}${fragment}`;
}
