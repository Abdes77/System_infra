// @vitest-environment node
// Q41.133: what an ad's address carries out, and what is read back from any address at all.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type AdsPlatform,
  type ClickIdName,
  type Landing,
  landingUrl,
  objectMarker,
  parseLanding,
} from '../src/index.ts';
import { expectEqual, expectSame } from './same.ts';

const NOTHING: Landing = { clickIds: {}, utm: {}, platform: null, marker: null };
const PLATFORMS: AdsPlatform[] = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'];
const page = (query: string) => `https://www.example.com/roofs?${query}`;
const read = (query: string) => parseLanding(page(query));

describe('parseLanding', () => {
  it('gives nothing for an address it cannot read', () => {
    for (const url of ['', ' ', 'http://[', '/roofs?gclid=G', '?gclid=G', 'https://?gclid=G']) {
      expect(parseLanding(url), url).toEqual(NOTHING);
    }
    for (const value of [undefined, null, 7, {}, [], Symbol('x')]) {
      expect(parseLanding(value as unknown as string)).toEqual(NOTHING);
    }
  });

  it('takes 8,192 bytes and not one more, counted as UTF-8', () => {
    const start = page('gclid=G&x=');
    const full = start + 'a'.repeat(8192 - start.length);
    expect(parseLanding(full).clickIds).toEqual({ gclid: 'G' });
    expect(parseLanding(`${full}a`)).toEqual(NOTHING);
    const wide = start + 'é'.repeat((8192 - start.length) / 2);
    expect(parseLanding(wide).clickIds).toEqual({ gclid: 'G' });
    expect(parseLanding(`${wide}é`)).toEqual(NOTHING);
  });

  it('compares names without case and takes the first value that is not empty', () => {
    expect(read('GcLiD=one&gclid=two').clickIds).toEqual({ gclid: 'one' });
    expect(read('UTM_Source=one&utm_source=two').utm).toEqual({ source: 'one' });
    expect(read('gclid=&utm_term=&utm_source')).toEqual(NOTHING);
    expect(read('gclid=&gclid=two').clickIds).toEqual({ gclid: 'two' });
  });

  it('drops a click id over 500 characters and cuts a UTM value to 500', () => {
    expect(read(`gclid=${'x'.repeat(500)}`).clickIds.gclid).toHaveLength(500);
    expect(read(`gclid=${'x'.repeat(501)}`)).toEqual(NOTHING);
    // A dropped one does not decide the platform either.
    expect(read(`gclid=${'x'.repeat(501)}&fbclid=F`).platform).toBe('meta');
    expect(read(`utm_term=${'x'.repeat(500)}y`).utm.term).toBe('x'.repeat(500));
    // Never half a character.
    expect(read(`utm_term=${'x'.repeat(499)}\u{1F3E0}y`).utm.term).toBe(
      `${'x'.repeat(499)}\u{1F3E0}`,
    );
  });

  it('removes control characters before anything else is decided', () => {
    expect(read('utm_term=a%00b%0Ac%7Fd%C2%85e').utm.term).toBe('abcde');
    expect(read('gclid=%00%1F')).toEqual(NOTHING);
    expect(read(`gclid=${'x'.repeat(500)}%00`).clickIds.gclid).toHaveLength(500);
    expect(read('utm_source=meta%00&utm_medium=paid').platform).toBe('meta');
  });

  it('reads the five UTM values, and what is not written well', () => {
    expect(
      read('utm_source=s&utm_medium=m&utm_campaign=c+d&utm_term=t%20u&utm_content=%zz').utm,
    ).toEqual({ source: 's', medium: 'm', campaign: 'c d', term: 't u', content: '%zz' });
    expect(read('__proto__=x&constructor=y&utm_=z')).toEqual(NOTHING);
    expect(parseLanding(`${page('a=1')}#?gclid=G`)).toEqual(NOTHING);
  });

  it('takes the platform of utm_source only when utm_medium is paid', () => {
    for (const platform of PLATFORMS) {
      expect(read(`utm_source=${platform}&utm_medium=paid`).platform).toBe(platform);
      expect(read(`utm_source=${platform}&utm_medium=paid&gclid=G`).platform).toBe(platform);
      expect(read(`utm_source=${platform}&utm_medium=email`).platform).toBeNull();
      expect(read(`utm_source=${platform}`).platform).toBeNull();
    }
    for (const other of ['newsletter', 'Google', 'constructor', '__proto__', 'toString']) {
      expect(read(`utm_source=${other}&utm_medium=paid`).platform, other).toBeNull();
    }
    expect(read('utm_source=newsletter&utm_medium=paid&ttclid=T').platform).toBe('tiktok');
  });

  it('else takes the platform of the first click id, Facebook last', () => {
    const order: [ClickIdName, AdsPlatform][] = [
      ['gclid', 'google'],
      ['gbraid', 'google'],
      ['wbraid', 'google'],
      ['msclkid', 'microsoft'],
      ['ttclid', 'tiktok'],
      ['li_fat_id', 'linkedin'],
      ['fbclid', 'meta'],
    ];
    for (const [i, [name, platform]] of order.entries()) {
      expect(read(`${name}=v`)).toEqual({ ...NOTHING, clickIds: { [name]: 'v' }, platform });
      // Written the other way round, so the order in the address does not decide.
      const rest = order.slice(i).reverse();
      const all = read(rest.map(([n]) => `${n}=v`).join('&'));
      expect(all.platform, name).toBe(platform);
      expect(Object.keys(all.clickIds)).toHaveLength(rest.length);
    }
  });

  it('takes utm_content for the marker when it has the shape of one', () => {
    expect(read('utm_content=abcdefghij27').marker).toBe('abcdefghij27');
    for (const no of ['abcdefghij2', 'abcdefghij277', 'Abcdefghij27', 'abcdefghij21', 'a b']) {
      expect(read(`utm_content=${no}`).marker, no).toBeNull();
    }
    expect(read('utm_content=abcdefghij27%0A').marker).toBe('abcdefghij27');
  });
});

const NAMES = [
  'gclid',
  'GBRAID',
  'wbraid',
  'fbclid',
  'msclkid',
  'ttclid',
  'li_fat_id',
  'utm_source',
  'UTM_MEDIUM',
  'utm%5Fcampaign',
  'utm_term',
  'utm_content',
  '?utm_source',
  '__proto__',
  '',
];
const piece = fc.oneof(
  fc.string({ unit: 'binary', maxLength: 12 }),
  fc.constantFrom(
    '%',
    '%zz',
    '%00',
    '%ED%A0%80',
    '\ud800',
    '\u0000',
    '\t',
    '+',
    '=',
    '&',
    '#',
    '?',
  ),
  fc.constantFrom('google', 'paid', 'abcdefghij27', 'x'.repeat(501), '\u{1F3E0}'.repeat(501)),
);
const hostileQuery = fc
  .array(fc.tuple(fc.constantFrom(...NAMES), fc.constantFrom('=', '', '=='), piece), {
    maxLength: 8,
  })
  .map((pairs) => pairs.map((parts) => parts.join('')).join('&'));

function checkShape(url: string): void {
  const landing = parseLanding(url);
  expectEqual(Object.keys(landing).sort(), ['clickIds', 'marker', 'platform', 'utm']);
  for (const value of [...Object.values(landing.clickIds), ...Object.values(landing.utm)]) {
    const length = [...value].length;
    if (length < 1 || length > 500 || /\p{Cc}/u.test(value)) throw new Error(`bad: ${value}`);
  }
  const named = [null, ...PLATFORMS];
  if (!named.includes(landing.platform)) expect(named).toContain(landing.platform);
}

describe('parseLanding never throws', () => {
  it('for 1,000 texts of any kind', async () => {
    await fc.assert(fc.property(fc.string({ unit: 'binary', maxLength: 200 }), checkShape), {
      numRuns: 1000,
      seed: 41133,
    });
  });

  it('for 1,000 hostile addresses', async () => {
    const url = fc
      .tuple(
        fc.constantFrom('https://x.test/', 'http://x.test', 'HTTPS://é.test/%', 'a:'),
        hostileQuery,
      )
      .map(([base, query]) => `${base}?${query}`);
    await fc.assert(fc.property(url, checkShape), { numRuns: 1000, seed: 41134 });
  });

  it('for very long ones', () => {
    for (const long of ['a', '&', '%', '\ud800', 'gclid=&']) {
      expect(parseLanding(page(long.repeat(1_000_000)))).toEqual(NOTHING);
      checkShape(page(long.repeat(1000)));
    }
  });
});

const marks = {
  platform: 'meta' as const,
  campaignMarker: 'abcdefghijkl',
  adMarker: 'mnopqrstuvwx',
};
const ADDED = 'utm_source=meta&utm_medium=paid&utm_campaign=abcdefghijkl&utm_content=mnopqrstuvwx';

describe('landingUrl', () => {
  it.each([
    ['no query', 'https://x.test/a', `https://x.test/a?${ADDED}`],
    ['no path', 'https://x.test', `https://x.test?${ADDED}`],
    ['an empty query', 'https://x.test/?', `https://x.test/?${ADDED}`],
    ['a fragment', 'https://x.test/a#b', `https://x.test/a?${ADDED}#b`],
    [
      'a fragment with a query of its own',
      'https://x.test/#/p?utm_source=z',
      `https://x.test/?${ADDED}#/p?utm_source=z`,
    ],
    [
      'the four names in any case, wherever they stand',
      'https://x.test/?UTM_SOURCE=a&b=1&Utm_Medium&c&utm_campaign=&utm_content=x&utm_source=y',
      `https://x.test/?b=1&c&${ADDED}`,
    ],
    [
      'a name written in percent signs',
      'https://x.test/?utm%5Fsource=a',
      `https://x.test/?${ADDED}`,
    ],
    [
      'names that only look like them',
      'https://x.test/?utm_term=t&utm_id=1&xutm_source=2&?utm_source=3&utm_sources=4',
      `https://x.test/?utm_term=t&utm_id=1&xutm_source=2&?utm_source=3&utm_sources=4&${ADDED}`,
    ],
    [
      'every other byte',
      'HTTPS://User@X.test:443/a/../%7eb%2F?q=a+b%20c&&d=é&%zz=1&e=http://y/?z#%20 f',
      `HTTPS://User@X.test:443/a/../%7eb%2F?q=a+b%20c&&d=é&%zz=1&e=http://y/?z&${ADDED}#%20 f`,
    ],
  ])('keeps the rest: %s', (_name, url, expected) => {
    expect(landingUrl(url, marks)).toBe(expected);
    expect(landingUrl(expected, marks)).toBe(expected);
  });

  it('throws a TypeError for an address that is not https', () => {
    for (const url of [
      '',
      'http://x.test/',
      'x.test',
      '//x.test/',
      'https:x.test',
      'https://',
      'https://[',
      ' https://x.test/',
      'javascript:alert(1)//https://x.test/',
    ]) {
      expect(() => landingUrl(url, marks), url).toThrow(TypeError);
    }
  });

  it('gives the same bytes twice, and is read back, for 1,000 addresses', async () => {
    await fc.assert(
      fc.property(
        hostileQuery,
        fc.constantFrom('', '#', '#a?b&utm_source=c'),
        fc.constantFrom(...PLATFORMS),
        fc.string(),
        (query, fragment, platform, planId) => {
          const input = {
            platform,
            campaignMarker: objectMarker('acc', planId, 'c1', null),
            adMarker: objectMarker('acc', planId, 'c1/g1/a1', 'ff'),
          };
          const once = landingUrl(`https://x.test/?${query}${fragment}`, input);
          expectSame(landingUrl(once, input), once);
          // Another ad's names are replaced, not added to.
          expectSame(landingUrl(landingUrl(once, marks), input), once);
          // A '#' in the query ends it; an address too long to read is outside this promise.
          if (new TextEncoder().encode(once).length > 8192) return;
          const landing = parseLanding(once);
          expectSame(landing.platform, platform);
          expectSame(landing.marker, input.adMarker);
          expectSame(landing.utm.campaign, input.campaignMarker);
        },
      ),
      { numRuns: 1000, seed: 41135 },
    );
  });
});
