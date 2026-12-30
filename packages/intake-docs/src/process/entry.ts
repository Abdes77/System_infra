// The reading process: the one file a `ReaderRunner` starts, with plain node. It takes jobs from
// standard input, one after another until that closes, and answers on standard output
// (protocol.ts). Every parser runs in here and nowhere else.
//
// `process` is the global one on purpose: `node:process` hands out its functions as they are when it
// is first loaded, so no file that is loaded before `close` has run may import it.
import { readdirSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DocLimits } from '../limits.ts';
import type { DocAttachment, DocErrorCode, DocFormat, DocPage, PageImage } from '../types.ts';
import { startClock } from './clock.ts';
import { FrameReader, writeFrame } from './frames.ts';
import {
  type CutPicture,
  type DrawnPage,
  type DrawTaskInput,
  type HiddenText,
  MAX_REST,
  type Next,
  partMessages,
  type ReadPart,
  type ReadTaskInput,
} from './protocol.ts';

/** How a task answers. Each call is to be waited for: then it has left the process. */
export interface Emit {
  /** First of all, for a document. */
  format(format: DocFormat): Promise<void>;
  /** Of any size; it is sent in pieces. */
  part(part: ReadPart): Promise<void>;
  attachment(attachment: DocAttachment): Promise<void>;
  /** A PDF: `(null, next)` when it is open, then each page when it is finished. A format without
   * pages: its one page, with `next` null. */
  page(page: DocPage | null, next: Next | null): Promise<void>;
  picture(image: PageImage): Promise<void>;
}
/** How a page is drawn. When pictures of it are asked for: its size, each of them, and last whether the
 * page as drawn shows text that a person may not see. */
export interface DrawEmit extends Emit {
  drawn(page: DrawnPage): Promise<void>;
  cut(picture: CutPicture): Promise<void>;
  hidden(hiddenText: HiddenText): Promise<void>;
}
/** Nothing is `done`. A code says why there is no answer; `detail` holds no text of the document. */
export type Outcome = undefined | { code: DocErrorCode; detail?: string };
export type Task<Input, To = Emit> = (input: Input, emit: To) => Promise<Outcome>;
/** Each task is loaded with its first job, after `fetch` and the console are closed. */
export interface Tasks {
  read?: () => Promise<Task<ReadTaskInput>>;
  draw?: () => Promise<Task<DrawTaskInput, DrawEmit>>;
}

/** The tasks of the package. Each names its file in a dynamic import, so it loads when it is needed. */
const TASKS: Tasks = {
  read: async () => (await import('../core.ts')).readHere,
  draw: async () => (await import('../pictures/page.ts')).drawHere,
};

/** Puts a function that throws in the place of `of[name]`, for good. */
function refuse(of: object, name: string): void {
  // A function, so that `new` throws the same error.
  const value = function refused(): never {
    throw new Error(`${name} is closed in the reading process`);
  };
  Object.defineProperty(of, name, { value, writable: false, configurable: false });
}

/** Standard input is a pipe, so its class is that of every socket, and all of Node's own ways to
 * connect (TLS and HTTP too) call the `connect` of that class. */
function refuseConnect(): void {
  let of: object | null = process.stdin;
  while (of && !Object.hasOwn(of, 'connect')) of = Object.getPrototypeOf(of);
  if (!of) throw new Error('standard input is no pipe');
  refuse(of, 'connect');
}

// Taken before any parser loads. Code that has taken over the process can put functions of its own in
// the place of these, and would be handed what is closed here if it were looked up later.
const { defineProperty, getOwnPropertyDescriptor, hasOwn } = Object;
const { apply } = Reflect;

type Exports = Record<string, unknown>;

/** Takes the functions that open a file by its path away from the canvas. The readers give it bytes
 * only. */
function shutCanvas(exports: Exports): Exports {
  const { CanvasElement, GlobalFonts, Image } = exports as {
    CanvasElement: { prototype: object };
    GlobalFonts: object;
    Image: { prototype: object };
  };
  const value = function refused(): never {
    throw new Error('a path of the canvas is closed in the reading process');
  };
  const shut = (of: object, name: string): void => {
    // Another version of the canvas, whose functions stand elsewhere: better none than an open one.
    if (!hasOwn(of, name)) throw new Error(`the canvas has no ${name}`);
    defineProperty(of, name, { value, writable: false, configurable: false });
  };
  shut(CanvasElement.prototype, 'savePng');
  shut(GlobalFonts, 'registerFromPath');
  shut(GlobalFonts, 'loadFontsFromDir');
  shut(GlobalFonts, 'loadSystemFonts');
  // `src` takes bytes, or a path as a string.
  const src = getOwnPropertyDescriptor(Image.prototype, 'src');
  if (!src?.set || !src.get) throw new Error('the canvas has no src');
  const { get, set } = src;
  const source = function refused(this: object, to: unknown): void {
    if (typeof to === 'string') value();
    apply(set, this, [to]);
  };
  defineProperty(Image.prototype, 'src', { get, set: source, configurable: false });
  // Its class for Lottie films opens them, and the pictures they name, by path. No reader uses it.
  return { ...exports, LottieAnimation: undefined };
}

/**
 * Lets `process.dlopen`, by which Node loads native code from any path, load the canvas and nothing
 * else: other native code that lies on the disk, such as a bundler's, reads any file as text, the
 * environment of the caller included. The canvas is loaded once and handed out only when `shutCanvas`
 * is done with it.
 */
function refuseOtherNativeCode(): void {
  const load = process.dlopen;
  const own: string[] = [];
  const beside = dirname(dirname(fileURLToPath(import.meta.resolve('@napi-rs/canvas'))));
  for (const name of readdirSync(beside)) {
    if (!name.startsWith('canvas-')) continue; // one for each system it runs on
    const folder = realpathSync(join(beside, name));
    for (const file of readdirSync(folder)) {
      if (file.endsWith('.node')) own.push(join(folder, file));
    }
  }
  const count = own.length;
  let canvas: Exports | undefined;
  const value = function refused(module: { exports: Exports }, path: string): void {
    // A loop: code that has taken over could have changed `includes`.
    for (let i = 0; i < count; i++) {
      if (path !== own[i]) continue;
      if (!canvas) {
        // Not into the object that is given: whoever gave it would keep what is not closed yet. And
        // without a prototype, on which a setter could wait for it.
        const mine = { exports: { __proto__: null } as Exports };
        apply(load, process, [mine, own[i]]);
        canvas = shutCanvas(mine.exports);
      }
      module.exports = canvas;
      return;
    }
    throw new Error('dlopen is closed in the reading process');
  };
  defineProperty(process, 'dlopen', { value, writable: false, configurable: false });
}

/**
 * Closes the ways out and the ways to write between the answers. All of this is closed in JavaScript
 * only and holds no code that sets out to get around it. Still open are datagrams, questions for
 * the address of a host, listening, and the raw handles under the sockets
 * (docs/design/part-40-documents.md, D14).
 */
function close(): void {
  for (const name of ['fetch', 'WebSocket', 'EventSource']) {
    // Taken away first: Node makes them when they are first looked at, and putting another in their
    // place looks at them. That loaded the whole HTTP client of Node at each start.
    Reflect.deleteProperty(globalThis, name);
    refuse(globalThis, name);
  }
  refuseConnect(); // the one place where the network is closed
  // To signal the caller; the last one would open the debugger of the caller.
  for (const name of ['kill', '_kill', '_debugProcess']) refuse(process, name);
  refuseOtherNativeCode();
  const quiet = console as unknown as Record<string, unknown>;
  for (const name of Object.keys(quiet)) {
    if (typeof quiet[name] === 'function') quiet[name] = () => {};
  }
}

/** Runs `tasks` until standard input closes; then the process ends, also in the middle of a job. */
export async function serve(tasks: Tasks): Promise<void> {
  const clock = startClock();
  close();
  // When two things in a font are wrong, pdf.js goes on after the first and lets a promise fail that
  // nobody waits for any more. A browser only notes that; Node would end, and the page with it.
  process.on('unhandledRejection', () => {});
  const send = (head: object, bytes?: Uint8Array): Promise<void> =>
    new Promise((sent, failed) => {
      const pieces = writeFrame(head, bytes);
      pieces.forEach((piece, i) => {
        if (i < pieces.length - 1) process.stdout.write(piece);
        else process.stdout.write(piece, (error) => (error ? failed(error) : sent()));
      });
    });
  const emit: DrawEmit = {
    format: (format) => send({ type: 'format', format }),
    async part(part) {
      for (const message of partMessages(part)) await send(message);
    },
    attachment: ({ name, mediaType, bytes }) =>
      send({ type: 'attachment', name, mediaType }, bytes),
    async page(page, next) {
      if (next?.rest !== undefined) {
        const size = new TextEncoder().encode(JSON.stringify(next.rest)).length;
        if (size > MAX_REST) throw new RangeError('what a reader keeps for going on is too large');
      }
      await send({ type: 'page', page, next });
      if (next) await clock.page();
    },
    picture: ({ jpeg, ...image }) => send({ type: 'picture', ...image }, jpeg),
    drawn: (page) => send({ type: 'drawn', ...page }),
    cut: ({ jpeg, ...picture }) => send({ type: 'cut', ...picture }, jpeg),
    hidden: (hiddenText) => send({ type: 'hidden', hiddenText }),
  };

  async function answer(
    head: { task: string; input: object },
    bytes: Uint8Array,
    since: number,
  ): Promise<Outcome> {
    const input = { ...head.input, bytes };
    if (head.task === 'read' && tasks.read) {
      return (await tasks.read())(input as ReadTaskInput, emit);
    }
    if (head.task === 'draw' && tasks.draw) {
      return (await tasks.draw())({ ...input, since } as DrawTaskInput, emit);
    }
    return { code: 'unknown_format' };
  }

  // The caller is trusted: it checked the size of the file before it sent it.
  const frames = new FrameReader(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);
  let working = false;
  async function work(): Promise<void> {
    if (working) return;
    working = true;
    for (let job = frames.next(); job !== null; job = frames.next()) {
      const head = job.head as { task: string; input: { limits: DocLimits } };
      let outcome: Outcome;
      const since = performance.now();
      await clock.begin(head.input.limits);
      try {
        outcome = await answer(head, job.bytes, since);
      } catch {
        // Its message can hold text of the document, so it stays here.
        outcome = { code: 'corrupt' };
      }
      await send(outcome ? { type: 'failed', ...outcome } : { type: 'done' });
      clock.end();
    }
    working = false;
  }
  await send({ type: 'ready' });
  await new Promise<never>((_, failed) => {
    process.stdin.on('data', (chunk) => {
      frames.push(chunk as Uint8Array);
      work().catch(failed);
    });
    // The caller has ended, also when it was killed: nobody waits for an answer any more. A job in
    // an endless loop never comes to this.
    process.stdin.on('end', () => process.exit());
  });
}

// Started as a program, not imported (the tests bring tasks of their own to `serve`).
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await serve(TASKS);
}
