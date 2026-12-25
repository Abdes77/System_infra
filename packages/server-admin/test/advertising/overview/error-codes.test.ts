// Vendors' error codes in their closed forms (Q41.1910). The source files of the five wires are
// read, so a code a wire learns later fails here until our list has it.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { indexErrorCode, META_CODES, META_PAIRS } from '../../../src/advertising/error-codes.ts';
import type { AdsOverviewPlatform } from '../../../src/advertising/versions.ts';

const PLATFORMS: AdsOverviewPlatform[] = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin'];

const folder = (platform: string) =>
  fileURLToPath(new URL(`../../../../ads-wire-${platform}/src/`, import.meta.url));

const source = (platform: string, file: string) => readFileSync(folder(platform) + file, 'utf8');

/** Every source file of a wire but the vendored tables, the notes and the contract's types. */
function sources(platform: string): [string, string][] {
  return readdirSync(folder(platform), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.startsWith('vendor'))
    .filter((file) => file !== 'wire.ts' && file !== 'notes.ts')
    .map((file) => [file, source(platform, file)]);
}

const CLASSES =
  'auth|permission|rate|quota|invalid|policy|billing|notFound|conflict|transient|unknown';

/** The places where a wire writes a code as text. */
const PLACES: RegExp[] = [
  /\bcode(?::| =(?!=))\s*'([^']+)'/g,
  /\bcode(?::| =(?!=))[^,;\n]*\?\s*'([^']+)'/g,
  /\b(?:const code|code:)[^,;\n]*\|\|\s*'([^']*)'/g,
  /\b(?:refusal|refuse|fileError|AnswerError|leftOut)\(\s*'([^']*)'/g,
  // A helper that takes the class first: `make`, `errorOf`, `fault`.
  new RegExp(`\\b\\w+\\(\\s*'(?:${CLASSES})',\\s*'([^']+)'`, 'g'),
  new RegExp(`\\berrorOf\\(\\s*'(?!(?:${CLASSES})')([^']*)'`, 'g'),
  /\bunknownError\(\s*'([a-z_]+)'/g,
  /\bconst HOLD = '([^']*)'/g,
  /\bconst TOO_NEW_REASON = '([^']*)'/g,
];
/** In `results.ts` the helper `refused` takes the code first; elsewhere it takes a field. */
const RESULTS_REFUSED = /\brefused\(\s*'([^']*)'/g;
/** Lists of codes, by the name they have. */
const LISTS = /\bconst (?:REFUSALS|ACCOUNT_REASONS)\b[^=]*=\s*\[([^\]]*)\]/g;

function literalCodes(platform: string): string[] {
  const found = new Set<string>();
  for (const [file, text] of sources(platform)) {
    const places = file === 'results.ts' ? [...PLACES, RESULTS_REFUSED] : PLACES;
    for (const place of places) {
      for (const match of text.matchAll(place)) found.add(match[1] as string);
    }
    for (const list of text.matchAll(LISTS)) {
      for (const match of (list[1] as string).matchAll(/'([^']*)'/g)) {
        found.add(match[1] as string);
      }
    }
  }
  return [...found];
}

const missing = (platform: AdsOverviewPlatform, codes: readonly string[]) =>
  codes.filter((code) => indexErrorCode(platform, code) !== code);

describe('every code a wire writes is covered', () => {
  // At least so many are found: a pattern that stops matching must not pass in silence.
  const FEWEST = { google: 30, meta: 14, microsoft: 25, tiktok: 30, linkedin: 8 };

  it.each(PLATFORMS)('the literals of %s', (platform) => {
    const codes = literalCodes(platform);
    expect(codes.length).toBeGreaterThanOrEqual(FEWEST[platform]);
    expect(missing(platform, codes)).toEqual([]);
  });

  it('Google: the table of classes, the wire’s forms and the status', () => {
    const text = source('google', 'errors.ts');
    const row = new RegExp(`\\['(\\w+|\\*)', '(\\w+|\\*)', '(?:${CLASSES})'\\]`, 'g');
    const rows = [...text.matchAll(row)];
    expect(rows.length).toBeGreaterThan(30);
    const codes = rows.map(([, group, word]) => {
      const name = word === '*' ? 'ANY_WORD' : word;
      return `${group === '*' ? 'someError' : group}.${name}`;
    });
    expect(missing('google', codes)).toEqual([]);
    expect(text).toContain("'partial_failure' : `grpc_");
    expect(
      missing('google', ['partial_failure', 'grpc_7', 'grpc_16', 'http_429', 'PERMISSION_DENIED']),
    ).toEqual([]);
  });

  it('Microsoft: every name and number of its table and every kind of fault', () => {
    const text = source('microsoft', 'errors.ts');
    const rows = [...text.matchAll(/\['\w+', (null|\d+), (null|'\w+')\]/g)];
    expect(rows.length).toBeGreaterThan(125);
    const codes = rows.flatMap(([, number, name]) =>
      [number as string, (name as string).replaceAll("'", '')].filter((code) => code !== 'null'),
    );
    const kinds = [...text.matchAll(/\['(AdCenter\w+)', '\w+'\]/g)].map((m) => m[1] as string);
    expect(kinds).toHaveLength(5);
    expect(missing('microsoft', [...codes, ...kinds, 'http_503', '1042'])).toEqual([]);
  });

  it('TikTok: every code of its table', () => {
    const codes = [...source('tiktok', 'errors.ts').matchAll(/^ {2}(\d+): '\w+',$/gm)].map(
      (m) => m[1] as string,
    );
    expect(codes.length).toBeGreaterThan(60);
    expect(missing('tiktok', [...codes, '51003', 'http_401'])).toEqual([]);
  });

  it('Meta: our copy of the tables is the source', () => {
    const text = source('meta', 'errors.ts');
    const tables = text.slice(text.indexOf('const NAMED'), text.indexOf('/** Meta counts'));
    const numbers = new Set<number>();
    for (const [, from, to] of tables.matchAll(/range\(([\d_]+), ([\d_]+)\)/g)) {
      const start = Number(from?.replaceAll('_', ''));
      const end = Number(to?.replaceAll('_', ''));
      for (let code = start; code <= end; code++) numbers.add(code);
    }
    // What a row lists, without the ranges read above and without the pairs.
    for (const [, list] of tables.matchAll(/(?:codes: |\.\.\.)\[((?:[^[\]]|\n)*?)\]/g)) {
      const plain = (list as string).replace(/\.\.\.range\([^)]*\)/g, '');
      for (const [number] of plain.matchAll(/\d+/g)) numbers.add(Number(number));
    }
    const pairs = new Set([...tables.matchAll(/'(\d+\/\d+)'/g)].map((m) => m[1] as string));
    // A code that stands only in a pair is a code of the tables too.
    for (const pair of pairs) numbers.add(Number(pair.split('/')[0]));
    const ascending = (set: Iterable<number>) => [...set].sort((a, b) => a - b);
    expect(ascending(META_CODES)).toEqual(ascending(numbers));
    expect([...META_PAIRS].sort()).toEqual([...pairs].sort());
    expect(missing('meta', [...numbers].map(String))).toEqual([]);
    expect(missing('meta', [...pairs, '100/1487007', 'account_limit', 'http_500'])).toEqual([]);
  });

  it('Meta: the pairs its research document names beside the wire’s tables', () => {
    const documented = [
      ...[458, 459, 460, 463, 464, 467, 492].map((sub) => `190/${sub}`),
      ...['4/1504022', '4/1504039', '613/1996', '613/1487225', '613/1487742', '613/5044001'],
      ...['80000/2446079', '80003/2446079', '80004/2446079'],
      ...[1, 2, 3, 4, 5, 6, 7, 9].map((last) => `200/525800${last}`),
      ...['2/1504038', '2/1504043', '2/1504044'],
    ];
    expect(missing('meta', documented)).toEqual([]);
    // Only these: a subcode nobody listed, or one of another code, is no code of the tables.
    const others = ['190/461', '190/1996', '100/463', '200/5258008', '80001/2446079', '463'];
    expect(missing('meta', others)).toEqual(others);
  });

  it('Google: the reasons its research document names', () => {
    const documented = [
      ...['ACCESS_TOKEN_SCOPE_INSUFFICIENT', 'RATE_LIMIT_EXCEEDED', 'SERVICE_DISABLED'],
      ...['REQUIRED_FIELD_MISSING', 'INVALID_FORMAT', 'INVALID_HEX_ENCODING'],
      ...['INVALID_SHA256_FORMAT', 'INVALID_CURRENCY_CODE', 'INVALID_NUMBER_FORMAT'],
      ...['FIELD_VALUE_TOO_LONG', 'EVENT_TIME_INVALID', 'NO_IDENTIFIERS_PROVIDED'],
      ...['INVALID_AD_IDENTIFIER_FOR_ACCOUNT', 'INVALID_CONVERSION_ACTION_ID'],
      ...['INVALID_CONVERSION_ACTION_TYPE', 'INVALID_DESTINATION'],
      'OPERATING_ACCOUNT_LOGIN_ACCOUNT_MISMATCH',
    ];
    expect(missing('google', documented)).toEqual([]);
    // Without a group only a listed word passes.
    expect(indexErrorCode('google', 'SOME_OTHER_REASON')).toBe('other');
  });

  it('LinkedIn: the words of the research document, the wire and the status', () => {
    const documented = [
      'FIELD_VALUE_TOO_LOW',
      'MULTIPLE_VALIDATIONS_FAILED',
      'NO_PERMISSION_ON_FIELD',
      'NONEXISTENT_VERSION',
      'VERSION_MISSING',
      'BILLING_HOLD',
      'INVALID_CONVERSION_TIME_FIELD_VALUE',
      '10007',
      '401',
      '404',
      '426',
      '503',
    ];
    expect(missing('linkedin', documented)).toEqual([]);
  });
});

describe('what could hold a person’s data is other', () => {
  const phones = Array.from({ length: 9 }, (_, i) => '4915123456789012'.slice(0, i + 7));
  const bad = [
    ...phones,
    ...phones.map((phone) => `+${phone}`),
    '123456789012345',
    '6755260984438374400',
    'John Smith',
    'INVALID VALUE',
    'quotaError.JOHN SMITH',
    'john.smith@example.com',
    'john',
    'Smith',
    'JOHN_SMITH',
    `quotaError.${'A'.repeat(90)}`,
    'x'.repeat(101),
    '1'.repeat(101),
    '',
    ' 40000',
    '40000 ',
    '40000\n',
    'http_404\n',
    'unreadable\n',
    'http_4912345678',
    'grpc_4912345678',
    '100/4912345678',
    '100/1234567',
    '4912345/1487007',
    'quotaError.RESOURCE_EXHAUSTED.4912345678',
    'quota_4915123Error.RESOURCE_EXHAUSTED',
    '__proto__',
    'constructor',
    'toString',
  ];

  it.each(PLATFORMS)('on %s', (platform) => {
    expect(bad.filter((code) => indexErrorCode(platform, code) !== 'other')).toEqual([]);
  });

  it('a platform we do not know, or a code that is no text, gives other', () => {
    expect(indexErrorCode('amazon' as AdsOverviewPlatform, 'http_404')).toBe('other');
    expect(indexErrorCode('constructor' as AdsOverviewPlatform, 'x')).toBe('other');
    expect(indexErrorCode('tiktok', 40000 as unknown as string)).toBe('other');
  });

  it('a form of one platform does not pass on another', () => {
    expect(indexErrorCode('meta', '40000')).toBe('other');
    expect(indexErrorCode('linkedin', '40000')).toBe('other');
    expect(indexErrorCode('tiktok', '190')).toBe('other');
    expect(indexErrorCode('meta', 'quotaError.RESOURCE_EXHAUSTED')).toBe('other');
  });
});
