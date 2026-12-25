// The statements this process sends to the database, counted at the sockets (`pg_stat_statements` is
// not loaded on this machine). Used by KW5 (triggers.test.ts) and by the count of what a page pays
// for the event workflows (../advertising/reach/statements.test.ts).
import { Socket } from 'node:net';

/** The pg frontend messages that run a statement: Execute (extended protocol) and Query (simple). */
const EXECUTE = 0x45;
const QUERY = 0x51;
const FRONTEND = new Set([...'BCDEFHPQSXpdcf'].map((c) => c.charCodeAt(0)));

/**
 * The statements in one write to a socket: the Execute and Query messages, when the write is a
 * whole number of pg frontend messages (a write that is not is no statement of ours: 0).
 */
function statementsIn(chunk: unknown): number {
  if (!(chunk instanceof Uint8Array)) return 0;
  const buf = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  let count = 0;
  let at = 0;
  while (at < buf.length) {
    if (at + 5 > buf.length) return 0;
    const type = buf[at] as number;
    const length = buf.readInt32BE(at + 1);
    if (!FRONTEND.has(type) || length < 4 || at + 1 + length > buf.length) return 0;
    if (type === EXECUTE || type === QUERY) count += 1;
    at += 1 + length;
  }
  return count;
}

/** Counts the statements this process sends while `fn` runs (every socket, every client). */
export async function countStatements(fn: () => Promise<void>): Promise<number> {
  const proto = Socket.prototype as unknown as { write: (...args: unknown[]) => boolean };
  const own = Object.getOwnPropertyDescriptor(proto, 'write');
  const original = proto.write;
  let count = 0;
  proto.write = function write(this: Socket, ...args: unknown[]): boolean {
    count += statementsIn(args[0]);
    return original.apply(this, args);
  };
  try {
    await fn();
  } finally {
    if (own) Object.defineProperty(proto, 'write', own);
    else delete (proto as { write?: unknown }).write;
  }
  return count;
}
