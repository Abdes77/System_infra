// The port of the outside reader (track TIMPU, TIMPUS01b; docs/design/part-40.md 15.1, 15.2, 15.4;
// Q40.475): nothing fills it, nothing of an answer is believed, and no production code reaches what
// reads a document. The stand-ins are in document-stand-in.ts.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DocLine, DocResult, DocResume, ReadDocument } from '@erp/intake-docs';
import { documentBytes, madeUpDocuments } from '@erp/intake-docs/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { DOC_LIMITS } from '../../../intake-docs/src/limits.ts';
import { MAX_CELLS, MAX_COLUMNS, MAX_ITEMS } from '../../../intake-docs/src/process/protocol.ts';
import { readHeader } from '../../src/images/header.ts';
import {
  hasOutsideReader,
  type OutsideReader,
  READER_FIGURES,
  type ReaderAnswer,
  type ReadInput,
  readWithReader,
  setOutsideReader,
} from '../../src/intake/document-reader.ts';
import { PICTURE, preparedCuts, realReader, scriptedReader } from './document-stand-in.ts';

afterEach(() => {
  setOutsideReader(null);
});

const input: ReadInput = { bytes: new TextEncoder().encode('Name;Town\nAda;London\n') };
const CORRUPT = { ok: false, code: 'corrupt' };

/** What `readWithReader` makes of `answer`, whatever its shape. */
async function answered(answer: unknown, asked: ReadInput = input): Promise<ReaderAnswer> {
  const undo = setOutsideReader(scriptedReader([{ gives: answer as DocResult }]));
  try {
    return await readWithReader(asked);
  } finally {
    undo();
  }
}

/** A document of two pages with something of everything. */
const good = (): ReadDocument => ({
  format: 'pdf',
  pages: [
    { page: 1, kind: 'text', width: 595.3, height: 841.9 },
    { page: 2, kind: 'empty', width: 0, height: 0 },
  ],
  lines: [
    {
      line: 1,
      page: 1,
      text: 'Members',
      role: 'heading',
      box: { x0: 0, y0: 0.1, x1: 1, y1: 0.1 },
    },
    { line: 4, page: 2, text: '', role: 'text', maybeHidden: true },
  ],
  tables: [
    {
      number: 1,
      table: { name: 'Members', columns: ['Name', 'Town'], rows: [['Ada', null]] },
      places: [
        [
          {
            page: 1,
            line: 2,
            from: 0,
            to: 3,
            box: { x0: 0, y0: 0, x1: 1, y1: 1 },
            cell: { table: 1, row: 0, column: 0 },
          },
          null,
        ],
      ],
      page: 1,
    },
    {
      number: 7,
      continues: true,
      table: { name: '', columns: ['x'], rows: [] },
      places: [],
      page: 2,
    },
  ],
  attachments: [{ name: 'list.csv', mediaType: 'text/csv', bytes: new Uint8Array([1, 2]) }],
  notices: [{ code: 'hidden_unsure', page: 2, count: 12 }, { code: 'bodies_differ' }],
});
const RESUME: DocResume = { v: 1, page: 3, pages: 9, rest: { numbers: { line: 5 } } };

describe('the port', () => {
  it('is empty until somebody fills it, and can be put back', async () => {
    expect(hasOutsideReader()).toBe(false);
    expect(await readWithReader(input)).toEqual({ away: true });
    const reader = scriptedReader([{ gives: { ok: false, code: 'heic' } }]);
    const undo = setOutsideReader(reader);
    expect(hasOutsideReader()).toBe(true);
    const undoEmpty = setOutsideReader(null);
    expect(hasOutsideReader()).toBe(false);
    undoEmpty();
    const asked = { ...input, hint: 'text' as const, signal: AbortSignal.timeout(60_000) };
    expect(await readWithReader(asked)).toEqual({ ok: false, code: 'heic' });
    expect(reader.reads).toEqual([asked]);
    undo();
    expect(hasOutsideReader()).toBe(false);
  });

  it('a rejected call, or one that throws at once, is away: none of its words come through', async () => {
    const read = () => {
      throw new Error('Ada, London');
    };
    const readers: OutsideReader[] = [
      scriptedReader([{ rejects: new Error('Ada, London') }]),
      scriptedReader([{ rejects: undefined }]),
      scriptedReader([]),
      { read, draw: read },
    ];
    for (const reader of readers) {
      setOutsideReader(reader);
      expect(await readWithReader(input)).toEqual({ away: true });
    }
  });

  it('two calls at a time each get their own answer: a late one, one given twice, one ended', async () => {
    const document = good();
    const result = (name: string): DocResult => ({
      ok: true,
      document: { ...document, lines: [{ line: 1, page: 1, text: name, role: 'text' }] },
      resume: null,
    });
    const stop = new AbortController();
    setOutsideReader(
      scriptedReader([
        { late: 30, gives: result('late') },
        { gives: result('first'), again: result('second') },
        'waits',
      ]),
    );
    const calls = [
      readWithReader(input),
      readWithReader(input),
      readWithReader({ ...input, signal: stop.signal }),
    ];
    stop.abort();
    const told = (await Promise.all(calls)).map((answer) =>
      'document' in answer ? answer.document.lines[0]?.text : answer,
    );
    expect(told).toEqual(['late', 'first', { ok: false, code: 'time' }]);
  });
});

describe('an answer that fits', () => {
  it('comes through as it is, the first of a file and a later one', async () => {
    expect(await answered({ ok: true, document: good(), resume: RESUME })).toEqual({
      ok: true,
      document: good(),
      resume: RESUME,
    });
    const next = { ...good(), pages: [{ page: 3, kind: 'text', width: 1, height: 1 }] };
    const last = { ok: true, document: next, resume: null };
    expect(await answered(last, { ...input, resume: RESUME })).toEqual(last);
    // What waited behind the last page may come alone.
    const rest = { ok: true, document: { ...good(), pages: [] }, resume: null };
    expect(await answered(rest, { ...input, resume: RESUME })).toEqual(rest);
  });

  it('has every box rounded to six decimals, wherever it stands', async () => {
    const document = good();
    const box = { x0: 1e-300, y0: 0.123_456_4, x1: 0.123_456_6, y1: 1 - 1e-12 };
    const rounded = { x0: 0, y0: 0.123_456, x1: 0.123_457, y1: 1 };
    (document.lines[0] as DocLine).box = box;
    const [place] = document.tables[0]?.places[0] ?? [];
    Object.assign(place as object, { box });
    const answer = await answered({ ok: true, document, resume: null });
    if (!('document' in answer)) throw new Error('refused');
    expect(answer.document.lines[0]?.box).toEqual(rounded);
    expect(answer.document.tables[0]?.places[0]?.[0]?.box).toEqual(rounded);
  });

  it('keeps no `detail`, nor any other member we do not know', async () => {
    const document = good();
    const spoken = { detail: 'Ada, London' };
    const loud = {
      ...document,
      ...spoken,
      pages: document.pages.map((page) => ({ ...page, ...spoken })),
      lines: document.lines.map((line) => ({ ...line, ...spoken })),
      tables: document.tables.map((found) => ({
        ...found,
        ...spoken,
        table: { ...found.table, ...spoken },
        places: found.places.map((row) => row.map((place) => place && { ...place, ...spoken })),
      })),
      attachments: document.attachments.map((one) => ({ ...one, ...spoken })),
      notices: document.notices.map((notice) => ({ ...notice, ...spoken })),
    };
    const answer = await answered({ ok: true, document: loud, resume: null, ...spoken });
    expect(answer).toEqual({ ok: true, document, resume: null });
    expect(await answered({ ok: false, code: 'encrypted', ...spoken })).toEqual({
      ok: false,
      code: 'encrypted',
    });
  });

  it('may be as large as the reader lets it be', async () => {
    const document = good();
    const { maxPages, maxChars, maxCells, maxColumns, maxItems, pagesPerCall } = READER_FIGURES;
    const pages = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ page: i + 1, kind: 'text', width: 1, height: 1 }));
    const columns = Array.from({ length: maxColumns }, (_, i) => `c${i}`);
    const rows = Array.from({ length: maxCells / maxColumns }, () => columns.map(() => null));
    const largest = [
      { ...document, pages: pages(pagesPerCall) },
      { ...document, format: 'docx', pages: pages(maxPages) },
      {
        ...document,
        lines: [{ line: 1, page: maxPages, text: 'x'.repeat(maxChars), role: 'text' }],
        tables: [],
      },
      {
        ...document,
        lines: Array.from({ length: maxItems - maxColumns }, (_, i) => ({
          line: i + 1,
          page: 1,
          text: '',
          role: 'text',
        })),
        tables: [{ number: 1, table: { name: '', columns, rows }, places: rows, page: 1 }],
        attachments: [],
      },
    ];
    for (const one of largest) {
      expect(await answered({ ok: true, document: one, resume: null })).toMatchObject({ ok: true });
    }
  });
});

describe('an answer that does not fit is `corrupt`', () => {
  /** `good()` with one value at `path` replaced. */
  function changed(path: string, value: unknown): unknown {
    const document = structuredClone(good()) as unknown;
    const keys = path.split('.');
    const last = keys.pop() as string;
    let at = document as Record<string, unknown>;
    for (const key of keys) at = at[key] as Record<string, unknown>;
    at[last] = value;
    return document;
  }
  const page = (number: number) => ({ page: number, kind: 'text', width: 1, height: 1 });
  const line = (number: number, text = '') => ({ line: number, page: 1, text, role: 'text' });
  const table = (number: number, columns: number, rows: number) => {
    const row = Array.from({ length: columns }, () => null);
    const all = Array.from({ length: rows }, () => row);
    return {
      number,
      table: { name: '', columns: row.map(() => 'c'), rows: all },
      places: all,
      page: 1,
    };
  };
  const { maxPages, maxChars, maxUnpackedBytes, maxCells, maxColumns, maxItems, pagesPerCall } =
    READER_FIGURES;
  /** Says that it is longer than it is, so that no test needs the memory. */
  class Large extends Uint8Array {
    override get length(): number {
      return maxUnpackedBytes;
    }
  }

  const CASES: [string, unknown][] = [
    ['format', 'zip'],
    ['format', 'toString'],
    ['format', undefined],
    ['pages', null],
    ['pages', Array.from({ length: pagesPerCall + 1 }, (_, i) => page(i + 1))],
    ['pages', [page(2)]],
    ['pages', [page(1), page(3)]],
    ['pages', [page(1), page(1)]],
    ['pages.0.page', 0],
    ['pages.0.page', '1'],
    ['pages.0.kind', 'video'],
    ['pages.0.width', -1],
    ['pages.0.height', Number.POSITIVE_INFINITY],
    ['lines', { length: 1 }],
    ['lines', [null]],
    ['lines', new Array(3)],
    ['lines', [line(2), line(1)]],
    ['lines', [line(2), line(2)]],
    ['lines', Array.from({ length: maxItems + 1 }, (_, i) => line(i + 1))],
    ['lines', [line(1, 'x'.repeat(maxChars)), line(2, 'x')]],
    ['lines.0.line', 0],
    ['lines.0.line', 1.5],
    ['lines.0.line', maxUnpackedBytes + 1],
    ['lines.0.page', maxPages + 1],
    ['lines.0.text', 5],
    ['lines.0.role', 'title'],
    ['lines.0.box.x0', -0.1],
    ['lines.0.box.y1', 1.1],
    ['lines.0.box.y1', 0.05], // over its own top
    ['lines.0.box.x1', Number.NaN],
    ['lines.1.maybeHidden', false],
    ['tables', 'none'],
    ['tables', [table(1, maxColumns, maxCells / maxColumns + 1)]],
    ['tables.0.number', 0],
    ['tables.0.number', maxUnpackedBytes + 1],
    ['tables.1.number', 1], // twice
    ['tables.1.continues', 'yes'],
    ['tables.0.page', maxPages + 1],
    ['tables.0.table', null],
    ['tables.0.table.name', null],
    ['tables.0.table.name', 'x'.repeat(maxChars + 1)],
    ['tables.0.table.columns', []],
    ['tables.0.table.columns', ['Name', null]],
    ['tables.0.table.columns', Array.from({ length: maxColumns + 1 }, () => 'c')],
    ['tables.0.table.rows', [['Ada']]],
    ['tables.0.table.rows', [['Ada', undefined]]],
    ['tables.0.table.rows', [['Ada', 36]]],
    [
      'tables.0.table.rows',
      [
        ['Ada', null],
        ['Bo', null],
      ],
    ], // more than places
    ['tables.0.places', [[null]]],
    ['tables.0.places.0.0.page', maxPages + 1],
    ['tables.0.places.0.0.line', 0],
    ['tables.0.places.0.0.from', -1],
    ['tables.0.places.0.0.to', maxUnpackedBytes + 1],
    ['tables.0.places.0.0.cell', 'A1'],
    ['tables.0.places.0.0.cell.row', -1],
    ['attachments', undefined],
    ['attachments.0.name', undefined],
    ['attachments.0.mediaType', {}],
    ['attachments.0.bytes', 'AQI='],
    ['attachments', [1, 2].map(() => ({ name: '', mediaType: '', bytes: new Large() }))],
    ['notices', new Array(1)],
    ['notices.0.code', 'send_everything'],
    ['notices.0.page', maxPages + 1],
    ['notices.0.count', -1],
    ['notices.0.count', maxUnpackedBytes + 1],
  ];
  it.each(CASES)('%s, case %#', async (path, value) => {
    const document = changed(path, value);
    expect(await answered({ ok: true, document, resume: null })).toEqual(CORRUPT);
  });

  it.each<[string, unknown]>([
    ['nothing', undefined],
    ['a text', 'Ada, London'],
    ['no `ok`', { document: good(), resume: null }],
    ['`ok` as a text', { ok: 'true', document: good(), resume: null }],
    ['no document', { ok: true, resume: null }],
    ['no word about going on', { ok: true, document: good() }],
    ['an unknown code', { ok: false, code: 'Ada, London' }],
    ['a code of every object', { ok: false, code: 'constructor' }],
    ['no code', { ok: false }],
    ['another version of `resume`', { ok: true, document: good(), resume: { v: 2 } }],
    [
      'a `resume` over 16 kB',
      { ok: true, document: good(), resume: { v: 1, rest: 'é'.repeat(8_190) } },
    ],
    [
      'a page of a Word file to go on from',
      { ok: true, document: { ...good(), format: 'docx' }, resume: RESUME },
    ],
    [
      'nothing read and more to read',
      { ok: true, document: { ...good(), pages: [] }, resume: RESUME },
    ],
  ])('%s', async (_, answer) => {
    expect(await answered(answer)).toEqual(CORRUPT);
  });

  it('a `resume` that is no JSON, and members that throw', async () => {
    const circle: Record<string, unknown> = { v: 1 };
    circle.rest = circle;
    const throws = Object.defineProperty({}, 'ok', {
      get() {
        throw new Error('Ada, London');
      },
    });
    expect(await answered({ ok: true, document: good(), resume: circle })).toEqual(CORRUPT);
    expect(await answered(throws)).toEqual(CORRUPT);
  });

  it('another format, when the call went on in a PDF', async () => {
    const answer = { ok: true, document: { ...good(), format: 'docx' }, resume: null };
    expect(await answered(answer)).toMatchObject({ ok: true });
    expect(await answered(answer, { ...input, resume: RESUME })).toEqual(CORRUPT);
  });
});

it('the figures are those of the reader', () => {
  const { maxPages, pagesPerCall, maxChars, maxUnpackedBytes } = DOC_LIMITS;
  expect(READER_FIGURES).toEqual({
    ...{ maxPages, pagesPerCall, maxChars, maxUnpackedBytes },
    ...{ maxCells: MAX_CELLS, maxItems: MAX_ITEMS, maxColumns: MAX_COLUMNS },
  });
});

describe('the stand-in', () => {
  it('reads documents of each format for real, and the port refuses nothing of them', async () => {
    const reader = realReader();
    const documents = madeUpDocuments();
    const formats = [...new Set(documents.map(({ format }) => format))];
    expect(formats.length).toBeGreaterThan(3);
    const files = formats.map((format) => documents.find((one) => one.format === format));
    // The hints of a text, a page and a mail, as the upload path will give them.
    const HINTS = { text: 'text', html: 'html', eml: 'eml' } as const;
    for (const file of files) {
      if (!file) throw new Error('no document');
      const hint = file.format in HINTS ? HINTS[file.format as keyof typeof HINTS] : undefined;
      const asked = { bytes: documentBytes(file), ...(hint && { hint }) };
      const real = await reader.read(asked);
      if (!real.ok) throw new Error(`${file.id}: ${real.code}`);
      expect(real.document.format).toBe(file.format);
      const notices = real.document.notices.map(({ detail: _, ...notice }) => notice);
      // Every box is rounded (TIMPUS03a), nothing else.
      const document = JSON.parse(JSON.stringify({ ...real.document, notices }), (key, value) =>
        /^[xy][01]$/.test(key) ? Math.round(value * 1e6) / 1e6 : value,
      );
      document.attachments = real.document.attachments;
      expect(await answered(real), file.id).toEqual({ ...real, document });
    }
    setOutsideReader(reader);
    expect(await readWithReader({ bytes: new Uint8Array() })).toEqual({ ok: false, code: 'empty' });
  }, 60_000);

  it('draws nothing: a prepared picture for each that was asked for', async () => {
    expect(await readHeader(PICTURE.jpeg)).toMatchObject({ kind: 'jpeg', width: 56, height: 28 });
    const { bytes } = input;
    const box = { x0: 0, y0: 0, x1: 1, y1: 1 };
    const asked = { bytes, page: 3, cut: 'bands' as const, places: [{ box }] };
    for (const reader of [realReader(), scriptedReader([])]) {
      const drawn = await reader.draw(asked);
      expect(drawn).toMatchObject({ page: 3, turn: 0, places: [PICTURE] });
      expect(drawn.pieces.map(({ id }) => id)).toEqual(['3-0-1', '3-0-2']);
      expect(drawn.pieces[1]?.toPage(box)).toEqual({ ...box, y0: 0.45 });
    }
    expect(preparedCuts({ bytes, page: 1, cut: 'none' }).pieces).toEqual([]);
    expect(preparedCuts({ bytes, page: 1, cut: 'whole' }).pieces).toHaveLength(1);
    const strips = [{ from: 0, share: 0.2 }];
    expect(preparedCuts({ bytes, page: 1, cut: { strips } }).pieces).toHaveLength(1);
    const ended = scriptedReader([], [{ rejects: new Error('away') }, 'waits']);
    await expect(ended.draw(asked)).rejects.toThrow('away');
    await expect(ended.draw({ ...asked, signal: AbortSignal.abort() })).rejects.toThrow('time');
    expect(ended.draws).toHaveLength(2);
  });
});

describe('no production code reaches the parsers', () => {
  const root = fileURLToPath(new URL('../../../../', import.meta.url));
  const PORT = 'packages/server/src/intake/document-reader.ts';

  /** The test folder of a package, an app or a tool. A folder named so anywhere else is
   * production code (`src/inbox/channels/test/`), as `isTestPath` of tools/checks/lib.mjs has it. */
  const TESTS = /^(packages|apps|tools)\/[^/]+\/(test|tests|__tests__|e2e)\//;

  /** Apps, packages without their tests, and what builds the hosted servers: all that
   * `autobuild/steps/timpu-gate.mjs outside` walks, and folders of `src` that are only named so.
   * Lines that are only a comment do not count. */
  function* production(folder: string): Generator<[file: string, text: string]> {
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
      const file = `${folder}/${entry.name}`;
      if (entry.isDirectory()) {
        if (/^(node_modules|dist|\..*)$/.test(entry.name) || TESTS.test(`${file}/`)) continue;
        if (file !== 'packages/intake-docs') yield* production(file);
      } else if (/(?<!\.test)\.[mc]?[jt]sx?$/.test(entry.name)) {
        const text = readFileSync(join(root, file), 'utf8');
        yield [file, text.replace(/^\s*(\/\/|\/?\*).*$/gm, '')];
      }
    }
  }
  const files = new Map(['packages', 'apps', 'tools/build'].flatMap((f) => [...production(f)]));

  it('only types of @erp/intake-docs are imported, and its process is named nowhere', () => {
    expect(files.size).toBeGreaterThan(1000);
    const taking: string[] = [];
    for (const [file, text] of files) {
      expect(text, file).not.toMatch(
        /\b(processRunner|childRunner)\b|intake-docs\/(src\/)?process|['"`][^'"`\n]*process\/host/,
      );
      const mentions = text.match(/['"`][^'"`\n]*intake-docs[^'"`\n]*['"`]/g) ?? [];
      const typed =
        text.match(/^\s*(import|export) type\s[^;]*?from\s+['"]@erp\/intake-docs['"]/gm) ?? [];
      expect(mentions.length, `${file}: ${mentions.join(' ')}`).toBe(typed.length);
      if (typed.length > 0) taking.push(file);
    }
    expect(taking).toContain(PORT);
  });

  it('no test code is imported, so the stand-in, which does read, is out of reach', () => {
    expect(files.has('packages/server/src/inbox/channels/test/adapter.ts')).toBe(true);
    const intoTests = (file: string, text: string) =>
      [...text.matchAll(/['"`](\.{1,2}\/[^'"`\n]*)['"`]/g)]
        .map(([, to = '']) => join(dirname(file), to))
        .filter((to) => TESTS.test(to));
    const standIn = "export { realReader } from '../../test/intake/document-stand-in.ts';";
    expect(intoTests(PORT, standIn)).toEqual(['packages/server/test/intake/document-stand-in.ts']);
    expect([...files].flatMap(([file, text]) => intoTests(file, text))).toEqual([]);
  });

  it('nothing fills the port', () => {
    const naming = [...files].filter(([, text]) => /\bsetOutsideReader\b/.test(text));
    expect(naming.map(([file]) => file)).toEqual([PORT]);
  });

  it('the import rule refuses the reading process to every folder but its own, tests excepted', () => {
    const require = createRequire(import.meta.url);
    const { forbidden } = require('../../../../.dependency-cruiser.cjs') as {
      forbidden: {
        name: string;
        severity: string;
        from: { pathNot: string };
        to: { path: string };
      }[];
    };
    const rule = forbidden.find(({ name }) => name === 'intake-docs-process-only-itself');
    if (!rule) throw new Error('no such rule');
    expect(rule.severity).toBe('error');
    const refuses = (from: string, to: string) =>
      !new RegExp(rule.from.pathNot).test(from) && new RegExp(rule.to.path).test(to);
    const HOST = 'packages/intake-docs/src/process/host.ts';
    for (const from of [
      PORT,
      'apps/worker/src/main.ts',
      'tools/build/api.mjs',
      'packages/x/a.ts',
    ]) {
      expect(refuses(from, HOST), from).toBe(true);
      expect(refuses(from, '@erp/intake-docs/process'), from).toBe(true);
      expect(refuses(from, 'packages/intake-docs/src/index.ts'), from).toBe(false);
    }
    expect(refuses('packages/intake-docs/src/read.ts', HOST)).toBe(false);
    expect(refuses('packages/server/test/intake/document-stand-in.ts', HOST)).toBe(false);
  });
});
