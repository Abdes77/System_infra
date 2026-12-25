// The registry of file readers for the assistant (TAS9 design D13): which reader reads a type,
// the codes, the time limit, and the limits applied to what every reader gives.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { limitContent, MAX_CONTENT_CHARS } from '../../src/assistant/files/limits.ts';
import {
  type FileContent,
  type FileReader,
  kindOf,
  READ_TIMEOUT_MS,
  readContent,
  registerFileReader,
} from '../../src/assistant/files/readers.ts';
import { fixture, hostileDocuments } from './hostile.ts';

afterEach(() => vi.restoreAllMocks());

const bytes = Buffer.from('x');

let kinds = 0;
/** A test reader under a type of its own. */
function register(read: FileReader['read']): string {
  const type = `application/x-test-${++kinds}`;
  registerFileReader({ kinds: [type], read });
  return type;
}

const giving = (texts: string[], notices: string[] = []): string =>
  register(async () => ({
    kind: 'document',
    pages: 3,
    lines: texts.map((text, i) => ({ n: 40 + i, page: 2, text })),
    notices,
  }));

async function read(type: string, options = {}) {
  const content = await readContent(bytes, type, 'f', options);
  if (content.kind === 'picture' || content.kind === 'other') throw new Error(content.kind);
  return content;
}

describe('the built-in readers', () => {
  it.each([
    ['small.jpg', 'image/jpeg'],
    ['small.png', 'image/png'],
  ])('%s is a picture', async (name, mediaType) => {
    expect(await readContent(fixture(name), mediaType, name)).toEqual({
      kind: 'picture',
      mediaType,
      width: 64,
      height: 48,
    });
  });

  it('gives the code of the cutting, and always one for gif and webp', async () => {
    expect(await readContent(Buffer.from('no'), 'image/png', 'a.png')).toEqual({
      kind: 'other',
      code: 'picture_kind',
    });
    for (const type of ['image/gif', 'image/webp']) {
      expect(await readContent(fixture('small.png'), type, 'a')).toEqual({
        kind: 'other',
        code: 'picture_kind',
      });
    }
  });

  it('reads text and CSV, with parameters and capitals in the type', async () => {
    expect(await readContent(Buffer.from('a\nb'), 'Text/Plain; charset=utf-8', 'a')).toEqual({
      kind: 'text',
      pages: 1,
      lines: [
        { n: 1, page: 1, text: 'a' },
        { n: 2, page: 1, text: 'b' },
      ],
      notices: [],
    });
    expect(await readContent(Buffer.from('a;b\n1;2'), 'text/csv', 'a', {})).toMatchObject({
      kind: 'table',
      lines: [{ text: 'a | b' }, { text: '1 | 2' }],
    });
  });

  it('passes `complete` to the reader, true when not said', async () => {
    const seen: boolean[] = [];
    const type = register(async (_bytes, _name, _signal, { complete }) => {
      seen.push(complete);
      return { kind: 'other', code: 'password' };
    });
    await readContent(bytes, type, 'a');
    await readContent(bytes, type, 'a', { complete: false });
    expect(seen).toEqual([true, false]);
    expect(await readContent(Buffer.from('a'), 'text/plain', 'a', { complete: false })).toEqual(
      expect.objectContaining({ notices: ['text_cut'] }),
    );
  });
});

describe('the codes', () => {
  it('no reader is kind_not_readable', async () => {
    for (const type of ['application/pdf', 'application/zip', '', 'nonsense']) {
      expect(await readContent(bytes, type, 'a')).toEqual({
        kind: 'other',
        code: 'kind_not_readable',
      });
    }
  });

  it('a second reader for a kind throws and registers nothing', async () => {
    const taken = register(async () => ({ kind: 'other', code: 'password' }));
    const other: FileReader = {
      kinds: ['application/x-free', taken],
      read: async () => ({ kind: 'other', code: 'damaged' }),
    };
    expect(() => registerFileReader(other)).toThrow();
    expect(() => registerFileReader({ ...other, kinds: ['TEXT/PLAIN'] })).toThrow();
    expect(await readContent(bytes, 'application/x-free', 'a')).toMatchObject({
      code: 'kind_not_readable',
    });
  });

  it('a reader that throws is damaged, and its error reaches no console line', async () => {
    const marker = 'KTAS9-ERROR-MARK';
    const spies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
    const writes = [process.stdout, process.stderr].map((stream) => vi.spyOn(stream, 'write'));
    const thrown = register(() => {
      throw new Error(marker);
    });
    const rejected = register(async () => {
      throw new Error(marker);
    });
    const junk = register(async () => undefined as unknown as FileContent);
    for (const type of [thrown, rejected, junk]) {
      expect(await readContent(bytes, type, 'a')).toEqual({ kind: 'other', code: 'damaged' });
    }
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    for (const spy of writes) expect(JSON.stringify(spy.mock.calls)).not.toContain(marker);
  });

  it('a reader that never ends is too_slow and its signal is aborted', async () => {
    let signal: AbortSignal | undefined;
    const type = register((_bytes, _name, given) => {
      signal = given;
      return new Promise<FileContent>(() => {});
    });
    expect(await readContent(bytes, type, 'a', { timeoutMs: 20 })).toEqual({
      kind: 'other',
      code: 'too_slow',
    });
    expect(signal?.aborted).toBe(true);
  });

  it('waits 8 seconds when not told otherwise', async () => {
    vi.useFakeTimers();
    try {
      const type = register(() => new Promise<FileContent>(() => {}));
      let answer: FileContent | undefined;
      const done = readContent(bytes, type, 'a').then((content) => {
        answer = content;
      });
      await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS - 1);
      expect(answer).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      await done;
      expect(answer).toEqual({ kind: 'other', code: 'too_slow' });
      expect(READ_TIMEOUT_MS).toBe(8000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a reader that blocks past its time is too_slow too', async () => {
    const type = register(async () => {
      const end = performance.now() + 30;
      while (performance.now() < end);
      return { kind: 'other', code: 'password' };
    });
    expect(await readContent(bytes, type, 'a', { timeoutMs: 10 })).toMatchObject({
      code: 'too_slow',
    });
  });

  it('knows the sort of every attachment type', () => {
    const office = 'application/vnd.openxmlformats-officedocument';
    const open = 'application/vnd.oasis.opendocument';
    const expected = {
      picture: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
      text: ['text/plain', 'TEXT/PLAIN; charset=utf-8'],
      table: ['text/csv', `${office}.spreadsheetml.sheet`, `${open}.spreadsheet`],
      document: [
        'application/pdf',
        `${office}.wordprocessingml.document`,
        `${office}.presentationml.presentation`,
        `${open}.text`,
      ],
      other: ['application/zip', '', 'video/mp4'],
    } as const;
    for (const [sort, types] of Object.entries(expected)) {
      for (const type of types) expect(kindOf(type), type).toBe(sort);
    }
  });
});

describe('the limits, for every reader', () => {
  it('a long line, a NUL, a direction mark and far too much text', async () => {
    const type = giving(
      ['y'.repeat(10_000), 'a\0b‮c', ...Array.from({ length: 300 }, () => 'z'.repeat(999))],
      ['from_reader', 'marks_removed'],
    );
    const content = await read(type);
    expect(content.pages).toBe(3);
    expect(content.notices).toEqual(['from_reader', 'marks_removed', 'line_split', 'text_cut']);
    expect(content.lines.slice(0, 5).map((line) => line.text.length)).toEqual([
      2000, 2000, 2000, 2000, 2000,
    ]);
    expect(content.lines[5]).toEqual({ n: 6, page: 2, text: 'abc' });
    expect(content.lines.map((line) => line.n)).toEqual(content.lines.map((_, i) => i + 1));
    const size = content.lines.reduce((sum, line) => sum + line.text.length + 1, 0);
    expect(size).toBeLessThanOrEqual(MAX_CONTENT_CHARS);
    expect(size).toBeGreaterThan(MAX_CONTENT_CHARS - 1000);
    // Cut at a whole line.
    expect(content.lines.at(-1)?.text).toHaveLength(999);
  });

  it('removes what hides or turns text, keeps tabs and joiners', async () => {
    const family = '\u{1F468}‍\u{1F469}‌';
    const type = giving([`a\tb ${family}`, 'x\u{E0000}\u{E0041}\u{E007F}y\x1b\x85‏⁦؜\nz']);
    const content = await read(type);
    expect(content.lines.map((line) => line.text)).toEqual([`a\tb ${family}`, 'xyz']);
    expect(content.notices).toEqual(['marks_removed']);
  });

  it('makes a line or paragraph separator a space: only the server ends a line', async () => {
    const type = giving(['a\u20282: b\u20293: c']);
    const content = await read(type);
    expect(content.lines.map((line) => line.text)).toEqual(['a 2: b 3: c']);
    // Nothing was left out.
    expect(content.notices).toEqual([]);
  });

  it('page numbers and notices the table would refuse are damaged, not an error with the row', async () => {
    const line = { n: 1, page: 1, text: 'text' };
    const sound = { kind: 'document' as const, pages: 1, lines: [line], notices: ['said'] };
    const answers = async (content: FileContent) =>
      readContent(
        bytes,
        register(async () => content),
        'a',
      );
    expect(await answers(sound)).toEqual(sound);
    const page = '1"><b>' as unknown as number;
    for (const broken of [
      ...[-1, 1.5, Number.NaN, 2 ** 31, page].flatMap((n) => [
        { ...sound, pages: n },
        { ...sound, lines: [line, { ...line, page: n }] },
      ]),
      { ...sound, notices: Array.from({ length: 200 }, (_, i) => `notice_${i}`) },
    ]) {
      expect(await answers(broken)).toEqual({ kind: 'other', code: 'damaged' });
    }
  });

  it('makes half a pair U+FFFD, also when marks between two halves are removed', async () => {
    const type = giving(['a\uD800b\uDC00', '\uDB40\x01\uDC41', '\u{1F600}']);
    const content = await read(type);
    expect(content.lines.map((line) => line.text)).toEqual([
      'a\uFFFDb\uFFFD',
      '\uFFFD\uFFFD',
      '\u{1F600}',
    ]);
  });

  it('splits only over 2,000 characters and never inside a pair', async () => {
    expect((await read(giving(['a'.repeat(2000)]))).notices).toEqual([]);
    const content = await read(giving([`${'a'.repeat(1999)}\u{1F600}b`]));
    expect(content.lines.map((line) => line.text)).toEqual(['a'.repeat(1999), '\u{1F600}b']);
    expect(content.notices).toEqual(['line_split']);
  });

  const lines = (count: number, length: number) =>
    Array.from({ length: count }, () => ({ n: 1, page: 1, text: 'a'.repeat(length) }));

  it('takes 200,000 characters with their line ends, and no more', () => {
    const exact = limitContent(lines(200, 999), []);
    expect(exact.lines).toHaveLength(200);
    expect(exact.notices).toEqual([]);
    const over = limitContent([...lines(200, 999), { n: 1, page: 1, text: '' }], []);
    expect(over.lines).toHaveLength(200);
    expect(over.notices).toEqual(['text_cut']);
    // Nothing after the first line that is left out is taken.
    const gap = limitContent([...lines(199, 999), ...lines(1, 1500), ...lines(1, 1)], []);
    expect(gap.lines).toHaveLength(199);
    expect(gap.notices).toEqual(['text_cut']);
  });

  it('takes 50,000 lines and no more, counting the pieces of split lines', () => {
    expect(limitContent(lines(50_000, 1), []).notices).toEqual([]);
    const over = limitContent(lines(50_001, 1), []);
    expect(over.lines).toHaveLength(50_000);
    expect(over.notices).toEqual(['text_cut']);
    const split = limitContent([...lines(49_999, 1), ...lines(1, 2001)], []);
    expect(split.lines).toHaveLength(49_999);
    expect(split.notices).toEqual(['text_cut']);
  });

  it('takes a line of any length, whatever it is made of, in little time', () => {
    const size = 30_000_000;
    const only = (text: string) => limitContent([{ n: 1, page: 1, text }], []);
    const start = performance.now();
    for (const mark of ['\x01', '\u{E0041}']) {
      const marks = only(`${mark.repeat(size / mark.length)}end`);
      expect(marks.lines).toEqual([{ n: 1, page: 1, text: 'end' }]);
      expect(marks.notices).toEqual(['marks_removed']);
    }
    expect(only('\uD800'.repeat(size)).notices).toEqual(['text_cut', 'line_split']);
    expect(performance.now() - start).toBeLessThan(4000);
    // A pair that lies across two of the pieces a line is cleaned in stays whole.
    const pair = only(`${'\x01'.repeat(65_535)}\u{1F600}`);
    expect(pair.lines[0]?.text).toBe('\u{1F600}');
  });

  it('cuts a first line that alone is too long inside, so something remains', () => {
    for (const before of [0, 2]) {
      const cut = limitContent([...lines(before, 0), ...lines(1, 300_000)], []);
      const size = cut.lines.reduce((sum, line) => sum + line.text.length + 1, 0);
      expect(size).toBe(MAX_CONTENT_CHARS);
      expect(cut.notices).toEqual(['text_cut', 'line_split']);
    }
    const pairs = limitContent([{ n: 1, page: 1, text: `a${'\u{1F600}'.repeat(150_000)}` }], []);
    const joined = pairs.lines.map((line) => line.text).join('');
    expect(joined).not.toMatch(/\p{Cs}/u);
    expect(joined.length).toBeGreaterThan(MAX_CONTENT_CHARS - 200);
  });
});

describe('hostile texts and tables', () => {
  it('each ends in a code or content within the limits, none takes over 2 s', async () => {
    let count = 0;
    for (const { name, bytes: file, contentType, complete } of hostileDocuments()) {
      count++;
      const start = performance.now();
      const content = await readContent(file, contentType, name, { complete });
      expect(performance.now() - start, name).toBeLessThan(2000);
      if (content.kind === 'other') {
        expect(content.code, name).toBe('damaged');
        continue;
      }
      if (content.kind === 'picture') throw new Error(name);
      let size = 0;
      let longest = 0;
      for (const line of content.lines) {
        size += line.text.length + 1;
        longest = Math.max(longest, line.text.length);
      }
      expect(size, name).toBeLessThanOrEqual(MAX_CONTENT_CHARS);
      expect(longest, name).toBeLessThanOrEqual(2000);
      expect(content.lines.length, name).toBeLessThanOrEqual(50_000);
      const all = content.lines.map((line) => line.text).join(' ');
      expect(/\p{Cs}|[\u{E0000}-\u{E007F}]/u.test(all), name).toBe(false);
      if (!complete) expect(content.notices, name).toContain('text_cut');
    }
    expect(count).toBeGreaterThanOrEqual(80);
  }, 120_000);

  it('the whole set grows the memory of a process by at most 128 MB', () => {
    const out = execFileSync(
      process.execPath,
      [
        '--experimental-strip-types',
        '--expose-gc',
        fileURLToPath(new URL('./fixtures/memory-text.ts', import.meta.url)),
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000 },
    );
    const { count, grown } = JSON.parse(out) as { count: number; grown: number };
    expect(count).toBeGreaterThanOrEqual(80);
    console.log(`KTAS9C text memory ${(grown / 2 ** 20).toFixed(1)} MB over ${count} files`);
    expect(grown).toBeLessThanOrEqual(128 * 2 ** 20);
  }, 150_000);
});

describe('time', () => {
  it('prints the time of a text of 1 MB', async () => {
    const file = Buffer.alloc(1_048_576, 'A line of ordinary text, with words and å ä ö.\n');
    const times: number[] = [];
    for (let i = 0; i < 30; i++) {
      const start = performance.now();
      await readContent(file, 'text/plain', 'a.txt');
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    console.log(`KTAS9C text p95 ${(times[28] as number).toFixed(2)} ms`);
  });
});
