// The reading process: the one file a `ReaderRunner` starts, with plain node. It takes jobs from
// standard input, one after another until that closes, and answers on standard output
// (protocol.ts). Every parser runs in here and nowhere else.
//
// `process` is the global one on purpose: `node:process` hands out its functions as they are when it
// is first loaded, so no file that is loaded before `close` has run may import it.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { DocAttachment, DocErrorCode, DocFormat, DocPage, PageImage } from '../types.ts';
import { FrameReader, writeFrame } from './frames.ts';
import {
  type DrawTaskInput,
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
/** Nothing is `done`. A code says why there is no answer; `detail` holds no text of the document. */
export type Outcome = undefined | { code: DocErrorCode; detail?: string };
export type Task<Input> = (input: Input, emit: Emit) => Promise<Outcome>;
/** Each task is loaded with its first job, after `fetch` and the console are closed. */
export interface Tasks {
  read?: () => Promise<Task<ReadTaskInput>>;
  draw?: () => Promise<Task<DrawTaskInput>>;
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

/**
 * Closes the ways out and the ways to write between the answers. All of this is closed in JavaScript
 * only and holds no code that sets out to get around it. Still open are datagrams, questions for
 * the address of a host, listening, and the raw handles under the sockets
 * (docs/design/part-40-documents.md, D14).
 */
function close(): void {
  for (const name of ['fetch', 'WebSocket', 'EventSource']) refuse(globalThis, name);
  refuseConnect(); // the one place where the network is closed
  // To signal the caller; the last one would open the debugger of the caller.
  for (const name of ['kill', '_kill', '_debugProcess']) refuse(process, name);
  const quiet = console as unknown as Record<string, unknown>;
  for (const name of Object.keys(quiet)) {
    if (typeof quiet[name] === 'function') quiet[name] = () => {};
  }
}

/** Runs `tasks` until standard input closes; then the process ends, also in the middle of a job. */
export async function serve(tasks: Tasks): Promise<void> {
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
  const emit: Emit = {
    format: (format) => send({ type: 'format', format }),
    async part(part) {
      for (const message of partMessages(part)) await send(message);
    },
    attachment: ({ name, mediaType, bytes }) =>
      send({ type: 'attachment', name, mediaType }, bytes),
    page(page, next) {
      if (next?.rest !== undefined) {
        const size = new TextEncoder().encode(JSON.stringify(next.rest)).length;
        if (size > MAX_REST) throw new RangeError('what a reader keeps for going on is too large');
      }
      return send({ type: 'page', page, next });
    },
    picture: ({ jpeg, ...image }) => send({ type: 'picture', ...image }, jpeg),
  };

  async function answer(
    head: { task: string; input: object },
    bytes: Uint8Array,
  ): Promise<Outcome> {
    const input = { ...head.input, bytes };
    if (head.task === 'read' && tasks.read) {
      return (await tasks.read())(input as ReadTaskInput, emit);
    }
    if (head.task === 'draw' && tasks.draw) {
      return (await tasks.draw())(input as DrawTaskInput, emit);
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
      let outcome: Outcome;
      try {
        outcome = await answer(job.head as { task: string; input: object }, job.bytes);
      } catch {
        // Its message can hold text of the document, so it stays here.
        outcome = { code: 'corrupt' };
      }
      await send(outcome ? { type: 'failed', ...outcome } : { type: 'done' });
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
