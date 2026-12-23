// The fields of a business profile (TWS5S03, Q45.502): what each one takes at its limits, what it
// refuses, how a value is tidied, and that a tidied value is taken again unchanged (the store
// parses a value when it is written and when it is read).
import { describe, expect, it } from 'vitest';
import {
  PROFILE_FIELDS,
  PROFILE_INVALID,
  type ProfileFieldName,
  parseProfileValue,
} from '../../src/index.ts';

const REFUSED = { ok: false, code: 'knowledge_profile_invalid' };
const nine = [{ open: '09:00', close: '17:00' }];
const week = {
  monday: nine,
  tuesday: nine,
  wednesday: nine,
  thursday: nine,
  friday: nine,
  saturday: [],
  sunday: [],
};
const address = {
  lines: ['1 High Street'],
  postalCode: '1234 AB',
  city: 'Springfield',
  region: null,
  country: 'NL',
};
const LOGO = '0190b3c4-5d6e-7f80-9a1b-2c3d4e5f6071';
/** An https address of `n` characters. */
const link = (n: number) => `https://example.test/${'a'.repeat(n - 21)}`;

const taken: [ProfileFieldName, string, unknown, unknown?][] = [
  ['names', 'five names of 200 characters', Array(5).fill('n'.repeat(200))],
  ['names', '200 characters outside the basic plane', ['𝒜'.repeat(200)]],
  ['names', 'a name to be tidied', ['  Acme\n Plumbing\u0007 '], ['Acme Plumbing']],
  ['legalName', '200 characters', 'l'.repeat(200)],
  ['registerNumber', '60 characters', '1'.repeat(60)],
  ['vatNumber', '60 characters', '1'.repeat(60)],
  ['address', 'a full address', address],
  ['address', 'three lines of 200', { ...address, lines: Array(3).fill('x'.repeat(200)) }],
  [
    'address',
    'a city alone',
    { lines: [], postalCode: null, city: 'Springfield', region: null, country: null },
  ],
  ['phone', '40 characters', '1'.repeat(40)],
  ['email', 'an address', ' info@example.test ', 'info@example.test'],
  ['email', '254 characters', `${'a'.repeat(241)}@example.test`],
  ['hours', 'a week with closed days', week],
  [
    'hours',
    'three intervals up to 23:59',
    {
      ...week,
      sunday: [
        { open: '00:00', close: '01:00' },
        { open: '09:00', close: '12:00' },
        { open: '13:00', close: '23:59' },
      ],
    },
  ],
  ['languages', 'tags in any case', ['EN-us', 'zh-hant-tw', 'ar'], ['en-US', 'zh-Hant-TW', 'ar']],
  [
    'languages',
    '20 tags',
    [...'abcdefghijklmnopqrst'].map((c) => `a${c}`),
    Intl.getCanonicalLocales([...'abcdefghijklmnopqrst'].map((c) => `a${c}`)),
  ],
  ['colors', 'eight colours', Array(8).fill('#A0b1C2'), Array(8).fill('#a0b1c2')],
  ['logoId', 'an id', LOGO.toUpperCase(), LOGO],
  ['social', 'twenty addresses of 300 characters', Array(20).fill(link(300))],
  [
    'social',
    'addresses to be tidied',
    ['HTTPS://Example.TEST', 'https:example.test/a', 'https://example.test/a "b"'],
    ['https://example.test/', 'https://example.test/a', 'https://example.test/a%20%22b%22'],
  ],
];

const refused: [ProfileFieldName, string, unknown][] = [
  ['names', 'no name', []],
  ['names', 'six names', Array(6).fill('n')],
  ['names', 'a name of 201 characters', ['n'.repeat(201)]],
  ['names', 'an empty name', ['Acme', ' \n ']],
  ['names', 'one text', 'Acme'],
  ['names', 'half of a character pair', ['Acme \ud83d']],
  ['legalName', 'an empty text', ''],
  ['legalName', '201 characters', 'l'.repeat(201)],
  ['legalName', 'a number', 7],
  ['registerNumber', '61 characters', '1'.repeat(61)],
  ['vatNumber', '61 characters', '1'.repeat(61)],
  ['address', 'four lines', { ...address, lines: Array(4).fill('x') }],
  ['address', 'a line of 201 characters', { ...address, lines: ['x'.repeat(201)] }],
  ['address', 'a country in lower case', { ...address, country: 'nl' }],
  ['address', 'a country of three letters', { ...address, country: 'NLD' }],
  ['address', 'a postal code of 61 characters', { ...address, postalCode: '1'.repeat(61) }],
  ['address', 'a city of 201 characters', { ...address, city: 'c'.repeat(201) }],
  ['address', 'a region of 201 characters', { ...address, region: 'r'.repeat(201) }],
  ['address', 'a missing part', { lines: ['x'] }],
  ['address', 'an unknown part', { ...address, floor: '2' }],
  [
    'address',
    'nothing at all',
    { lines: [], postalCode: null, city: null, region: null, country: null },
  ],
  ['phone', '41 characters', '1'.repeat(41)],
  ['email', 'no address', 'info at example.test'],
  ['email', '255 characters', `${'a'.repeat(242)}@example.test`],
  ['hours', 'a missing day', { ...week, sunday: undefined }],
  ['hours', 'an unknown day', { ...week, someday: [] }],
  ['hours', 'four intervals', { ...week, monday: Array(4).fill(nine[0]) }],
  ['hours', 'open at closing time', { ...week, monday: [{ open: '09:00', close: '09:00' }] }],
  ['hours', 'open after close', { ...week, monday: [{ open: '17:00', close: '09:00' }] }],
  ['hours', 'an hour without its zero', { ...week, monday: [{ open: '9:00', close: '17:00' }] }],
  ['hours', '24:00', { ...week, monday: [{ open: '09:00', close: '24:00' }] }],
  ['hours', 'minute 60', { ...week, monday: [{ open: '09:60', close: '17:00' }] }],
  ['languages', 'none', []],
  ['languages', '21 tags', Array(21).fill('en')],
  ['languages', 'no tag', ['English!']],
  ['languages', 'a tag of 36 characters', [`en-x-${'abcdefg-'.repeat(3)}abcdefg`]],
  [
    'languages',
    'a tag whose canonical form has 40 characters',
    [`sh-x-${'abcdefgh-'.repeat(3)}abc`],
  ],
  ['colors', 'none', []],
  ['colors', 'nine colours', Array(9).fill('#000000')],
  ['colors', 'a short colour', ['#abc']],
  ['colors', 'a colour by name', ['red']],
  ['logoId', 'no id', 'logo.png'],
  ['social', 'none', []],
  ['social', '21 addresses', Array(21).fill('https://example.test/')],
  ['social', 'texts that are no address', ['not an address']],
  ['social', 'an address without its scheme', ['example.test/acme']],
  ['social', 'a scheme alone', ['https://']],
  ['social', '300 characters that are more once written as an address', [`${link(299)}é`]],
  ['social', 'http', ['http://example.test/']],
  ['social', 'a script', ['javascript:alert(1)']],
  ['social', '301 characters', [link(301)]],
  ['social', 'a password in the address', ['https://me:secret@example.test/']],
];

describe('parseProfileValue', () => {
  it.each(taken)('%s takes %s', (name, _what, value, tidied = value) => {
    const first = parseProfileValue(name, value);
    expect(first).toEqual({ ok: true, value: tidied });
    expect(parseProfileValue(name, tidied)).toEqual(first);
  });

  it.each(refused)('%s refuses %s', (name, _what, value) => {
    expect(parseProfileValue(name, value)).toEqual(REFUSED);
  });

  it.each([...PROFILE_FIELDS])('%s refuses null, undefined and an empty object', (name) => {
    for (const value of [null, undefined, {}]) {
      expect(parseProfileValue(name, value)).toEqual(REFUSED);
    }
  });

  it('refuses a field that does not exist', () => {
    for (const name of ['name', '', 'constructor', '__proto__', 'toString']) {
      expect(parseProfileValue(name as never, 'x')).toEqual(REFUSED);
    }
  });

  it('knows the twelve fields and one code', () => {
    expect(PROFILE_FIELDS).toHaveLength(12);
    expect(new Set(taken.map(([name]) => name))).toEqual(new Set(PROFILE_FIELDS));
    expect(new Set(refused.map(([name]) => name))).toEqual(new Set(PROFILE_FIELDS));
    expect(PROFILE_INVALID).toBe('knowledge_profile_invalid');
  });
});
