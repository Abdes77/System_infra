// The profiles of the business on social networks: from the page's links and the `sameAs` of its
// JSON-LD. Only an address of a profile page is one: no share button, single post, start page or
// log-in, and no profile of a person where the network keeps them apart (LinkedIn `/in/`).
// Bounds: `links` is read to 400, JSON-LD to the limits of details-jsonld.ts; an address longer
// than 300 characters is dropped; at most 20 are given.
import { businessesIn } from './details-jsonld.ts';
import type { Found, ProfilePage, Sure } from './found.ts';

const MAX_LINKS_READ = 400;
const MAX_LENGTH = 300;
const MAX_FOUND = 20;

/** Profiles of site builders, which stand in their templates until the owner puts in his own. */
const TEMPLATE = new Set(
  'wix wixcom shopify squarespace wordpress wordpressdotcom webflow elementor weebly godaddy yourpage yourprofile yourusername username'.split(
    ' ',
  ),
);

const SEGMENT = /^[\p{L}\p{N}._%-]{1,120}$/u;

/** A path of one part that is a name and none of the network's own pages. */
const handle = (reserved: string) => {
  const no = new Set(reserved.split(' '));
  return (parts: readonly string[]): boolean => {
    const [first = ''] = parts;
    return parts.length === 1 && !no.has(first.toLowerCase()) && !first.endsWith('.php');
  };
};

const facebook = handle(
  'share sharer dialog plugins tr watch groups events pages help policies privacy business marketplace gaming public hashtag people reg recover legal ads login home me photo photos story stories messages settings friends',
);
const instagram = handle(
  'p reel reels tv stories explore accounts about developer legal direct share',
);
const x = handle(
  'intent share home search login signup i hashtag explore settings privacy tos about compose messages notifications',
);
const vimeo = handle(
  'login log_in join watch upload channels about help features pricing blog share ondemand categories stock create solutions enterprise upgrade settings',
);
const pinterest = handle('pin search login ideas about today discover share');
const at = (parts: readonly string[]) => parts.length === 1 && /^@.{2,}/.test(parts[0] ?? '');

const NETWORKS: readonly (readonly [string, RegExp, (parts: readonly string[]) => boolean])[] = [
  [
    'facebook',
    /^(?:(?:www|m|web|[a-z]{2}-[a-z]{2})\.)?(?:facebook|fb)\.com$/,
    (parts) => facebook(parts) || (parts.length === 3 && parts[0] === 'pages'),
  ],
  ['instagram', /^(?:www\.)?instagram\.com$/, instagram],
  [
    'linkedin',
    /^(?:(?:www|[a-z]{2})\.)?linkedin\.com$/,
    (parts) => parts.length === 2 && /^(?:compan[y]|school|showcase)$/.test(parts[0] ?? ''),
  ],
  ['x', /^(?:www\.)?(?:x|twitter)\.com$/, x],
  [
    'youtube',
    /^(?:(?:www|m)\.)?youtube\.com$/,
    (parts) => at(parts) || (parts.length === 2 && /^(?:channel|c|user)$/.test(parts[0] ?? '')),
  ],
  ['tiktok', /^(?:www\.)?tiktok\.com$/, at],
  ['pinterest', /^(?:(?:www|[a-z]{2})\.)?pinterest\.(?:com|se|dk|de|fr|co\.uk|ca)$/, pinterest],
  ['threads', /^(?:www\.)?threads\.(?:net|com)$/, at],
  ['vimeo', /^(?:www\.)?vimeo\.com$/, (parts) => vimeo(parts) && !/^\d+$/.test(parts[0] ?? '')],
  ['google', /^g\.page$/, (parts) => parts.length === 1 && parts[0] !== 'r'],
];

function profileOf(raw: unknown): { value: string; network: string; key: string } | null {
  if (typeof raw !== 'string' || raw.length > 2_000) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username !== '' || url.password !== '' || url.port !== '') return null;
  const host = url.hostname.toLowerCase();
  const network = NETWORKS.find(([, pattern]) => pattern.test(host));
  if (network === undefined) return null;
  const parts = url.pathname.split('/').filter((part) => part !== '');
  const fits = parts.every((part, i) => SEGMENT.test(i === 0 ? part.replace(/^@/, '') : part));
  if (parts.length === 0 || !fits || !network[2](parts)) return null;
  if (TEMPLATE.has((parts.at(-1) ?? '').toLowerCase().replace(/^@/, ''))) return null;
  const value = `https://${host}/${parts.join('/')}`;
  if (value.length > MAX_LENGTH) return null;
  return { value, network: network[0], key: `${network[0]}/${parts.join('/').toLowerCase()}` };
}

/** What makes two addresses one profile, whatever host and case they are written in; else null. */
export const profileKey = (address: string): string | null => profileOf(address)?.key ?? null;

export function socialFrom(page: ProfilePage): readonly Found<string>[] {
  const found = new Map<string, { value: string; network: string; sure: Sure }>();
  for (const business of businessesIn(page.structured, page.url).list) {
    for (const address of business.values.get('sameAs') ?? []) {
      const profile = profileOf(address);
      if (profile === null) continue;
      const known = found.get(profile.key);
      if (known === undefined || business.sure > known.sure) {
        found.set(profile.key, { ...profile, sure: business.sure });
      }
    }
  }
  const linked: { key: string; value: string; network: string }[] = [];
  for (const link of page.links.slice(0, MAX_LINKS_READ)) {
    const profile = profileOf(link);
    if (profile !== null && !found.has(profile.key)) linked.push(profile);
  }
  // Two profiles of one network and nothing to tell them apart (the maker of the site, a partner).
  const count = new Map<string, Set<string>>();
  const named = [...found].map(([key, profile]) => ({ key, network: profile.network }));
  for (const { network, key } of [...named, ...linked]) {
    count.set(network, (count.get(network) ?? new Set()).add(key));
  }
  for (const profile of linked) {
    const sure = count.get(profile.network)?.size === 1 ? 2 : 1;
    if (!found.has(profile.key)) found.set(profile.key, { ...profile, sure });
  }
  return [...found.values()]
    .sort((a, b) => b.sure - a.sure)
    .slice(0, MAX_FOUND)
    .map(({ value, sure }) => ({ value, url: page.url, sure }));
}
