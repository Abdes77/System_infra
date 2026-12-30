import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { outsideLink, startingAmount, startingPercent } from '../src/index.ts';

const accepts = (schema: z.ZodType, value: unknown) => schema.safeParse(value).success;
const sek = (amount: unknown) => [{ amount, currency: 'SEK' }];
/** `count` entries, each in a currency of its own. */
const currencies = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    amount: 100,
    currency: `AA${String.fromCharCode(65 + i)}`,
  }));

describe('startingAmount', () => {
  const good: [string, unknown][] = [
    ['one currency', sek(12_500)],
    ['nothing at all as the amount', sek(0)],
    ['the largest whole number', sek(Number.MAX_SAFE_INTEGER)],
    ['20 currencies', currencies(20)],
  ];
  const bad: [string, unknown][] = [
    ['less than nothing', sek(-1)],
    ['a part of a minor unit', sek(12.5)],
    ['a number beyond the safe ones', sek(Number.MAX_SAFE_INTEGER + 1)],
    ['an amount as a text', sek('100')],
    ['no entry', []],
    ['21 currencies', currencies(21)],
    ['a currency in small letters', [{ amount: 1, currency: 'sek' }]],
    ['a currency of four letters', [{ amount: 1, currency: 'SEKK' }]],
    ['no currency', [{ amount: 1 }]],
    ['the same currency twice', [...sek(1), ...sek(2)]],
    ['a member beside the two', [{ amount: 1, currency: 'SEK', per: 'day' }]],
    ['an entry without its list', { amount: 1, currency: 'SEK' }],
  ];
  for (const [title, value] of good) {
    it(`amount: accepts ${title}`, () => expect(accepts(startingAmount(), value)).toBe(true));
  }
  for (const [title, value] of bad) {
    it(`amount: refuses ${title}`, () => expect(accepts(startingAmount(), value)).toBe(false));
  }
});

describe('startingPercent', () => {
  for (const text of ['0', '5.25', '0.5', '99.9999', '10', '100', '100.0000']) {
    it(`percent: accepts ${text}`, () => expect(accepts(startingPercent(), text)).toBe(true));
  }
  for (const value of [
    '',
    '-1',
    '+1',
    '1e1',
    '5,25',
    '05',
    '00',
    '.5',
    '5.',
    '0.12345',
    '100.0001',
    '101',
    '120',
    ' 5',
    '5\n',
    '5%',
    '٥',
    5,
    null,
  ]) {
    it(`percent: refuses ${JSON.stringify(value)}`, () =>
      expect(accepts(startingPercent(), value)).toBe(false));
  }
});

describe('outsideLink', () => {
  const link = (url: unknown) => ({ name: { en: 'Guide', sv: 'Guide' }, url });
  const LONG = `https://example.com/${'a/'.repeat(240)}`;
  for (const url of [
    'https://example.com',
    'https://example.com/',
    'https://my-shop2.example.co.uk/a/b.html?x=1&y=2',
    'https://example.com/{maker}/{model}?v={variant}&y={year}',
    'https://example.com?q={maker}',
    'https://example.com/sm%C3%B6r%20a',
    'https://example.com/2026-12-25/123456',
    'https://example.com/internationalisation',
    'https://example.com/100%25',
    LONG,
  ]) {
    it(`link ok: ${url.slice(0, 80)}`, () => expect(accepts(outsideLink(), link(url))).toBe(true));
  }

  const refused: [string, unknown][] = [
    ['another scheme', 'http://example.com/'],
    ['a scheme that runs', 'javascript:alert(1)'],
    ['no scheme', 'example.com/a'],
    ['no scheme but slashes', '//example.com/a'],
    ['capitals in the host', 'https://Example.com/'],
    ['user and password', 'https://a:b@example.com/'],
    ['a user', 'https://a@example.com/'],
    ['a port', 'https://example.com:8443/'],
    ['the usual port', 'https://example.com:443/'],
    ['an IPv4 address', 'https://127.0.0.1/'],
    ['an IPv4 address in hexadecimal digits', 'https://127.0.0.0x1/'],
    ['an IPv6 address', 'https://[::1]/'],
    ['localhost', 'https://localhost/'],
    ['a name below localhost', 'https://a.localhost/'],
    ['a host without a dot', 'https://intranet/'],
    ['no host', 'https:///a'],
    ['a dot at the end of the host', 'https://example.com./'],
    ['two dots in the host', 'https://example..com/'],
    ['an underscore in the host', 'https://a_b.example.com/'],
    ['a label that begins with a hyphen', 'https://-a.example.com/'],
    ['a label of 64 characters', `https://${'a'.repeat(64)}.com/`],
    ['a host label xn--', 'https://xn--e1afmkfd.com/'],
    ['a last label xn--', 'https://example.xn--p1ai/'],
    ['a letter outside ASCII in the host', 'https://exämple.com/'],
    ['a letter outside ASCII in the path', 'https://example.com/smör'],
    ['a direction mark in the path', 'https://example.com/a\u202Eb'],
    ['a space', 'https://example.com/a b'],
    ['a line break', 'https://example.com/a\nb'],
    ['a line break at the end', 'https://example.com/a\n'],
    ['a backslash', 'https://example.com/a\\b'],
    ['a quote', 'https://example.com/a"b'],
    ['a <', 'https://example.com/a<b'],
    ['a >', 'https://example.com/a>b'],
    ['a fragment', 'https://example.com/a#b'],
    ['an identifier of 17 characters behind #', 'https://example.com/a#YS3AB49L5Y1234567'],
    ['%zz', 'https://example.com/a%zz'],
    ['a % at the end', 'https://example.com/a%'],
    ['%ff', 'https://example.com/a%ff'],
    ['a placeholder in the host', 'https://{maker}.example.com/'],
    ['the placeholder {identifier}', 'https://example.com/{identifier}'],
    ['the placeholder {price}', 'https://example.com/?p={price}'],
    ['the placeholder {constructor}', 'https://example.com/{constructor}'],
    ['a brace alone', 'https://example.com/{maker'],
    ['two braces', 'https://example.com/{{maker}}'],
    ['a brace that is percent-encoded', 'https://example.com/%7Bprice%7D'],
    ['a brace that is encoded twice', 'https://example.com/%257Bprice%257D'],
    ['an identifier that is encoded twice', 'https://example.com/YS3AB49L5Y%2531234567'],
    ['an identifier in the path', 'https://example.com/YS3AB49L5Y1234567'],
    ['an identifier in the query', 'https://example.com/a?id=ys3ab49l5y1234567'],
    ['an identifier that is percent-encoded', 'https://example.com/YS3AB49L5%591234567'],
    ['12 letters and digits with four digits', 'https://example.com/abcdefgh1234'],
    ['501 characters', `https://example.com/${'a/'.repeat(240)}a`],
    ['a number', 5],
  ];
  for (const [title, url] of refused) {
    it(`link refused: ${title}`, () => expect(accepts(outsideLink(), link(url))).toBe(false));
  }

  const url = 'https://example.com/';
  for (const [title, value] of [
    ['no name', { url }],
    ['a name in one language', { name: { en: 'Guide' }, url }],
    ['a member beside the two', { ...link(url), note: 'x' }],
    ['an address alone', url],
  ] as const) {
    it(`link refused: ${title}`, () => expect(accepts(outsideLink(), value)).toBe(false));
  }

  it('link ok: 500 characters are the most, and other languages may stand beside the two', () => {
    expect(LONG).toHaveLength(500);
    const name = { en: 'x'.repeat(100), sv: '🙂'.repeat(100), 'sv-FI': 'Guide' };
    expect(accepts(outsideLink(), { name, url })).toBe(true);
  });

  it('link ok: a form can be drawn from the schema', () => {
    expect(z.toJSONSchema(outsideLink())).toMatchObject({
      required: ['name', 'url'],
      additionalProperties: false,
    });
  });
});
