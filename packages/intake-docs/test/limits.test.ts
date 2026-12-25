// @vitest-environment node
// Every member of `DocLimits`, just inside and just over (Q40.412), and `signal`. Behind each limit
// stands something that would give another answer, or fill the memory, if the limit were looked at
// only after it.
import { deflateSync } from 'node:zlib';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DOC_LIMITS, type DocLimits } from '../src/limits.ts';
import { writeFrame } from '../src/process/frames.ts';
import { readDocument } from '../src/read.ts';
import type { DocResult, ReaderRunner } from '../src/types.ts';
import { bomb, docx, entry, flate, inBody, PATIENT, para, png, slowPages } from './attacks.ts';
import { PdfWriter, write } from './pdf-write.ts';
import { readMany } from './read-many.ts';
import { isAlive, watchedRunner } from './watch.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;
const MB = 1_048_576;

const utf8 = (text: string) => new Uint8Array(Buffer.from(text));
const no = (code: string) => ({ ok: false, code });
function documentOf(result: DocResult | undefined) {
  if (!result?.ok) throw new Error(`no document: ${result?.code}`);
  return result.document;
}
const textOf = (result: DocResult | undefined) =>
  documentOf(result)
    .lines.map(({ text }) => text)
    .join('\n');

const pids: number[] = [];
afterAll(() => {
  expect(pids.filter(isAlive)).toEqual([]);
});

// ---------- what the reading process counts ----------

const LIMITS = {
  maxUnpackedBytes: 20_000,
  maxEntries: 10,
  maxPages: 4,
  pagesPerCall: 3,
  maxPixels: 10_000,
  maxChars: 1_000,
  maxElements: 100,
};

/** A Word file that unpacks to `size` bytes, all its parts together. */
function wordOf(size: number): Uint8Array {
  const body = (spaces: number) => inBody(para('seen') + ' '.repeat(spaces));
  const others = bytesIn(docx(body(0)));
  return docx(body(size - others));
}
/** By the list at the end of the zip. */
function bytesIn(zip: Uint8Array): number {
  const data = Buffer.from(zip);
  let sum = 0;
  for (let at = data.indexOf('PK\x01\x02'); at >= 0; at = data.indexOf('PK\x01\x02', at + 4)) {
    sum += data.readUInt32LE(at + 24);
  }
  return sum;
}
/** `docx` has four entries. */
const wordWith = (entries: number, last = entry('x')) =>
  docx(inBody(para('seen')), {
    more: Object.fromEntries(
      Array.from({ length: entries - 4 }, (_, i) => [
        `x${i}`,
        i === entries - 5 ? last : entry('x'),
      ]),
    ),
  });
/** Its last page fills any memory. */
function pdfOf(pages: number): Uint8Array {
  const writer = new PdfWriter();
  for (let page = 1; page < pages; page++) writer.page(write(`Page ${page}`, 20, 100));
  const packed = flate('0 0 m 9 9 l S\n'.repeat(74_899), 800);
  const form = `/Type /XObject /Subtype /Form /BBox [0 0 9 9] /Filter /FlateDecode`;
  const resources = `/XObject << /L ${writer.stream(form, packed)} >>`;
  return writer.page('/L Do', { resources }).bytes();
}
const plainPdf = (pages: number) => {
  const writer = new PdfWriter();
  for (let page = 1; page <= pages; page++) writer.page(write(`Page ${page}`, 20, 100));
  return writer.bytes();
};
const pixels = (width: number, height: number) =>
  png(width, height, deflateSync(Buffer.alloc(height * (1 + 3 * width))));

const INSIDE = {
  maxUnpackedBytes: () => wordOf(20_000),
  maxEntries: () => wordWith(10),
  maxPages: () => plainPdf(4),
  pagesPerCall: () => plainPdf(3),
  maxPixels: () => pixels(100, 100),
  maxChars: () => utf8('x'.repeat(1_000)),
  'maxElements of HTML': () => utf8(`${'<p>'.repeat(100)}seen`),
  // Eight stand around these: two relations and a list of none, the document, its body, and three
  // for the text.
  'maxElements of Word': () => docx(inBody(para('seen') + '<w:p/>'.repeat(92))),
};
const OVER = {
  maxUnpackedBytes: () => wordOf(20_001),
  'maxUnpackedBytes by far': () => docx(bomb(1_000)),
  // The one too many would be corrupt.
  maxEntries: () => wordWith(11, { ...entry('x'), says: 9 }),
  // The page after the last one would fill the memory.
  maxPages: () => pdfOf(5),
  pagesPerCall: () => pdfOf(4),
  // Without its pixels it would be corrupt.
  maxPixels: () => png(100, 101, deflateSync(Buffer.alloc(9))),
  'maxPixels by far': () => png(30_000, 30_000, flate('\0'.repeat(MB), 2_575)),
  maxChars: () => utf8('x'.repeat(1_001)),
  'maxChars by far': () => utf8('word '.repeat(5_000_000)),
  'maxElements of HTML': () => utf8(`${'<p>'.repeat(101)}seen`),
  // Its end is missing, which would be corrupt.
  'maxElements of Word': () =>
    docx(inBody(para('seen') + '<w:p/>'.repeat(93)).replace('</w:body></w:document>', '')),
};

describe('what a document may have', () => {
  let inside: Record<string, DocResult> = {};
  let over: Record<string, DocResult> = {};
  const runner = watchedRunner();

  beforeAll(async () => {
    const readAll = async (cases: Record<string, () => Uint8Array>, own?: ReaderRunner) => {
      const inputs = Object.values(cases).map((make) => ({ bytes: make() }));
      const results = await readMany(inputs, { limits: LIMITS, runner: own ?? runner });
      return Object.fromEntries(
        Object.keys(cases).map((name, i) => [name, results[i] as DocResult]),
      );
    };
    [inside, over] = await Promise.all([readAll(INSIDE), readAll(OVER)]);
    pids.push(...runner.pids);
  }, SPAWN_TIMEOUT);

  it('is read just inside of it', () => {
    for (const name of ['maxUnpackedBytes', 'maxEntries'] as const) {
      expect(textOf(inside[name]), name).toBe('seen');
    }
    expect(inside.maxPages).toMatchObject({ resume: { page: 4, pages: 4 } });
    expect(textOf(inside.pagesPerCall)).toBe('Page 1\nPage 2\nPage 3');
    expect(inside.pagesPerCall).toMatchObject({ resume: null });
    expect(documentOf(inside.maxPixels).pages).toEqual([
      { page: 1, kind: 'picture', width: 100, height: 100 },
    ]);
    expect(documentOf(inside.maxChars)).toMatchObject({ notices: [] });
    expect(textOf(inside.maxChars)).toHaveLength(1_000);
    expect(textOf(inside['maxElements of HTML'])).toBe('seen');
    expect(textOf(inside['maxElements of Word'])).toBe('seen');
  });

  it('just over it the answer is the one of the limit', () => {
    const codes = {
      maxUnpackedBytes: 'unpacked_too_large',
      'maxUnpackedBytes by far': 'unpacked_too_large',
      maxEntries: 'unpacked_too_large',
      maxPages: 'too_many_pages',
      maxPixels: 'picture_too_large',
      'maxPixels by far': 'picture_too_large',
      'maxElements of HTML': 'too_large',
      'maxElements of Word': 'too_large',
    };
    for (const [name, code] of Object.entries(codes)) expect(over[name], name).toEqual(no(code));
    for (const name of ['maxChars', 'maxChars by far']) {
      expect(textOf(over[name]), name).toHaveLength(1_000);
      expect(documentOf(over[name]).notices).toEqual([{ code: 'text_cut', page: 1, count: 1 }]);
    }
    expect(textOf(over.pagesPerCall)).toBe('Page 1\nPage 2\nPage 3');
    expect(over.pagesPerCall).toMatchObject({ resume: { page: 4, pages: 4 } });
  });

  it('and nothing behind the limit has taken memory', () => {
    // One process for all that is inside, one for all that is over: none was ended.
    expect(runner.watched).toHaveLength(2);
    for (const { peak } of runner.watched) expect(peak ?? 0).toBeLessThan(300);
  });
});

// ---------- what this side looks at ----------

describe('maxBytes', () => {
  it('is looked at before there is a process', async () => {
    const bytes = utf8('seen');
    const none: ReaderRunner = {
      start: () => {
        throw new Error('started');
      },
    };
    const read = (maxBytes: number) => readDocument({ bytes, limits: { maxBytes } }, none);
    expect(await read(3)).toEqual(no('too_large'));
    await expect(read(4)).rejects.toThrow('started');
  });
});

describe('maxMemory', () => {
  it(
    'ends a process that takes more, and not one that takes less',
    async () => {
      // Its 49 million pixels take 200 MB, all at once.
      const bytes = png(7_000, 7_000, flate('\0'.repeat(7_000 * 3 + 1), 7_000));
      const read = async (maxMemory: number) => {
        const runner = watchedRunner();
        const result = await readDocument({ bytes, limits: { ...PATIENT, maxMemory } }, runner);
        pids.push(...runner.pids);
        return { result, peak: runner.watched[0]?.peak ?? null };
      };
      const free = await read(DOC_LIMITS.maxMemory);
      expect(documentOf(free.result).pages).toHaveLength(1);
      const [less, more] = await Promise.all([
        read(((free.peak ?? 400) - 100) * MB),
        read(((free.peak ?? 400) + 50) * MB),
      ]);
      expect(less).toEqual({ result: no('unpacked_too_large'), peak: null });
      expect(more.result).toEqual(free.result);
    },
    SPAWN_TIMEOUT,
  );
});

describe('the clocks', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A process that opens a PDF of two pages and says each of its three messages after `ms`. */
  const paced = (ms: number): ReaderRunner => ({
    start() {
      let say: (bytes: Uint8Array) => void = () => {};
      let end: () => void = () => {};
      const messages = [null, 1, 2].map((number) => ({
        type: 'page',
        page: number && { page: number, kind: 'empty', width: 9, height: 9 },
        next: { page: (number ?? 0) + 1, pages: 2 },
      }));
      const tell = (...heads: object[]) => {
        for (const head of heads) for (const piece of writeFrame(head)) say(piece);
      };
      let sent = false;
      setTimeout(() => tell({ type: 'ready' }));
      return {
        async send() {
          if (sent) return;
          sent = true;
          tell({ type: 'format', format: 'pdf' });
          messages.forEach((message, i) => {
            const last = i === messages.length - 1 ? [{ type: 'done' }] : [];
            setTimeout(() => tell(message, ...last), ms * (i + 1));
          });
        },
        onData: (listener) => {
          say = listener;
        },
        pause() {},
        resume() {},
        onEnd: (listener) => {
          end = () => listener({ reason: 'ended' });
        },
        kill: () => end(),
      };
    },
  });

  async function read(ms: number, limits: Partial<DocLimits>): Promise<DocResult> {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let result: DocResult | undefined;
    const reading = readDocument({ bytes: utf8('x'), limits }, paced(ms)).then((given) => {
      result = given;
    });
    while (!result) await vi.advanceTimersToNextTimerAsync();
    await reading;
    return result;
  }

  it('maxPageMs: a page that comes just before it is read, one that comes after it is not', async () => {
    const limits = { maxPageMs: 1_000 };
    expect(await read(999, limits)).toMatchObject({ document: { notices: [] }, resume: null });
    expect(await read(1_001, limits)).toEqual(no('time'));
  });

  it('maxMs: the same of the pages of a call; the others are left for the next', async () => {
    const limits = { maxMs: 3_000 };
    expect(await read(999, limits)).toMatchObject({
      document: { pages: [{ page: 1 }, { page: 2 }] },
      resume: null,
    });
    const cut = await read(1_001, limits);
    expect(cut).toMatchObject({ document: { notices: [] }, resume: { page: 2, pages: 2 } });
    expect(documentOf(cut).pages).toHaveLength(1);
  });
});

describe('signal', () => {
  it('aborted before: time, and no process', async () => {
    const runner = watchedRunner();
    const signal = AbortSignal.abort();
    expect(await readDocument({ bytes: utf8('seen'), signal }, runner)).toEqual(no('time'));
    expect(runner.pids).toEqual([]);
  });

  it(
    'aborted while a page is read: time, and the process is gone',
    async () => {
      const abort = new AbortController();
      const runner = watchedRunner();
      const slow: ReaderRunner = {
        start(input) {
          const process = runner.start(input);
          return {
            ...process,
            onData: (listener) =>
              process.onData((data) => {
                listener(data);
                // The document is open: from here on its first page is read, without an end.
                if (Buffer.from(data).includes('"page":null')) setTimeout(() => abort.abort(), 50);
              }),
          };
        },
      };
      const input = { bytes: slowPages(1), limits: PATIENT, signal: abort.signal };
      expect(await readDocument(input, slow)).toEqual(no('time'));
      expect(runner.pids.map(isAlive)).toEqual([false]);
    },
    SPAWN_TIMEOUT,
  );
});
