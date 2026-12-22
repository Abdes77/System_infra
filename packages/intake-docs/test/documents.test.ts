// @vitest-environment node
// The made-up documents (Q40.413): that the set is what the design counts, that every expected
// result keeps the shapes, that every value stands in its file, and that all is invented. Nothing
// here uses a reader of the package. Values in a PDF are looked for by tools/make-documents.mjs,
// which stops when one is not printed.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { fileTypeFromBuffer } from 'file-type';
import { Parser } from 'htmlparser2';
import { describe, expect, it } from 'vitest';
import {
  borderDocuments,
  type DocGroup,
  documentBytes,
  type ExpectedDocument,
  madeUpDocuments,
} from '../src/testing/index.ts';
import type { DocFormat, Place } from '../src/types.ts';

const FOLDER = fileURLToPath(new URL('../documents/', import.meta.url));
const set = madeUpDocuments();
const borders = borderDocuments();
const all = [...set, ...borders];

/** The whole set of 60. `kinds` pairs formats with a count; a pasted text may be text or HTML. */
const GROUPS: Record<
  DocGroup,
  {
    languages: Record<ExpectedDocument['language'], number>;
    kinds?: [DocFormat[], number][];
    withoutRows: number;
  }
> = {
  clean: {
    languages: { en: 5, sv: 3, de: 1, ar: 1 },
    kinds: [
      [['pdf'], 6],
      [['docx'], 2],
      [['html'], 2],
    ],
    withoutRows: 0,
  },
  text: {
    languages: { en: 12, sv: 8, de: 2, ar: 2 },
    kinds: [
      [['pdf'], 10],
      [['docx'], 5],
      [['eml'], 5],
      [['text', 'html'], 4],
    ],
    withoutRows: 3,
  },
  scan: { languages: { en: 7, sv: 5, de: 2, ar: 0 }, withoutRows: 1 },
  photo: { languages: { en: 4, sv: 2, de: 1, ar: 1 }, withoutRows: 1 },
  hand: { languages: { en: 2, sv: 2, de: 0, ar: 0 }, withoutRows: 0 },
};
/** The groups made so far; a later step adds its own here. */
const MADE: DocGroup[] = ['clean'];

const rowsOf = (document: ExpectedDocument) =>
  document.tables.reduce((sum, { table }) => sum + table.rows.length, 0);

describe('the set', () => {
  it('holds the groups made so far and no other', () => {
    expect([...new Set(set.map((d) => d.group))].sort()).toEqual([...MADE].sort());
  });

  it.each(MADE)('counts the group %s as the design does', (group) => {
    const { languages, kinds = [], withoutRows } = GROUPS[group];
    const documents = set.filter((d) => d.group === group);
    const total = Object.values(languages).reduce((a, b) => a + b, 0);
    expect(documents).toHaveLength(total);
    for (const [language, count] of Object.entries(languages)) {
      expect(documents.filter((d) => d.language === language)).toHaveLength(count);
    }
    for (const [formats, count] of kinds) {
      expect(documents.filter((d) => formats.includes(d.format))).toHaveLength(count);
    }
    expect(documents.filter((d) => rowsOf(d) === 0)).toHaveLength(withoutRows);
  });

  it('numbers each document once, by its group, in order', () => {
    const ids = set.map((d) => d.id);
    expect(ids).toEqual([...new Set(ids)].sort());
    for (const { id, group } of set) expect(id).toMatch(new RegExp(`^${group}-\\d\\d$`));
    expect(borders.map((d) => d.id)).toEqual(['border-01', 'border-02']);
  });

  it('has a file for each document and none besides', () => {
    const files = ['files', 'expected', 'borders', 'data'].flatMap((folder) =>
      readdirSync(join(FOLDER, folder)).map((name) => `${folder}/${name}`),
    );
    const named = [
      ...all.map((d) => d.file),
      ...all.map((d) => `data/${d.id}.json`),
      ...set.map((d) => `expected/${d.id}.json`),
      ...borders.map((d) => `borders/${d.id}.json`),
    ];
    expect(files.sort()).toEqual(named.sort());
  });

  it('stays small', () => {
    const size = (d: ExpectedDocument) => statSync(join(FOLDER, d.file)).size;
    const sum = (documents: ExpectedDocument[]) => documents.reduce((n, d) => n + size(d), 0);
    expect(sum(set.filter((d) => d.group === 'clean'))).toBeLessThanOrEqual(1_000_000);
    const light = set.filter((d) => d.group === 'clean' || d.group === 'text');
    expect(sum(light)).toBeLessThanOrEqual(3_000_000);
    expect(sum(all)).toBeLessThanOrEqual(12_000_000);
  });
});

const PDF = 'application/pdf';
const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

describe.each(all)('$id', (document) => {
  it('is of its kind by its bytes', async () => {
    const bytes = documentBytes(document);
    const type = (await fileTypeFromBuffer(bytes))?.mime;
    if (document.format === 'pdf') expect(type).toBe(PDF);
    else if (document.format === 'docx') expect(type).toBe(WORD);
    else if (document.format === 'image') expect(type).toMatch(/^image\//);
    else {
      // Text has no mark of its own: it is UTF-8, and the hint says how to read it.
      expect(type).toBeUndefined();
      expect(() => new TextDecoder('utf-8', { fatal: true }).decode(bytes)).not.toThrow();
      expect(document.hint).toBe(document.format);
      if (document.format === 'html') expect(strFromU8(bytes)).toMatch(/^<!doctype html>/);
    }
  });

  it('keeps the rules of a table (design 14.1)', () => {
    for (const { table } of document.tables) {
      expect(table.name).not.toBe('');
      expect(table.columns.length).toBeGreaterThan(0);
      expect(table.columns.every((name) => name.trim() !== '')).toBe(true);
      expect(new Set(table.columns).size).toBe(table.columns.length);
      for (const row of table.rows) {
        expect(row).toHaveLength(table.columns.length);
        for (const cell of row) expect(cell === null || cell.trim() !== '').toBe(true);
      }
    }
  });

  it('has a place for every value and for nothing else', () => {
    document.tables.forEach(({ table, places }, t) => {
      expect(places.map((row) => row.length)).toEqual(table.rows.map((row) => row.length));
      table.rows.forEach((row, r) => {
        row.forEach((cell, c) => {
          const place = places[r]?.[c] as Place | null;
          expect(place === null).toBe(cell === null);
          if (place === null) return;
          expect(place.page).toBeGreaterThanOrEqual(1);
          if (document.format === 'pdf' || document.format === 'image') {
            const { x0, y0, x1, y1 } = place.box ?? { x0: 1, y0: 1, x1: 0, y1: 0 };
            expect(0 <= x0 && x0 < x1 && x1 <= 1).toBe(true);
            expect(0 <= y0 && y0 < y1 && y1 <= 1).toBe(true);
          } else if (document.group === 'clean') {
            expect(place).toEqual({ page: 1, cell: { table: t + 1, row: r, column: c } });
          }
        });
      });
    });
  });
});

/** The text of HTML or of the XML of a Word file: styles left out, a cell or paragraph on its line. */
function markupText(source: string, xmlMode: boolean): string {
  let out = '';
  let silent = 0;
  const parser = new Parser(
    {
      onopentagname: (name) => {
        if (name === 'style') silent += 1;
        else if (!['w:r', 'w:t', 'bdi'].includes(name)) out += '\n';
      },
      ontext: (text) => {
        if (silent === 0) out += text;
      },
      onclosetag: (name) => {
        if (name === 'style') silent -= 1;
      },
    },
    { xmlMode, decodeEntities: true },
  );
  parser.end(source);
  return out;
}

function decodedText(document: ExpectedDocument): string | null {
  const bytes = documentBytes(document);
  if (document.format === 'docx') {
    const main = unzipSync(bytes)['word/document.xml'];
    return markupText(strFromU8(main as Uint8Array), true);
  }
  if (document.format === 'html') return markupText(strFromU8(bytes), false);
  return document.format === 'text' ? strFromU8(bytes) : null;
}

describe('the values', () => {
  const written = all.flatMap((document) => {
    const text = decodedText(document);
    return text === null ? [] : [{ id: document.id, tables: document.tables, text }];
  });

  it.each(written)('of $id stand in its text, each as often as expected', ({ tables, text }) => {
    const lines = text.split('\n').map((line) => line.trim());
    const wanted = new Map<string, number>();
    for (const { table } of tables) {
      for (const value of [...table.columns, ...table.rows.flat()]) {
        if (value !== null) wanted.set(value, (wanted.get(value) ?? 0) + 1);
      }
      expect(text).toContain(table.name);
    }
    for (const [value, count] of wanted) {
      expect(lines.filter((line) => line === value).length, value).toBeGreaterThanOrEqual(count);
    }
  });

  it('of the Word and HTML files hold merged cells, whose covered cells are empty', () => {
    const merged = written.filter(({ id }) => ['clean-07', 'clean-09'].includes(id));
    expect(merged).toHaveLength(2);
    for (const { tables } of merged) {
      const rows = tables[0]?.table.rows ?? [];
      expect(rows[0]?.[0]).not.toBeNull();
      expect(rows[1]?.[0]).toBeNull();
    }
  });
});

describe('the cases a table reader needs', () => {
  const pagesOf = (id: string) => {
    const [first] = all.find((d) => d.id === id)?.tables ?? [];
    return (first?.places ?? []).map((row) => row.find((place) => place !== null)?.page);
  };

  it('has a table over three pages, one over two and a document with two tables', () => {
    expect([...new Set(pagesOf('clean-01'))]).toEqual([1, 2, 3]);
    expect([...new Set(pagesOf('clean-02'))]).toEqual([1, 2]);
    expect(set.filter((d) => d.group === 'clean' && d.tables.length === 2)).toHaveLength(1);
  });

  it('has PDF tables with empty cells, always under a fifth of them', () => {
    const shares = all
      .filter((d) => d.format === 'pdf' && d.group === 'clean')
      .flatMap((d) => d.tables.map(({ table }) => table.rows.flat()))
      .map((cells) => cells.filter((cell) => cell === null).length / cells.length);
    expect(shares.some((share) => share > 0)).toBe(true);
    expect(Math.max(...shares)).toBeLessThan(0.2);
  });

  it('has a table over the end of page 25, and one whose first data row is the last row there', () => {
    const first = pagesOf('border-01');
    expect(first.filter((page) => page === 25).length).toBeGreaterThan(2);
    expect(first.filter((page) => page === 26).length).toBeGreaterThan(2);
    const [row, ...rest] = pagesOf('border-02');
    expect(row).toBe(25);
    expect(rest.length).toBeGreaterThan(2);
    expect(new Set(rest)).toEqual(new Set([26]));
  });
});

/** Ranges kept free for films and books; the sources are at the head of tools/make-documents.mjs. */
const FREE_NUMBERS = [
  /^(?:\+44 ?\(?0?\)?|0)20 ?7946 ?0\d{3}$/,
  /^(?:\+?1[ -]?)?\(?\d{3}\)?[ -]?555-?01\d\d$/,
  /^(?:\+46 ?|0)70[ -]?174 ?06 ?(?:0[5-9]|[1-6]\d|7[0-4])$/,
  /^(?:\+46 ?|0)8[ -]?465 ?004 ?\d\d$/,
];
/** Seven digits or more, at most two signs between them; `numbersIn` keeps what one could dial. */
const LIKE_A_NUMBER = /(?<![\w.,-])[+(]?\d(?:[ ()/-]{0,2}\d){6,}(?![\w-])/g;

/** The strings of a data file: whatever a document shows comes from there. */
function stringsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return value !== null && typeof value === 'object' ? Object.values(value).flatMap(stringsOf) : [];
}

/** What starts like a number to dial (`+`, `(` or `0`), or has nine digits or more. */
const numbersIn = (text: string) =>
  [...text.matchAll(LIKE_A_NUMBER)]
    .map(([found]) => found.trim())
    .filter((found) => /^[+(0]/.test(found) || found.replace(/\D/g, '').length >= 9);

/** The hosts of the web addresses in a text. */
const sitesIn = (text: string) =>
  [...text.matchAll(/(?:https?:\/\/|(?=www\.))([\p{L}\d.-]*[\p{L}\d])/giu)].map(
    (m) => m[1] as string,
  );
const isReal = (host: string) => !/(^|\.)example(\.com)?$/.test(host);

describe('everything is invented', () => {
  const texts = all.map((d) => ({
    id: d.id,
    strings: stringsOf(JSON.parse(readFileSync(join(FOLDER, 'data', `${d.id}.json`), 'utf8'))),
  }));

  it('uses only telephone numbers kept free for fiction', () => {
    const numbers = texts.flatMap(({ id, strings }) =>
      strings.flatMap(numbersIn).map((number) => ({ id, number })),
    );
    expect(numbers.length).toBeGreaterThan(50);
    const others = numbers.filter(({ number }) => !FREE_NUMBERS.some((free) => free.test(number)));
    expect(others).toEqual([]);
  });

  it('finds a number that is not free', () => {
    const real = ['08-123 456 78', '+44 20 7123 4567', '(212) 555-0200', '070-174 06 75'];
    expect(real.flatMap(numbersIn)).toEqual(real);
    expect(real.filter((n) => FREE_NUMBERS.some((free) => free.test(n)))).toEqual([]);
    const free = ['020 7946 0999', '(212) 555-0142', '+46 70 174 06 74', '08-465 004 00'];
    expect(free.flatMap(numbersIn).every((n) => FREE_NUMBERS.some((f) => f.test(n)))).toBe(true);
  });

  it('uses only addresses of example.com and .example', () => {
    const hosts = texts.flatMap(({ strings }) =>
      strings.flatMap((s) => [...s.matchAll(/[\w.+-]+@([\w.-]*\w)/g)].map((m) => m[1] as string)),
    );
    expect(hosts.length).toBeGreaterThan(50);
    expect(hosts.filter(isReal)).toEqual([]);
    expect(texts.flatMap(({ strings }) => strings.flatMap(sitesIn)).filter(isReal)).toEqual([]);
  });

  it('finds a web address that is not free', () => {
    const real = ['www.example-shop.se', 'https://shop.test/example', 'www.a.se or www.b.example'];
    expect(real.flatMap(sitesIn).filter(isReal)).toEqual([
      'www.example-shop.se',
      'shop.test',
      'www.a.se',
    ]);
    const free = ['See www.hadley.example.', 'https://www.example.com/prices'];
    expect(free.flatMap(sitesIn)).toEqual(['www.hadley.example', 'www.example.com']);
    expect(free.flatMap(sitesIn).filter(isReal)).toEqual([]);
  });
});
