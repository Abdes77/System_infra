// @vitest-environment node
// The caller's side of `drawCuts` (Q40.700): it decodes no picture, and believes nothing of what the
// reading process says. Loading the canvas fails in this file, so whatever passes here did without.
// Real pictures are cut once by the real reading process; then a made-up one answers with them, and
// with false ones.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { DrawnCuts, ReaderProcess, ReaderRunner } from '../src/index.ts';
import * as api from '../src/index.ts';
import { DOC_LIMITS, type DocLimits } from '../src/limits.ts';
import { cutWith } from '../src/pictures/draw.ts';
import { FrameReader, writeFrame } from '../src/process/frames.ts';
import { documentBytes, madeUpDocuments } from '../src/testing/index.ts';
import { nodeRunner } from './node-runner.ts';

vi.mock('@napi-rs/canvas', () => {
  throw new Error('the canvas is closed here');
});

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;
const bytesOf = (id: string) => {
  const document = madeUpDocuments().find((one) => one.id === id);
  if (!document) throw new Error(`no document ${id}`);
  return documentBytes(document);
};
const PDF = bytesOf('text-01');
const PHOTO = bytesOf('photo-03');
const BOX = { x0: 0.1, y0: 0.1, x1: 0.3, y1: 0.2 };
/** What every made-up answer is an answer to. */
const ASKED = { bytes: PDF, page: 1, turn: 90, cut: 'bands', places: [{ box: BOX }] } as const;
const input = { ...ASKED, places: [...ASKED.places] };

let real: DrawnCuts;
beforeAll(async () => {
  real = await api.drawCuts(input, nodeRunner());
}, SPAWN_TIMEOUT);

// ---------- a process that answers by hand ----------

type Said = [head: object, bytes?: Uint8Array];

class Made implements ReaderProcess {
  killed = false;
  /** Of the job it got. */
  job: unknown;
  readonly #answer: Said[];
  /** How it ends by itself after its answer; else it stays and says nothing more. */
  readonly #ends: 'ended' | 'memory' | null;
  readonly #jobs = new FrameReader(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);
  #data: (bytes: Uint8Array) => void = () => {};
  #end: (end: { reason: 'ended' | 'memory' }) => void = () => {};

  constructor(answer: Said[], ends: 'ended' | 'memory' | null = null) {
    this.#answer = answer;
    this.#ends = ends;
    setImmediate(() => this.#say({ type: 'ready' }));
  }
  #say(head: object, bytes?: Uint8Array): void {
    for (const piece of writeFrame(head, bytes)) this.#data(piece);
  }
  async send(bytes: Uint8Array): Promise<void> {
    this.#jobs.push(bytes);
    const job = this.#jobs.next();
    if (!job) return;
    this.job = job.head;
    for (const said of this.#answer) this.#say(...said);
    if (this.#ends) this.#end({ reason: this.#ends });
  }
  onData(listener: (bytes: Uint8Array) => void): void {
    this.#data = listener;
  }
  onEnd(listener: (end: { reason: 'ended' | 'memory' }) => void): void {
    this.#end = listener;
  }
  pause(): void {}
  resume(): void {}
  kill(): void {
    this.killed = true;
    this.#end({ reason: 'ended' });
    this.#end = () => {};
  }
}

const DONE: Said = [{ type: 'done' }];
const hidden = (hiddenText: unknown): Said => [{ type: 'hidden', hiddenText }];
/** After the last picture. */
const END = [hidden('some'), DONE];
const drawn = (more: object = {}): Said => {
  const { width, height } = real;
  return [{ type: 'drawn', width, height, page: 1, turn: 90, ...more }];
};
/** The pictures as the real process gave them: the bands, then the place. */
const cuts = (): Said[] =>
  [...real.pieces, ...real.places].map(({ jpeg, width, height }, i) => [
    { type: 'cut', number: i + 1, width, height },
    jpeg,
  ]);

/** The call with that answer: its result or its error, and the process. */
async function answered(
  answer: Said[],
  more: Partial<Parameters<typeof api.drawCuts>[0]> = {},
  ends?: 'ended',
) {
  const started: Made[] = [];
  const runner: ReaderRunner = {
    start() {
      const made = new Made(answer, ends);
      started.push(made);
      return made;
    },
  };
  const result = await api.drawCuts({ ...input, ...more }, runner).catch((error: unknown) => error);
  const [made] = started as [Made];
  expect(started).toHaveLength(1);
  return { result, made };
}
/** The answer is refused with that code, and the process is ended without a word of it. */
async function refused(
  answer: Said[],
  { code = 'corrupt', ...more }: { code?: string } & Parameters<typeof answered>[1] = {},
): Promise<void> {
  const { result, made } = await answered(answer, more);
  expect(result).toBeInstanceOf(api.DocReadError);
  expect(result).toMatchObject({ code, message: code });
  expect(made.killed).toBe(true);
}

// ---------- the forms of a false JPEG ----------

const block = (marker: number, body: number[]) =>
  Uint8Array.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body]);
const withBlock = (jpeg: Uint8Array, extra: Uint8Array) =>
  Uint8Array.from([...jpeg.subarray(0, 2), ...extra, ...jpeg.subarray(2)]);
/** Its frame says that it comes in passes. */
function progressive(jpeg: Uint8Array): Uint8Array {
  const out = Buffer.from(jpeg);
  out[out.indexOf(Uint8Array.of(0xff, 0xc0)) + 1] = 0xc2;
  return new Uint8Array(out);
}

describe('the caller without the canvas', () => {
  it('caller: the canvas cannot be loaded in here', async () => {
    await expect(import('@napi-rs/canvas')).rejects.toThrow();
    await expect(import('../src/pictures/canvas.ts')).rejects.toThrow();
    await expect(import('../src/pictures/bands.ts')).rejects.toThrow();
  });

  it('caller: the package loads, and gives `drawCuts` in place of the older functions', () => {
    expect(Object.keys(api).sort()).toEqual([
      'DOC_LIMITS',
      'DocReadError',
      'drawCuts',
      'drawPage',
      'readDocument',
    ]);
  });

  it(
    'caller: a PDF and a photo are cut',
    async () => {
      expect(real).toMatchObject({ page: 1, turn: 90, width: 1_344, hiddenText: 'none' });
      expect(real.pieces.map(({ id }) => id)).toEqual(['1-90-1', '1-90-2']);
      expect(real.places).toHaveLength(1);
      const photo = await api.drawCuts({ bytes: PHOTO, page: 1, cut: 'whole' }, nodeRunner());
      expect(photo.pieces.map(({ id }) => id)).toEqual(['1-0-whole']);
      expect(photo.hiddenText).toBe('none');
    },
    SPAWN_TIMEOUT,
  );

  it(
    'caller: a document is read and a page is drawn',
    async () => {
      const read = await api.readDocument({ bytes: PDF }, nodeRunner());
      expect(read.ok && read.document.lines.length).toBeGreaterThan(0);
      const page = await api.drawPage({ bytes: PDF, page: 1, turn: 90 }, nodeRunner());
      expect([page.width, page.height]).toEqual([real.width, real.height]);
    },
    SPAWN_TIMEOUT,
  );
});

describe('an answer', () => {
  it('caller: a right one is taken, and what it says beside is not', async () => {
    const [first, ...rest] = cuts() as [Said, ...Said[]];
    const more = { id: 'mine', hiddenText: 'unknown', from: 0, toPage: 'x' };
    const { result, made } = await answered([
      drawn(more),
      [{ ...first[0], ...more }, first[1]],
      ...rest,
      ...END,
    ]);
    const given = result as DrawnCuts;
    expect(JSON.stringify(given)).toBe(JSON.stringify({ ...real, hiddenText: 'some' }));
    for (const [i, piece] of given.pieces.entries()) {
      expect(piece.toPage(BOX)).toEqual(real.pieces[i]?.toPage(BOX));
    }
    expect(made.job).toMatchObject({ task: 'draw', input: { page: 1, turn: 90, cut: 'bands' } });
  });

  it('caller: another page, turn, width or height in `drawn` is corrupt', async () => {
    const { width, height } = real;
    for (const wrong of [
      { page: 2 },
      { turn: 0 },
      { turn: 45 },
      { width: width - 1 },
      { height: height + 1 },
      { height: height - 1 },
      { width: 0 },
      { height: 1.5 },
      { width: '1344' },
    ]) {
      await refused([drawn(wrong), ...cuts(), ...END]);
    }
  });

  it('caller: a page wider than was asked for is corrupt', async () => {
    await refused([drawn({ width: 1_345 }), ...END], { cut: 'none', places: [] });
    await refused([drawn({ width: 701 }), ...END], { cut: 'none', places: [], width: 700 });
    const narrow = await answered([drawn({ width: 699 }), ...END], {
      cut: 'none',
      places: [],
      width: 700,
    });
    expect(narrow.result).toMatchObject({ width: 699, pieces: [], places: [] });
  });

  it('caller: a page over 12,000,000 pixels or 65,000 a side is too large', async () => {
    const none = { cut: 'none', places: [], code: 'picture_too_large' } as const;
    await refused([drawn({ width: 1_000, height: 12_001 }), ...END], { ...none, places: [] });
    await refused([drawn({ width: 1, height: 65_001 }), ...END], { ...none, places: [] });
    // One that is another page too is no answer at all.
    await refused([drawn({ page: 2, height: 1_000_000 }), ...END], { cut: 'none', places: [] });
    const just = await answered([drawn({ width: 1_000, height: 12_000 }), ...END], {
      cut: 'none',
      places: [],
    });
    expect(just.result).toMatchObject({ width: 1_000, height: 12_000 });
  });

  it('caller: a picture that is missing is corrupt, at the end or between', async () => {
    const all = cuts();
    await refused([drawn(), ...all.slice(0, -1), ...END]);
    await refused([drawn(), ...all.slice(1), ...END]);
    await refused([drawn(), ...END]);
    await refused(END);
  });

  it('caller: a picture too many, doubled or swapped is corrupt', async () => {
    const [one, two, place] = cuts() as [Said, Said, Said];
    await refused([drawn(), one, two, place, place, ...END]);
    await refused([drawn(), one, two, place, [{ ...place[0], number: 4 }, place[1]], ...END]);
    await refused([drawn(), one, one, two, place, ...END]);
    await refused([drawn(), two, one, place, ...END]);
    await refused([drawn(), [{ ...one[0], number: 0 }, one[1]], two, place, ...END]);
    await refused([drawn(), one, ...END], { cut: 'none', places: [] });
  });

  it('caller: a picture of another size is corrupt, by its message or by its header', async () => {
    const [one, two, place] = cuts() as [Said, Said, Said];
    const { width, height } = one[0] as { width: number; height: number };
    await refused([drawn(), [{ ...one[0], height: height - 1 }, one[1]], two, place, ...END]);
    await refused([drawn(), [{ ...one[0], width: width - 1 }, one[1]], two, place, ...END]);
    await refused([drawn(), [one[0], place[1]], two, place, ...END]);
  });

  it('caller: bytes that our encoder does not write are corrupt', async () => {
    const [one, two, place] = cuts() as [Said, Said, Said];
    const jpeg = one[1] as Uint8Array;
    const forged = {
      'in passes': progressive(jpeg),
      'with EXIF': withBlock(jpeg, block(0xe1, [...Buffer.from('Exif\0\0')])),
      'with a remark': withBlock(jpeg, block(0xfe, [104, 105])),
      'with bytes behind its end': Uint8Array.from([...jpeg, 0]),
      'cut off': jpeg.subarray(0, jpeg.length >> 1),
      'a PNG by its start': Uint8Array.from([0x89, 0x50, 0x4e, 0x47, ...jpeg]),
      empty: new Uint8Array(),
    };
    for (const bytes of Object.values(forged)) {
      await refused([drawn(), [one[0], bytes], two, place, ...END]);
    }
  });

  it('caller: a second `drawn` and a picture before it are corrupt', async () => {
    const [one, two, place] = cuts() as [Said, Said, Said];
    await refused([drawn(), drawn(), one, two, place, ...END]);
    await refused([drawn(), one, two, place, drawn(), ...END]);
    await refused([one, drawn(), two, place, ...END]);
  });

  it('caller: the `picture` of `drawPage`, or a part of a document, is corrupt here', async () => {
    const [one, two, place] = cuts() as [Said, Said, Said];
    const { width, height } = one[0] as { width: number; height: number };
    const old: Said = [{ type: 'picture', width, height, page: 1, turn: 90 }, one[1]];
    await refused([old, ...END]);
    await refused([drawn(), old, two, place, ...END]);
    await refused([drawn(), one, two, place, [{ type: 'format', format: 'pdf' }], ...END]);
    // And the other way: the new messages are none of `drawPage`.
    for (const answer of [[drawn(), ...END], [one, ...END], END]) {
      const made = new Made(answer);
      const page = api.drawPage({ bytes: PDF, page: 1, turn: 90 }, { start: () => made });
      await expect(page).rejects.toMatchObject({ code: 'corrupt' });
      expect(made.killed).toBe(true);
    }
  });

  it('caller: what the reader says went wrong is told by its code alone', async () => {
    const failed = (code: string, detail?: string): Said => [{ type: 'failed', code, detail }];
    await refused([failed('encrypted', 'words of the document')], { code: 'encrypted' });
    await refused([drawn(), failed('time')], { code: 'time' });
    await refused([failed('mine')]);
    const { result } = await answered([failed('empty', 'no such page')]);
    expect(result).toBeInstanceOf(RangeError);
  });
});

describe('what is said of hidden text', () => {
  it('caller: each of the three values is taken', async () => {
    for (const said of ['none', 'some', 'unknown']) {
      const { result } = await answered([drawn(), ...cuts(), hidden(said), DONE]);
      expect(result).toMatchObject({ hiddenText: said, places: [{}] });
    }
    const only = await answered([drawn(), hidden('none'), DONE], { cut: 'none', places: [] });
    expect(only.result).toMatchObject({ hiddenText: 'none', pieces: [], places: [] });
  });

  it('caller: any other value is corrupt', async () => {
    for (const said of ['None', '', 'safe', true, null, undefined, 0, ['none'], { none: 1 }]) {
      await refused([drawn(), ...cuts(), hidden(said), DONE]);
      // Also when it stops right after it.
      const { result } = await answered([drawn(), ...cuts(), hidden(said)], {}, 'ended');
      expect(result).toMatchObject({ code: 'corrupt' });
    }
    // Bytes belong to pictures only.
    const [head] = hidden('none');
    await refused([drawn(), ...cuts(), [head, new Uint8Array(3)], DONE]);
  });

  it('caller: a second value is corrupt, the same one too', async () => {
    await refused([drawn(), ...cuts(), hidden('none'), hidden('some'), DONE]);
    await refused([drawn(), ...cuts(), hidden('none'), hidden('none'), DONE]);
  });

  it('caller: a value that comes too early is corrupt', async () => {
    const [one, two, place] = cuts() as [Said, Said, Said];
    await refused([hidden('none'), drawn(), one, two, place, DONE]);
    await refused([drawn(), hidden('none'), one, two, place, DONE]);
    await refused([drawn(), one, two, hidden('none'), place, DONE]);
    await refused([drawn(), one, two, hidden('none'), DONE]);
  });

  it('caller: none at all before `done` is corrupt, and so is anything else after it', async () => {
    const all = cuts();
    await refused([drawn(), ...all, DONE]);
    await refused([drawn(), DONE], { cut: 'none', places: [] });
    await refused([drawn(), ...all, hidden('none'), all.at(-1) as Said, DONE]);
    await refused([drawn(), ...all, hidden('none'), drawn(), DONE]);
    await refused([drawn(), ...all, [{ type: 'mine' }], DONE]);
    // The process says that it failed: it did not stop.
    await refused([drawn(), ...all, [{ type: 'failed', code: 'empty' }]], { code: 'empty' });
  });
});

describe('a process that stops', () => {
  /** What the caller gives when the process says that and then stops in that way. */
  const STOPS = {
    'the clock of a page': { limits: { maxPageMs: 150 }, code: 'time' },
    'the clock of a call': { limits: { maxMs: 150 }, code: 'time' },
    'its memory': { ends: 'memory', code: 'picture_too_large' },
    'a crash': { ends: 'ended', code: 'corrupt' },
  } as const satisfies Record<
    string,
    { limits?: Partial<DocLimits>; ends?: 'ended' | 'memory'; code: string }
  >;
  const names = Object.keys(STOPS) as (keyof typeof STOPS)[];
  async function stopped(answer: Said[], name: keyof typeof STOPS): Promise<unknown> {
    const { limits, ends }: { limits?: Partial<DocLimits>; ends?: 'ended' | 'memory' } =
      STOPS[name];
    const made = new Made(answer, ends);
    const result = await cutWith(input, { start: () => made }, { ...DOC_LIMITS, ...limits }).catch(
      (error: unknown) => error,
    );
    expect(made.killed).toBe(true);
    return result;
  }

  it.each(names)(
    'caller: by %s after the last picture leaves the pictures, and hidden text is unknown',
    async (name) => {
      const kept = JSON.stringify({ ...real, hiddenText: 'unknown' });
      expect(JSON.stringify(await stopped([drawn(), ...cuts()], name))).toBe(kept);
      // Its answer was not whole, so its word is not taken.
      const said = [drawn(), ...cuts(), hidden('none')];
      expect(JSON.stringify(await stopped(said, name))).toBe(kept);
    },
  );

  it.each(names)(
    'caller: by %s before the last picture there is an error, as before',
    async (name) => {
      for (const answer of [[], [drawn()], [drawn(), ...cuts().slice(0, -1)]]) {
        const error = await stopped(answer, name);
        expect(error).toBeInstanceOf(api.DocReadError);
        expect(error).toMatchObject({ code: STOPS[name].code });
      }
    },
  );

  it('caller: by a signal is `time`, also after the last picture', async () => {
    const stop = new AbortController();
    const made = new Made([drawn(), ...cuts()]);
    setTimeout(() => stop.abort(), 100);
    const running = api.drawCuts({ ...input, signal: stop.signal }, { start: () => made });
    await expect(running).rejects.toMatchObject({ code: 'time' });
    expect(made.killed).toBe(true);
  });
});
