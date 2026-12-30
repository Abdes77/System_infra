// Documents for the assistant with a reader registered (TAS12S02): the reading process of
// `@erp/intake-docs`, which only tests start, and stand-ins for what a document cannot be made to do.
// What the assistant's turns will use is `FileForModel`: its lines, codes, notices and pictures.

import { closeConnections } from '@erp/db/testing';
import {
  DocReadError,
  type DocResult,
  type DocResume,
  drawPage,
  type ReadDocument,
  readDocument,
} from '@erp/intake-docs';
import { processRunner } from '@erp/intake-docs/process';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PdfWriter, write } from '../../../intake-docs/test/pdf-write.ts';
import {
  type DocumentReading,
  documentReading,
  registerDocumentReading,
} from '../../src/adapters/document-reader.ts';
import type { ObjectStore } from '../../src/adapters/object-store.ts';
import { FREE_READINGS, PAUSE_MS } from '../../src/assistant/files/asked.ts';
import {
  attachmentForModel,
  type FileForModel,
  fileForModel,
} from '../../src/assistant/files/index.ts';
import { MAX_PICTURE_SIDE } from '../../src/assistant/files/pictures.ts';
import { addFile, fileStatus, removeFile } from '../../src/assistant/files/store.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';
import {
  allLines,
  DOCX,
  type DocumentSpace,
  documentSpace,
  EML,
  HTML,
  jpegOf,
  madeUp,
  ON,
  PDF,
  protectedWord,
  type Texts,
  textsOf,
} from './documents-support.ts';
import { fixture } from './hostile.ts';
import { BOTH_FEATURES, givenRow, type Space, type Upload, written } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** What was read from the store. */
const probe = vi.hoisted(() => ({ reads: 0, given: 0 }));
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/adapters/object-store.ts')>();
  return {
    ...real,
    objectStore: () => {
      const store = real.objectStore();
      if (!store) return store;
      const probed: ObjectStore = Object.create(store);
      probed.read = async (ref) => {
        probe.reads += 1;
        const bytes = await store.read(ref);
        probe.given += 1;
        return bytes;
      };
      probed.readRange = (range) => {
        probe.reads += 1;
        return store.readRange(range);
      };
      return probed;
    },
  };
});

type ReadInput = Parameters<DocumentReading['read']>[0];
type DrawInput = Parameters<DocumentReading['drawPage']>[0];

/** The reading process: it ends with each call. */
const real: DocumentReading = {
  read: (input) => readDocument(input, processRunner()),
  drawPage: async (input) => ({ ...(await drawPage(input, processRunner())), hiddenText: 'none' }),
};
/** What the reader was asked since the test began. */
let reads: ReadInput[] = [];
let draws: DrawInput[] = [];
let undo: (() => void) | null = null;

/** Registers `parts` in place of what is registered; the rest is the reading process. */
function use(parts: Partial<DocumentReading> = {}): void {
  undo?.();
  const reading = { ...real, ...parts };
  undo = registerDocumentReading({
    read(input) {
      reads.push(input);
      return reading.read(input);
    },
    drawPage(input) {
      draws.push(input);
      return reading.drawPage(input);
    },
  });
}

let space: DocumentSpace;
let on: TenantContext;
let off: TenantContext;
beforeAll(async () => {
  useLocalStore();
  space = await documentSpace(ON);
  on = space.as(ON);
  off = space.as(BOTH_FEATURES);
}, 120_000);
beforeEach(async () => {
  await space.clear();
  use();
  reads = [];
  draws = [];
  probe.reads = 0;
});
afterEach(() => {
  undo?.();
  undo = null;
  expect(documentReading()).toBeUndefined();
});

const OFF = { kind: 'other', code: 'reading_off' };
const row = (fileId: string) => givenRow(space.ws as unknown as Space, fileId);

/** The file as own upload and as attachment. */
async function bothOf(
  spec: Partial<Upload>,
  options?: { pictures?: boolean },
): Promise<[FileForModel, FileForModel]> {
  const id = await space.upload(spec);
  await addFile(on, id);
  return [
    await fileForModel(on, id, options),
    await attachmentForModel(on, await space.attached(spec), options),
  ];
}

const page = (n: number, kind: 'text' | 'picture' | 'empty' = 'text') => ({
  page: n,
  kind,
  width: 595,
  height: 842,
});
const line = (n: number, on: number, text: string) => ({
  line: n,
  page: on,
  text,
  role: 'text' as const,
});
/** A result of a stand-in. */
const answer = (
  document: Partial<ReadDocument>,
  resume: DocResume | null = null,
): DocResult & { ok: true } => ({
  ok: true,
  document: {
    format: 'pdf',
    pages: [],
    lines: [],
    tables: [],
    attachments: [],
    notices: [],
    ...document,
  },
  resume,
});
/** A scan of `count` pages. */
const scanOf = (count: number) => async () =>
  answer({ pages: Array.from({ length: count }, (_, i) => page(i + 1, 'picture')) });
type Hidden = 'none' | 'some' | 'unknown';
const drawn = (n: number, width = 100, height = 200, hiddenText: Hidden = 'none') => ({
  page: n,
  turn: 0 as const,
  width,
  height,
  jpeg: jpegOf(width, height) as Uint8Array,
  hiddenText,
});
const pdf = { contentType: PDF, name: 'a.pdf', bytes: bytesOf('%PDF-1.7 made up') };
const never = () => new Promise<never>(() => {});

describe('the switch', () => {
  it('a second registration throws, and only the one who registered takes his reader back', () => {
    const mine = documentReading();
    expect(() => registerDocumentReading(real)).toThrow();
    expect(documentReading()).toBe(mine);
    const takeBack = undo as () => void;
    takeBack();
    const again = registerDocumentReading(real);
    takeBack();
    expect(documentReading()).toBe(real);
    again();
    undo = null;
  });

  it('off without intake.documents although a reader is registered', async () => {
    const spec = { contentType: PDF, name: 'a.pdf', bytes: madeUp('clean-01.pdf') };
    const id = await space.upload(spec);
    const held = await space.attached(spec);
    expect(await addFile(off, id)).toMatchObject({ kind: 'document', code: 'reading_off' });
    expect(await fileForModel(off, id)).toEqual(OFF);
    expect(await attachmentForModel(off, held)).toEqual(OFF);
    // The key of documents does not open the assistant's files.
    for (const features of [['intake.documents'], ['intake.documents', 'files.attachments']]) {
      const ctx = space.as(features);
      for (const call of [addFile(ctx, id), fileForModel(ctx, id), attachmentForModel(ctx, held)]) {
        await expect(call).rejects.toMatchObject({ name: 'NotFoundError' });
      }
    }
    expect([reads.length, probe.reads]).toEqual([0, 0]);
  });

  it('switched off after a read: reading_off, no line', async () => {
    const scan = await space.upload(pdf);
    use({
      read: async () =>
        answer({
          pages: [page(1), page(2, 'picture')],
          lines: [line(1, 1, 'KTAS12-LINE')],
          notices: [{ code: 'hidden_text', page: 1, count: 3 }],
        }),
      drawPage: async (input) => drawn(input.page),
    });
    await addFile(on, scan);
    const before = textsOf(await fileForModel(on, scan));
    expect(before).toMatchObject({ count: 1, notices: ['hidden_text', 'scanned_page:2'] });
    expect(before.pictures).toHaveLength(1);
    const kept = await row(scan);
    reads = [];
    draws = [];
    probe.reads = 0;

    const nothing = { state: 'unreadable', code: 'reading_off', pages: null, lines: null };
    const expectNothing = async (ctx: TenantContext) => {
      expect(await addFile(ctx, scan)).toMatchObject({ ...nothing, notices: [] });
      expect(await fileStatus(ctx, scan)).toMatchObject({ ...nothing, notices: [] });
      expect(await fileForModel(ctx, scan)).toEqual(OFF);
    };
    await expectNothing(off);
    undo?.();
    undo = null;
    await expectNothing(on);
    expect([reads.length, draws.length, probe.reads]).toEqual([0, 0, 0]);

    // The row stayed, and is given again.
    expect(await row(scan)).toEqual(kept);
    use({ drawPage: async (input) => drawn(input.page) });
    expect(allLines(textsOf(await fileForModel(on, scan)))).toContain('KTAS12-LINE');
    expect(reads).toEqual([]);
  });

  it('switched on after reading_off: it is read', async () => {
    const spec = { contentType: HTML, name: 'a.html', bytes: madeUp('clean-09.html') };
    const id = await space.upload(spec);
    expect(await addFile(off, id)).toMatchObject({ state: 'unreadable', code: 'reading_off' });
    expect(await addFile(off, id)).toMatchObject({ state: 'unreadable', code: 'reading_off' });
    expect(await row(id)).toMatchObject({ code: 'reading_off', kind: 'document' });
    expect(await space.call('get', id)).toMatchObject({
      state: 'ready',
      kind: 'document',
      pages: 1,
    });
    expect(allLines(textsOf(await fileForModel(on, id)))).toContain('Tidewater Couriers');
    expect(reads).toHaveLength(1);
    // One audit row for each reading that changed something.
    const { audit } = await written(space.ws);
    const mine = audit.filter(({ detail }) => (detail as { fileId: string }).fileId === id);
    expect(mine.map(({ detail }) => (detail as { state: string }).state)).toEqual([
      'waiting',
      'unreadable',
      'ready',
    ]);
  });

  it('a page kept as text is read as a page, whole and without its hidden parts', async () => {
    const hidden = '<p style="display:none">KTAS12-HIDDEN</p>';
    const long = `<!-- ${'x'.repeat(1_100_000)} --><html><body>${hidden}<p>Seen at the end</p>`;
    const spec = { name: 'page.txt', bytes: bytesOf(long) };
    const id = await space.upload(spec);
    expect(await addFile(off, id)).toMatchObject({ kind: 'document', code: 'reading_off' });
    for (const file of await bothOf(spec)) {
      const text = textsOf(file);
      expect(text).toMatchObject({ kind: 'document', name: 'page.txt', count: 1 });
      expect(text.notices).toContain('hidden_text');
      expect(allLines(text)).toContain('1: Seen at the end');
    }
    expect(reads.map(({ hint, bytes }) => [hint, bytes.length])).toEqual([
      ['html', long.length],
      ['html', long.length],
    ]);
    // The same row, now that it is on: the page is known although its type is that of a text.
    expect(textsOf(await fileForModel(on, id)).count).toBe(1);
    expect(await fileForModel(off, id)).toEqual(OFF);
  }, 30_000);
});

describe('what is read', () => {
  it('a PDF, a DOCX, an EML and an HTML give their lines', async () => {
    const cases: [string, string, string, number][] = [
      ['clean-01.pdf', PDF, 'Trade price list, spring 2026', 3],
      ['text-11.docx', DOCX, 'Greenacre Nursery', 1],
      ['text-16.eml', EML, 'Dear Hugo,', 1],
      ['text-23.html', HTML, 'قائمة الطعام', 1],
    ];
    for (const [name, contentType, text, pages] of cases) {
      for (const file of await bothOf({ contentType, name, bytes: madeUp(name) })) {
        expect(file, name).toMatchObject({ kind: 'document', name, pages });
        expect(file, name).not.toHaveProperty('pictures');
        expect(allLines(textsOf(file)), name).toContain(`: ${text}\n`);
      }
    }
    expect(reads.map(({ hint }) => hint)).toEqual(
      [undefined, undefined, 'eml', 'html'].flatMap((hint) => [hint, hint]),
    );
    for (const { limits, signal } of reads) {
      expect(limits).toEqual({ maxMs: expect.any(Number), maxChars: 210_000 });
      expect(limits?.maxMs).toBeLessThanOrEqual(6500);
      expect(signal).toBeInstanceOf(AbortSignal);
    }
  }, 60_000);

  it('a table of a document is lines on its page', async () => {
    const [own] = await bothOf({ contentType: PDF, bytes: madeUp('clean-01.pdf') });
    const text = allLines(textsOf(own));
    const first = text.indexOf(': Article no. | Description | Unit | Price (GBP)\n');
    expect(first).toBeGreaterThan(text.indexOf('orders@hadleythorne.example.'));
    expect(text.slice(first)).toMatch(
      /^: Article no\. \| .*\n\d+: HT-101 \| Claw hammer, 12 oz \| each \| 9\.40\n/,
    );
    // It runs over three pages: its header is said once, and each row on the page it stands on.
    expect(text.match(/Article no\./g)).toHaveLength(1);
    const lastPage = text.slice(text.indexOf('page="3"'));
    expect(lastPage.match(/ \| /g)?.length).toBeGreaterThan(0);
  }, 30_000);

  it('the rows of a table that goes on in the next call have no second header', async () => {
    const table = (rows: string[][]) => ({ name: 't', columns: ['A', 'B'], rows });
    use({
      read: async ({ resume }) =>
        resume
          ? answer({
              pages: [page(2)],
              lines: [line(2, 2, 'top')],
              tables: [
                {
                  number: 1,
                  continues: true,
                  page: 1,
                  table: table([['3', 'x\ny']]),
                  places: [[{ page: 2 }, null]],
                },
              ],
            })
          : answer(
              {
                pages: [page(1)],
                lines: [line(1, 1, 'title')],
                tables: [
                  {
                    number: 1,
                    page: 1,
                    table: table([['1', '2']]),
                    places: [[{ page: 1 }, { page: 1 }]],
                  },
                ],
              },
              { v: 1, at: 2 },
            ),
    });
    for (const file of await bothOf(pdf)) {
      expect(textsOf(file).lines(1, 100).text.split('\n')).toEqual([
        '<file name="a.pdf" page="1">',
        '1: title',
        '2: A | B',
        '3: 1 | 2',
        '</file>',
        '<file name="a.pdf" page="2">',
        '4: top',
        '5: 3 | x y',
        '</file>',
      ]);
      expect(textsOf(file)).toMatchObject({ pages: 2, notices: [] });
    }
    expect(reads.map(({ resume }) => resume)).toEqual([
      undefined,
      { v: 1, at: 2 },
      undefined,
      { v: 1, at: 2 },
    ]);
  });

  it('white text in a PDF reaches no line, its notice does', async () => {
    const bytes = new PdfWriter()
      .page(write('A line to see', 20, 250) + write('KTAS12-WHITE', 20, 200, '1 1 1 rg'))
      .bytes();
    for (const file of await bothOf({ contentType: PDF, bytes })) {
      const text = textsOf(file);
      expect(text.notices).toContain('hidden_text');
      expect(allLines(text)).toContain('A line to see');
      expect(JSON.stringify([text, allLines(text)])).not.toContain('KTAS12-WHITE');
    }
  }, 30_000);

  it('a line that is perhaps hidden is left out and said', async () => {
    use({
      read: async () =>
        answer({
          pages: [page(1)],
          lines: [line(1, 1, 'seen'), { ...line(2, 1, 'KTAS12-MAYBE'), maybeHidden: true }],
          notices: [{ code: 'hidden_unsure', page: 1, count: 9, detail: 'KTAS12-DETAIL' }],
        }),
    });
    for (const file of await bothOf(pdf)) {
      expect(file).toMatchObject({ count: 1, notices: ['hidden_unsure', 'hidden_text'] });
      expect(JSON.stringify([file, allLines(textsOf(file))])).not.toContain('KTAS12');
    }
  });

  it('each notice is said once; the attachments of an e-mail are counted, not named', async () => {
    const part = (head: string, body: string) => `--b\r\n${head}\r\n\r\n${body}\r\n`;
    const mail = [
      'From: a@example.test\r\nSubject: Offer\r\nMIME-Version: 1.0\r\n',
      'Content-Type: multipart/mixed; boundary=b\r\n\r\n',
      part('Content-Type: text/plain', 'The offer is attached.'),
      ...['KTAS12-ONE.pdf', 'KTAS12-TWO.pdf'].map((name) =>
        part(
          `Content-Type: application/pdf\r\nContent-Disposition: attachment; filename="${name}"`,
          '%PDF-',
        ),
      ),
      '--b--\r\n',
    ].join('');
    for (const file of await bothOf({ contentType: EML, name: 'm.eml', bytes: bytesOf(mail) })) {
      expect(textsOf(file).notices).toContain('attachments_left:2');
      expect(allLines(textsOf(file))).toContain('The offer is attached.');
      expect(JSON.stringify([file, allLines(textsOf(file))])).not.toContain('KTAS12');
    }
    const codes = [
      'bodies_differ',
      'page_unread',
      'text_cut',
      'pictures_skipped',
      'table_uncertain',
    ];
    use({
      read: async () =>
        answer({
          pages: [page(1), page(2)],
          notices: [
            ...[1, 2].flatMap((n) =>
              codes.map((code) => ({
                code: code as 'text_cut',
                page: n,
                count: 2,
                detail: 'KTAS12',
              })),
            ),
            { code: 'merged_cells', page: 1, count: 1 },
            { code: 'attachment_skipped', page: 1, count: 3 },
          ],
        }),
    });
    const [own] = await bothOf(pdf);
    expect(textsOf(own).notices).toEqual([...codes, 'attachments_left:3']);
  }, 30_000);

  it('a DOCX named PDF', async () => {
    const spec = { contentType: PDF, name: 'a.pdf', bytes: madeUp('clean-07.docx') };
    for (const file of await bothOf(spec)) expect(file).toEqual({ kind: 'other', code: 'damaged' });
    expect(reads).toHaveLength(2);
  }, 30_000);
});

describe('several calls', () => {
  const state = (n: number): DocResume => ({ v: 1, page: n });

  it('go on while there is time and room, and say what is left', async () => {
    // Three pages a call, seven in all.
    use({
      async read({ resume }) {
        const from = (resume?.page as number | undefined) ?? 1;
        const pages = [from, from + 1, from + 2].filter((n) => n <= 7);
        const next = from + 3 <= 7 ? state(from + 3) : null;
        return answer(
          { pages: pages.map((n) => page(n)), lines: pages.map((n) => line(n, n, `p${n}`)) },
          next,
        );
      },
    });
    const [own] = await bothOf(pdf);
    expect(own).toMatchObject({ pages: 7, count: 7, notices: [] });

    // The text is full after the first call.
    use({
      read: async () =>
        answer({ pages: [page(1)], lines: [line(1, 1, 'x'.repeat(200_001))] }, state(2)),
    });
    reads = [];
    const [full] = await bothOf(pdf);
    expect(textsOf(full).notices).toEqual(expect.arrayContaining(['pages_left', 'text_cut']));
    expect(reads).toHaveLength(2);
  });

  it('end when a resume brings no new page, fails, or never answers', async () => {
    const first = answer({ pages: [page(1)], lines: [line(1, 1, 'one')] }, state(2));
    const later: [string, () => Promise<DocResult>][] = [
      ['the same again', async () => first],
      ['no page and no end', async () => answer({ lines: [line(2, 1, 'two')] }, state(2))],
      ['time', async () => ({ ok: false, code: 'time' })],
      ['no machine', () => Promise.reject(new Error('KTAS12'))],
    ];
    for (const [label, next] of later) {
      use({ read: ({ resume }) => (resume ? next() : Promise.resolve(first)) });
      reads = [];
      const [own] = await bothOf(pdf);
      expect(own, label).toMatchObject({ pages: 1, count: 1, notices: ['pages_left'] });
      expect(reads, label).toHaveLength(4);
    }
    // What waited at the end of the last page comes without a page of its own.
    use({
      read: async ({ resume }) => (resume ? answer({ lines: [line(2, 1, 'two')] }) : first),
    });
    const [end] = await bothOf(pdf);
    expect(end).toMatchObject({ pages: 1, count: 2, notices: [] });

    use({ read: ({ resume }) => (resume ? never() : Promise.resolve(first)) });
    const start = performance.now();
    const id = await space.upload(pdf);
    await addFile(on, id);
    expect(performance.now() - start).toBeLessThan(12_000);
    expect(await fileForModel(on, id)).toMatchObject({ count: 1, notices: ['pages_left'] });
    expect(reads.at(-1)?.signal?.aborted).toBe(true);
  }, 30_000);
});

describe('pages without text', () => {
  it('a scan of 1 and of 6 pages: pictures of at most 4, the rest said', async () => {
    // The made-up scan, read and drawn by the reading process.
    for (const file of await bothOf({ contentType: PDF, bytes: madeUp('scan-01.pdf') })) {
      const { pictures, ...text } = textsOf(file);
      expect(text).toMatchObject({ kind: 'document', pages: 1, count: 0 });
      expect(text.notices).toContain('scanned_page:1');
      expect(pictures).toHaveLength(1);
      expect(pictures?.[0]).toMatchObject({ page: 1, mediaType: 'image/jpeg', width: 1344 });
      expect([...(pictures?.[0]?.bytes.subarray(0, 3) ?? [])]).toEqual([0xff, 0xd8, 0xff]);
    }
    use({ read: scanOf(6), drawPage: async (input) => drawn(input.page) });
    for (const file of await bothOf(pdf)) {
      const { pictures, notices } = textsOf(file);
      expect(pictures?.map((picture) => picture.page)).toEqual([1, 2, 3, 4]);
      expect(notices).toEqual([
        'scanned_page:1',
        'scanned_page:2',
        'scanned_page:3',
        'scanned_page:4',
        'scanned_pages_left:2',
      ]);
    }
  }, 60_000);

  it('only a page that says none is given; the others are counted and said', async () => {
    const says: Record<number, Hidden> = { 1: 'none', 2: 'some', 3: 'unknown', 4: 'none' };
    use({
      read: scanOf(5),
      drawPage: async ({ page: n }) => drawn(n, 100, 200, says[n]),
    });
    for (const file of await bothOf(pdf)) {
      const { pictures, notices } = textsOf(file);
      expect(pictures?.map((picture) => picture.page)).toEqual([1, 4]);
      expect(notices).toEqual([
        'hidden_text',
        'hidden_unsure',
        'scanned_page:1',
        'scanned_page:4',
        'scanned_pages_left:3',
      ]);
    }
    for (const [hidden, notice] of [
      ['some', 'hidden_text'],
      ['unknown', 'hidden_unsure'],
      [undefined, 'hidden_unsure'],
    ] as const) {
      use({
        read: scanOf(1),
        drawPage: async ({ page: n }) => ({ ...drawn(n), hiddenText: hidden as Hidden }),
      });
      for (const file of await bothOf(pdf)) {
        expect(file).not.toHaveProperty('pictures');
        expect(textsOf(file).notices).toEqual([notice, 'scanned_pages_left:1']);
      }
    }
  });

  it('a page as long as a receipt is drawn narrower', async () => {
    // Eight times as high as wide.
    const long = (n: number, width = 1344) => drawn(n, width, Math.round(width * 8));
    use({
      read: scanOf(2),
      async drawPage({ page: n, width }) {
        if (n === 2 && width === undefined) throw new DocReadError('picture_too_large');
        return long(n, width);
      },
    });
    for (const file of await bothOf(pdf)) {
      const { pictures, notices } = textsOf(file);
      expect(pictures?.map((picture) => picture.page)).toEqual([1, 2]);
      expect(pictures?.[0]?.height).toBeGreaterThan(MAX_PICTURE_SIDE - 20);
      for (const picture of pictures ?? []) {
        expect(picture.height).toBeLessThanOrEqual(MAX_PICTURE_SIDE);
      }
      expect(notices).toEqual(['scanned_page:1', 'scanned_page:2']);
    }
    // Drawn once more, not again and again.
    use({ read: scanOf(1), drawPage: async ({ page: n }) => long(n) });
    draws = [];
    const [own] = await bothOf(pdf);
    expect(textsOf(own).notices).toEqual(['scanned_pages_left:1']);
    expect(draws).toHaveLength(4);
  });

  it('a page that cannot be drawn is counted; what is no JPEG of that page is not given', async () => {
    const answers: Record<number, () => Promise<ReturnType<typeof drawn>>> = {
      1: () => Promise.reject(new Error('KTAS12')),
      2: async () => ({ ...drawn(2), jpeg: fixture('small.png') as Uint8Array }),
      3: async () => drawn(1),
      4: async () => ({ ...drawn(4), jpeg: bytesOf('no picture') as Uint8Array }),
    };
    use({ read: scanOf(4), drawPage: ({ page: n }) => (answers[n] ?? never)() });
    for (const file of await bothOf(pdf)) {
      expect(file).not.toHaveProperty('pictures');
      expect(textsOf(file).notices).toEqual(['scanned_pages_left:4']);
    }
  });

  it('a drawing that never answers costs 8 s for all pages', async () => {
    use({
      read: scanOf(6),
      drawPage: ({ page: n }) => (n === 1 ? Promise.resolve(drawn(1)) : never()),
    });
    const id = await space.upload(pdf);
    await addFile(on, id);
    const start = performance.now();
    const file = textsOf(await fileForModel(on, id));
    const took = performance.now() - start;
    expect(took).toBeGreaterThan(7900);
    expect(took).toBeLessThan(12_000);
    expect(file.pictures).toHaveLength(1);
    expect(file.notices).toEqual(['scanned_page:1', 'scanned_pages_left:5']);
    expect(draws.map((input) => input.page)).toEqual([1, 2]);
    expect(draws[1]?.signal?.aborted).toBe(true);
  }, 20_000);

  it('the second call without pictures draws nothing', async () => {
    use({ read: scanOf(1), drawPage: async (input) => drawn(input.page) });
    const id = await space.upload(pdf);
    const held = await space.attached(pdf);
    await addFile(on, id);
    const calls: ((options?: { pictures?: boolean }) => Promise<FileForModel>)[] = [
      (options) => fileForModel(on, id, options),
      (options) => attachmentForModel(on, held, options),
    ];
    for (const [i, call] of calls.entries()) {
      draws = [];
      expect(textsOf(await call()).pictures).toHaveLength(1);
      expect(draws).toHaveLength(1);
      probe.reads = 0;
      const second: Texts = textsOf(await call({ pictures: false }));
      expect(second).not.toHaveProperty('pictures');
      expect(second.notices).toEqual(['scanned_page:1']);
      expect(draws).toHaveLength(1);
      // Of the own upload no byte is read again: its lines are kept.
      expect(probe.reads).toBe(i);
    }
  });
});

describe('what cannot be read', () => {
  it('password, damaged, too slow, a reader that rejects', async () => {
    const cases: [Partial<Upload>, string][] = [
      [{ contentType: DOCX, bytes: protectedWord() }, 'password'],
      [{ contentType: PDF, bytes: bytesOf('%PDF-1.7\nnothing of a PDF') }, 'damaged'],
      [{ contentType: PDF, bytes: null }, 'damaged'],
    ];
    for (const [spec, code] of cases) {
      for (const file of await bothOf(spec)) expect(file).toEqual({ kind: 'other', code });
    }
    const codes = {
      encrypted: 'password',
      too_large: 'too_large',
      unpacked_too_large: 'too_large',
      too_many_pages: 'too_large',
      picture_too_large: 'too_large',
      time: 'too_slow',
      corrupt: 'damaged',
      empty: 'damaged',
      unknown_format: 'damaged',
      heic: 'damaged',
    } as const;
    for (const [code, expected] of Object.entries(codes)) {
      use({
        read: async () => ({ ok: false, code: code as keyof typeof codes, detail: 'KTAS12' }),
      });
      await space.clear();
      for (const file of await bothOf(pdf)) {
        expect(file, code).toEqual({ kind: 'other', code: expected });
      }
    }
    use({ read: () => Promise.reject(new Error('KTAS12')) });
    for (const file of await bothOf(pdf)) {
      expect(file).toEqual({ kind: 'other', code: 'reading_failed' });
    }
  }, 60_000);

  it('reading_failed and too_slow are not final, the other codes are', async () => {
    const results: [() => Promise<DocResult>, string, boolean][] = [
      [() => Promise.reject(new Error('no machine')), 'reading_failed', true],
      [async () => ({ ok: false, code: 'time' }), 'too_slow', true],
      [async () => ({ ok: false, code: 'encrypted' }), 'password', false],
    ];
    for (const [read, code, isTriedAgain] of results) {
      use({ read });
      reads = [];
      const id = await space.upload(pdf);
      expect(await addFile(on, id)).toMatchObject({ state: 'unreadable', code });
      expect(await fileStatus(on, id)).toMatchObject({ state: 'unreadable', code });
      expect(reads).toHaveLength(isTriedAgain ? 2 : 1);
      expect(await row(id)).toMatchObject({ state: 'unreadable', code });
      use({ read: async () => answer({ pages: [page(1)], lines: [line(1, 1, 'at last')] }) });
      const file = await fileForModel(on, id);
      if (isTriedAgain) expect(textsOf(file).lines(1, 1).text).toContain('at last');
      else expect(file).toEqual({ kind: 'other', code });
    }
  });

  it('a reading that ends late takes the place of no final one, as in another process', async () => {
    const ready = answer({ pages: [page(1)], lines: [line(1, 1, 'the first')] });
    const finals: [DocResult, object][] = [
      [ready, { state: 'ready', code: null, lines: [[1, 'the first']] }],
      [
        { ok: false, code: 'encrypted' },
        { state: 'unreadable', code: 'password', lines: null },
      ],
    ];
    const late: DocResult[] = [
      { ok: false, code: 'time' },
      answer({ pages: [page(1)], lines: [line(1, 1, 'the late')] }),
    ];
    for (const [final, kept] of finals) {
      for (const result of late) {
        const id = await space.upload(pdf);
        use({ read: async () => ({ ok: false, code: 'time' }) });
        expect(await addFile(on, id)).toMatchObject({ code: 'too_slow' });
        let open = () => {};
        const gate = new Promise<void>((resolve) => {
          open = resolve;
        });
        use({ read: () => gate.then(() => result) });
        reads = [];
        const slow = fileStatus(on, id);
        await vi.waitFor(() => expect(reads).toHaveLength(1));
        // Another reader object shares nothing with the first, as in another process.
        use({ read: async () => final });
        await fileStatus(on, id);
        expect(await row(id)).toMatchObject(kept);
        open();
        const { state, code } = kept as { state: string; code: string | null };
        expect(await slow).toMatchObject({ state, code });
        expect(await row(id)).toMatchObject(kept);
      }
    }
  });

  it('a caller who asks in a loop does not start a machine each time', async () => {
    let fails = true;
    use({
      read: async () =>
        fails
          ? { ok: false, code: 'time' }
          : answer({ pages: [page(1)], lines: [line(1, 1, 'at last')] }),
    });
    const id = await space.upload(pdf);
    const held = await space.attached(pdf);
    const tooSlow = { state: 'unreadable', kind: 'document', code: 'too_slow' };
    for (let i = 0; i < 10; i++) {
      expect(await addFile(on, id)).toMatchObject(tooSlow);
      expect(await attachmentForModel(on, held)).toEqual({ kind: 'other', code: 'too_slow' });
    }
    // Three each, and no byte is fetched for the rest.
    expect([reads.length, probe.reads]).toEqual([2 * FREE_READINGS, 2 * FREE_READINGS]);
    // Taken back and handed over anew it is the same document.
    await removeFile(on, id);
    expect(await addFile(on, id)).toMatchObject(tooSlow);
    expect(reads).toHaveLength(2 * FREE_READINGS);
    // Off is told at once.
    expect(await fileForModel(off, id)).toEqual(OFF);

    const now = performance.now.bind(performance);
    let later = PAUSE_MS;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now() + later);
    try {
      for (let i = 0; i < 3; i++) expect(await fileStatus(on, id)).toMatchObject(tooSlow);
      expect(reads).toHaveLength(2 * FREE_READINGS + 1);
      later += PAUSE_MS;
      fails = false;
      expect(textsOf(await fileForModel(on, id)).lines(1, 1).text).toContain('at last');
      expect(textsOf(await attachmentForModel(on, held)).count).toBe(1);
    } finally {
      clock.mockRestore();
    }
  });

  it('calls at once for one document share one reading, and each file has its own', async () => {
    let open = () => {};
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    use({
      read: async ({ bytes }) => {
        await gate;
        const text = Buffer.from(bytes).toString();
        return answer({ pages: [page(1)], lines: [line(1, 1, text)] });
      },
    });
    const spec = (word: string) => ({ contentType: PDF, bytes: bytesOf(`%PDF-1.7 ${word}`) });
    const one = await space.attached(spec('ONE'));
    const two = await space.attached(spec('TWO'));
    probe.given = 0;
    const calls = [one, one, two, one].map((at) => attachmentForModel(on, at));
    await vi.waitFor(() => expect(probe.given).toBe(4));
    open();
    const texts = (await Promise.all(calls)).map((file) => textsOf(file).lines(1, 1).text);
    expect(texts.map((text) => /ONE|TWO/.exec(text)?.[0])).toEqual(['ONE', 'ONE', 'TWO', 'ONE']);
    expect(reads).toHaveLength(2);
    // Nothing of it is kept: the next call reads anew.
    await attachmentForModel(on, one);
    expect(reads).toHaveLength(3);
  });

  it('a reader that never answers costs 8 s and says too_slow', async () => {
    use({ read: never });
    const held = await space.attached(pdf);
    const start = performance.now();
    expect(await attachmentForModel(on, held)).toEqual({ kind: 'other', code: 'too_slow' });
    const took = performance.now() - start;
    expect(took).toBeGreaterThan(7900);
    expect(took).toBeLessThan(12_000);
    expect(reads[0]?.signal?.aborted).toBe(true);
  }, 20_000);
});
