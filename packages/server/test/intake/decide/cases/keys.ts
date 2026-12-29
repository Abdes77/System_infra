// What `matchKey` and `isMatchType` answer (design D3 with the correction that a web address with
// a query has no key), written by hand from the design, never from an implementation.
import type { FieldTypeKey } from '@erp/records/model';

export interface KeyCase {
  name: string;
  type: FieldTypeKey;
  /** `unknown`: a value of another JavaScript type must have no key and must not throw. */
  value: unknown;
  key: string | null;
}

const EMAIL: KeyCase[] = [
  { name: 'an address', type: 'email', value: 'anna@example.com', key: 'anna@example.com' },
  {
    name: 'an address in capitals with white space around it',
    type: 'email',
    value: ' \tAnna.Visser@Example.COM ',
    key: 'anna.visser@example.com',
  },
  {
    name: 'an address keeps its dots and its tag',
    type: 'email',
    value: 'a.n.n.a+post@example.com',
    key: 'a.n.n.a+post@example.com',
  },
  { name: 'no address', type: 'email', value: 'anna at example.com', key: null },
  { name: 'an address without a full domain', type: 'email', value: 'anna@example', key: null },
  {
    name: 'an address of more than 254 characters',
    type: 'email',
    value: `${'a'.repeat(243)}@example.com`,
    key: null,
  },
  { name: 'an empty text as address', type: 'email', value: '', key: null },
];

const PHONE: KeyCase[] = [
  { name: 'a number in E.164', type: 'phone', value: '+12125550123', key: '+12125550123' },
  {
    name: 'a number with spaces, brackets and a hyphen',
    type: 'phone',
    value: ' +1 (212) 555-0123 ',
    key: '+12125550123',
  },
  { name: 'a number with 00', type: 'phone', value: '0044 20 7946 0123', key: '+442079460123' },
  {
    name: 'a number with its national zero in brackets',
    type: 'phone',
    value: '+33 (0)6 39 98 12 34',
    key: '+33639981234',
  },
  { name: 'a number without a country code', type: 'phone', value: '020 7946 0123', key: null },
  { name: 'a number one digit short', type: 'phone', value: '+1 212 555 012', key: null },
  { name: 'words in place of a number', type: 'phone', value: 'ask at the desk', key: null },
  { name: 'white space as number', type: 'phone', value: '  ', key: null },
];

const URL_CASES: KeyCase[] = [
  {
    name: 'a web address: host without www., path without its last /, no fragment',
    type: 'url',
    value: 'https://WWW.Example.com/Team/#x',
    key: 'example.com/Team',
  },
  { name: 'only a host', type: 'url', value: 'http://example.com/', key: 'example.com' },
  {
    name: 'http and https are one',
    type: 'url',
    value: 'http://example.com/Team',
    key: 'example.com/Team',
  },
  {
    name: 'white space around a web address',
    type: 'url',
    value: ' https://example.com/shop\n',
    key: 'example.com/shop',
  },
  {
    name: 'the user and password are left out',
    type: 'url',
    value: 'https://anna:secret@example.com/shop',
    key: 'example.com/shop',
  },
  {
    name: 'a port that is not the default stays',
    type: 'url',
    value: 'https://example.com:8443/shop',
    key: 'example.com:8443/shop',
  },
  {
    name: 'the default port is left out',
    type: 'url',
    value: 'https://example.com:443/shop',
    key: 'example.com/shop',
  },
  {
    name: 'only one www. is left out',
    type: 'url',
    value: 'https://www.www.example.com',
    key: 'www.example.com',
  },
  {
    name: 'www without a dot after it is part of the name',
    type: 'url',
    value: 'https://wwwshop.example',
    key: 'wwwshop.example',
  },
  {
    name: 'www. that does not begin the host stays',
    type: 'url',
    value: 'https://awww.example/shop',
    key: 'awww.example/shop',
  },
  {
    name: 'only the last / of the path is left out',
    type: 'url',
    value: 'https://example.com/a/b//',
    key: 'example.com/a/b/',
  },
  {
    name: 'a host with an accent, as the URL standard writes it',
    type: 'url',
    value: 'https://bücher.example/',
    key: 'xn--bcher-kva.example',
  },
  {
    name: 'a web address with a query',
    type: 'url',
    value: 'https://example.com/profile.php?id=1',
    key: null,
  },
  {
    name: 'a host with a query and a fragment',
    type: 'url',
    value: 'https://www.example.com/?ref=mail#top',
    key: null,
  },
  {
    name: 'a web address with an empty query',
    type: 'url',
    value: 'https://example.com/shop?',
    key: 'example.com/shop',
  },
  {
    name: 'a question mark in the fragment is no query',
    type: 'url',
    value: 'https://example.com/shop#a?b=1',
    key: 'example.com/shop',
  },
  { name: 'no http address', type: 'url', value: 'ftp://example.com/shop', key: null },
  { name: 'a mail link', type: 'url', value: 'mailto:anna@example.com', key: null },
  { name: 'a web address without a scheme', type: 'url', value: 'www.example.com', key: null },
  { name: 'an empty text as web address', type: 'url', value: '', key: null },
];

const TEXT: KeyCase[] = [
  {
    name: 'a text in lower case, trimmed, with single spaces',
    type: 'text',
    value: '  Bakkerij   DE\tTrapper\n',
    key: 'bakkerij de trapper',
  },
  {
    name: 'a space that does not break is a space',
    type: 'text',
    value: 'Anna\u00a0Visser',
    key: 'anna visser',
  },
  { name: 'accents stay', type: 'text', value: 'ZOË Émile', key: 'zoë émile' },
  {
    name: 'an accent written as a character of its own is the same text',
    type: 'text',
    value: 'Zoe\u0308 E\u0301mile',
    key: 'zo\u00eb \u00e9mile',
  },
  { name: 'hyphens stay', type: 'text', value: 'Jean-Loup', key: 'jean-loup' },
  { name: 'Arabic text', type: 'text', value: ' ليلى  الحمداني ', key: 'ليلى الحمداني' },
  { name: 'a text of 3 characters', type: 'text', value: 'Abc', key: 'abc' },
  { name: 'a text of 2 characters', type: 'text', value: 'Ab', key: null },
  { name: '2 characters in white space', type: 'text', value: '   ab   ', key: null },
  {
    name: '3 characters, the middle one a run of white space',
    type: 'text',
    value: 'a   b',
    key: 'a b',
  },
  {
    name: '2 characters that JavaScript counts as 4',
    type: 'text',
    value: '\u{1f600}\u{1f600}',
    key: null,
  },
  {
    name: '2 characters, one with an accent of its own',
    type: 'text',
    value: 'ae\u0301',
    key: null,
  },
  { name: 'white space only', type: 'text', value: ' \t ', key: null },
];

const NUMBER: KeyCase[] = [
  { name: 'a whole number', type: 'number', value: 1042, key: '1042' },
  { name: 'a fraction', type: 'number', value: 12.5, key: '12.5' },
  { name: 'a negative number', type: 'number', value: -7, key: '-7' },
  { name: 'zero', type: 'number', value: 0, key: '0' },
  { name: 'minus zero', type: 'number', value: -0, key: '0' },
  { name: 'no number', type: 'number', value: Number.NaN, key: null },
  { name: 'an endless number', type: 'number', value: Number.POSITIVE_INFINITY, key: null },
];

const NOTHING: KeyCase[] = (['email', 'phone', 'url', 'text', 'number'] as const).map((type) => ({
  name: 'no value',
  type,
  value: null,
  key: null,
}));

const WRONG_TYPE: KeyCase[] = [
  { name: 'a number in place of a text', type: 'email', value: 12345, key: null },
  { name: 'a list in place of a text', type: 'email', value: ['anna@example.com'], key: null },
  { name: 'a number in place of a text', type: 'phone', value: 12125550123, key: null },
  { name: 'a boolean in place of a text', type: 'url', value: true, key: null },
  {
    name: 'money in place of a text',
    type: 'url',
    value: { amount: 1050, currency: 'EUR' },
    key: null,
  },
  { name: 'a number in place of a text', type: 'text', value: 12345, key: null },
  { name: 'a list in place of a text', type: 'text', value: ['Anna', 'Visser'], key: null },
  { name: 'a text in place of a number', type: 'number', value: '1042', key: null },
  { name: 'a boolean in place of a number', type: 'number', value: true, key: null },
  { name: 'nothing defined', type: 'text', value: undefined, key: null },
];

/** The thirteen types that are no match type, each with a value it may hold. */
const OTHER_TYPES: KeyCase[] = (
  [
    ['longText', 'Prefers a call in the morning'],
    ['money', { amount: 1050, currency: 'EUR' }],
    ['date', '2026-12-21'],
    ['dateTime', '2026-12-21T09:30:00.000Z'],
    ['boolean', true],
    ['choice', 'option-1'],
    ['multiChoice', ['option-1', 'option-2']],
    ['reference', '0192f0c1-2b3c-7d4e-8f50-61728394a5b6'],
    ['user', '0192f0c1-2b3c-7d4e-8f50-61728394a5b7'],
    ['multiReference', ['0192f0c1-2b3c-7d4e-8f50-61728394a5b6']],
    ['attachment', ['0192f0c1-2b3c-7d4e-8f50-61728394a5b8']],
    ['orgUnit', '0192f0c1-2b3c-7d4e-8f50-61728394a5b9'],
    ['legalEntity', '0192f0c1-2b3c-7d4e-8f50-61728394a5ba'],
  ] as const
).map(([type, value]) => ({ name: 'no match type', type, value, key: null }));

export const KEY_CASES: readonly KeyCase[] = [
  ...EMAIL,
  ...PHONE,
  ...URL_CASES,
  ...TEXT,
  ...NUMBER,
  ...NOTHING,
  ...WRONG_TYPE,
  ...OTHER_TYPES,
];

/** Every field type, and whether a match rule may name it. */
export const MATCH_TYPES: Readonly<Record<FieldTypeKey, boolean>> = {
  text: true,
  longText: false,
  number: true,
  money: false,
  date: false,
  dateTime: false,
  boolean: false,
  choice: false,
  multiChoice: false,
  reference: false,
  user: false,
  email: true,
  phone: true,
  url: true,
  multiReference: false,
  attachment: false,
  orgUnit: false,
  legalEntity: false,
};
