// The reading process: the one file a `ReaderRunner` starts, with plain node. It takes jobs from
// standard input, one after another until that closes, and answers on standard output
// (protocol.ts). Every parser runs in here and nowhere else.
import { realpathSync } from 'node:fs';
import process from 'node:process';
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

/** Closes the ways out and the ways to write between the answers. */
function close(): void {
  for (const name of ['fetch', 'WebSocket', 'EventSource']) {
    // A function, so that `new` throws the same error.
    const value = function refused(): never {
      throw new Error(`${name} is closed in the reading process`);
    };
    Object.defineProperty(globalThis, name, { value, writable: false, configurable: false });
  }
  const quiet = console as unknown as Record<string, unknown>;
  for (const name of Object.keys(quiet)) {
    if (typeof quiet[name] === 'function') quiet[name] = () => {};
  }
}

/** Runs `tasks` until standard input closes. */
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
  await send({ type: 'ready' });
  for await (const chunk of process.stdin) {
    frames.push(chunk as Uint8Array);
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
  }
}

// Started as a program, not imported (the tests bring tasks of their own to `serve`).
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await serve(TASKS);
}
