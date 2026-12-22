// @vitest-environment node
// The fixtures and the table of D5 themselves: that they hold what the cases rely on. No function
// under test is needed here.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { FIELD_TYPE_KEYS } from '@erp/records/model';
import { canonicalJson } from '@erp/workflow/canonical';
import { describe, expect, it } from 'vitest';
import { normalizeEmailKey, normalizePhoneKey } from '../../../src/inbox/leads-resolve.ts';
import { type Facts, FIELD_CASES, RECORD_CASES } from './cases/fields.ts';
import { KEY_CASES, MATCH_TYPES } from './cases/keys.ts';
import { NEAR_PAIRS, NO_COUNTRY_CODE, ONLY_THE_QUERY } from './fixtures/near-pairs.ts';
import { type BookLine, book, LANGUAGES, NAMES } from './fixtures/people.ts';

const HERE = import.meta.dirname;
const FILES = readdirSync(HERE, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name));

/** Kept for documentation and tests (RFC 2606): never anybody's. */
const madeUpHost = (host: string) =>
  /(^|\.)example$|(^|\.)example\.(com|org|net)$/.test(host.toLowerCase());

/** Digits of a number in one of the ranges kept for fiction, with or without a country code. */
const FICTION = /^(\+?1?\d{3}55501\d{2}|(\+?44|0)2079460\d{3}|(\+?33|0)63998\d{4})$/;

const BOOK = book(613, 5_000);
const LINES: readonly BookLine[] = [...BOOK.rows, ...BOOK.records];

/** Lines per key, so that nothing below asks the book's own reckoning. */
function group<T extends BookLine>(lines: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const line of lines) {
    for (const key of [line.emailKey, line.phoneKey]) {
      if (key === null) continue;
      const list = out.get(key);
      if (list) list.push(line);
      else out.set(key, [line]);
    }
  }
  return out;
}

describe('Q40.613 fixtures', () => {
  it('has at least 40 people and some businesses in each of four languages', () => {
    expect([...LANGUAGES].sort()).toEqual(['ar', 'en', 'fr', 'nl']);
    for (const language of LANGUAGES) {
      const names = NAMES.filter((n) => n.language === language);
      const people = names.filter((n) => n.kind === 'person');
      expect(people.length, language).toBeGreaterThanOrEqual(40);
      expect(names.length - people.length, language).toBeGreaterThanOrEqual(5);
      for (const { name } of names) {
        expect(/\p{Script=Arabic}/u.test(name), name).toBe(language === 'ar');
      }
    }
    expect(new Set(NAMES.map((n) => n.name)).size).toBe(NAMES.length);
    expect(new Set(NAMES.map((n) => n.slug)).size).toBe(NAMES.length);
  });

  it('makes a book of the asked size, the same one for the same seed', () => {
    expect(BOOK.rows).toHaveLength(5_000);
    expect(BOOK.records).toHaveLength(5_000);
    expect(new Set(BOOK.rows.map((r) => r.rowNo)).size).toBe(5_000);
    expect(new Set(BOOK.records.map((r) => r.id)).size).toBe(5_000);
    expect(book(613, 300)).toEqual(book(613, 300));
    expect(book(614, 300)).not.toEqual(book(613, 300));
    const small = book(1, 3);
    expect([small.rows.length, small.records.length]).toEqual([3, 3]);
  });

  it('writes every address and number so that it stands for the key it was made from', () => {
    const wrong = LINES.filter(
      ({ email, emailKey, phone, phoneKey }) =>
        (email && normalizeEmailKey(email)) !== emailKey ||
        (phone && normalizePhoneKey(phone)) !== phoneKey,
    );
    expect(wrong).toEqual([]);
  });

  it('holds every case that goes wrong in real books, often', () => {
    const rowsOf = group(BOOK.rows);
    const recordsOf = group(BOOK.records);
    const records = new Map(BOOK.records.map((r) => [r.id, r]));
    const peopleThere = new Set(BOOK.rows.map((r) => r.who));
    const peopleHere = new Set(BOOK.records.map((r) => r.who));
    const count = (list: Iterable<unknown>, test: (x: never) => boolean) =>
      [...list].filter(test as (x: unknown) => boolean).length;
    const people = (lines: readonly BookLine[]) => new Set(lines.map((l) => l.who)).size;
    const found = {
      certain: BOOK.certain.size,
      certainByNumberAlone: count(BOOK.rows, (r: (typeof BOOK.rows)[number]) => {
        const record = records.get(BOOK.certain.get(r.rowNo) ?? '');
        return record !== undefined && record.emailKey !== r.emailKey;
      }),
      otherSpelling: count(LINES, (l: BookLine) => l.email !== l.emailKey),
      brackets: count(LINES, (l: BookLine) => l.phone?.includes('(') === true),
      doubleZero: count(LINES, (l: BookLine) => l.phone?.startsWith('00') === true),
      noCountryCode: count(LINES, (l: BookLine) => l.phone !== null && l.phoneKey === null),
      sharedInfoRows: count(rowsOf, ([key, l]: [string, BookLine[]]) => {
        return key.startsWith('info@') && people(l) > 1;
      }),
      sharedInfoRecords: count(recordsOf, ([key, l]: [string, BookLine[]]) => {
        return key.startsWith('info@') && people(l) > 1;
      }),
      sharedNumbers: count(rowsOf, ([key, l]: [string, BookLine[]]) => {
        return key.startsWith('+') && people(l) > 1;
      }),
      taken: BOOK.taken.size,
      onlyThere: count(peopleThere, (who: number) => !peopleHere.has(who)),
      onlyHere: count(peopleHere, (who: number) => !peopleThere.has(who)),
    };
    const least: Record<keyof typeof found, number> = {
      certain: 2_000,
      certainByNumberAlone: 500,
      otherSpelling: 4_000,
      brackets: 1_000,
      doubleZero: 500,
      noCountryCode: 1_000,
      sharedInfoRows: 100,
      sharedInfoRecords: 50,
      sharedNumbers: 100,
      taken: 200,
      onlyThere: 200,
      onlyHere: 200,
    };
    for (const [what, n] of Object.entries(least)) {
      expect(found[what as keyof typeof found], what).toBeGreaterThanOrEqual(n);
    }
  });

  it('knows its certain pairs: one person, a free record, and no other line with their keys', () => {
    const rowsOf = group(BOOK.rows);
    const recordsOf = group(BOOK.records);
    const rows = new Map(BOOK.rows.map((r) => [r.rowNo, r]));
    const records = new Map(BOOK.records.map((r) => [r.id, r]));
    const keys = (l: BookLine) => [l.emailKey, l.phoneKey].filter((k) => k !== null);
    for (const [rowNo, id] of BOOK.certain) {
      const row = rows.get(rowNo) as BookLine;
      const record = records.get(id) as BookLine;
      expect(row.who).toBe(record.who);
      expect(BOOK.taken.has(id)).toBe(false);
      expect(keys(row).some((k) => keys(record).includes(k))).toBe(true);
      for (const k of keys(row)) expect(recordsOf.get(k) ?? [record]).toEqual([record]);
      for (const k of keys(record)) expect(rowsOf.get(k) ?? [row]).toEqual([row]);
    }
    expect(new Set(BOOK.certain.values()).size).toBe(BOOK.certain.size);
  });

  it('leaves no key of two people where nothing could tell them apart', () => {
    const rowsOf = group(BOOK.rows);
    const recordsOf = group(BOOK.records);
    for (const [key, there] of rowsOf) {
      const here = recordsOf.get(key) ?? [];
      if (new Set([...there, ...here].map((l) => l.who)).size < 2) continue;
      if (there.length > 1 || here.length > 1) continue;
      // Somebody else's number: the row's address then names a free record of its own.
      const own = recordsOf.get(there[0]?.emailKey ?? '') ?? [];
      expect(key.startsWith('+') && own.length > 0 && own[0] !== here[0], key).toBe(true);
      expect(own.every((r) => !r.taken)).toBe(true);
    }
  });

  it('names nobody real: only domains and numbers kept for documentation and fiction', () => {
    const digits = (phone: string) => phone.replace(/\(0\)|[^+\d]/g, '').replace(/^00/, '+');
    const values = [
      ...LINES.flatMap((l) => [l.email, l.phone && digits(l.phone)]),
      ...NEAR_PAIRS.flatMap((p) => (p.type === 'phone' ? [p.a, p.b].map(String).map(digits) : [])),
      ...NEAR_PAIRS.flatMap((p) => (p.type === 'phone' ? [] : [p.a, p.b])),
      ...KEY_CASES.flatMap((c) => (c.type === 'phone' && c.key !== null ? [c.key] : [])),
    ].filter((v) => typeof v === 'string');
    const real = values.filter((value) => {
      if (value.includes('://')) return !madeUpHost(new URL(value).hostname);
      if (value.includes('@')) return !madeUpHost(value.trim().split('@')[1] ?? '');
      return /\d{5}/.test(value) && !FICTION.test(value);
    });
    expect(values.length).toBeGreaterThan(10_000);
    expect(real).toEqual([]);
    // The same in the text of every file of this folder; what is put together there is above.
    for (const file of FILES) {
      const text = readFileSync(file, 'utf8');
      const hosts = [
        ...[...text.matchAll(/[\w.+-]+@([\w-]+(?:\.[\w-]+)+)/g)].map((m) => m[1] as string),
        ...[...text.matchAll(/https?:\/\/(?:[^/@\s'"`]+@)?([\p{L}\d-]+(?:\.[\p{L}\d-]+)+)/giu)].map(
          (m) => m[1] as string,
        ),
      ];
      for (const host of hosts) {
        expect(madeUpHost(host), `${relative(HERE, file)}: ${host}`).toBe(true);
      }
    }
  });

  it('uses none of the four words of the CRM template', () => {
    // Put together here, or this file would hold them.
    const words = [
      ['de', 'al'],
      ['con', 'tact'],
      ['com', 'pany'],
      ['com', 'panies'],
    ].map((w) => w.join(''));
    const word = new RegExp(`(?<![A-Za-z0-9])(${words.join('|')})(?![A-Za-z0-9])`, 'i');
    expect(FILES.length).toBeGreaterThanOrEqual(11);
    for (const file of FILES) {
      expect(readFileSync(file, 'utf8').match(word)?.[0], relative(HERE, file)).toBeUndefined();
    }
    for (const { name, slug } of NAMES) expect(`${name} ${slug}`).not.toMatch(word);
  });

  it('has 100 near pairs per match type, each of two different values, none twice', () => {
    expect(NEAR_PAIRS).toHaveLength(500);
    const types = Object.entries(MATCH_TYPES).flatMap(([type, can]) => (can ? [type] : []));
    for (const type of types) {
      expect(
        NEAR_PAIRS.filter((p) => p.type === type),
        type,
      ).toHaveLength(100);
    }
    for (const { a, b, group, type, keys } of NEAR_PAIRS) {
      const what = `${group}: ${a} and ${b}`;
      expect(a, what).not.toBe(b);
      expect(typeof a, what).toBe(type === 'number' ? 'number' : 'string');
      expect(typeof b, what).toBe(typeof a);
      const missing = { [NO_COUNTRY_CODE]: 'one', [ONLY_THE_QUERY]: 'none' }[group] ?? 'both';
      expect(keys, what).toBe(missing);
      if (type !== 'email' && type !== 'phone') continue;
      const normalize = type === 'email' ? normalizeEmailKey : normalizePhoneKey;
      const [keyA, keyB] = [normalize(String(a)), normalize(String(b))];
      expect(keyA, what).not.toBeNull();
      expect(keyB === null, what).toBe(keys === 'one');
      expect(keyA, what).not.toBe(keyB);
    }
    expect(new Set(NEAR_PAIRS.map((p) => JSON.stringify([p.type, p.a, p.b]))).size).toBe(500);
  });

  it('has a key case for every field type, and none twice', () => {
    expect(Object.keys(MATCH_TYPES).sort()).toEqual([...FIELD_TYPE_KEYS].sort());
    expect(new Set(KEY_CASES.map((c) => c.type)).size).toBe(FIELD_TYPE_KEYS.length);
    expect(new Set(KEY_CASES.map((c) => `${c.type} ${c.name}`)).size).toBe(KEY_CASES.length);
  });
});

describe('Q40.609 the table is complete', () => {
  /** What a case is, read from its values and not from its name. */
  function combination(line: number, { source, here, base, wins, required }: Facts): string {
    const there = source === null ? null : canonicalJson(source.value);
    const now = canonicalJson(here);
    const kind = (json: string) => (json === 'null' ? 'empty' : 'filled');
    const equal = [
      there === now ? 'source is here' : '',
      there !== null && there === base ? 'source is the base' : '',
      now === base ? 'here is the base' : '',
    ].filter((x) => x !== '');
    return [
      line,
      there === null ? 'unread' : kind(there),
      kind(now),
      base === null ? 'unknown' : kind(base),
      equal.join(' and ') || 'all differ',
      wins,
      required ? 'required' : 'not required',
    ].join(', ');
  }

  // Line, source, here, base, what is equal, and whether the field may be required.
  type Row = [number, string, string, string, string, readonly boolean[]];
  const EITHER = [true, false];
  const ALL_EQUAL = 'source is here and source is the base and here is the base';
  const TABLE: Row[] = [
    [1, 'unread', 'filled', 'filled', 'all differ', EITHER],
    [1, 'unread', 'filled', 'unknown', 'all differ', EITHER],
    [2, 'filled', 'filled', 'filled', 'source is here', EITHER],
    [2, 'filled', 'filled', 'unknown', 'source is here', EITHER],
    [2, 'filled', 'filled', 'filled', ALL_EQUAL, EITHER],
    [2, 'empty', 'empty', 'empty', ALL_EQUAL, EITHER],
    [2, 'empty', 'empty', 'filled', 'source is here', EITHER],
    [2, 'empty', 'empty', 'unknown', 'source is here', EITHER],
    [3, 'empty', 'filled', 'filled', 'here is the base', [true]],
    [3, 'empty', 'filled', 'empty', 'source is the base', [true]],
    [3, 'empty', 'filled', 'unknown', 'all differ', [true]],
    [4, 'filled', 'filled', 'filled', 'source is the base', EITHER],
    [4, 'filled', 'empty', 'filled', 'source is the base', EITHER],
    [4, 'empty', 'filled', 'empty', 'source is the base', [false]],
    [5, 'filled', 'filled', 'filled', 'here is the base', EITHER],
    [5, 'filled', 'empty', 'empty', 'here is the base', EITHER],
    [5, 'empty', 'filled', 'filled', 'here is the base', [false]],
    [6, 'filled', 'filled', 'filled', 'all differ', EITHER],
    [6, 'filled', 'empty', 'filled', 'all differ', EITHER],
    [6, 'empty', 'filled', 'filled', 'all differ', [false]],
    [7, 'empty', 'filled', 'unknown', 'all differ', [false]],
    [8, 'filled', 'empty', 'unknown', 'all differ', EITHER],
    [9, 'filled', 'filled', 'unknown', 'all differ', EITHER],
  ];

  it('has every combination of design D5 once, and no other', () => {
    const expected = TABLE.flatMap(([line, source, here, base, equal, may]) =>
      ['source', 'here', 'ask', null].flatMap((wins) =>
        may.map((required) =>
          [line, source, here, base, equal, wins, required ? 'required' : 'not required'].join(
            ', ',
          ),
        ),
      ),
    );
    const got = FIELD_CASES.map((c) => combination(c.line, c.facts));
    expect(new Set(got).size).toBe(got.length);
    expect(got.toSorted()).toEqual(expected.toSorted());
    expect(got).toHaveLength(156);
    const names = FIELD_CASES.map((c) => `${c.line} ${c.name}`);
    expect(new Set(names).size).toBe(names.length);
  });

  it('has the canonical JSON of every value, which its bases are made of', () => {
    const facts = [
      ...FIELD_CASES.map((c) => c.facts),
      ...RECORD_CASES.flatMap((c) => c.fields.map((f) => f.facts)),
    ];
    for (const { source } of facts) {
      if (source === null) continue;
      expect(canonicalJson(source.value)).toBe(source.json);
      expect(canonicalJson(source.twin)).toBe(source.json);
    }
    // A base is the text of a real value, so its hash is one `fieldHash` can give.
    for (const { base } of facts) {
      if (base !== null) expect(canonicalJson(JSON.parse(base))).toBe(base);
    }
  });
});
