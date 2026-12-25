// @vitest-environment node
// The shapes of design 10.1: the defaults of the limits, and that both entries export every name.
// The types are checked by `pnpm typecheck`, which covers this folder.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  Band,
  Box,
  Cell,
  DocAttachment,
  DocErrorCode,
  DocFormat,
  DocLimits,
  DocLine,
  DocNotice,
  DocNoticeCode,
  DocPage,
  DocResult,
  DocResume,
  FoundTable,
  PageImage,
  Place,
  ReadDocument,
  ReaderProcess,
  ReaderRunner,
  SourceTable,
  Turn,
} from '../src/index.ts';
import * as api from '../src/index.ts';
import type { DocGroup, ExpectedDocument, ExpectedTable } from '../src/testing/index.ts';

describe('DOC_LIMITS', () => {
  it('holds the defaults of design 10.1 and nothing else', () => {
    expect(api.DOC_LIMITS).toStrictEqual({
      maxBytes: 26_214_400,
      maxUnpackedBytes: 104_857_600,
      maxEntries: 2_000,
      maxPages: 500,
      pagesPerCall: 25,
      maxPixels: 50_000_000,
      maxChars: 5_000_000,
      maxElements: 300_000,
      maxMemory: 536_870_912,
      maxPageMs: 5_000,
      maxMs: 12_000,
    });
    expectTypeOf(api.DOC_LIMITS).toEqualTypeOf<Readonly<DocLimits>>();
  });

  it('is frozen', () => {
    expect(Object.isFrozen(api.DOC_LIMITS)).toBe(true);
    expect(() => {
      (api.DOC_LIMITS as DocLimits).maxPages = 1;
    }).toThrow(TypeError);
  });
});

describe('the entries of the package', () => {
  it('are the two of package.json, and load by their names', async () => {
    const root = await import('@erp/intake-docs');
    expect(Object.keys(root)).toEqual([
      'DOC_LIMITS',
      'cropPlace',
      'cutBands',
      'wholeImage',
      'drawPage',
      'DocReadError',
      'readDocument',
    ]);
    expect(root.DOC_LIMITS).toStrictEqual(api.DOC_LIMITS);
    expect(Object.keys(await import('@erp/intake-docs/testing')).sort()).toEqual([
      'borderDocuments',
      'documentBytes',
      'madeUpDocuments',
      'scoreExtraction',
    ]);
  });

  it('declare the shapes', () => {
    expectTypeOf<Cell>().toEqualTypeOf<string | null>();
    expectTypeOf<SourceTable>().toEqualTypeOf<{
      name: string;
      columns: string[];
      rows: Cell[][];
    }>();
    expectTypeOf<DocFormat>().toEqualTypeOf<'pdf' | 'docx' | 'eml' | 'html' | 'text' | 'image'>();
    expectTypeOf<Turn>().toEqualTypeOf<0 | 90 | 180 | 270>();
    expectTypeOf<DocGroup>().toEqualTypeOf<'clean' | 'text' | 'scan' | 'photo' | 'hand'>();
    expectTypeOf<DocErrorCode>().toEqualTypeOf<
      | 'too_large'
      | 'unknown_format'
      | 'heic'
      | 'encrypted'
      | 'corrupt'
      | 'empty'
      | 'unpacked_too_large'
      | 'too_many_pages'
      | 'picture_too_large'
      | 'time'
    >();
    expectTypeOf<DocNoticeCode>().toEqualTypeOf<
      | 'hidden_text'
      | 'hidden_unsure'
      | 'bodies_differ'
      | 'pictures_skipped'
      | 'attachment_skipped'
      | 'table_uncertain'
      | 'header_renamed'
      | 'merged_cells'
      | 'encoding_guessed'
      | 'text_cut'
      | 'page_unread'
    >();
  });

  it('give a document and what it must give', () => {
    const box: Box = { x0: 0, y0: 0, x1: 1, y1: 1 };
    const place: Place = { page: 1, box };
    const table: SourceTable = { name: 'table_1', columns: ['item'], rows: [['hose']] };
    const line: DocLine = { line: 1, page: 1, text: 'Price list', box, role: 'heading' };
    const found: FoundTable = { number: 1, table, places: [[place]], page: 1 };
    const page: DocPage = { page: 1, kind: 'text', width: 595, height: 842 };
    const attachment: DocAttachment = {
      name: 'note.txt',
      mediaType: 'text/plain',
      bytes: new Uint8Array(),
    };
    const notice: DocNotice = { code: 'hidden_text', page: 1, count: 1 };
    const document: ReadDocument = {
      format: 'pdf',
      pages: [page],
      lines: [line],
      tables: [found, { ...found, continues: true }],
      attachments: [attachment],
      notices: [notice],
    };
    const resume: DocResume = { v: 1, page: 2 };
    const results: DocResult[] = [
      { ok: true, document, resume },
      { ok: true, document, resume: null },
      { ok: false, code: 'corrupt' },
    ];
    const image: PageImage = { width: 1, height: 1, page: 1, turn: 0, jpeg: new Uint8Array() };
    const band: Band = { ...image, id: '1-1', toPage: (b) => b };
    const expected: ExpectedTable = { table, places: [[place], [null]] };
    const made: ExpectedDocument = {
      id: 'clean-en-1',
      group: 'clean',
      language: 'en',
      file: 'clean-en-1.pdf',
      format: 'pdf',
      tables: [expected],
    };
    expect([results.length, band.toPage(box), made.tables.length]).toEqual([3, box, 1]);
  });

  it('declare the runner of the reading process, which the caller brings', () => {
    expectTypeOf<ReaderRunner['start']>().parameters.toEqualTypeOf<
      [{ entry: URL; maxMemory: number }]
    >();
    expectTypeOf<ReaderRunner['start']>().returns.toEqualTypeOf<ReaderProcess>();
    expectTypeOf<keyof ReaderProcess>().toEqualTypeOf<
      'send' | 'onData' | 'pause' | 'resume' | 'onEnd' | 'kill'
    >();
  });
});
