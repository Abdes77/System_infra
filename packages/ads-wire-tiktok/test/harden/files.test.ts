// @vitest-environment node
// The file of leads, the only answer that is unpacked: bombs, zips in zips, sizes that are a lie,
// thousands of names, and how the time grows with the length. What people wrote never stands in
// an error.
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readCsv } from '../../src/csv.ts';
import type { WireAnswer, WireLead } from '../../src/wire.ts';
import {
  answerFault,
  type BuildFixture,
  member,
  randomOf,
  response,
  SEED,
  shortest,
} from './common.ts';

console.log(`harden/files: seed ${SEED}`);

const MB = 1_048_576;
const { operation, builds } = member('listLeads');
const { ctx, input } = builds.find(({ file }) => file === 'build-file.json') as BuildFixture;
const OWN =
  'lead id,created_time,ad_id,ad_name,adgroup_id,adgroup_name,campaign_id,campaign_name,form_id,form_name';
const HEAD = `${OWN},Full name,E-mail,Message\n`;
const lineOf = (i: number, name = 'Ingrid Berg') =>
  `${7_580_000_000_000_000_000n + BigInt(i)},2026-12-20 12:18:11(UTC+00:00),1790000000000001,Ad,` +
  `1790000000000002,Group,1790000000000003,Winter,6856667798307864597,Quote,${name},` +
  `ingrid${i}@example.com,"Please call, ""soon"""\n`;
const CSV = HEAD + lineOf(1) + lineOf(2);

type Read = WireAnswer<{ items: WireLead[]; nextCursor: string | null }>;
const read = (body: Uint8Array | string): Read =>
  operation.parse(ctx, input, response(body)) as Read;

/** What came out: the number of leads or the code of the error, which quotes nothing. */
function resultOf(body: Uint8Array | string): number | string {
  const answer = read(body);
  expect(answerFault('listLeads', answer)).toBeNull();
  if (answer.ok) return answer.value.items.length;
  expect(JSON.stringify(answer.error)).not.toMatch(/ingrid|berg|example\.com|7580000/i);
  return answer.error.code;
}

const u32 = (bytes: Uint8Array, at: number, value: number) =>
  new DataView(bytes.buffer, bytes.byteOffset).setUint32(at, value, true);
const list = (zip: Uint8Array) => new DataView(zip.buffer).getUint32(zip.length - 6, true);

describe('a zip', () => {
  const good = zipSync({ 'leads.csv': strToU8(CSV) });

  it('with the file of leads is read', () => {
    expect(resultOf(good)).toBe(2);
    expect(resultOf(CSV)).toBe(2);
  });

  it('in a zip is not opened', () => {
    for (const name of ['leads.csv', 'leads.zip', 'a/b.csv']) {
      expect(resultOf(zipSync({ [name]: good }))).toBe('answer_unreadable');
      expect(resultOf(zipSync({ [name]: good }, { level: 0 }))).toBe('answer_unreadable');
      expect(resultOf(zipSync({ [name]: zipSync({ [name]: good }) }))).toBe('answer_unreadable');
    }
  });

  it('with a wrong size in any place is no list of leads', () => {
    const length = strToU8(CSV).length;
    // 20 and 24: the packed and the unpacked size in the list at the end of the zip.
    for (const place of [20, 24]) {
      for (const size of [
        0,
        1,
        length - 1,
        length + 1,
        5 * MB,
        2 ** 31,
        2 ** 32 - 2,
        2 ** 32 - 1,
      ]) {
        const zip = good.slice();
        const at = list(zip) + place;
        if (new DataView(zip.buffer).getUint32(at, true) === size) continue;
        u32(zip, at, size);
        expect(['answer_unreadable', 'too_large'], `${place}: ${size}`).toContain(resultOf(zip));
      }
    }
  });

  it('with another method, place, number of files or end is never a success with other leads', () => {
    const random = randomOf();
    const wanted = JSON.stringify(read(good));
    for (let turn = 0; turn < 4_000; turn++) {
      const zip = good.slice();
      // Half of them in the last 100 bytes, where the list is.
      const place = random(2) === 0 ? random(zip.length) : zip.length - 1 - random(100);
      zip[place] = random(256);
      const answer = read(zip);
      expect(answerFault('listLeads', answer)).toBeNull();
      // Dates, attributes and names in the zip say nothing about the leads. A changed byte of the
      // packed text can still unpack: the zip's own checksum is not in the way, so ids stay ids.
      if (answer.ok && place > list(good)) expect(JSON.stringify(answer), `${place}`).toBe(wanted);
    }
  });

  it('with thousands of names is refused at once', () => {
    const files = Object.fromEntries(
      Array.from({ length: 5_000 }, (_, i) => [`${i}-${'n'.repeat(200)}`, new Uint8Array()]),
    );
    const zip = zipSync(files);
    expect(zip.length).toBeGreaterThan(2 * MB);
    expect(resultOf(zip)).toBe('answer_unreadable');
    expect(shortest(() => read(zip), 100)).toBeLessThan(100);
    const tables = zipSync({ 'a.csv': strToU8(CSV), 'b.csv': strToU8(CSV) });
    expect(resultOf(tables)).toBe('too_large');
  });

  it('that says it holds four thousand million files does not run on', () => {
    // Its list points at itself, so that every name leads to the same one again.
    const zip = good.slice();
    zip[zip.length - 12] = 0xff;
    zip[zip.length - 11] = 0xff;
    zip[zip.length - 14] = 0xff;
    zip[zip.length - 13] = 0xff;
    expect(resultOf(zip)).toBe('answer_unreadable');
    expect(shortest(() => read(zip), 100)).toBeLessThan(100);
  });

  it('of zeros a thousand times as long stops at the limit', () => {
    const bomb = zipSync({ 'leads.csv': new Uint8Array(64 * MB).fill(0x30) }, { level: 1 });
    expect(resultOf(bomb)).toBe('too_large');
    // The same with a size that is a lie: what comes out is counted too.
    u32(bomb, list(bomb) + 24, 1_000);
    expect(resultOf(bomb)).toMatch(/^(?:too_large|answer_unreadable)$/);
    expect(shortest(() => read(bomb), 1_000)).toBeLessThan(1_000);
  });
});

// ---------- time ----------

// A file of 8 MB must not hold up the server for seconds, whatever it holds. How long that takes
// says as much about the machine as about the code, so nothing here is compared with a clock: two
// readings are taken one after the other, on the same machine, and compared with each other.

/** `unit` as often as it fits, after `start`. */
const fill = (unit: string, size: number, start = '') =>
  start + unit.repeat(Math.floor((size - start.length) / unit.length));

/** A file of leads of `size` characters. */
function rows(size: number): string {
  const lines = [HEAD];
  for (let i = 0, length = HEAD.length; length < size - 300; i++) {
    const line = lineOf(i);
    lines.push(line);
    length += line.length;
  }
  return lines.join('');
}

/** Milliseconds a run takes, over at least 100: a single short one says more about who else ran. */
function timeOf(run: () => unknown): number {
  const start = performance.now();
  for (let runs = 1; ; runs++) {
    run();
    const time = performance.now() - start;
    if (time >= 100) return time / runs;
  }
}

/**
 * How many times as long `run` takes as `other`: the shortest of up to three readings of each, in
 * turns, so that a busy machine slows both. No more turns once it is below `enough`.
 */
function ratio(run: () => unknown, other: () => unknown, enough: number): number {
  const best = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY] as [number, number];
  for (let turn = 0; turn < 3 && !(best[0] / best[1] < enough); turn++) {
    best[0] = Math.min(best[0], timeOf(run));
    best[1] = Math.min(best[1], timeOf(other));
  }
  return best[0] / best[1];
}

/**
 * One file of 4 MB against eight of half a megabyte, the same number of characters: 1 to 1.5 where
 * the work grows with the length, 8 where it grows with its square.
 */
const GROWTH = 2.5;
function growth(textOf: (size: number) => string): number {
  const [whole, part] = [strToU8(textOf(4 * MB)), strToU8(textOf(MB / 2))];
  const eight = () => {
    for (let i = 0; i < 8; i++) read(part);
  };
  return ratio(() => read(whole), eight, GROWTH);
}

/**
 * A file against one of leads of the same size: at most 1 as it is, and 8 to 10 when the parser
 * looks for the line break anew at every character (see src/csv.ts).
 */
const AGAINST_LEADS = 3;

/**
 * Leads against work that does not use the parser, on the same bytes: the text is decoded and every
 * character looked at eight times. Read as 1.1 to 2.2, also on a busy machine. A parser three times
 * slower for every file alike, which the other ratios do not see, was red in 3 of 5 runs.
 */
const AGAINST_FIXED = 3;
function fixedWork(bytes: Uint8Array): number {
  const text = new TextDecoder().decode(bytes);
  let sum = 0;
  for (let pass = 0; pass < 8; pass++) {
    for (let i = 0; i < text.length; i++) sum = (sum * 31 + text.charCodeAt(i)) | 0;
  }
  return sum;
}

describe('a long file', () => {
  it('of leads is read whole, and takes as long as its parts', () => {
    expect(resultOf(rows(8 * MB))).toBeGreaterThan(35_000);
    expect(growth(rows)).toBeLessThan(GROWTH);
  });

  it('of leads takes no longer than a fixed work on the same bytes allows', () => {
    const leads = strToU8(rows(4 * MB));
    const against = ratio(
      () => read(leads),
      () => fixedWork(leads),
      AGAINST_FIXED,
    );
    expect(against).toBeLessThan(AGAINST_FIXED);
  });

  const FILES: [string, (size: number) => string, number | string][] = [
    ['one line of commas', (size) => fill(',', size, OWN), 0],
    ['one long name of a column', (size) => fill('a', size, OWN), 0],
    ['one line without an end', (size) => fill('a', size), 'answer_incomplete'],
    ['spaces', (size) => fill(' ', size), 'answer_incomplete'],
    ['line breaks', (size) => fill('\n', size, HEAD), 0],
    ['a quote left open', (size) => fill('a', size, `${HEAD}"`), 'answer_unreadable'],
    ['quotes', (size) => fill('"', size, HEAD), 'answer_unreadable'],
    ['short lines without the columns', (size) => fill('a\n', size), 'answer_incomplete'],
  ];

  it.each(FILES)('of 8 MB with %s is no list of leads', (_name, textOf, result) => {
    expect(resultOf(textOf(8 * MB))).toBe(result);
  });

  it.each(FILES)('with %s takes as long as its parts', (_name, textOf) => {
    expect(growth(textOf)).toBeLessThan(GROWTH);
  });

  it.each(FILES)('with %s takes hardly longer than one of leads', (_name, textOf) => {
    const [file, leads] = [strToU8(textOf(2 * MB)), strToU8(rows(2 * MB))];
    const against = ratio(
      () => read(file),
      () => read(leads),
      AGAINST_LEADS,
    );
    expect(against).toBeLessThan(AGAINST_LEADS);
  });
});

describe('the reader of CSV', () => {
  it('reads what it writes, whatever the cells hold', () => {
    const random = randomOf();
    const parts = [
      'a',
      '"',
      ',',
      '\n',
      '\r\n',
      ' ',
      'é',
      '\u{1F600}',
      '\0',
      ';',
      "'",
      '\t',
      '\uFEFF',
    ];
    for (let turn = 0; turn < 3_000; turn++) {
      const width = 1 + random(4);
      const cell = () =>
        Array.from({ length: random(5) }, () => parts[random(parts.length)]).join('');
      const table = Array.from({ length: 1 + random(4) }, () =>
        // The first cell is never empty: an empty line is dropped.
        Array.from({ length: width }, (_, i) => (i === 0 ? `x${cell()}` : cell())),
      );
      const end = random(2) === 0 ? '\n' : '\r\n';
      const text = table
        .map((row) => row.map((one) => `"${one.replaceAll('"', '""')}"`).join(','))
        .join(end);
      expect(readCsv(random(2) === 0 ? text : `\uFEFF${text}${end}`), text).toEqual(table);
    }
  });
});
