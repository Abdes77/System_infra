// Turns a foreign picture into new WebP files of ours (Q45.1804). Nothing of the original file is
// passed on, and no picture stops or holds the process: header.ts judges it by its first bytes,
// and the work is done in threads (picture-worker.mjs) that are ended after 10 seconds. The answer
// is a picture or one error code; what went wrong inside is neither thrown nor logged.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { type PictureError, type PictureHeader, type PictureKind, readHeader } from './header.ts';
import { type Codecs, codecs } from './wasm.ts';

export type { PictureError } from './header.ts';

export interface SafePicture {
  /** Hex SHA-256 over the width (4 bytes, big-endian) and the bytes of each file, in order. */
  sha256: string;
  /** The sides of the picture itself, after turning. */
  width: number;
  height: number;
  /** Rising by width, none wider than the picture. */
  files: { width: number; bytes: Uint8Array }[];
}

export interface PictureLimits {
  /** Time for the work on one picture, in ms, ending its thread included. */
  workMs: number;
  /** How long a picture waits for its turn when the caller does not say, in ms. */
  waitMs: number;
  /** How many may wait. */
  waiting: number;
  /** How many are worked on at once. */
  atOnce: number;
}

export interface PictureOptions {
  /** One to four whole widths, 16 to 2,560. */
  widths: readonly number[];
  /** How long to wait for a turn, 0 to 60,000 ms. */
  waitMs?: number;
}

const LIMITS: PictureLimits = { workMs: 10_000, waitMs: 8_000, waiting: 20, atOnce: 1 };
const MAX_WAIT_MS = 60_000;
/** Kept back from the time of a picture: ending a thread and answering must fit in it as well. */
const ENDING_MS = 500;
/** How long a picture waits after a thread did not start, before its one more try. */
const AGAIN_MS = 250;

const MB = 1_048_576;
/** What one picture may add to the process, by estimate; measured it stays under 512 MB. */
const BUDGET = 500 * MB;
/** A thread, its code and small things besides the pictures. */
const THREAD = 70 * MB;
/** Decoders ask for a little more than they use. */
const SLACK = 8 * MB;
/**
 * The encoder's own bytes for a pixel of an ordinary large picture and the four of the pixel. Noise
 * and transparency take more, which no header tells: picture-worker.mjs holds the encoder to it.
 */
const ENCODING = 17;

/** The code of the threads, beside this module and beside the bundle of a hosted function. */
const SCRIPT = new URL('./picture-worker.mjs', import.meta.url);

const TASK_ERRORS = new Set<unknown>(['picture_memory', 'picture_broken', 'picture_busy']);

interface Size {
  width: number;
  height: number;
}

interface Plan {
  width: number;
  height: number;
  /** The sizes of the files, falling. */
  sizes: Size[];
  /** What the decoding thread makes of the stored picture, before turning. */
  handed: Size;
}

/** The sizes of everything that is made, from the header and the wishes alone. */
function planOf(header: PictureHeader, widths: readonly number[]): Plan {
  const swap = header.orientation >= 5;
  const [width, height] = swap ? [header.height, header.width] : [header.width, header.height];
  const sizes = [...new Set(widths.map((wish) => Math.min(wish, width)))]
    .sort((a, b) => b - a)
    .map((w) => ({ width: w, height: Math.max(1, Math.round((height * w) / width)) }));
  const largest = sizes[0] as Size;
  let by = 1;
  while (width / (by * 2) >= largest.width) by *= 2;
  let small = { width, height };
  if (by > 1) {
    const w = Math.max(largest.width, Math.round(width / by));
    const h = Math.max(1, Math.round(height / by));
    small = w === largest.width ? largest : { width: w, height: h };
  }
  const handed = swap ? { width: small.height, height: small.width } : small;
  return { width, height, sizes, handed };
}

const pixelsOf = (size: Size): number => size.width * size.height;

/** The most memory the picture takes, decoding it or making its largest file. */
function memoryOf(header: PictureHeader, plan: Plan, fileBytes: number): number {
  const decoding = 2 * fileBytes + pixelsOf(header) * (8 + header.extra);
  const making = pixelsOf(plan.sizes[0] as Size) * ENCODING;
  return THREAD + Math.max(decoding, making);
}

type Task =
  | {
      task: 'decode';
      kind: PictureKind;
      codecs: Partial<Codecs>;
      file: Uint8Array<ArrayBuffer>;
      width: number;
      height: number;
      to: Size;
      wasmBytes: number;
    }
  | {
      task: 'make';
      codecs: Pick<Codecs, 'encode' | 'resize'>;
      pixels: ArrayBuffer;
      width: number;
      height: number;
      orientation: number;
      sizes: Size[];
      room: number;
      wasmBytes: number;
    };

/**
 * Whether a thread ended because its script is not there or is no code. The script catches all else
 * itself, so this is no fault of the picture.
 */
const notLoaded = (error: unknown): boolean => {
  const { name, code } = (error ?? {}) as { name?: unknown; code?: unknown };
  return name === 'SyntaxError' || code === 'MODULE_NOT_FOUND' || code === 'ERR_MODULE_NOT_FOUND';
};

/**
 * Whether the server had no file handle, thread or memory left for the thread to open its script.
 * Node says `online` before it opens it.
 */
const outOf = (error: unknown): boolean => {
  const { code } = (error ?? {}) as { code?: unknown };
  return code === 'EMFILE' || code === 'ENFILE' || code === 'EAGAIN' || code === 'ENOMEM';
};

/**
 * Runs one task in a thread of its own; answers when the thread is gone and its memory with it.
 * `picture_busy`: the thread did not start, as on a server that has no thread or file handle left.
 * Nothing had looked at the picture then, so it says nothing of the picture; `given` is gone.
 */
async function inThread(
  task: Task,
  given: ArrayBuffer,
  until: number,
): Promise<{ answer: unknown } | { error: PictureError }> {
  let timer: NodeJS.Timeout | undefined;
  let worker: Worker | undefined;
  try {
    const thread = new Worker(SCRIPT, {
      name: 'picture',
      argv: [],
      env: {},
      execArgv: [],
      stdin: false,
      stdout: true,
      stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 },
      workerData: task,
      transferList: [given],
    });
    worker = thread;
    thread.stdout.resume();
    thread.stderr.resume();
    return await new Promise((resolve) => {
      let started = false;
      const ended = (): PictureError => (started ? 'picture_broken' : 'picture_busy');
      thread.once('online', () => {
        started = true;
      });
      timer = setTimeout(
        () => resolve({ error: 'picture_time' }),
        Math.max(0, until - performance.now()),
      );
      thread.once('message', (answer: unknown) => resolve({ answer }));
      thread.on('messageerror', () => resolve({ error: 'picture_broken' }));
      thread.on('error', (error) => {
        if (outOf(error)) started = false;
        resolve({ error: notLoaded(error) ? 'picture_unavailable' : ended() });
      });
      thread.once('exit', () => resolve({ error: ended() }));
    });
  } catch {
    return { error: 'picture_busy' };
  } finally {
    clearTimeout(timer);
    await worker?.terminate();
  }
}

const errorIn = (answer: unknown): PictureError => {
  const error = (answer as { error?: unknown } | null)?.error;
  return TASK_ERRORS.has(error) ? (error as PictureError) : 'picture_broken';
};

async function work(
  bytes: Uint8Array,
  widths: readonly number[],
  until: number,
  { encode, resize, ...decoders }: Codecs,
): Promise<SafePicture | { error: PictureError }> {
  // The caller keeps its bytes and may have changed them while this picture waited: what is judged
  // now is what is decoded.
  const file = new Uint8Array(bytes);
  const header = await judged(file, widths);
  if ('error' in header) return header;
  const { plan } = header;
  const { kind, orientation } = header;
  const stored: Size = { width: header.width, height: header.height };
  const first = await inThread(
    {
      task: 'decode',
      kind,
      codecs: { [kind]: decoders[kind] },
      file,
      ...stored,
      to: plan.handed,
      wasmBytes: BUDGET - THREAD + SLACK - file.byteLength - 4 * pixelsOf(stored),
    },
    file.buffer,
    until,
  );
  if ('error' in first) return first;
  // The answer of a decoder that was taken over could be anything.
  const pixels = (first.answer as { pixels?: unknown } | null)?.pixels;
  if (!(pixels instanceof ArrayBuffer)) return { error: errorIn(first.answer) };
  if (pixels.byteLength !== 4 * pixelsOf(stored)) return { error: 'picture_broken' };
  const second = await inThread(
    {
      task: 'make',
      codecs: { encode, resize },
      pixels,
      ...plan.handed,
      orientation,
      sizes: plan.sizes,
      room: BUDGET - THREAD,
      wasmBytes: BUDGET - THREAD + SLACK,
    },
    pixels,
    until,
  );
  if ('error' in second) return second;
  const made = (second.answer as { files?: unknown } | null)?.files;
  if (!Array.isArray(made) || made.length !== plan.sizes.length) {
    return { error: errorIn(second.answer) };
  }
  const files = plan.sizes.map(({ width }, i) => ({
    width,
    bytes: new Uint8Array(made[i] as ArrayBuffer),
  }));
  files.reverse();
  const hash = createHash('sha256');
  for (const one of files) {
    const width = Buffer.alloc(4);
    width.writeUInt32BE(one.width);
    hash.update(width).update(one.bytes);
  }
  return { sha256: hash.digest('hex'), width: plan.width, height: plan.height, files };
}

async function judged(
  bytes: Uint8Array,
  widths: readonly number[],
): Promise<(PictureHeader & { plan: Plan }) | { error: PictureError }> {
  const header = await readHeader(bytes);
  if ('error' in header) return header;
  const plan = planOf(header, widths);
  if (memoryOf(header, plan, bytes.byteLength) > BUDGET) return { error: 'picture_memory' };
  return { ...header, plan };
}

function checkOptions(widths: readonly number[], waitMs: number): void {
  const whole = (n: unknown, from: number, to: number) =>
    Number.isInteger(n) && (n as number) >= from && (n as number) <= to;
  if (!Array.isArray(widths) || widths.length < 1 || widths.length > 4) {
    throw new TypeError('safePicture: one to four widths');
  }
  if (!widths.every((w) => whole(w, 16, 2560))) {
    throw new TypeError('safePicture: a width is a whole number from 16 to 2,560');
  }
  if (!whole(waitMs, 0, MAX_WAIT_MS)) {
    throw new TypeError('safePicture: waitMs is a whole number from 0 to 60,000');
  }
}

/** A `safePicture` with a queue and limits of its own. For tests: a process has one queue. */
export function createPictureMaker(
  limits: Partial<PictureLimits> = {},
): (bytes: Uint8Array, options: PictureOptions) => Promise<SafePicture | { error: PictureError }> {
  const { workMs, waitMs: usualWait, waiting, atOnce } = { ...LIMITS, ...limits };
  const queue: (() => void)[] = [];
  let running = 0;

  /** Whether the picture got its turn within `waitMs`. */
  const turn = (waitMs: number): Promise<boolean> | boolean => {
    if (running < atOnce) {
      running += 1;
      return true;
    }
    if (waitMs === 0 || queue.length >= waiting) return false;
    return new Promise((resolve) => {
      const start = () => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(() => {
        queue.splice(queue.indexOf(start), 1);
        resolve(false);
      }, waitMs);
      queue.push(start);
    });
  };
  /** Hands the turn to the one that waits longest. */
  const done = () => {
    const next = queue.shift();
    if (next) next();
    else running -= 1;
  };

  return async (bytes, { widths, waitMs = usualWait }) => {
    checkOptions(widths, waitMs);
    const wishes = [...widths];
    try {
      const compiled = await codecs();
      if (!compiled || !existsSync(SCRIPT)) return { error: 'picture_unavailable' };
      const header = await judged(bytes, wishes);
      if ('error' in header) return header;
      if (!(await turn(waitMs))) return { error: 'picture_busy' };
      try {
        const until = performance.now() + workMs - Math.min(ENDING_MS, workMs / 5);
        const made = await work(bytes, wishes, until, compiled);
        if (!('error' in made) || made.error !== 'picture_busy') return made;
        // A thread did not start: once more from the beginning, within the same time.
        if (performance.now() + AGAIN_MS >= until) return made;
        await new Promise((resolve) => setTimeout(resolve, AGAIN_MS));
        return await work(bytes, wishes, until, compiled);
      } finally {
        done();
      }
    } catch {
      return { error: 'picture_broken' };
    }
  };
}

/**
 * New WebP files of a foreign JPEG, PNG or WebP, or one error code. `picture_busy` (no turn in time,
 * or twice no thread) is the one error worth trying again; `picture_unavailable` says that this server lacks a file of its own. Rejects
 * with a `TypeError` only for wrong options, never for the bytes.
 */
export const safePicture = createPictureMaker();
