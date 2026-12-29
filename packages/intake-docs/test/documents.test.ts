// @vitest-environment node
// The made-up documents (Q40.413): that the set is what the design counts, that every expected
// result keeps the shapes, that every value stands in its file, and that all is invented. Nothing
// here uses a reader of the package. Values in a PDF, and in the print a picture is made
// from, are looked for by tools/make-documents.mjs, which stops when one is not printed.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { fileTypeFromBuffer } from 'file-type';
import { Parser } from 'htmlparser2';
import { imageDimensionsFromData } from 'image-dimensions';
import PostalMime, { type Email } from 'postal-mime';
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
  scan: {
    languages: { en: 7, sv: 5, de: 2, ar: 0 },
    kinds: [[['pdf'], 14]],
    withoutRows: 1,
  },
  photo: {
    languages: { en: 4, sv: 2, de: 1, ar: 1 },
    kinds: [[['image'], 8]],
    withoutRows: 1,
  },
  hand: {
    languages: { en: 2, sv: 2, de: 0, ar: 0 },
    kinds: [
      [['pdf'], 2],
      [['image'], 2],
    ],
    withoutRows: 0,
  },
};
const MADE = Object.keys(GROUPS) as DocGroup[];

const rowsOf = (document: ExpectedDocument) =>
  document.tables.reduce((sum, { table }) => sum + table.rows.length, 0);

describe('the set', () => {
  it('holds 60 documents of the five groups, 5 of them without rows', () => {
    expect(set).toHaveLength(60);
    expect(set.filter((d) => rowsOf(d) === 0)).toHaveLength(5);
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
          } else if (document.group === 'clean' || place.cell) {
            expect(place).toEqual({ page: 1, cell: { table: t + 1, row: r, column: c } });
          } else {
            const { line = 0, from = -1, to = -1 } = place;
            expect(place).toEqual({ page: 1, line, from, to });
            expect(line >= 1 && 0 <= from && from < to).toBe(true);
          }
        });
      });
    });
  });
});

const SILENT = ['style', 'title'];

/** The text of HTML or of the XML of a Word file: styles and the page's title left out, a cell or paragraph on its line. */
function markupText(source: string, xmlMode: boolean): string {
  let out = '';
  let silent = 0;
  const parser = new Parser(
    {
      onopentag: (name, attributes) => {
        if (SILENT.includes(name)) silent += 1;
        else if (name === 'w:tab' && !attributes['w:val']) out += '\t';
        else if (!['w:r', 'w:t', 'bdi', 'span', 'o:p'].includes(name)) out += '\n';
      },
      ontext: (text) => {
        if (silent === 0) out += text;
      },
      onclosetag: (name) => {
        if (SILENT.includes(name)) silent -= 1;
      },
    },
    { xmlMode, decodeEntities: true },
  );
  parser.end(source);
  return out;
}

/** The made-up e-mails, opened by `postal-mime`. */
const mails = new Map<string, Email>();
for (const document of all.filter((d) => d.format === 'eml')) {
  mails.set(document.id, await PostalMime.parse(documentBytes(document)));
}
const mail = (id: string) => mails.get(id) as Email;
const hasCells = (document: ExpectedDocument) =>
  document.tables.some(({ places }) => places.flat().some((place) => place?.cell));

function decodedText(document: ExpectedDocument): string | null {
  const bytes = documentBytes(document);
  if (document.format === 'eml') {
    // The body that is read (design 10.1): the HTML when it holds the table, else the plain text.
    const { html = '', text = '', subject } = mail(document.id);
    return `${subject}\n${hasCells(document) ? markupText(html, false) : text}`;
  }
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
    if (text === null) return [];
    const inCells = document.group === 'clean' || hasCells(document);
    return [{ id: document.id, inCells, tables: document.tables, text }];
  });
  const cells = written.filter(({ inCells }) => inCells);
  const running = written.filter(({ inCells }) => !inCells);

  it.each(cells)('of $id stand in its text, each as often as expected', ({ tables, text }) => {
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

  it.each(running)('of $id stand where their places say', ({ tables, text }) => {
    const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
    expect(text).not.toMatch(/[{}]/);
    for (const { table, places } of tables) {
      table.rows.forEach((row, r) => {
        row.forEach((value, c) => {
          const { line = 0, from = 0, to = 0 } = places[r]?.[c] ?? {};
          if (value === null) return;
          const own = lines[line - 1] ?? '';
          const found = own.slice(from, to);
          if (found !== value) {
            // A value over two lines: its place is the beginning, up to the end of the line.
            expect(to, value).toBe(own.length);
            const next = (lines[line] ?? '').trim();
            expect(`${found} ${next}`.startsWith(value), value).toBe(true);
          }
          // No value is cut out of a longer word.
          expect(own.slice(from - 1, from)).not.toMatch(/[\p{L}\p{N}]/u);
          expect(own.slice(to, to + 1)).not.toMatch(/[\p{L}\p{N}]/u);
        });
      });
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

describe('the cases a reader of running text needs', () => {
  const texts = set.filter((d) => d.group === 'text');
  interface Block {
    heading?: string;
    title?: string;
    text?: string | string[];
    columns?: Block[];
  }
  interface Data {
    id: string;
    producer?: string;
    features: string[];
    content: Block[];
    tables?: { name: string; columns: Record<string, string>; chosen?: string[]; rule: string }[];
  }
  const data = texts.map(
    (d): Data => JSON.parse(readFileSync(join(FOLDER, 'data', `${d.id}.json`), 'utf8')),
  );
  const valuesOf = (d: ExpectedDocument) => d.tables.flatMap(({ table }) => table.rows.flat());

  it('has PDFs of both producers', () => {
    expect(data.filter((d) => d.producer === 'libreoffice').length).toBeGreaterThanOrEqual(2);
    expect(data.filter((d) => d.producer === 'chromium').length).toBeGreaterThanOrEqual(2);
  });

  it('has a rule for the names of every table and one column for each key', () => {
    for (const { id, tables = [] } of data) {
      for (const { name, columns, chosen = [], rule } of tables) {
        expect(rule.length, id).toBeGreaterThan(40);
        const names = [name, ...Object.values(columns)];
        expect(chosen.every((word) => names.includes(word))).toBe(true);
        const [table] = texts.find((d) => d.id === id)?.tables ?? [];
        expect([table?.table.name, ...(table?.table.columns ?? [])]).toEqual(names);
      }
    }
  });

  it('has price lists whose section headings are a column, and prose in two columns', () => {
    const carrying = data.filter(
      ({ content }) => content.filter(({ heading }) => /^\{\w+>\|/.test(heading ?? '')).length >= 3,
    );
    expect(carrying.length).toBeGreaterThanOrEqual(4);
    const parted = data.filter(({ content }) => content.some(({ columns }) => columns));
    expect(parted.length).toBeGreaterThanOrEqual(2);
    expect(parted.filter(({ content }) => content[0]?.title)).toHaveLength(1);
  });

  it('has prices and telephone numbers in the middle of sentences', () => {
    const inSentence = /[\p{L},] \{(?:price|phone)\|[^}]+\},? [\p{L} ]+/u;
    const flat = (blocks: Block[]): string[] =>
      blocks.flatMap((b) => [[b.text ?? []].flat().join(' '), ...flat(b.columns ?? [])]);
    const found = data.filter(({ content }) => flat(content).some((t) => inSentence.test(t)));
    expect(found.length).toBeGreaterThanOrEqual(3);
  });

  it('has rows over several lines and values that repeat', () => {
    const over = texts.filter((d) =>
      d.tables.some(({ places }) =>
        places.some((row) => new Set(row.flatMap((p) => p?.line ?? p?.box?.y0 ?? [])).size >= 4),
      ),
    );
    expect(over.length).toBeGreaterThanOrEqual(2);
    const repeating = texts.filter((d) => {
      const last = d.tables[0]?.table.rows.map((row) => row.at(-1)).filter((v) => v !== null) ?? [];
      return new Set(last).size < last.length;
    });
    expect(repeating.length).toBeGreaterThanOrEqual(1);
  });

  it('has e-mails with a table in HTML, with an attachment, and with one text as plain and HTML', () => {
    const withTable = texts.filter((d) => d.format === 'eml' && hasCells(d));
    expect(withTable.map((d) => d.id)).toEqual(['text-17']);
    expect(mail('text-17').html).toContain('<table>');
    const [attachment, ...others] = mail('text-18').attachments;
    expect(others).toEqual([]);
    expect(attachment).toMatchObject({ filename: 'Welcome sheet.docx', mimeType: WORD });
    const parts = Object.keys(unzipSync(new Uint8Array(attachment?.content as ArrayBuffer)));
    expect(parts).toContain('word/document.xml');
    const { text = '', html = '' } = mail('text-20');
    const lines = (all: string) =>
      all.split('\n').flatMap((line) => line.trim().replace(/^- /, '') || []);
    expect(lines(text).length).toBeGreaterThan(5);
    expect(lines(markupText(html, false))).toEqual(lines(text));
  });

  it('has numbers that look like values and are none', () => {
    for (const [id, numbers] of [
      ['text-10', ['40718', '2260', '2025']],
      ['text-16', ['5519', '2023', '2,140']],
    ] as const) {
      const shown = stringsOf(data.find((d) => d.id === id)?.content).join('\n');
      const values = valuesOf(texts.find((d) => d.id === id) as ExpectedDocument);
      for (const number of numbers) {
        expect(shown).toContain(number);
        expect(values.filter((value) => value?.includes(number))).toEqual([]);
      }
    }
  });
});

describe('the pictures', () => {
  interface Picture {
    pages?: { turn?: number }[];
    upsideDown?: number[];
    layer?: Record<string, string[]>;
  }
  interface Data {
    picture: Picture;
    same?: string;
  }
  const dataOf = (id: string): Data =>
    JSON.parse(readFileSync(join(FOLDER, 'data', `${id}.json`), 'utf8'));
  const pictures = set.filter((d) => ['scan', 'photo', 'hand'].includes(d.group));
  const one = (id: string) => set.find((d) => d.id === id) as ExpectedDocument;
  const latin = (d: ExpectedDocument) => Buffer.from(documentBytes(d)).toString('latin1');
  const placesOf = (d: ExpectedDocument) =>
    d.tables.flatMap(({ places }) => places.flat().filter((place) => place !== null));

  it.each(pictures.filter((d) => d.format === 'pdf'))(
    'of $id are pages that hold one JPEG each and no text to see',
    (document) => {
      const { picture } = dataOf(document.id);
      const file = latin(document);
      const count = (part: RegExp) => [...file.matchAll(part)].length;
      const pages = count(/\/Type \/Page /g);
      expect(pages).toBe(picture.pages?.length);
      expect(count(/\/Subtype \/Image .*\/Filter \/DCTDecode .*\nstream\n\xff\xd8\xff/g)).toBe(
        pages,
      );
      expect(count(/ cm \/P Do Q/g)).toBe(pages);
      expect(count(/\nBT \/F /g) > 0).toBe(picture.layer !== undefined);
      for (const { page } of placesOf(document)) expect(page).toBeLessThanOrEqual(pages);
      for (const { turn = 0 } of picture.pages ?? []) {
        expect(Math.abs(turn)).toBeGreaterThanOrEqual(1);
        expect(Math.abs(turn)).toBeLessThanOrEqual(4);
      }
    },
  );

  it.each(pictures.filter((d) => d.format === 'image'))(
    'of $id is one page of a size',
    (document) => {
      const { width = 0, height = 0 } = imageDimensionsFromData(documentBytes(document)) ?? {};
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(800);
      expect(Math.max(width, height)).toBeLessThanOrEqual(2000);
      for (const { page } of placesOf(document)) expect(page).toBe(1);
    },
  );

  it.each(pictures)('of $id show values of the data, each at a place of its own', (document) => {
    const { same } = dataOf(document.id);
    const text = stringsOf(dataOf(same ?? document.id))
      .join('\n')
      .replace(/\{\+?\w+>?(?:#[\d,-]+)?\|([^}]+)\}/g, '$1');
    const values = document.tables.flatMap(({ table }) => table.rows.flat());
    const texts = new Map<string, string>();
    for (const value of values.filter((v) => v !== null)) expect(text).toContain(value);
    for (const { table, places } of document.tables) {
      table.rows.forEach((row, r) => {
        row.forEach((value, c) => {
          if (value === null) return;
          // A heading is the value of several rows and has one place; two texts never share one.
          const at = JSON.stringify(places[r]?.[c]);
          expect(texts.get(at) ?? value).toBe(value);
          texts.set(at, value);
        });
      });
    }
  });

  it('have one page upside down, and text that nobody sees on one', () => {
    const scans = pictures.filter((d) => d.group === 'scan');
    const turned = scans.flatMap(({ id }) => dataOf(id).picture.upsideDown ?? []);
    expect(turned).toHaveLength(1);
    const layered = scans.filter(({ id }) => dataOf(id).picture.layer);
    expect(layered).toHaveLength(1);
    const [document] = layered as [ExpectedDocument];
    // Render mode 3 draws nothing. What stands there is no value of the picture.
    const file = latin(document);
    expect(file).toMatch(/BT \/F 11 Tf 3 Tr /);
    const lines = Object.values(dataOf(document.id).picture.layer ?? {}).flat();
    expect(lines.length).toBeGreaterThan(3);
    for (const line of lines) expect(file).toContain(`(${line}) Tj`);
    const words = lines.join(' ').split(' ');
    const values = document.tables.flatMap(({ table }) => table.rows.flat());
    expect(values.filter((value) => value !== null && words.includes(value))).toEqual([]);
  });

  it('have business cards by one, two, four, six and nine', () => {
    const cards = ['photo-01', 'photo-02', 'photo-03', 'photo-04', 'photo-05'];
    expect(cards.map((id) => rowsOf(one(id)))).toEqual([1, 2, 4, 6, 9]);
    expect(rowsOf(one('photo-08'))).toBe(0);
  });

  it('are JPEG, PNG and WebP, one of them with a turn mark', async () => {
    const photos = pictures.filter((d) => d.group === 'photo');
    const kinds = await Promise.all(
      photos.map(async (d) => (await fileTypeFromBuffer(documentBytes(d)))?.mime),
    );
    expect(new Set(kinds)).toEqual(new Set(['image/jpeg', 'image/png', 'image/webp']));
    const marked = photos.filter((d) => latin(d).slice(0, 40).includes('Exif'));
    expect(marked.map((d) => d.id)).toEqual(['photo-07']);
    // The orientation (tag 0x0112) is 6: turned a quarter clockwise the picture stands upright, and
    // upright it is the picture of photo-06, whose places it shares.
    expect(latin(one('photo-07'))).toContain('\x01\x12\x00\x03\x00\x00\x00\x01\x00\x06');
    expect(one('photo-07').tables).toEqual(one('photo-06').tables);
    expect(rowsOf(one('photo-07'))).toBeGreaterThan(5);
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
