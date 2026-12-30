// @vitest-environment node
// Q41.1024: over generated results with odd addresses and numbers, the same on every run, no plain
// one stands in a request, an error or an exception: as it is, percent-encoded, escaped or in base64.
import { inspect } from 'node:util';
import { expect, it } from 'vitest';
import { wire } from '../src/index.ts';
import type { SendResultsInput, WireOperations, WireRequest, WireResult } from '../src/wire.ts';
import { BASE_CONTEXT } from './fixtures.ts';
import { mulberry32 } from './random.ts';

const COUNT = 2_400;
const random = mulberry32(41_1024);
const whole = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
const pick = <T>(items: readonly T[]): T => items[whole(0, items.length - 1)] as T;
const text = (signs: string, length: number) =>
  Array.from({ length }, () => pick([...signs])).join('');

const { sendResults } = wire.operations as Required<WireOperations>;

// ---------- the results ----------

const LATIN = 'abcdefghijklmnopqrstuvwxyz';
const LETTERS = [
  LATIN,
  LATIN.toUpperCase(),
  'äöüßéñ',
  'яблоко',
  '山田太郎',
  'أحمد',
  `${LATIN}0123+._`,
];
const BLANKS = ['', '', ' ', '\t', '\u00a0', '\n'];

function email(): string {
  const local = `${text(pick(LETTERS), 6)}${pick(BLANKS)}${text(pick(LETTERS), 6)}`;
  const at = pick(['@', '@', '@', '@', '', '@@', ' @ ', '＠']);
  const host = pick([
    'example.com',
    'Example.COM',
    'bücher.example',
    '例え.example',
    "o'x.example",
  ]);
  const address = `${pick(BLANKS)}${local}${at}${host}${pick(BLANKS)}`;
  return pick([address, address, address, `"${local}" <${address}>`]);
}

function phone(): string {
  const d = `${whole(1, 9)}${text('0123456789', whole(9, 13))}`;
  return pick([
    `+${d}`,
    `+${d}`,
    `+${d}`,
    d,
    `00${d}`,
    ` +${d} `,
    `++${d}`,
    `+${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5)}`,
    `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`,
    d.replace(/[0-9]/g, (sign) => String.fromCharCode(0x660 + Number(sign))),
  ]);
}

const some = <T>(make: () => T): T | null => (random() < 0.8 ? make() : null);
const reference = () => `x${text(`${LATIN}._:-`, whole(5, 40))}`;

/** Now and then someone puts an address or a number where an id belongs. */
function idFor(person: { email: string | null; phone: string | null }): string {
  const wrong = [person.email, person.phone].filter((x) => x !== null && /[^0-9]/.test(x));
  return random() < 0.1 && wrong.length > 0 ? (pick(wrong) as string) : reference();
}

function generated(i: number): WireResult {
  const person = { email: some(email), phone: some(phone) };
  return {
    key: `res_${i}`,
    kind: pick(['qualified', 'won', 'qualified', 'won', 'lost']),
    at: new Date(Date.parse(BASE_CONTEXT.now) - whole(-2, 95) * 86_400_000).toISOString(),
    valueMinor: some(() => whole(0, 1_000_000)),
    currency: some(() => pick(['USD', 'EUR'])),
    clickIds: random() < 0.5 ? { li_fat_id: idFor(person), gclid: person.email ?? 'g' } : {},
    platformLeadId: random() < 0.5 ? idFor(person) : null,
    consent: pick(['granted', 'unknown']),
    ...person,
  };
}

// ---------- the search ----------

/** The middle of the base64 of `value`, for each place it can start at within three bytes. */
function base64Of(value: string): string[] {
  const bytes = Buffer.from(value);
  return [0, 1, 2].flatMap((before) => {
    const all = Buffer.concat([Buffer.alloc(before), bytes])
      .toString('base64')
      .replace(/=+$/, '');
    // The first and the last signs hold bits of the neighbours.
    const inner = all.slice(before === 0 ? 0 : 4, all.length - 1);
    return [inner, inner.replaceAll('+', '-').replaceAll('/', '_')];
  });
}

const escaped = (value: string) =>
  [...JSON.stringify(value).slice(1, -1)]
    .flatMap((c) => (c > '~' ? c.split('') : [c]))
    .map((c) => (c > '~' ? `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}` : c))
    .join('');

/** Everything by which a reader could know the address or the number. */
function plainForms(value: string | null): string[] {
  if (value === null) return [];
  const parts = /[@＠]/.test(value) ? value.split(/[@＠]+/).slice(0, 1) : [];
  const digits = value.replace(/[^0-9]/g, '');
  const values = [value, value.trim(), value.replace(/\s/g, ''), ...parts];
  if (digits.length >= 9) values.push(digits);
  const long = values.flatMap((v) => [v, v.toLowerCase()]).filter((v) => v.trim().length >= 6);
  return [...new Set(long)];
}
const written = (value: string) => [
  value,
  encodeURIComponent(value),
  encodeURI(value),
  JSON.stringify(value).slice(1, -1),
  escaped(value),
];

/** The first plain value in `place`, or null. */
function findPlain(place: string, result: WireResult): string | null {
  const lower = place.toLowerCase();
  for (const value of [...plainForms(result.email), ...plainForms(result.phone)]) {
    if (written(value).some((form) => lower.includes(form.toLowerCase()))) return value;
    if (base64Of(value).some((form) => place.includes(form))) return value;
  }
  return null;
}

const placeOf = ({ url, headers, body }: WireRequest) =>
  [url, ...Object.entries(headers).flat(), String(body ?? '')].join('\n');

// ---------- the tests ----------

const results = Array.from({ length: COUNT }, (_, i) => generated(i));
const batches: SendResultsInput[] = [];
for (let i = 0; i < COUNT; i += wire.maxResults) {
  batches.push({ conversionId: '104012', results: results.slice(i, i + wire.maxResults) });
}

it('the search finds a plain value in each form', () => {
  let looked = 0;
  for (const result of results.slice(0, 300)) {
    for (const value of [result.email, result.phone]) {
      if (value === null || plainForms(value).length === 0) continue;
      for (const form of written(value)) expect(findPlain(`<${form}>`, result)).not.toBeNull();
      for (const before of ['', 'a', 'ab', 'abc']) {
        const inside = Buffer.from(`${before}${value}zzz`).toString('base64');
        expect(findPlain(inside, result)).not.toBeNull();
      }
      looked += 1;
    }
  }
  expect(looked).toBeGreaterThan(300);
});

it('no request holds a plain address or number', () => {
  let found = 0;
  let sent = 0;
  let hashed = 0;
  for (const batch of batches) {
    const together = placeOf(sendResults.build(BASE_CONTEXT, batch));
    for (const result of batch.results) {
      const alone = placeOf(sendResults.build(BASE_CONTEXT, { ...batch, results: [result] }));
      if (alone.includes(result.key)) sent += 1;
      if (/SHA256_(EMAIL|PHONE)/.test(alone)) hashed += 1;
      if (findPlain(alone, result) !== null || findPlain(together, result) !== null) found += 1;
    }
  }
  console.log(`Plain personal data in a request: ${found} of ${COUNT}`);
  expect(found).toBe(0);
  // Not empty requests: most are sent, most of them with a hash.
  expect(sent).toBeGreaterThan(COUNT / 2);
  expect(hashed).toBeGreaterThan(COUNT / 3);
});

// Two cases for the time: each reads half of the results in every status, 14,400 answers together.
const HALF = COUNT / 2;
it.each([
  { title: 'no answer read holds one, whatever LinkedIn repeats', part: results.slice(0, HALF) },
  { title: 'nor does one to the other half of the results', part: results.slice(HALF) },
])('$title', ({ part }) => {
  let named = 0;
  for (const result of part) {
    const input = { conversionId: '104012', results: [result] };
    const body = String(sendResults.build(BASE_CONTEXT, input).body);
    // Without blanks, as LinkedIn wants them: a text with blanks is no address any more.
    const said = `${result.email?.replace(/\s/g, '').replace('＠', '@')} ${result.phone}`;
    const item = `{field=${said}, batchIndex=0, type=BAD, message=Not valid: ${said} in ${body}}`;
    for (const status of [200, 201, 400, 408, 422, 500]) {
      const message = `Validation failed because [${item}]`;
      const answer = { code: said, message, errorDetails: said };
      const read = sendResults.parse(BASE_CONTEXT, input, {
        status,
        headers: {},
        body: new TextEncoder().encode(JSON.stringify(answer)),
      });
      if (status === 400 && read.ok) named += 1;
      const place = inspect(read, { depth: null });
      const plain = readable(result).some((form) => place.includes(form));
      expect(plain ? place : '').toBe('');
    }
  }
  expect(part).toHaveLength(HALF);
  expect(named).toBeGreaterThan(HALF / 2);
});

/** What the masking promises to know: a whole address, and seven digits or more in a row. */
function readable({ email: address, phone: number }: WireResult): string[] {
  const plain = address?.replace(/\s/g, '').replace('＠', '@') ?? '';
  const digits = number?.replace(/[^0-9]/g, '') ?? '';
  return [
    ...(plain.includes('@') ? [plain, plain.split('@')[0] as string] : []),
    ...(digits.length >= 7 ? [digits, number as string] : []),
  ];
}

it('no exception holds one', () => {
  let thrown = 0;
  for (const result of results) {
    const plain = [result.email, result.phone].filter((x) => x !== null);
    for (const value of plain) {
      const one = { conversionId: '104012', results: [result] };
      for (const wrong of [
        { ...one, conversionId: value },
        { ...one, results: [{ ...result, key: value }] },
        { ...one, results: [{ ...result, at: value }] },
      ]) {
        try {
          sendResults.build(BASE_CONTEXT, wrong);
        } catch (error) {
          thrown += 1;
          expect(findPlain(inspect(error), result)).toBeNull();
        }
      }
    }
  }
  expect(thrown).toBeGreaterThan(COUNT * 3);
});
