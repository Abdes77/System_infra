// The rules T1 to T14 of `applyTransform`, one test per case. `transforms.test.ts` (happy-dom)
// and `transforms.node.test.ts` (node) both call this, so the two environments run the same
// cases; each test first asserts its environment. A title starts with the kind of the transform.
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { DATE_SHAPES, dateReadings, dateTimeReadings, TIME_JOINERS } from '../src/shapes.ts';
import { applyTransform, type TransformContext, type TransformResult } from '../src/transforms.ts';
import type { IntakeValue, OptionRef, RowIssue, Transform } from '../src/types.ts';

interface Case {
  /** Without the kind, which the test's title starts with. */
  title: string;
  transform: Transform;
  text: string;
  result: TransformResult;
  context?: TransformContext;
}

const CASES: Case[] = [];
const add = (
  transform: Transform,
  title: string,
  text: string,
  result: TransformResult,
  context?: TransformContext,
) => CASES.push({ transform, title, text, result, ...(context && { context }) });

const is = (value: IntakeValue): TransformResult => ({ value });
/** An issue about the whole text, unless another is given. */
const no = (issue: RowIssue['code'], text: string): TransformResult => ({ issue, text });

// ---- T1, T2

const text: Transform = { kind: 'text' };
add(text, 'is trimmed, its inner white space kept', ' \t Anna \n  Berg\u00a0', is('Anna \n  Berg'));
add(text, 'without a limit has any length', 'x'.repeat(100_000), is('x'.repeat(100_000)));
add({ kind: 'text', maxLength: 5 }, 'as long as the limit is kept', ' 12345 ', is('12345'));
add(
  { kind: 'text', maxLength: 5 },
  'over the limit is not cut',
  '123456',
  no('too_long', '123456'),
);
add(
  { kind: 'text', maxLength: 5 },
  'the limit counts UTF-16 units',
  '\u{1f600}'.repeat(3),
  no('too_long', '\u{1f600}'.repeat(3)),
);

for (const [source, first, last] of [
  ['Berg, Anna', 'Anna', 'Berg'],
  ['von Berg, Anna, PhD', 'Anna, PhD', 'von Berg'],
  ['Anna Berg', 'Anna', 'Berg'],
  ['Anna  Maria Berg', 'Anna  Maria', 'Berg'],
  ['Ludwig van der Berg', 'Ludwig', 'van der Berg'],
  ['Maria DE LA Cruz', 'Maria', 'DE LA Cruz'],
  ['von Berg', 'von', 'Berg'],
  ['Anna', 'Anna', null],
  ['Berg,', null, 'Berg'],
  [', Anna', 'Anna', null],
  [',', null, null],
] as const) {
  const shown = JSON.stringify(source);
  const given = (name: string | null) => (name === null ? null : is(name));
  add({ kind: 'name_part', part: 'first' }, `the first name of ${shown}`, source, given(first));
  add({ kind: 'name_part', part: 'last' }, `the last name of ${shown}`, source, given(last));
}

// ---- T3

const EMAILS: [title: string, source: string, address: string | null][] = [
  // The texts of packages/server/test/inbox/leads-resolve.test.ts, with its answers.
  ['the inbox: trimmed, in lower case', '  Ada@Example.TEST ', 'ada@example.test'],
  ['the inbox: no address', 'not an address', null],
  ['the inbox: a key in capitals', 'B@x.test', 'b@x.test'],
  ['the inbox: a key in lower case', 'b@x.test', 'b@x.test'],
  ['the longest', `${'a'.repeat(247)}@x.test`, `${'a'.repeat(247)}@x.test`],
  ['one sign too long', `${'a'.repeat(248)}@x.test`, null],
  ['two at signs', 'a@b@x.test', null],
  ['no dot after the sign', 'a.b@test', null],
  ['a dot only at the end of the host', 'a@test.', null],
  ['a dot only at the start of the host', 'a@.test', null],
  ['two addresses', 'a@x.test; b@x.test', null],
];
for (const [title, source, address] of EMAILS) {
  const refused = no('invalid_email', source.trim());
  add({ kind: 'email' }, title, source, address === null ? refused : is(address));
  const user = address === null ? refused : is({ user: { by: 'email', key: address } });
  add({ kind: 'user', by: 'email' }, `by email, ${title}`, source, user);
}
add(
  { kind: 'user', by: 'sourceId' },
  'by the id of the source, as it is written',
  ' U-17 ',
  is({ user: { by: 'sourceId', key: 'U-17' } }),
);

for (const [title, source, value] of [
  [
    'a full address stays as it is written',
    'HTTPS://Example.com/Å?q=1',
    'HTTPS://Example.com/Å?q=1',
  ],
  ['http is kept', 'http://example.com', 'http://example.com'],
  ['without a scheme it gets one', 'www.example.com/a', 'https://www.example.com/a'],
  ['a host with a port is no scheme', 'example.com:8080/a', 'https://example.com:8080/a'],
  ['a host with other letters', 'räksmörgås.se', 'https://räksmörgås.se'],
  ['an IP address', 'http://192.0.2.10/a', 'http://192.0.2.10/a'],
  ['a user in a full address', 'https://a@example.com/', 'https://a@example.com/'],
  ['the longest with its scheme', `x.se/${'a'.repeat(1987)}`, `https://x.se/${'a'.repeat(1987)}`],
  ['too long with its scheme', `x.se/${'a'.repeat(1988)}`, null],
  ['white space', 'example.com/a b', null],
  ['a host without a dot', 'http://localhost', null],
  ['a host that only ends with a dot', 'example.', null],
  ['another scheme', 'ftp://example.com', null],
  ['a script', 'javascript:alert(1)', null],
  ['a scheme without slashes', 'mailto:anna@example.com', null],
  ['an e-mail address', 'anna@example.com', null],
  ['a number, which a URL reads as 0.0.0.5', '5', null],
  ['a decimal number, which a URL reads as 12.0.0.5', '12.5', null],
  ['a day, which a URL reads as an IP address', '05.06.2024', null],
  ['a path, which a URL reads as the host about.html', '/about.html', null],
  ['an address that starts with its slashes', '//example.com/a', null],
  ['a folder on a server', '\\\\server.local\\share', null],
  ['what no URL is', 'https://exa mple', null],
] as const) {
  add({ kind: 'url' }, title, source, value === null ? no('invalid_url', source) : is(value));
}

// ---- T4

const PHONES: [title: string, source: string, country: string | undefined, value: string | null][] =
  [
    // The texts of packages/server/test/inbox/leads-resolve.test.ts, with its answers.
    ['the inbox: with signs', '+1 (512) 555-0100', undefined, '+15125550100'],
    ['the inbox: E.164', '+15125550100', undefined, '+15125550100'],
    ['the inbox: with spaces', '+1 512 555 0100', undefined, '+15125550100'],
    ['the inbox: two zeros are a plus', '0044 20 7946 0958', undefined, '+442079460958'],
    ['the inbox: no country code', '512 555 0100', undefined, null],
    ['the inbox: too short', '+1 555', undefined, null],
    ['a number of the default country', '070-123 45 67', 'SE', '+46701234567'],
    ['an American number', '(512) 555-0100', 'US', '+15125550100'],
    ['the same number is none elsewhere', '(512) 555-0100', 'SE', null],
    ['its own code goes before the default country', '+44 20 7946 0958', 'SE', '+442079460958'],
    ['two zeros go before the default country', '0044 20 7946 0958', 'SE', '+442079460958'],
    ['the inbox: too short with a default country', '+1 555', 'SE', null],
    ['two numbers in one cell', '070-123 45 67, 070-765 43 21', 'SE', null],
    ['a country that is none', '070-123 45 67', 'XX', null],
    ['a country that is none, with a code', '+46 70 123 45 67', 'XX', '+46701234567'],
    ['a word', 'none', 'SE', null],
    ['40 signs', `070-123 45 67${' '.repeat(26)}.`, 'SE', '+46701234567'],
    ['41 signs', `070-123 45 67${' '.repeat(27)}.`, 'SE', null],
  ];
for (const [title, source, country, value] of PHONES) {
  const result = value === null ? no('invalid_phone', source) : is(value);
  const transform = { kind: 'phone', ...(country && { defaultCountry: country }) } as const;
  add(transform, title, source, result);
}
const seen = { defaultCountry: 'SE' };
add({ kind: 'phone' }, 'the default of the context', '070-123 45 67', is('+46701234567'), seen);
add(
  { kind: 'phone', defaultCountry: 'US' },
  'the country of the plan goes before the context',
  '512 555 0100',
  is('+15125550100'),
  seen,
);

// ---- T5

const point = { decimal: '.', thousands: ',' } as const;
const comma = { decimal: ',', thousands: ' ' } as const;
for (const [title, signs, source, value] of [
  ['a decimal point and grouping', point, '1,234,567.89', 1234567.89],
  ['a decimal comma and spaces', comma, '1 234,5', 1234.5],
  ['a no-break space groups too', comma, '1\u00a0234', 1234],
  ['no grouping although the plan has a sign', point, '1234.5', 1234.5],
  ['no sign for grouping in the plan', { decimal: '.' }, '-0.25', -0.25],
  ['a minus sign', { decimal: '.' }, '\u22125', -5],
  ['brackets are negative', point, '(1,000)', -1000],
  ['zero has no sign', { decimal: '.' }, '-0.00', 0],
  ['the largest', { decimal: '.' }, '9007199254740991', 9007199254740991],
  ['the smallest', { decimal: '.' }, '-9007199254740991', -9007199254740991],
] as const) {
  add({ kind: 'number', ...signs }, title, source, is(value));
}
for (const [title, signs, source, code] of [
  ['beyond the largest', { decimal: '.' }, '9007199254740992', 'out_of_range'],
  ['beyond the smallest', { decimal: '.' }, '-9007199254740992', 'out_of_range'],
  ['the other signs', point, '1.234,5', 'invalid_number'],
  ['grouping the plan does not name', { decimal: '.' }, '1,234', 'invalid_number'],
  ['a group of two', point, '12,34', 'invalid_number'],
  ['a leading zero', { decimal: '.' }, '0123', 'invalid_number'],
  ['an exponent', { decimal: '.' }, '1e5', 'invalid_number'],
  ['a per cent sign', { decimal: '.' }, '5 %', 'invalid_number'],
  ['a word', { decimal: '.' }, 'Infinity', 'invalid_number'],
  ['65 digits', { decimal: '.' }, '1'.repeat(65), 'invalid_number'],
  ['a sign for grouping no number has', { decimal: '.', thousands: '_' }, '5', 'invalid_number'],
] as const) {
  add({ kind: 'number', ...signs }, title, source, no(code, source));
}

// ---- T6, T7

const fixed = (currency: string, signs: typeof point | typeof comma = point): Transform => ({
  kind: 'money',
  ...signs,
  currency: { fixed: currency },
});
const byColumn: Transform = { kind: 'money', ...point, currency: { column: 'Currency' } };
const money = (amount: number, currency: string) => is({ amount, currency });

add(fixed('SEK', comma), 'two digits', '1 234,50', money(123450, 'SEK'));
add(fixed('JPY'), 'no digits', '1,234', money(1234, 'JPY'));
add(fixed('KWD'), 'three digits', '1.234', money(1234, 'KWD'));
add(fixed('USD'), 'fewer decimals than the currency has', '5.5', money(550, 'USD'));
add(fixed('USD'), 'no floating point: 1.005', '1.005', money(101, 'USD'));
add(fixed('USD'), 'an exact half goes up', '0.125', money(13, 'USD'));
add(fixed('USD'), 'an exact half below zero goes down', '-0.125', money(-13, 'USD'));
add(fixed('JPY'), 'an exact half of a currency without digits', '2.5', money(3, 'JPY'));
add(fixed('JPY'), 'the same below zero', '-2.5', money(-3, 'JPY'));
add(fixed('KWD'), 'an exact half of a currency with three digits', '1.0005', money(1001, 'KWD'));
add(fixed('KWD'), 'the same in brackets', '(1.0005)', money(-1001, 'KWD'));
add(fixed('USD'), 'just under a half', '0.12499999999999999999999', money(12, 'USD'));
add(fixed('USD'), 'a small negative amount is 0, not -0', '-0.001', money(0, 'USD'));
add(fixed('USD'), 'brackets around the sign', '($5.50)', money(-550, 'USD'));
add(fixed('GBP'), 'a minus before the sign', '-£5.00', money(-500, 'GBP'));
add(fixed('USD'), 'the largest', '90071992547409.91', money(9007199254740991, 'USD'));
add(
  fixed('USD'),
  'beyond the largest',
  '90071992547409.92',
  no('out_of_range', '90071992547409.92'),
);
add(
  fixed('USD'),
  'beyond the smallest',
  '-90071992547409.92',
  no('out_of_range', '-90071992547409.92'),
);
for (const source of ['five', '1.234,50', '€', 'USD', '100 EUR EUR', '1'.repeat(65)]) {
  add(fixed('EUR'), `${source} is no amount`, source, no('invalid_money', source));
}

for (const [title, transform, source, cell, value] of [
  ['agree: € under EUR', fixed('EUR'), '€100', undefined, 'EUR'],
  ['agree: a code under the same code', fixed('SEK'), '100 SEK', undefined, 'SEK'],
  ['agree: $ under CAD', fixed('CAD'), '$100', undefined, 'CAD'],
  ['agree: kr under NOK', fixed('NOK'), '100 kr', undefined, 'NOK'],
  ['agree: :- under SEK', fixed('SEK'), '100:-', undefined, 'SEK'],
  ['agree: ¥ beside CNY', byColumn, '¥100', 'CNY', 'CNY'],
  ['agree: the cell in lower case', byColumn, '100', ' usd ', 'USD'],
  ['agree: a sign in the cell', byColumn, '100', '€', 'EUR'],
  ['agree: a sign beside its code', byColumn, '€100', 'EUR', 'EUR'],
  ['empty cell: a clear sign decides', byColumn, '€100', ' ', 'EUR'],
  ['empty cell: a code decides', byColumn, 'GBP 100', null, 'GBP'],
  ['empty cell: the default without a mark', byColumn, '100', undefined, 'SEK'],
  ['empty cell: the default for kr', byColumn, '100 kr', null, 'SEK'],
] as const) {
  add(transform, title, source, money(10_000, value), {
    defaultCurrency: 'SEK',
    ...(cell !== undefined && { currencyCell: cell }),
  });
}
for (const [title, transform, source, cell, wrong, defaultCurrency] of [
  ['disagree: € beside USD', byColumn, '€100', 'USD', '€100', 'EUR'],
  ['disagree: € under SEK', fixed('SEK'), '€100', undefined, '€100', 'EUR'],
  ['disagree: a code under another code', fixed('SEK'), '100 USD', undefined, '100 USD', 'SEK'],
  ['disagree: $ under EUR', fixed('EUR'), '$100', undefined, '$100', 'USD'],
  ['disagree: kr beside EUR', byColumn, '100 kr', 'eur', '100 kr', 'SEK'],
  ['disagree: $ with the default SEK', byColumn, '$100', '', '$100', 'SEK'],
  ['a cell that is no currency', byColumn, '100', ' crowns ', 'crowns', 'SEK'],
  ['a cell with a sign of several currencies', byColumn, '100', '$', '$', 'USD'],
  ['no default', byColumn, '100', null, '100', undefined],
  ['a sign of several currencies and no default', byColumn, '$100', null, '$100', undefined],
  ['a default that is no currency', byColumn, '100', null, '100', 'XXQ'],
  ['a fixed code that is no currency', fixed('XXQ'), '100', 'USD', '100', 'USD'],
] as const) {
  add(transform, title, source, no('unknown_currency', wrong), {
    ...(defaultCurrency !== undefined && { defaultCurrency }),
    ...(cell !== undefined && { currencyCell: cell }),
  });
}

// ---- T8, T9

for (const [format, source, value] of [
  ['dd/MM/yyyy', '05/06/2024', '2024-06-05'],
  ['MM/dd/yyyy', '05/06/2024', '2024-05-06'],
  ['dd.MM.yyyy', '5.6.2024', '2024-06-05'],
  ['yyyy-MM-dd', ' 2024-02-29 ', '2024-02-29'],
  ['yyyyMMdd', '20240605', '2024-06-05'],
  ['dd-MM-yy', '05-06-49', '2049-06-05'],
  ['dd-MM-yy', '05-06-50', '1950-06-05'],
  ['dd-MM-yy', '05-06-00', '2000-06-05'],
  ['yyyy-MM-dd', '1000-01-01', '1000-01-01'],
  ['yyyy-MM-dd', '9999-12-31', '9999-12-31'],
  ['d MMM yyyy', '5 Mar 2024', '2024-03-05'],
  ['d MMM yyyy', '5 OKTOBER 2024', '2024-10-05'],
  ['d MMM yyyy', '5 maj. 2024', '2024-05-05'],
  ['MMM d, yyyy', 'Sept. 5, 2024', '2024-09-05'],
  ['d MMMM yyyy', '5 juni 2024', '2024-06-05'],
  ['d.MMM.yyyy', '5.Jun.2024', '2024-06-05'],
  ["'den' d MMM yyyy", 'den 5 juni 2024', '2024-06-05'],
  ["yyyy-MM-dd'Z'", '2024-06-05Z', '2024-06-05'],
  // A time and an offset change nothing.
  ["yyyy-MM-dd'T'HH:mm:ss", '2024-06-05T23:30:00-05:00', '2024-06-05'],
  ["yyyy-MM-dd'T'HH:mm:ss", '2024-06-05T00:30:00.123+14:00', '2024-06-05'],
  ['dd/MM/yyyy HH:mm', '05/06/2024 23:59', '2024-06-05'],
  ['HH:mm dd-MM-yyyy', '14:30 05-06-2024', '2024-06-05'],
] as const) {
  add({ kind: 'date', format }, `${source} as ${format}`, source, is(value));
}
for (const [title, format, source] of [
  ['one letter is no month: M', 'd MMM yyyy', '5 M 2024'],
  ['one letter is no month: J', 'd MMM yyyy', '5 J 2024'],
  ['one letter is no month under MMMM', 'd MMMM yyyy', '5 M 2024'],
  ['two letters are no month', 'd MMM yyyy', '5 Ma 2024'],
  ['a month inside a word', 'd MMM yyyy', '5 Marx 2024'],
  ['two digits are no year under yyyy', 'yyyy-MM-dd', '24-06-05'],
  ['two digits at the end neither', 'dd/MM/yyyy', '05/06/24'],
  ['a year under 1000', 'yyyy-MM-dd', '0999-01-01'],
  ['a year of five digits', 'dd/MM/yyyy', '05/06/20245'],
  ['four digits under yy', 'dd/MM/yy', '05/06/2024'],
  ['one digit is no year under yy', 'yy-MM-dd', '5-6-24'],
  ['a day no calendar has', 'yyyy-MM-dd', '2023-02-29'],
  ['a month no calendar has', 'dd/MM/yyyy', '05/13/2024'],
  ['digits without signs and one too few', 'yyyyMMdd', '2024115'],
  ['a time the pattern does not have', 'yyyy-MM-dd', '2024-06-05 10:00'],
  ['an offset the pattern has no time for', 'yyyy-MM-dd', '2024-06-05Z'],
  ['something after it', 'yyyy-MM-dd', '2024-06-05 x'],
  ['over 64 signs', 'd MMM yyyy', `5 Jun ${' '.repeat(60)}2024`],
  ['a word', 'yyyy-MM-dd', 'yesterday'],
  ['a pattern that throws', 'yyyy-MM-dd n', '2024-06-05'],
  ['a pattern that warns', 'YYYY-MM-DD', '2024-06-05'],
  ['a pattern without a day', 'yyyy-MM', '2024-06'],
] as const) {
  add({ kind: 'date', format }, title, source, no('invalid_date', source));
}

// ---- T8, T10

const PLAIN = 'yyyy-MM-dd HH:mm';
const FULL = "yyyy-MM-dd'T'HH:mm:ss";
for (const [title, zone, format, source, value] of [
  ['summer time', 'Europe/Stockholm', PLAIN, '2024-06-05 10:00', '2024-06-05T08:00:00.000Z'],
  ['winter time', 'Europe/Stockholm', PLAIN, '2024-01-05 10:00', '2024-01-05T09:00:00.000Z'],
  ['twice: Stockholm', 'Europe/Stockholm', PLAIN, '2024-10-27 02:30', '2024-10-27T00:30:00.000Z'],
  ['skipped: Stockholm', 'Europe/Stockholm', PLAIN, '2024-03-31 02:30', '2024-03-31T01:30:00.000Z'],
  ['twice: New York', 'America/New_York', PLAIN, '2024-11-03 01:30', '2024-11-03T05:30:00.000Z'],
  ['skipped: New York', 'America/New_York', PLAIN, '2024-03-10 02:30', '2024-03-10T07:30:00.000Z'],
  ['a skipped day: Apia', 'Pacific/Apia', PLAIN, '2011-12-30 10:00', '2011-12-30T20:00:00.000Z'],
  ['before a change', 'Europe/Stockholm', PLAIN, '2024-03-31 01:59', '2024-03-31T00:59:00.000Z'],
  ['after a change', 'Europe/Stockholm', PLAIN, '2024-03-31 03:00', '2024-03-31T01:00:00.000Z'],
  ['after both', 'Europe/Stockholm', PLAIN, '2024-10-27 03:00', '2024-10-27T02:00:00.000Z'],
  [
    'an offset with seconds',
    'Africa/Monrovia',
    PLAIN,
    '1960-06-05 10:00',
    '1960-06-05T10:44:30.000Z',
  ],
  [
    'a zone with half an hour',
    'Asia/Kolkata',
    PLAIN,
    '2024-06-05 10:00',
    '2024-06-05T04:30:00.000Z',
  ],
  [
    'midnight without a time',
    'America/New_York',
    'dd/MM/yyyy',
    '05/06/2024',
    '2024-06-05T04:00:00.000Z',
  ],
  ['own Z', 'America/New_York', FULL, '2024-06-05T10:00:00Z', '2024-06-05T10:00:00.000Z'],
  [
    'own Z and a quoted Z',
    'America/New_York',
    `${FULL}'Z'`,
    '2024-06-05T10:00:00Z',
    '2024-06-05T10:00:00.000Z',
  ],
  ['own offset', 'America/New_York', FULL, '2024-06-05T10:00:00+02:00', '2024-06-05T08:00:00.000Z'],
  [
    'own offset of four digits',
    'UTC',
    FULL,
    '2024-06-05T10:00:00-0330',
    '2024-06-05T13:30:00.000Z',
  ],
  [
    'own offset of two digits',
    'Asia/Tokyo',
    PLAIN,
    '2024-06-05 10:00+01',
    '2024-06-05T09:00:00.000Z',
  ],
  ['the largest offset', 'UTC', FULL, '2024-06-05T10:00:00+14:00', '2024-06-04T20:00:00.000Z'],
  ['a fraction', 'UTC', FULL, '2024-06-05T10:00:00.5', '2024-06-05T10:00:00.500Z'],
  [
    'a long fraction is cut',
    'UTC',
    FULL,
    '2024-06-05T10:00:59.9999999Z',
    '2024-06-05T10:00:59.999Z',
  ],
  [
    'a fraction with a comma and an offset',
    'UTC',
    FULL,
    '2024-06-05T10:00:00,25+01:00',
    '2024-06-05T09:00:00.250Z',
  ],
  [
    'dots in the time are no fraction',
    'UTC',
    'dd.MM.yyyy HH.mm.ss',
    '05.06.2024 14.30.05',
    '2024-06-05T14:30:05.000Z',
  ],
  [
    'a year at the end is no offset',
    'UTC',
    'HH:mm dd-MM-yyyy',
    '14:30 05-06-2024',
    '2024-06-05T14:30:00.000Z',
  ],
  ['AM and PM', 'UTC', 'MM/dd/yyyy h:mm a', '06/05/2024 12:05 am', '2024-06-05T00:05:00.000Z'],
  [
    'PM with a fraction',
    'UTC',
    'MM/dd/yyyy h:mm:ss a',
    '06/05/2024 2:30:05.12 PM',
    '2024-06-05T14:30:05.120Z',
  ],
  ['a month name', 'UTC', 'd MMM yyyy, HH:mm', '5 juni 2024, 9:05', '2024-06-05T09:05:00.000Z'],
] as const) {
  add({ kind: 'dateTime', format, zone }, `${title}, ${source}`, source, is(value));
}
for (const [title, zone, format, source] of [
  ['an offset over 14 hours', 'UTC', FULL, '2024-06-05T10:00:00+14:01'],
  ['an offset with 60 minutes', 'UTC', FULL, '2024-06-05T10:00:00+01:60'],
  ['24 hours', 'UTC', PLAIN, '2024-06-05 24:00'],
  ['60 seconds', 'UTC', FULL, '2024-06-05T10:00:60'],
  ['no time where the pattern has one', 'UTC', PLAIN, '2024-06-05'],
  ['seconds the pattern does not have', 'UTC', PLAIN, '2024-06-05 10:00:30'],
  ['13 PM', 'UTC', 'MM/dd/yyyy h:mm a', '06/05/2024 13:00 PM'],
  ['at night, which date-fns reads as AM', 'UTC', 'MM/dd/yyyy h:mm a', '06/05/2024 9:00 at night'],
  ['a zone that is none', 'Mars/Olympus', PLAIN, '2024-06-05 10:00'],
  ['a zone that is none beside an own offset', 'Mars/Olympus', PLAIN, '2024-06-05 10:00Z'],
  ['an offset as the zone', '+02:00', PLAIN, '2024-06-05 10:00'],
  ['an instant after the year 9999', 'UTC', FULL, '9999-12-31T23:00:00-05:00'],
  ['a bad pattern', 'UTC', 'yyyy-MM-dd hh:mm', '2024-06-05 10:00'],
] as const) {
  add({ kind: 'dateTime', format, zone }, title, source, no('invalid_date', source));
}

// ---- T11

const yesNo: Transform = {
  kind: 'boolean',
  trueValues: ['Ja ', 'x', '1'],
  falseValues: ['nej', '1'],
};
add(yesNo, 'a true word in any case', ' JA', is(true));
add(yesNo, 'a false word', 'Nej', is(false));
add(yesNo, 'a word of neither list', 'yes', no('invalid_boolean', 'yes'));
add(yesNo, 'a word of both lists', '1', no('invalid_boolean', '1'));

// ---- T12, T13

const id = (optionId: string): OptionRef => ({ optionId });
const fresh = (newOption: string): OptionRef => ({ newOption });
const MAP: Record<string, OptionRef> = {
  'New lead': id('new'),
  'Won!': id('won'),
  'won?': id('won'),
  C: id('c'),
  'C#': id('csharp'),
  'C++': fresh('C++'),
  '???': id('unclear'),
  'North/South': id('both'),
  'North South': id('road'),
  '10': id('ten'),
  A: id('a'),
  '-5': id('minus'),
};
const others = ['new', 'empty', 'error'] as const;
for (const [title, source, ref] of [
  ['the exact key', 'New lead', id('new')],
  ['the key in another spelling', ' new_LEAD ', id('new')],
  ['two keys that mean one option', 'WON', id('won')],
  ['an exact key among keys of one form', 'C#', id('csharp')],
  ['a new option of the plan', 'C++', fresh('C++')],
  ['an exact key without a letter', '???', id('unclear')],
  ['a letter among keys that differ by a sign', 'c', id('c')],
  ['a sign in another width', 'c\uff03', id('csharp')],
  ['a minus of another kind', '\u22125', id('minus')],
  ['a form several options share', 'north south', null],
  ['a sign no key has', 'C*', null],
  ['a grade with a plus', 'A+', null],
  ['a grade with a minus', 'A-', null],
  ['more than a number', '>10', null],
  ['a share, not a number', '10 %', null],
  ['a number without its minus', '5', null],
  ['another key without a letter', '!!!', null],
  ['a name every object has', 'constructor', null],
  ['the name of the prototype', '__proto__', null],
] as const) {
  const choice = (other: (typeof others)[number]): Transform => ({
    kind: 'choice',
    map: MAP,
    other,
  });
  if (ref !== null) {
    add(choice('error'), title, source, is({ option: ref }));
  } else {
    add(choice('error'), `${title}, other: error`, source, no('unknown_option', source));
    add(choice('empty'), `${title}, other: empty`, source, null);
    add(choice('new'), `${title}, other: new`, source, is({ option: fresh(source) }));
  }
}
const own = JSON.parse('{"__proto__":{"optionId":"own"}}') as Record<string, OptionRef>;
add(
  { kind: 'choice', map: own, other: 'error' },
  'an own key __proto__ is a key',
  '__proto__',
  is({ option: id('own') }),
);
const long = 'x'.repeat(201);
const free: Transform = { kind: 'choice', map: {}, other: 'new' };
add(free, 'a new option of 200 signs', long.slice(1), is({ option: fresh(long.slice(1)) }));
add(free, 'a new option of 201 signs', long, no('too_long', long));

const multi = (other: (typeof others)[number], separator = ';'): Transform => ({
  kind: 'multiChoice',
  separator,
  map: MAP,
  other,
});
const options = (...refs: OptionRef[]) => is({ options: refs });
add(multi('error'), 'one piece', 'New lead', options(id('new')));
add(multi('error'), 'pieces are trimmed', ' C# ; New lead ', options(id('csharp'), id('new')));
add(multi('error'), 'empty pieces and repeats', ';C#;;C#; ', options(id('csharp')));
add(multi('error'), 'two spellings of one option', 'won?;WON', options(id('won')));
add(
  multi('error'),
  'one unknown piece is the issue',
  'C#; Lost ;Gone',
  no('unknown_option', 'Lost'),
);
add(multi('empty'), 'an unknown piece left out', 'C#;Lost', options(id('csharp')));
add(multi('empty'), 'no piece left', 'Lost;Gone', null);
add(multi('empty'), 'only separators', ';;', null);
add(multi('new'), 'an unknown piece is new', 'C#;Lost', options(id('csharp'), fresh('Lost')));
add(multi('new'), 'one piece too long', `C#;${long}`, no('too_long', long));
add(
  multi('new', ' | '),
  'a separator of several signs',
  'A;B | D',
  options(fresh('A;B'), fresh('D')),
);

// ---- T14

const reference: Transform = { kind: 'reference', object: 'companies', by: 'sourceId' };
const link = (key: string) => is({ reference: { object: 'companies', key } });
add(reference, 'by the id of the source', ' 0017 ', link('0017'));
add({ ...reference, by: { column: 'Name' } }, 'by a column', 'Acme  AB', link('Acme  AB'));
add(reference, 'a text like the name of the prototype', '__proto__', link('__proto__'));

// ---- the tests

/** One readable transform of every kind. */
const ONE_OF_EACH: Transform[] = [
  text,
  { kind: 'name_part', part: 'last' },
  { kind: 'email' },
  { kind: 'url' },
  { kind: 'phone', defaultCountry: 'SE' },
  { kind: 'number', ...point },
  byColumn,
  { kind: 'date', format: 'd MMM yyyy' },
  { kind: 'dateTime', format: "yyyy-MM-dd'T'HH:mm:ss", zone: 'Europe/Stockholm' },
  yesNo,
  { kind: 'choice', map: MAP, other: 'new' },
  multi('new', ','),
  reference,
  { kind: 'user', by: 'email' },
];
const HOSTILE = [
  ...['a', '1', '@', '.', ',', '(', '+', '-', "'", ':', '\u0301', '\ufdfa', '\ud800', 'a ', 'a.'],
  ...['a@', '1,', '1.', '=1+', '\u0663', '\u202e', '\u0000', '__proto__'],
].flatMap((sign) => [sign, sign.repeat(40), sign.repeat(50_000), `1${sign.repeat(50_000)}1`]);

export function registerTransformTests(windowType: 'object' | 'undefined'): void {
  let spies: MockInstance[] = [];
  beforeEach(() => {
    spies = (['log', 'warn', 'error'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => undefined),
    );
  });
  afterEach(() => {
    const calls = spies.flatMap((spy) => spy.mock.calls);
    for (const spy of spies) spy.mockRestore();
    expect(calls).toEqual([]);
  });

  describe('one text and one transform', () => {
    for (const { title, transform, text: source, result, context } of CASES) {
      it(`${transform.kind}: ${title}`, () => {
        expect(typeof window).toBe(windowType);
        // `toStrictEqual` also tells 0 from -0.
        expect(applyTransform(transform, source, context ?? {})).toStrictEqual(result);
      });
    }
  });

  describe('every kind', () => {
    for (const transform of ONE_OF_EACH) {
      it(`${transform.kind}: a blank text is no value and no issue`, () => {
        for (const blank of ['', ' ', '\t\r\n\u00a0\u2003\ufeff', ' '.repeat(100_000)]) {
          expect(applyTransform(transform, blank, {})).toBeNull();
        }
      });
      it(`${transform.kind}: any text gives a value, an issue or nothing, in linear time`, () => {
        const context = { defaultCountry: 'US', defaultCurrency: 'USD', currencyCell: null };
        for (const hostile of HOSTILE) {
          const result = applyTransform(transform, hostile, context);
          if (result === null) continue;
          expect(Object.keys(result)).toEqual('value' in result ? ['value'] : ['issue', 'text']);
          if ('issue' in result) expect(hostile).toContain(result.text);
        }
      });
    }

    it('date: every shape the columns are detected by is read as the detection reads it', () => {
      const parts: Record<string, string> = {
        yyyy: '2024',
        yy: '24',
        MMM: 'Sept',
        MM: '9',
        dd: '05',
        d: '5',
      };
      let read = 0;
      for (const shape of DATE_SHAPES) {
        const day = shape.replace(/y+|M+|d+/g, (token) =>
          shape === 'yy-MM-dd' && token === 'MM' ? '09' : (parts[token] ?? ''),
        );
        for (const reading of dateReadings(day)) {
          read++;
          const value = [reading.year, reading.month, reading.day]
            .map((part) => String(part).padStart(2, '0'))
            .join('-');
          const { pattern } = reading;
          expect(applyTransform({ kind: 'date', format: pattern }, day, {})).toStrictEqual(
            is(value),
          );
          for (const joiner of TIME_JOINERS) {
            for (const time of ['9:05', '21:05:07.25+01', '9:05 PM', '9:05:07.25 pmZ']) {
              const cell = day + joiner.replaceAll("'", '') + time;
              const timed = dateTimeReadings(cell).find((r) => r.pattern.startsWith(pattern));
              const format = timed?.pattern ?? '';
              expect(applyTransform({ kind: 'date', format }, cell, {})).toStrictEqual(is(value));
            }
          }
        }
      }
      expect(read).toBeGreaterThanOrEqual(DATE_SHAPES.length);
    });

    it('an unknown kind gives nothing', () => {
      for (const kind of ['other', 'constructor', '__proto__']) {
        expect(applyTransform({ kind } as unknown as Transform, 'a', {})).toBeNull();
      }
    });

    it('choice: a map of 2,000 keys is indexed once', () => {
      const map = Object.fromEntries(
        Array.from({ length: 2000 }, (_, i) => [`Key ${i}`, id(`o${i}`)] as const),
      );
      const transform: Transform = { kind: 'choice', map, other: 'error' };
      const entries = vi.spyOn(Object, 'entries');
      try {
        for (let i = 0; i < 2000; i++) {
          expect(applyTransform(transform, `KEY_${i}`, {})).toStrictEqual(
            is({ option: id(`o${i}`) }),
          );
        }
        expect(entries.mock.calls.filter(([given]) => given === map)).toHaveLength(1);
      } finally {
        entries.mockRestore();
      }
    });

    it('choice: the answer shares nothing with the plan', () => {
      const transform: Transform = { kind: 'choice', map: { A: id('a') }, other: 'error' };
      const result = applyTransform(transform, 'A', {}) as { value: { option: OptionRef } };
      expect(result.value.option).not.toBe(transform.map.A);
    });
  });
}
