import { describe, expect, it } from 'vitest';
import { joinAddress, splitAddress } from '../src/create/address.ts';

describe('joinAddress', () => {
  it.each([
    ['https://example.com/offer', 'a=1&b=2', 'https://example.com/offer?a=1&b=2'],
    ['https://example.com', 'a=1', 'https://example.com?a=1'],
    ['https://example.com/offer?size=2', 'a=1', 'https://example.com/offer?size=2&a=1'],
    ['https://example.com/offer?', 'a=1', 'https://example.com/offer?a=1'],
    ['https://example.com/offer?size=2&', 'a=1', 'https://example.com/offer?size=2&a=1'],
    ['https://example.com/offer#top', 'a=1', 'https://example.com/offer?a=1#top'],
    ['https://example.com/offer?size=2#top', 'a=1', 'https://example.com/offer?size=2&a=1#top'],
    // Only the first `?` begins the parameters, and `&` parts them only behind it.
    ['https://example.com/offer?q=what?', 'a=1', 'https://example.com/offer?q=what?&a=1'],
    ['https://example.com/this&', 'a=1', 'https://example.com/this&?a=1'],
    // A `?` behind the `#` belongs to the fragment.
    ['https://example.com/#/page?tab=1', 'a=1', 'https://example.com/?a=1#/page?tab=1'],
    ['https://example.com/a#b#c', 'a=1', 'https://example.com/a?a=1#b#c'],
  ])('%s with %s', (finalUrl, suffix, whole) => {
    expect(joinAddress(finalUrl, suffix)).toBe(whole);
  });

  it('leaves the address as it is without a suffix', () => {
    for (const address of ['https://example.com/offer?size=2#top', 'https://example.com/?']) {
      expect(joinAddress(address, null)).toBe(address);
      expect(joinAddress(address, '')).toBe(address);
    }
  });

  it('changes nothing in either part', () => {
    const suffix = 'utm_source=google&name=%C3%A9t%C3%A9&text=a+b&id={creative}';
    expect(joinAddress('https://example.com/%C3%A9t%C3%A9', suffix)).toBe(
      `https://example.com/%C3%A9t%C3%A9?${suffix}`,
    );
  });
});

const MARKER = 'yz234567abcd';

describe('splitAddress', () => {
  const OURS = `utm_content=${MARKER}`;
  it.each([
    ['https://example.com/?a=1&utm_content=M&b=2', 'https://example.com/?a=1&b=2', 'utm_content=M'],
    ['https://example.com?utm_content=M', 'https://example.com', 'utm_content=M'],
    ['https://example.com/a?utm_content=M#top', 'https://example.com/a#top', 'utm_content=M'],
    // In their order and as they are written, also twice, without a value or with an escape.
    [
      'https://example.com/?utm_b=%C3%A9+x&q=what?&utm_a&utm_b=2&utm_content=M',
      'https://example.com/?q=what?',
      'utm_b=%C3%A9+x&utm_a&utm_b=2&utm_content=M',
    ],
    [
      'https://example.com/?a=1&utm_x={creative}&utm_y=M',
      'https://example.com/?a=1',
      'utm_x={creative}&utm_y=M',
    ],
    // Not a tracking parameter: the name only holds the letters, or stands behind the `#`.
    [
      'https://example.com/?my_utm_a=1&UTM_b=2&utm_c=M',
      'https://example.com/?my_utm_a=1&UTM_b=2',
      'utm_c=M',
    ],
    ['https://example.com/?utm_c=M#/page?utm_a=1', 'https://example.com/#/page?utm_a=1', 'utm_c=M'],
    ['https://example.com/?utm_a=x=y&utm_c=M', 'https://example.com/', 'utm_a=x=y&utm_c=M'],
    // An empty parameter says nothing alone and stays between two others.
    ['https://example.com/?&utm_c=M&', 'https://example.com/', 'utm_c=M'],
    ['https://example.com/?a&&utm_c=M&b', 'https://example.com/?a&&b', 'utm_c=M'],
  ])('%s', (url, finalUrl, suffix) => {
    const marked = (text: string) => text.replace('=M', `=${MARKER}`);
    expect(splitAddress(marked(url), MARKER)).toEqual({ finalUrl, suffix: marked(suffix) });
  });

  it.each([
    ['http', `http://example.com/?${OURS}`],
    ['no scheme', `example.com/?${OURS}`],
    ['another scheme', `javascript:https://example.com/?${OURS}`],
    ['no host', `https:///?${OURS}`],
    ['a host that cannot be', `https://exa mple.com/?${OURS}`],
    ['a port that cannot be', `https://example.com:99999/?${OURS}`],
    ['a space before it', ` https://example.com/?${OURS}`],
    ['a line end in it', `https://example.com/\n?${OURS}`],
    ['nothing', ''],
    ['no parameters', 'https://example.com/'],
    ['no marker', 'https://example.com/?utm_content=abcdefghijkl'],
    ['the marker in another parameter', `https://example.com/?id=${MARKER}&utm_source=google`],
    ['the marker in the path', `https://example.com/${MARKER}?utm_source=google`],
    ['the marker behind the #', `https://example.com/?utm_source=google#?${OURS}`],
    ['the marker in capitals', `https://example.com/?${OURS.toUpperCase()}`],
  ])('throws for %s, and quotes nothing', (_what, url) => {
    expect(() => splitAddress(url, MARKER)).toThrow(TypeError);
    expect(() => splitAddress(url, MARKER)).toThrow(/^finalUrl (is not an https|does not have)/);
  });

  it('throws for a marker that is none', () => {
    expect(() => splitAddress('https://example.com/?utm_a=x', 'x')).toThrow(TypeError);
    expect(() => splitAddress('https://example.com/?utm_a=x', '')).toThrow(TypeError);
  });
});

describe('200 generated addresses', () => {
  // mulberry32, as in packages/tax/test/calc-generate.ts: the same addresses in every run.
  let state = 20_261_222;
  const random = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
  const NAMES = ['city', 'id', 'utm', 'my_utm_x', 'q', 'a%5Bb%5D', 'ref', 'UTM_id'];
  const TRACKED = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_x', 'utm_'];
  const VALUES = [
    '',
    '=',
    '=1',
    '=a+b',
    '=%C3%A9t%C3%A9',
    '=what?',
    '=x=y',
    '={creative}',
    '=a/b:c',
    '=%26',
  ];
  const parameters = (names: readonly string[]) =>
    Array.from({ length: Math.floor(random() * 5) }, () => `${pick(names)}${pick(VALUES)}`);

  const addresses = Array.from({ length: 200 }, () => {
    const all = [...parameters(NAMES), ...parameters(TRACKED), `utm_content=${MARKER}`];
    for (let i = all.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [all[i], all[j]] = [all[j] as string, all[i] as string];
    }
    const start = pick([
      'https://example.com',
      'https://www.example.com/',
      'https://example.com/a&b/%C3%A9',
    ]);
    const hash = pick(['', '', '#top', '#/page?utm_y=1&z=2', '#']);
    return { url: `${start}?${all.join('&')}${hash}`, all };
  });

  it('are different', () => {
    expect(new Set(addresses.map(({ url }) => url)).size).toBeGreaterThan(190);
  });

  it.each(addresses)('$url', ({ url, all }) => {
    const { finalUrl, suffix } = splitAddress(url, MARKER);
    const isOurs = (one: string) => one.startsWith('utm_');
    expect(suffix.split('&')).toEqual(all.filter(isOurs));
    const whole = joinAddress(finalUrl, suffix);
    // As text, nothing written anew: the others first, then those of the suffix.
    const written = whole.replace(/#.*$/, '');
    expect(written.slice(written.indexOf('?') + 1).split('&')).toEqual([
      ...all.filter((one) => !isOurs(one)),
      ...all.filter(isOurs),
    ]);
    // And as a server reads them.
    const read = (address: string) => {
      const { origin, pathname, hash, searchParams } = new URL(address);
      const sorted = [...searchParams].map((pair) => JSON.stringify(pair)).sort();
      return { origin, pathname, hash, sorted };
    };
    expect(read(whole)).toEqual(read(url));
    expect(finalUrl.replace(/#.*$/, '')).not.toMatch(/[?&]utm_/);
  });
});
