// Where a visit came from, read from what a page view told (track TWS3, step TWS3S09;
// autobuild/SPEC.md Q45.306). Pure. `from` and `ref` were cut by the server as the visitor's consent
// allows (message.ts, `insertBeacon`), and a stranger wrote both: reading never throws.
import { createHash } from 'node:crypto';
import { type AdsPlatform, parseLanding } from '@erp/ads';
import type { Channel } from '@erp/site';
import { cutLanding } from '../visitor.ts';

export type Utm = Partial<Record<'source' | 'medium' | 'campaign' | 'term' | 'content', string>>;

export interface VisitSource {
  /** The campaign values, each at most 200 characters. */
  utm: Utm;
  platform: AdsPlatform | null;
  channel: Channel;
  /** The path the visitor arrived at, without a query. */
  path: string | null;
  /** The host the visitor came from. */
  host: string | null;
  /** The same for the same click ids, and for the same campaign values; '' for none. */
  click: string;
  campaign: string;
}

/** Where a path is read from: `parseLanding` reads whole addresses only. */
const ORIGIN = 'https://site.invalid';
/** The longest campaign value a visit keeps, in characters. */
const UTM_MAX = 200;

/**
 * Hosts whose visitors come from a search; `.*` is the ending of a country. In front may stand
 * `www.`, `m.` or a country; other names of the same companies (`mail.google.com`) are links.
 */
const SEARCH: readonly string[] = [
  'baidu.com',
  'bing.com',
  'duckduckgo.com',
  'ecosia.org',
  'google.*',
  'html.duckduckgo.com',
  'kagi.com',
  'lite.duckduckgo.com',
  'mojeek.com',
  'perplexity.ai',
  'qwant.com',
  'search.brave.com',
  'search.yahoo.com',
  'search.seznam.cz',
  'startpage.com',
  'swisscows.com',
  'ya.ru',
  'yandex.*',
];
const ANY_COUNTRY = /\.(?:com|[a-z]{2}|(?:com|co)\.[a-z]{2})$/;

function isSearch(host: string): boolean {
  // As it is too: the `ya` of `ya.ru` is a name and no country.
  return [host, host.replace(/^(?:www|m|[a-z]{2})\./, '')].some(
    (name) => SEARCH.includes(name) || SEARCH.includes(name.replace(ANY_COUNTRY, '.*')),
  );
}

/** A short mark that tells two values apart and cannot be read back. */
const markOf = (values: object): string =>
  Object.keys(values).length === 0
    ? ''
    : createHash('sha256')
        .update(JSON.stringify(Object.entries(values).sort(([a], [b]) => (a < b ? -1 : 1))))
        .digest('hex')
        .slice(0, 12);

/** The source in the two parts of a page view: path and query of the page, and the referring host. */
export function sourceOf(from: string | null, ref: string | null): VisitSource {
  // Put together as text: as a relative address `//name/…` would be another host.
  const address = from === null ? ORIGIN : `${ORIGIN}${from.startsWith('/') ? '' : '/'}${from}`;
  const { clickIds, utm: read, platform } = parseLanding(address);
  const utm: Utm = {};
  for (const [name, value] of Object.entries(read) as [keyof Utm, string][]) {
    utm[name] = [...value].slice(0, UTM_MAX).join('');
  }
  const click = markOf(clickIds);
  const campaign = markOf(utm);
  let channel: Channel = 'direct';
  if (platform !== null) channel = 'ads';
  else if (campaign !== '') channel = 'campaign';
  else if (ref !== null) channel = isSearch(ref) ? 'search' : 'link';
  const path = from === null ? null : (cutLanding(address)?.split('?')[0] ?? null);
  return { utm, platform, channel, path, host: ref, click, campaign };
}
