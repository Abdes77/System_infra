// Counts the SQL statements this process sends, at the database sockets (`pg_stat_statements` is
// not loaded on this machine): the proof that a save gains no statement.
import { Socket } from 'node:net';

/** The pg frontend messages that run a statement: Execute (extended protocol) and Query (simple). */
const EXECUTE = 0x45;
const QUERY = 0x51;
const FRONTEND = new Set([...'BCDEFHPQSXpdcf'].map((c) => c.charCodeAt(0)));

/** Where each message of one write starts; none when it is not a whole number of pg frontend messages. */
function messagesIn(chunk: unknown): { buf: Buffer; starts: number[] } {
  const buf =
    chunk instanceof Uint8Array
      ? Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
      : Buffer.alloc(0);
  const starts: number[] = [];
  let at = 0;
  while (at < buf.length) {
    if (at + 5 > buf.length) return { buf, starts: [] };
    const type = buf[at] as number;
    const length = buf.readInt32BE(at + 1);
    if (!FRONTEND.has(type) || length < 4 || at + 1 + length > buf.length) {
      return { buf, starts: [] };
    }
    starts.push(at);
    at += 1 + length;
  }
  return { buf, starts };
}

/**
 * The statements in one write to a socket: the Execute and Query messages, when the write is a
 * whole number of pg frontend messages (a write that is not is no statement of ours: 0).
 */
export function statementsIn(chunk: unknown): number {
  const { buf, starts } = messagesIn(chunk);
  return starts.filter((at) => buf[at] === EXECUTE || buf[at] === QUERY).length;
}

/** Calls `seen` with every write to a socket of this process while `fn` runs. */
async function watchWrites(
  seen: (socket: Socket, chunk: unknown) => void,
  fn: () => Promise<void>,
): Promise<void> {
  const proto = Socket.prototype as unknown as { write: (...args: unknown[]) => boolean };
  const own = Object.getOwnPropertyDescriptor(proto, 'write');
  const original = proto.write;
  proto.write = function write(this: Socket, ...args: unknown[]): boolean {
    seen(this, args[0]);
    return original.apply(this, args);
  };
  try {
    await fn();
  } finally {
    if (own) Object.defineProperty(proto, 'write', own);
    else delete (proto as { write?: unknown }).write;
  }
}

/** Counts the statements this process sends while `fn` runs (every socket, every client). */
export async function countStatements(fn: () => Promise<void>): Promise<number> {
  let count = 0;
  await watchWrites((_socket, chunk) => {
    count += statementsIn(chunk);
  }, fn);
  return count;
}

const PARSE = 0x50;
const BIND = 0x42;

/**
 * The text of each statement `countStatements` would count while `fn` runs, in the order sent. An
 * Execute carries no text: it is that of the Parse its Bind names, on the same socket. Fails for a
 * statement prepared before `fn`, whose text was never seen.
 */
export async function statementTexts(fn: () => Promise<void>): Promise<string[]> {
  const texts: string[] = [];
  /** By socket: the text by statement name, and the name bound to each portal. */
  const known = new WeakMap<Socket, { parsed: Map<string, string>; bound: Map<string, string> }>();
  let unknown = 0;
  await watchWrites((socket, chunk) => {
    const { buf, starts } = messagesIn(chunk);
    const has = known.get(socket) ?? { parsed: new Map(), bound: new Map() };
    known.set(socket, has);
    for (const at of starts) {
      const type = buf[at];
      const first = textAt(buf, at + 5);
      const second = () => textAt(buf, at + 5 + Buffer.byteLength(first) + 1);
      if (type === PARSE) has.parsed.set(first, second());
      if (type === BIND) has.bound.set(first, second());
      if (type === QUERY) texts.push(first);
      if (type === EXECUTE) {
        const text = has.parsed.get(has.bound.get(first) ?? '');
        if (text === undefined) unknown += 1;
        else texts.push(text);
      }
    }
  }, fn);
  if (unknown > 0) throw new Error(`${unknown} statements were prepared before they were watched`);
  return texts;
}

/** The text that ends with a zero byte at `at`. */
const textAt = (buf: Buffer, at: number) => buf.toString('utf8', at, buf.indexOf(0, at));
