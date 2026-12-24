// @vitest-environment node
// The caller's side of the reading process (design 10.1, "Its own process", "Going on"): clocks,
// ended pages, the size and shape of an answer, and the putting together of a document. The runner
// is made up and the timers are fake: no process is started here.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DOC_LIMITS, type DocLimits } from '../src/limits.ts';
import { type FrameError, FrameReader, MAX_HEAD, writeFrame } from '../src/process/frames.ts';
import { MAX_NOTICES, openReader } from '../src/process/parent.ts';
import {
  MAX_ANSWER,
  MAX_CELLS,
  MAX_COLUMNS,
  MAX_REST,
  PART_CELLS,
  partMessages,
  type ReadInput,
  type ReadPart,
  type ReadState,
  readState,
} from '../src/process/protocol.ts';
import type {
  DocLine,
  DocNotice,
  DocResult,
  DocResume,
  FoundTable,
  ReaderProcess,
  ReaderRunner,
} from '../src/types.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

// ---------- the made-up runner ----------

type Input = ReadInput & { page?: number; limits: DocLimits; resume: ReadState | null };

/** A process that does what a test's `work` says when it gets a job. */
class Made implements ReaderProcess {
  killed = false;
  paused = false;
  readonly maxMemory: number;
  readonly #work: (made: Made, input: Input) => void;
  readonly #jobs = new FrameReader(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);
  #data: (bytes: Uint8Array) => void = () => {};
  #end: (end: { reason: 'ended' | 'memory' }) => void = () => {};

  constructor(maxMemory: number, work: (made: Made, input: Input) => void) {
    this.maxMemory = maxMemory;
    this.#work = work;
  }
  async send(bytes: Uint8Array): Promise<void> {
    this.#jobs.push(bytes);
    const job = this.#jobs.next();
    if (!job) return;
    const { input } = job.head as { input: Input };
    this.#work(this, { ...input, bytes: job.bytes });
  }
  onData(listener: (bytes: Uint8Array) => void): void {
    this.#data = listener;
  }
  onEnd(listener: (end: { reason: 'ended' | 'memory' }) => void): void {
    this.#end = listener;
  }
  pause(): void {
    this.paused = true;
  }
  resume(): void {
    this.paused = false;
  }
  kill(): void {
    this.killed = true;
    this.end();
  }

  /** Raw bytes on its output. */
  give(bytes: Uint8Array): void {
    this.#data(bytes);
  }
  say(head: object, bytes?: Uint8Array): this {
    for (const piece of writeFrame(head, bytes)) this.give(piece);
    return this;
  }
  part(part: ReadPart): this {
    for (const message of partMessages(part)) this.say(message);
    return this;
  }
  /** A PDF that is open at the page of `input`. */
  open(input: Input, pages: number): this {
    const next = { page: input.resume?.page ?? 1, pages };
    return this.say({ type: 'format', format: 'pdf' }).say({ type: 'page', page: null, next });
  }
  page(page: number, pages: number, rest?: unknown): this {
    this.part({ lines: [line(page, page)] });
    const next = { page: page + 1, pages, rest };
    return this.say({ type: 'page', page: { page, kind: 'text', width: 600, height: 800 }, next });
  }
  end(reason: 'ended' | 'memory' = 'ended'): void {
    this.#end({ reason });
    this.#end = () => {};
  }
}

const READY = { type: 'ready' };
const TEXT = { type: 'format', format: 'text' };
const DONE = { type: 'done' };

/** Each process it starts is ready after `readyMs` and does `work` with each job. */
function madeRunner(work: (made: Made, input: Input) => void, readyMs = 0) {
  const started: Made[] = [];
  const inputs: Input[] = [];
  const runner: ReaderRunner = {
    start({ maxMemory }) {
      const made = new Made(maxMemory, (one, input) => {
        inputs.push(input);
        work(one, input);
      });
      started.push(made);
      setTimeout(() => made.say(READY), readyMs);
      return made;
    },
  };
  return { runner, started, inputs };
}

const line = (n: number, page = 1, text = `line ${n}`): DocLine => ({
  line: n,
  page,
  text,
  role: 'text',
});

function table(number: number, rows: string[][], more: Partial<FoundTable> = {}): FoundTable {
  const columns = (rows[0] ?? ['a', 'b']).map((_, i) => `c${i + 1}`);
  return {
    number,
    table: { name: `t${number}`, columns, rows },
    places: rows.map((row) => row.map(() => null)),
    page: 1,
    ...more,
  };
}

const BYTES = new Uint8Array([1, 2, 3]);

/** One call in a reader of its own, and the milliseconds it took. */
async function call(
  runner: ReaderRunner,
  limits: Partial<DocLimits> = {},
  input: Partial<ReadInput> = {},
  signal?: AbortSignal,
): Promise<{ result: DocResult; ms: number }> {
  const reader = openReader(runner, { ...DOC_LIMITS, ...limits });
  const from = Date.now();
  let settled = false;
  const running = reader
    .run({ task: 'read', input: { bytes: BYTES, ...input } }, signal)
    .then((result) => ({ result, ms: Date.now() - from }))
    .finally(() => {
      settled = true;
    });
  running.catch(() => {});
  while (!settled) await vi.advanceTimersToNextTimerAsync();
  await reader.close();
  return running;
}

/** The document of a result that must have one. */
function documentOf(result: DocResult) {
  if (!result.ok) throw new Error(`no document: ${result.code}`);
  return result.document;
}
const kindsOf = (result: DocResult) => documentOf(result).pages.map((page) => page.kind);
const texts = (result: DocResult) => documentOf(result).lines.map((one) => one.text);
const unread = (page: number): DocNotice => ({ code: 'page_unread', page });
const no = (code: string) => ({ ok: false, code });

// ---------- clocks ----------

describe('the clocks', () => {
  it('a page has maxPageMs from when the process is ready, and again from each page', async () => {
    const { runner, started } = madeRunner((made, input) => {
      setTimeout(() => made.open(input, 2), 900);
      setTimeout(() => made.page(1, 2), 1_800);
      setTimeout(() => made.page(2, 2).say(DONE), 2_700);
    }, 5_000);
    const { result, ms } = await call(runner, { maxPageMs: 1_000 });
    expect(kindsOf(result)).toEqual(['text', 'text']);
    expect(result).toMatchObject({ resume: null });
    expect(ms).toBeGreaterThanOrEqual(7_700);
    expect(started).toHaveLength(1);
  });

  it('opening counts as a page: ended while opening is time, whatever ended it', async () => {
    const slow = madeRunner(() => {});
    const { result, ms } = await call(slow.runner);
    expect(result).toEqual(no('time'));
    expect(ms).toBe(5_000);
    expect(slow.started[0]?.killed).toBe(true);

    const pdf = madeRunner((made) => made.say({ type: 'format', format: 'pdf' }));
    expect((await call(pdf.runner)).result).toEqual(no('time'));
    const heavy = madeRunner((made) => made.say({ type: 'format', format: 'pdf' }).end('memory'));
    expect((await call(heavy.runner)).result).toEqual(no('time'));
    // A file that crashes the process before it is open is a broken one.
    const crash = madeRunner((made) => made.say({ type: 'format', format: 'pdf' }).end());
    expect((await call(crash.runner)).result).toEqual(no('corrupt'));
  });

  it('a second process that cannot open the document again: time', async () => {
    const { runner, inputs } = madeRunner((made, input) => {
      if (!input.resume) made.open(input, 5).page(1, 5);
    });
    const { result } = await call(runner);
    expect(result).toEqual(no('time'));
    expect(inputs).toHaveLength(2);
  });

  it('maxMs gives the pages read, with resume; the page at work is given by the next call', async () => {
    const { runner, started, inputs } = madeRunner((made, input) => {
      made.open(input, 9);
      const from = input.resume?.page ?? 1;
      for (let i = 0; i < 4; i++) setTimeout(() => made.page(from + i, 9), 4_000 * (i + 1));
      // What a page gave does not count before the page is finished.
      setTimeout(
        () => made.part({ lines: [line(99)], notices: [{ code: 'hidden_text' }] }),
        11_000,
      );
    });
    const { result, ms } = await call(runner);
    expect(ms).toBe(12_000);
    expect(texts(result)).toEqual(['line 1', 'line 2']);
    expect(documentOf(result).notices).toEqual([]);
    expect(result).toMatchObject({ resume: { v: 1, page: 3, pages: 9, ended: 0 } });
    expect(started[0]?.killed).toBe(true);

    const resume = JSON.parse(JSON.stringify(result.ok && result.resume)) as DocResume;
    expect(texts((await call(runner, {}, { resume })).result)).toEqual(['line 3', 'line 4']);
    expect(inputs[1]?.resume).toEqual(resume);
  });

  it('maxMs with no page read is time, also when the process never gets ready', async () => {
    const opening = madeRunner((made, input) => made.open(input, 3));
    expect((await call(opening.runner, { maxMs: 3_000 })).result).toEqual(no('time'));
    const never = madeRunner(() => {}, 1e9);
    const { result, ms } = await call(never.runner);
    expect([result, ms]).toEqual([no('time'), 12_000]);
  });

  it('the other formats have maxPageMs for the whole, however much they give', async () => {
    const { runner, started } = madeRunner((made) => {
      made.say(TEXT).part({ lines: [line(1)] });
      const page = { page: 1, kind: 'text', width: 0, height: 0 };
      setTimeout(() => made.say({ type: 'page', page, next: null }), 4_000);
      setTimeout(() => made.part({ lines: [line(2)] }).say(DONE), 5_001);
    });
    const { result, ms } = await call(runner);
    expect([result, ms]).toEqual([no('time'), 5_000]);
    expect(started[0]?.killed).toBe(true);
  });

  it('signal is time, whatever was read; one aborted before starts nothing', async () => {
    const { runner, started } = madeRunner((made, input) => made.open(input, 5).page(1, 5));
    const abort = new AbortController();
    setTimeout(() => abort.abort(), 700);
    const { result, ms } = await call(runner, {}, {}, abort.signal);
    expect([result, ms]).toEqual([no('time'), 700]);
    expect(started[0]?.killed).toBe(true);
    expect((await call(runner, {}, {}, abort.signal)).result).toEqual(no('time'));
    expect(started).toHaveLength(1);
  });

  it('no timer stays when the answer is there', async () => {
    const { runner } = madeRunner((made) => made.say(TEXT).say(DONE));
    await call(runner);
    expect(vi.getTimerCount()).toBe(0);
  });
});

// ---------- what no honest reader sends (TIMPU1S17) ----------

describe('the caller refuses what no honest reader sends', () => {
  it('a page it already finished is not counted twice: the process is ended there', async () => {
    const { runner, started } = madeRunner((made, input) => {
      made.open(input, 2);
      made.page(1, 2);
      made.page(1, 2); // again, which no reader that keeps its order sends
    });
    const { result } = await call(runner);
    expect(texts(result)).toEqual(['line 1']); // once, not 'line 1' twice
    expect(kindsOf(result)).toEqual(['text', 'empty']);
    expect(documentOf(result).notices).toEqual([unread(2)]);
    expect(started[0]?.killed).toBe(true);
  });

  it('a page that finishes one past the pages it promised ends the process', async () => {
    const { runner, started } = madeRunner((made, input) => {
      made.open(input, 2);
      made.page(1, 2).page(2, 2);
      made.page(3, 2); // page 3 of a document of 2 pages
    });
    const { result } = await call(runner);
    // Both pages read; the extra page is refused, not added.
    expect(kindsOf(result)).toEqual(['text', 'text']);
    expect(result).toMatchObject({ resume: null });
    expect(started[0]?.killed).toBe(true);
  });

  it('parts do not restart the page clock: a page is fed at most maxPageMs after the last finished one', async () => {
    let fed = 0;
    const { runner } = madeRunner((made, input) => {
      made.open(input, 3);
      if (!input.resume) made.page(1, 3); // only the first process finishes a page
      // Busy for ever, but never finishing a page: a stream of parts is not a finished page.
      const feed = () => {
        fed++;
        made.part({ lines: [line(99, input.resume?.page ?? 2)] });
        setTimeout(feed, 400);
      };
      setTimeout(feed, 400);
    });
    const { result, ms } = await call(runner, { maxPageMs: 1_500, maxMs: 60_000 });
    // Page 1 read; pages 2 and 3 are each ended for time about maxPageMs after the last finished
    // page, however busy the reader stayed; parts never pushed the clock out.
    expect(kindsOf(result)).toEqual(['text', 'empty', 'empty']);
    expect(texts(result)).toEqual(['line 1']);
    expect(documentOf(result).notices).toEqual([unread(2), unread(3)]);
    expect(fed).toBeGreaterThan(2);
    expect(ms).toBeLessThanOrEqual(2 * 1_500 + 1_500);
  });
});

// ---------- pages that end the process ----------

describe('a page of a PDF that ends the process', () => {
  /** Pages of `bad` never come: the process hangs, runs out of memory or crashes there. */
  const withBad = (pages: number, bad: Record<number, 'hangs' | 'memory' | 'crash'>) =>
    madeRunner((made, input) => {
      made.open(input, pages);
      const { pagesPerCall } = input.limits;
      const from = input.resume?.page ?? 1;
      for (let page = from; page <= pages && page < from + pagesPerCall; page++) {
        if (bad[page]) {
          made.part({ lines: [line(99, page)], notices: [{ code: 'hidden_text', page }] });
          if (bad[page] !== 'hangs') made.end(bad[page] === 'memory' ? 'memory' : 'ended');
          return;
        }
        made.page(page, pages, { after: page });
      }
      made.say(DONE);
    });

  it.each(['hangs', 'memory', 'crash'] as const)(
    'is empty with page_unread, and a new process goes on after it (%s)',
    async (how) => {
      const { runner, started, inputs } = withBad(4, { 2: how });
      const { result } = await call(runner);
      expect(kindsOf(result)).toEqual(['text', 'empty', 'text', 'text']);
      expect(texts(result)).toEqual(['line 1', 'line 3', 'line 4']);
      expect(documentOf(result).notices).toEqual([unread(2)]);
      expect(result).toMatchObject({ resume: null });
      expect(started).toHaveLength(2);
      expect(started.map((made) => made.maxMemory)).toEqual([536_870_912, 536_870_912]);
      expect(inputs[1]?.resume).toEqual({
        v: 1,
        page: 3,
        pages: 4,
        ended: 1,
        cells: 0,
        broken: true, // an open table ends at a page that was not read
        rest: { after: 1 },
      });
    },
  );

  it('after three of them the answer is time', async () => {
    const two = withBad(9, { 2: 'crash', 4: 'memory' });
    expect(kindsOf((await call(two.runner)).result)).toHaveLength(9);
    const three = withBad(9, { 2: 'crash', 4: 'memory', 9: 'crash' });
    expect((await call(three.runner)).result).toEqual(no('time'));
    expect(three.started).toHaveLength(3);
  });

  it('they are counted over calls: at the default limits two use up a call', async () => {
    const bad = Object.fromEntries(
      Array.from({ length: 500 }, (_, i) => [i + 1, 'hangs' as const]),
    );
    const { runner, started } = withBad(500, bad);
    const first = await call(runner);
    expect(first.ms).toBe(12_000);
    expect(kindsOf(first.result)).toEqual(['empty', 'empty']);
    expect(documentOf(first.result).notices).toEqual([unread(1), unread(2)]);
    expect(first.result).toMatchObject({ resume: { page: 3, ended: 2 } });
    const resume = JSON.parse(JSON.stringify(first.result.ok && first.result.resume));
    const second = await call(runner, {}, { resume });
    expect(second.result).toEqual(no('time'));
    expect(second.ms).toBeLessThan(5_010);
    expect(started).toHaveLength(4);
  });

  it('good pages between them do not set the count back', async () => {
    const { runner } = withBad(100, { 1: 'hangs', 30: 'crash', 60: 'crash' });
    const results: DocResult[] = [];
    let resume: DocResume | undefined;
    do {
      const { result } = await call(runner, {}, { resume });
      results.push(result);
      resume = result.ok ? (result.resume ?? undefined) : undefined;
    } while (resume);
    expect(results).toHaveLength(3);
    expect(results.map((result) => result.ok && result.document.pages.length)).toEqual([
      25,
      25,
      false,
    ]);
    expect(results[2]).toEqual(no('time'));
  });

  it('the last page of a call or of the document needs no process after it', async () => {
    const atEnd = withBad(3, { 3: 'crash' });
    atEnd.runner.start = vi.fn(atEnd.runner.start);
    const { result } = await call(atEnd.runner, { pagesPerCall: 3 });
    expect(kindsOf(result)).toEqual(['text', 'text', 'empty']);
    // The rest of page 2 waits: the next call gives it.
    expect(result).toMatchObject({ resume: { page: 4, pages: 3, ended: 1, rest: { after: 2 } } });
    expect(atEnd.started).toHaveLength(1);

    const inCall = withBad(9, { 2: 'crash' });
    const cut = await call(inCall.runner, { pagesPerCall: 2 });
    expect(cut.result).toMatchObject({ resume: { page: 3, ended: 1, broken: true } });
    expect(inCall.started).toHaveLength(1);
  });

  it('what waited at the end of the last page read comes out after it', async () => {
    const { runner, inputs } = madeRunner((made, input) => {
      made.open(input, 2);
      if (input.resume) made.part({ lines: [line(2)] }).say(DONE);
      else made.page(1, 2, ['a row']).end();
    });
    const { result } = await call(runner);
    expect(inputs[1]?.resume).toMatchObject({ page: 3, broken: true, rest: ['a row'] });
    expect(texts(result)).toEqual(['line 1', 'line 2']);
    expect(result).toMatchObject({ resume: null });

    const lost = madeRunner((made, input) => {
      made.open(input, 1);
      if (!input.resume) made.page(1, 1, ['a row']);
      made.end();
    });
    const given = (await call(lost.runner)).result;
    expect(kindsOf(given)).toEqual(['text']);
    expect(documentOf(given).notices).toEqual([unread(1)]);
    expect(given).toMatchObject({ resume: null });
  });

  it('each process is told how many pages are left of the call', async () => {
    const { runner, inputs } = withBad(50, { 10: 'crash' });
    const { result } = await call(runner);
    expect(inputs.map((input) => input.limits.pagesPerCall)).toEqual([25, 15]);
    expect(result).toMatchObject({ resume: { page: 26, pages: 50 } });
  });
});

describe('the other formats', () => {
  it('memory is unpacked_too_large, a crash corrupt', async () => {
    const memory = madeRunner((made) => made.say(TEXT).end('memory'));
    expect((await call(memory.runner)).result).toEqual(no('unpacked_too_large'));
    const crash = madeRunner((made) =>
      made
        .say(TEXT)
        .part({ lines: [line(1)] })
        .end(),
    );
    expect((await call(crash.runner)).result).toEqual(no('corrupt'));
    expect(memory.started.length + crash.started.length).toBe(2);
  });

  it('what a process gave before it ended is looked at first', async () => {
    const { runner } = madeRunner((made) => {
      made
        .say(TEXT)
        .part({ lines: [line(1)] })
        .say(DONE)
        .end();
    });
    expect(texts((await call(runner)).result)).toEqual(['line 1']);
  });

  it('a failure is given with its code', async () => {
    const failed = { type: 'failed', code: 'encrypted', detail: 'x'.repeat(500) };
    const { runner } = madeRunner((made) => made.say(failed));
    const { result } = await call(runner);
    expect(result).toEqual({ ok: false, code: 'encrypted', detail: 'x'.repeat(200) });
  });
});

// ---------- the reader ----------

describe('openReader', () => {
  it('starts one process for several jobs, and a new one after it was ended', async () => {
    const { runner, started } = madeRunner((made, input) => {
      if (input.bytes[0] === 9) made.end();
      else
        made
          .say(TEXT)
          .part({ lines: [line(input.bytes[0] ?? 0)] })
          .say(DONE);
    });
    const reader = openReader(runner, DOC_LIMITS);
    const results: unknown[] = [];
    for (const n of [1, 2, 9, 3]) {
      const running = reader.run({ task: 'read', input: { bytes: new Uint8Array([n]) } });
      await vi.advanceTimersByTimeAsync(10);
      const result = await running;
      results.push(result.ok ? texts(result) : result.code);
    }
    expect(results).toEqual([['line 1'], ['line 2'], 'corrupt', ['line 3']]);
    expect(started).toHaveLength(2);
    await reader.close();
    expect(started.every((made) => made.killed)).toBe(true);
  });

  it('gives the error of a runner that throws', async () => {
    const start = () => {
      throw new Error('no such program');
    };
    await expect(call({ start })).rejects.toThrow('no such program');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a process that ends before it is ready is no fault of the document', async () => {
    const { runner, started } = madeRunner(() => {}, 100);
    setTimeout(() => started[0]?.end(), 50);
    await expect(call(runner)).rejects.toThrow('before it was ready');
  });

  it('also when the runner tells that end as soon as it is asked for it', async () => {
    const { runner } = madeRunner(() => {});
    const start = (input: { entry: URL; maxMemory: number }): ReaderProcess => {
      const made = runner.start(input);
      made.onEnd = (listener) => listener({ reason: 'ended' });
      return made;
    };
    const from = Date.now();
    await expect(call({ start })).rejects.toThrow('before it was ready');
    expect(Date.now() - from).toBeLessThan(100);
  });

  it('takes one job at a time and none when closed, and closing ends the job at work', async () => {
    const { runner, started } = madeRunner(() => {});
    const reader = openReader(runner, DOC_LIMITS);
    const job = { task: 'read' as const, input: { bytes: BYTES } };
    const running = reader.run(job);
    await expect(reader.run(job)).rejects.toThrow('has a job already');
    await reader.close();
    await expect(running).resolves.toEqual(no('time'));
    await expect(reader.run(job)).rejects.toThrow('closed');
    expect(started[0]?.killed).toBe(true);
  });

  it('close waits until every process is gone', async () => {
    const { runner, started } = madeRunner((made) => made.say(TEXT).say(DONE));
    const reader = openReader(runner, DOC_LIMITS);
    const running = reader.run({ task: 'read', input: { bytes: BYTES } });
    await vi.advanceTimersByTimeAsync(10);
    await running;
    const made = started[0] as Made;
    made.kill = () => {
      made.killed = true;
    };
    let closed = false;
    const closing = reader.close().then(() => {
      closed = true;
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect([made.killed, closed]).toEqual([true, false]);
    made.end();
    await closing;
  });

  it('draws: a picture, or time, picture_too_large and corrupt', async () => {
    const picture = { type: 'picture', width: 20, height: 10, page: 2, turn: 90 };
    const draw = async (work: (made: Made, input: Input) => void) => {
      const { runner } = madeRunner(work);
      const reader = openReader(runner, DOC_LIMITS);
      const running = reader.run({ task: 'draw', input: { bytes: BYTES, page: 2, turn: 90 } });
      await vi.advanceTimersByTimeAsync(6_000);
      await reader.close();
      return running;
    };
    const jpeg = new Uint8Array([255, 216, 255]);
    const drawn = await draw((made, input) => {
      expect(input).toMatchObject({ page: 2, turn: 90, bytes: BYTES, limits: DOC_LIMITS });
      made.say(picture, jpeg).say(DONE);
    });
    expect(drawn).toEqual({
      ok: true,
      image: { width: 20, height: 10, page: 2, turn: 90, jpeg },
    });
    expect(await draw(() => {})).toEqual(no('time'));
    expect(await draw((made) => made.end('memory'))).toEqual(no('picture_too_large'));
    expect(await draw((made) => made.end())).toEqual(no('corrupt'));
    expect(await draw((made) => made.say(DONE))).toEqual(no('corrupt'));
    expect(await draw((made) => made.say(TEXT))).toEqual(no('corrupt'));
    expect(await draw((made) => made.say({ ...picture, turn: 45 }, jpeg))).toEqual(no('corrupt'));
  });
});

// ---------- frames ----------

describe('frames', () => {
  const join = (pieces: Uint8Array[]) => new Uint8Array(Buffer.concat(pieces));
  const prefix = (head: number, bytes: number) => {
    const out = new Uint8Array(8);
    new DataView(out.buffer).setUint32(0, head);
    new DataView(out.buffer).setUint32(4, bytes);
    return out;
  };
  const answer = [
    { type: 'format', format: 'eml' },
    ...partMessages({ lines: [line(1, 1, 'räksmörgås 🦐')], tables: [table(1, [['1', '2']])] }),
  ];
  const stream = join([
    ...answer.flatMap((head) => writeFrame(head)),
    ...writeFrame({ type: 'attachment', name: 'a', mediaType: 'b/c' }, new Uint8Array([7, 8, 9])),
    ...writeFrame(DONE),
  ]);

  it('come whole however the output is cut: at every byte, and a byte at a time', () => {
    const read = (pieces: Uint8Array[]) => {
      const reader = new FrameReader(100, 10_000);
      const frames = [];
      for (const piece of pieces) {
        reader.push(piece);
        for (let one = reader.next(); one; one = reader.next()) frames.push(one);
      }
      expect(reader.empty).toBe(true);
      return frames;
    };
    const whole = read([stream]);
    expect(whole.map((frame) => frame.head)).toEqual([
      ...answer,
      { type: 'attachment', name: 'a', mediaType: 'b/c' },
      DONE,
    ]);
    expect(whole.at(-2)?.bytes).toEqual(new Uint8Array([7, 8, 9]));
    for (let at = 1; at < stream.length; at++) {
      expect(read([stream.subarray(0, at), stream.subarray(at)])).toEqual(whole);
    }
    expect(read([...stream].map((byte) => new Uint8Array([byte])))).toEqual(whole);
  });

  it('a byte at a time gives the same document', async () => {
    const { runner } = madeRunner((made) => {
      for (const byte of stream) made.give(new Uint8Array([byte]));
    });
    const document = documentOf((await call(runner)).result);
    expect(document.lines).toEqual([line(1, 1, 'räksmörgås 🦐')]);
    expect(document.tables).toEqual([table(1, [['1', '2']])]);
    expect(document.attachments).toEqual([
      { name: 'a', mediaType: 'b/c', bytes: new Uint8Array([7, 8, 9]) },
    ]);
  });

  it('are refused from the prefix alone, one by one and all together', () => {
    const over = (chunks: Uint8Array[], maxBytes = 100, maxAnswer = 1e9) => {
      const reader = new FrameReader(maxBytes, maxAnswer);
      try {
        for (const chunk of chunks) {
          reader.push(chunk);
          while (reader.next());
        }
      } catch (error) {
        return (error as FrameError).over;
      }
      return 'taken';
    };
    expect(over([prefix(MAX_HEAD, 100)])).toBe('taken');
    expect(over([prefix(MAX_HEAD + 1, 0)])).toBe('frame');
    expect(over([prefix(2, 101)])).toBe('frame');
    const done = writeFrame(DONE);
    const size = join(done).length;
    expect(over([...done, ...done], 100, 2 * size)).toBe('taken');
    expect(over([...done, ...done, prefix(9, 0)], 100, 2 * size)).toBe('answer');
    expect(() => writeFrame({ text: 'x'.repeat(MAX_HEAD) })).toThrow(RangeError);
  });

  it('too long: the process is ended at once; an answer over its size counts as memory', async () => {
    const long = madeRunner((made) => made.say(TEXT).give(prefix(MAX_HEAD + 1, 0)));
    const { result, ms } = await call(long.runner);
    expect([result, ms < 100]).toEqual([no('corrupt'), true]);
    expect(long.started[0]?.killed).toBe(true);

    const file = new Uint8Array(DOC_LIMITS.maxBytes);
    const head = { type: 'attachment', name: 'a', mediaType: 'b/c' };
    const much = madeRunner((made) => {
      made.say(TEXT);
      for (let i = 0; i * file.length < MAX_ANSWER; i++) {
        for (const piece of i === 5 ? [prefix(9, file.length)] : writeFrame(head, file)) {
          made.give(piece);
        }
      }
    });
    expect((await call(much.runner)).result).toEqual(no('unpacked_too_large'));
  });

  const raw = (text: string) => {
    const bytes = new TextEncoder().encode(text);
    return join([prefix(bytes.length, 0), bytes]);
  };
  const open = { v: 1, page: 1, pages: 3 };
  const page = { page: 1, kind: 'text', width: 1, height: 1 };
  const pdf = [
    { type: 'format', format: 'pdf' },
    { type: 'page', page: null, next: open },
  ];
  const part = { type: 'part', lines: [], tables: [], notices: [] };
  const good = table(1, [['1', '2']]);
  it.each<[string, Uint8Array | object[]]>([
    ['not JSON', raw('{"type":')],
    ['no UTF-8', join([prefix(2, 0), new Uint8Array([0xff, 0xfe])])],
    ['a number', raw('1')],
    ['a list', raw('[]')],
    [
      'nested too deep',
      raw(
        `{"type":"page","next":{"page":1,"pages":1,"rest":${'['.repeat(400_000)}${']'.repeat(400_000)}}}`,
      ),
    ],
    ['an unknown message', [{ type: 'other' }]],
    ['an unknown format', [{ type: 'format', format: 'xls' }]],
    ['a second format', [TEXT, TEXT]],
    ['a part before the format', [part]],
    ['a part before the PDF is open', [pdf[0] as object, part]],
    ['a part without tables', [TEXT, { ...part, tables: undefined }]],
    ['a line without text', [TEXT, { ...part, lines: [{ ...line(1), text: null }] }]],
    ['a line 0', [TEXT, { ...part, lines: [line(0)] }]],
    ['a line of half a page', [TEXT, { ...part, lines: [line(1, 1.5)] }]],
    ['an unknown role', [TEXT, { ...part, lines: [{ ...line(1), role: 'x' }] }]],
    [
      'a box of texts',
      [TEXT, { ...part, lines: [{ ...line(1), box: { x0: '0', y0: 0, x1: 1, y1: 1 } }] }],
    ],
    [
      'a row too short',
      [TEXT, { ...part, tables: [{ ...good, table: { ...good.table, rows: [['1']] } }] }],
    ],
    ['a place too few', [TEXT, { ...part, tables: [{ ...good, places: [] }] }]],
    [
      'a cell that is true',
      [TEXT, { ...part, tables: [{ ...good, table: { ...good.table, rows: [['1', true]] } }] }],
    ],
    [
      'a table without columns',
      [
        TEXT,
        {
          ...part,
          tables: [{ ...good, table: { ...good.table, columns: [], rows: [[]] }, places: [[]] }],
        },
      ],
    ],
    [
      'too many cells in one part',
      [TEXT, { ...part, lines: Array.from({ length: PART_CELLS + 1 }, (_, i) => line(i + 1)) }],
    ],
    ['a table twice', [TEXT, { ...part, tables: [good, good] }]],
    [
      'a table going on with other columns',
      [
        TEXT,
        {
          ...part,
          tables: [
            good,
            { ...good, continues: true, table: { ...good.table, columns: ['c1', 'x'] } },
          ],
        },
      ],
    ],
    ['an unknown notice', [TEXT, { ...part, notices: [{ code: 'x' }] }]],
    ['a count below nothing', [TEXT, { ...part, notices: [{ code: 'text_cut', count: -1 }] }]],
    ['a mark that says no', [TEXT, { ...part, lines: [{ ...line(1), maybeHidden: false }] }]],
    ['a text that is not there', [TEXT, { ...part, lines: [{ ...line(1), text: 0 }] }]],
    [
      'a long text that stands in two places',
      [
        TEXT,
        { type: 'text', text: 'a', end: true },
        { ...part, lines: [1, 2].map((n) => ({ ...line(n), text: 0 })) },
      ],
    ],
    ['a line of a page there is not', [TEXT, { ...part, lines: [line(1, 501)] }]],
    [
      'a notice of a page there is not',
      [TEXT, { ...part, notices: [{ code: 'text_cut', page: 501 }] }],
    ],
    [
      'a value of a page there is not',
      [
        TEXT,
        {
          ...part,
          tables: [{ ...good, places: good.places.map((row) => row.map(() => ({ page: 501 }))) }],
        },
      ],
    ],
    [
      'a box outside of its page',
      [TEXT, { ...part, lines: [{ ...line(1), box: { x0: 0, y0: 0, x1: 2, y1: 1 } }] }],
    ],
    [
      'a box from right to left',
      [TEXT, { ...part, lines: [{ ...line(1), box: { x0: 0.5, y0: 0, x1: 0.4, y1: 1 } }] }],
    ],
    ['a text that does not end', [TEXT, { type: 'text', text: 'a', end: false }, part]],
    ['an unknown code', [TEXT, { type: 'failed', code: 'x' }]],
    ['a picture of a document', [TEXT, { type: 'picture', width: 1, height: 1, page: 1, turn: 0 }]],
    ['a page of a text with a state', [TEXT, { type: 'page', page, next: open }]],
    ['the end before the format', [DONE]],
    ['a PDF that ends before it is open', [pdf[0] as object, DONE]],
    ['a PDF that ends without a page', [...pdf, DONE]],
    [
      'a PDF open at another page',
      [pdf[0] as object, { type: 'page', page: null, next: { page: 2, pages: 3 } }],
    ],
    [
      'a PDF of too many pages',
      [pdf[0] as object, { type: 'page', page: null, next: { page: 1, pages: 501 } }],
    ],
    ['ready twice', [READY]],
  ])('a wrong answer ends the process: %s', async (_, wrong) => {
    const { runner, started } = madeRunner((made) => {
      if (wrong instanceof Uint8Array) made.give(wrong);
      else for (const head of wrong) made.say(head);
    });
    const { result, ms } = await call(runner);
    expect([result, ms < 100]).toEqual([no('corrupt'), true]);
    expect(started).toHaveLength(1);
    expect(started[0]?.killed).toBe(true);
  });

  it.each<[string, object]>([
    ['skipped', { type: 'page', page: { ...page, page: 2 }, next: { page: 3, pages: 3 } }],
    ['that leads back', { type: 'page', page, next: { page: 1, pages: 3 } }],
    ['of a longer document', { type: 'page', page, next: { page: 2, pages: 4 } }],
    [
      'with too large a state',
      { type: 'page', page, next: { page: 2, pages: 3, rest: 'x'.repeat(MAX_REST) } },
    ],
  ])('a wrong answer on a page of a PDF is a page unread: a page %s', async (_, wrong) => {
    const { runner } = madeRunner((made, input) => {
      made.open(input, 3);
      if (input.resume) made.page(2, 3).page(3, 3).say(DONE);
      else made.say(wrong);
    });
    expect(kindsOf((await call(runner)).result)).toEqual(['empty', 'text', 'text']);
  });

  it('after the end nothing counts, and the process gets no other job', async () => {
    const { runner, started } = madeRunner((made, input) => {
      made.say(TEXT).part({ lines: [line(input.bytes[0] ?? 0)] });
      const late = join([...writeFrame(DONE), ...writeFrame(TEXT)]);
      if (input.bytes[0] === 1) made.give(late);
      else made.say(DONE);
      if (input.bytes[0] === 2) setTimeout(() => made.give(new Uint8Array([0])), 50);
    });
    const reader = openReader(runner, DOC_LIMITS);
    for (const n of [1, 2, 3]) {
      const running = reader.run({ task: 'read', input: { bytes: new Uint8Array([n]) } });
      await vi.advanceTimersByTimeAsync(100);
      expect(texts(await running)).toEqual([`line ${n}`]);
    }
    expect(started.map((made) => made.killed)).toEqual([true, true, false]);
    await reader.close();
  });
});

// ---------- putting together ----------

describe('the document', () => {
  const giving = (part: ReadPart) => madeRunner((made) => made.say(TEXT).part(part).say(DONE));

  it('parts of a table are one table, by number and continues, also over pages', async () => {
    const { runner } = madeRunner((made, input) => {
      made.open(input, 2);
      made.part({ tables: [table(1, [['1', '2']]), table(2, [['x']])] });
      made.part({ tables: [table(1, [['3', '4']], { continues: true })] });
      made.page(1, 2);
      made.part({ tables: [table(1, [['5', '6']], { continues: true, page: 2 })] });
      made.part({ tables: [table(1, [['7', '8']], { continues: true, page: 2 })] });
      made.page(2, 2).say(DONE);
    });
    const { tables } = documentOf((await call(runner)).result);
    const rows = [['1', '2'], ['3', '4'], ['5', '6'], ['7', '8']]; // biome-ignore format: a table
    expect(tables).toEqual([table(1, rows), table(2, [['x']])]);
  });

  it('a notice says no more than 200 characters, whatever the process sent', async () => {
    const notices = [{ code: 'hidden_text' as const, count: 1, detail: 'x'.repeat(500) }];
    const { result } = await call(giving({ lines: [], tables: [], notices }).runner);
    expect(documentOf(result).notices).toEqual([{ ...notices[0], detail: 'x'.repeat(200) }]);
  });

  it('a table that began in an earlier call keeps continues', async () => {
    const { runner } = madeRunner((made, input) => {
      made.open(input, 2);
      made.part({ tables: [table(4, [['1']], { continues: true })] });
      made.part({ tables: [table(4, [['2']], { continues: true })] });
      made.page(2, 2).say(DONE);
    });
    const resume: DocResume = { v: 1, page: 2, pages: 2, ended: 0, cells: 8 };
    const { result } = await call(runner, {}, { resume });
    expect(documentOf(result).tables).toEqual([table(4, [['1'], ['2']], { continues: true })]);
  });

  it('equal notices of a page are one, with the sum of their counts', async () => {
    const notices: DocNotice[] = [
      { code: 'hidden_text', page: 1, count: 2 },
      { code: 'hidden_text', page: 2, count: 1 },
      { code: 'hidden_text', page: 1, count: 3 },
      { code: 'merged_cells', page: 1 },
      { code: 'merged_cells', page: 1 },
      { code: 'merged_cells', page: 1, detail: 'other' },
    ];
    expect(documentOf((await call(giving({ notices }).runner)).result).notices).toEqual([
      { code: 'hidden_text', page: 1, count: 5 },
      { code: 'hidden_text', page: 2, count: 1 },
      { code: 'merged_cells', page: 1, count: 2 },
      { code: 'merged_cells', page: 1, detail: 'other' },
    ]);
    const many = Array.from({ length: MAX_NOTICES + 500 }, (_, i) => ({
      code: 'attachment_skipped' as const,
      detail: `${i}`,
    }));
    const all = documentOf((await call(giving({ notices: many }).runner)).result).notices;
    expect(all).toHaveLength(MAX_NOTICES + 1);
    expect(all.at(-1)).toEqual({ code: 'attachment_skipped', count: 500 });
  });

  it('notices are added up as they come, not all at the end', async () => {
    const notices = Array.from({ length: 20_000 }, () => ({ code: 'merged_cells' as const }));
    let atEnd = 0;
    const { runner } = madeRunner((made) => {
      made.say(TEXT).part({ notices });
      setTimeout(() => {
        const joined = vi.spyOn(JSON, 'stringify');
        made.say(DONE);
        setTimeout(() => {
          atEnd = joined.mock.calls.length;
          joined.mockRestore();
        }, 10);
      }, 1_000);
    });
    const reader = openReader(runner, DOC_LIMITS);
    const running = reader.run({ task: 'read', input: { bytes: BYTES } });
    await vi.advanceTimersByTimeAsync(1_100);
    expect(documentOf(await running).notices).toEqual([{ code: 'merged_cells', count: 20_000 }]);
    expect(atEnd).toBeGreaterThan(0);
    expect(atEnd).toBeLessThan(10);
    await reader.close();
  });

  it('texts of any length come whole, in frames of 1 MB', async () => {
    const long = '"\u0001ä€🦐'.repeat(200_000);
    const wide = Array.from({ length: MAX_COLUMNS }, (_, i) => `${i}${'\u0001'.repeat(3_000)}`);
    const found: FoundTable = {
      ...table(1, []),
      table: { name: long, columns: wide, rows: [wide, wide.map(() => null)] },
      places: [wide.map(() => null), wide.map(() => null)],
    };
    const part: ReadPart = { lines: [line(1), line(2, 1, long), line(3)], tables: [found] };
    for (const message of partMessages(part)) {
      const [frame] = writeFrame(message);
      expect(frame?.length).toBeLessThanOrEqual(MAX_HEAD);
    }
    const document = documentOf((await call(giving(part).runner)).result);
    expect(document.lines).toEqual(part.lines);
    expect(document.tables).toEqual([found]);
    const tooWide = table(1, [Array.from({ length: MAX_COLUMNS + 1 }, () => '')]);
    expect(() => [...partMessages({ tables: [tooWide] })]).toThrow(RangeError);
  });

  it('1,000,000 cells offered: MAX_CELLS are kept, and the event loop goes on between frames', async () => {
    const rows = Array.from({ length: 250_000 }, (_, i) => [`${i}`, 'b', 'c', 'd']);
    const frames = [...partMessages({ tables: [table(1, rows)], lines: [line(1)] })].length;
    const { runner, started } = giving({ tables: [table(1, rows)], lines: [line(1)] });
    let turns = 0;
    let going = true;
    // The real event loop: only the clocks are fake here.
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const turn = () => {
      turns++;
      if (going) setImmediate(turn);
    };
    setImmediate(turn);
    const reader = openReader(runner, DOC_LIMITS);
    const running = reader.run({ task: 'read', input: { bytes: BYTES } });
    await vi.advanceTimersByTimeAsync(1); // ready
    const result = await running;
    going = false;
    await reader.close();
    const document = documentOf(result);
    expect(document.tables[0]?.table.rows).toHaveLength(MAX_CELLS / 4);
    expect(document.tables[0]?.places).toHaveLength(MAX_CELLS / 4);
    expect(document.tables[0]?.table.rows.at(-1)?.[0]).toBe(`${MAX_CELLS / 4 - 1}`);
    expect(document.notices).toEqual([{ code: 'text_cut', page: 1, count: 500_000 }]);
    expect(frames).toBeGreaterThan(200);
    expect(turns).toBeGreaterThanOrEqual(frames);
    expect(started[0]?.paused).toBe(true); // nothing more is taken until what came is worked on
  });

  it('cells are counted over calls; what a page not read gave is not', async () => {
    const { runner, inputs } = madeRunner((made, input) => {
      made.open(input, 3);
      const from = input.resume?.page ?? 1;
      made.part({ tables: [table(from, [['1', '2'], ['3', '4']])] }); // biome-ignore format: rows
      if (from === 2) made.end();
      else made.page(from, 3).say(DONE);
    });
    const first = await call(runner, { pagesPerCall: 1 });
    expect(first.result).toMatchObject({ resume: { page: 2, cells: 4 } });
    const resume = { ...((first.result.ok && first.result.resume) as DocResume), cells: 499_998 };
    const second = await call(runner, {}, { resume });
    expect(inputs.at(-1)?.resume).toMatchObject({ page: 3, cells: 499_998 });
    expect(documentOf(second.result).tables).toMatchObject([
      { number: 3, table: { rows: [['1', '2']] } },
    ]);
    // Everything after the cut is left out, the line of page 3 too.
    expect(texts(second.result)).toEqual([]);
    expect(documentOf(second.result).notices).toEqual([
      unread(2),
      { code: 'text_cut', page: 1, count: 3 },
    ]);
  });
});

describe('resume', () => {
  const state = { v: 1, page: 2, pages: 3, ended: 1, cells: 5 };

  it('is taken only in the shape this package gives', () => {
    expect(readState(state)).toEqual(state);
    const full = { ...state, cut: true, broken: true, rest: { a: [1] } };
    expect(readState({ ...full, other: 1 })).toEqual(full);
    const circle: Record<string, unknown> = { ...state };
    circle.rest = circle;
    for (const wrong of [
      null,
      1,
      [],
      {},
      { ...state, v: 2 },
      { ...state, page: 0 },
      { ...state, page: 5 },
      { ...state, ended: -1 },
      { ...state, cells: 1.5 },
      { ...state, broken: 1 },
      { ...state, rest: 'x'.repeat(MAX_REST) },
      { ...state, other: 'x'.repeat(17_000) },
      circle,
    ]) {
      expect(readState(wrong)).toBeNull();
    }
  });

  it('a wrong one, or one for a format without calls, is corrupt', async () => {
    const { runner, started } = madeRunner((made) => made.say(TEXT).say(DONE));
    expect((await call(runner, {}, { resume: { v: 1 } })).result).toEqual(no('corrupt'));
    expect(started).toHaveLength(0);
    expect((await call(runner, {}, { resume: state })).result).toEqual(no('corrupt'));
  });
});
