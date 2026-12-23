// What a process knows about the tests and their limits (design part 43, 7.3): one read per thing
// and 10 seconds, shared by all who ask at once. Every answer carries `readAt`, the time its read
// began, so a caller can see how old it is: the guard gives no challenger by an answer older than
// 10 seconds, which is also what a failed read leaves behind.
import { reportableError, throttledReport } from '@erp/jobs';
import { freezeDeep } from '../freeze-deep.ts';
import { reportError } from '../middleware/report.ts';
import { codeOf } from './index-row.ts';

/** `readAt`: when the read of this answer began; ISO, UTC. The answer and all it holds are frozen. */
export type Kept<T extends object> = T & { readonly readAt: string };

/** How long an answer is given before it is read again, counted from the begin of its read. */
const KEPT_MS = 10_000;
/** One cache keeps so many answers; the one asked for longest ago goes first. */
const MAX_KEPT = 1_000;

interface Read {
  /** Reads count up in the order they began, whatever the clock does. */
  no: number;
  at: number;
}
/** What is kept under one key. */
interface Slot<T extends object> {
  kept: (Read & { answer: Kept<T> }) | null;
  /** The newest read that is still running. */
  running: (Read & { answer: Promise<Kept<T>> }) | null;
}
/** What is read, and how. */
export interface Source<T extends object> {
  /** For a report, one per name and code in ten minutes; up to the first `:` it is the request id. */
  name: string;
  /** For a report: `the open tests of the platform were`. */
  what: string;
  /** Answers an object of its own: it is frozen and gets `readAt`. */
  read(): Promise<T>;
}

const realClock = (): number => Date.now();
let clock = realClock;
let reads = 0;
/** Forgets what one cache keeps, for each cache. */
const forgets: (() => void)[] = [];
/** Puts the real reads of one file back, for each file with a seam. */
const undos: (() => void)[] = [];

/** An age below zero means the clock was set back: such a read counts as old. */
function isYoung({ at }: Read): boolean {
  const age = clock() - at;
  return age >= 0 && age < KEPT_MS;
}

/** With a database away every read fails: the report is throttled, and holds a code, no message. */
function reportFailed(error: unknown, { name, what }: Source<object>): void {
  const code = codeOf(error);
  throttledReport(
    reportError,
    `${name}:${code}`,
    reportableError(error, `experiments: ${what} not read (${code})`),
    { requestId: name.split(':')[0] as string },
  );
}

/** Begins a read now. Its answer is kept, unless one of a read that began later is kept already. */
function begin<T extends object>(
  slot: Slot<T>,
  source: Source<T>,
): NonNullable<Slot<T>['running']> {
  reads += 1;
  const no = reads;
  const at = clock();
  const run = async (): Promise<Kept<T>> => {
    try {
      const readAt = new Date(at).toISOString();
      const answer = freezeDeep(Object.assign(await source.read(), { readAt }));
      if (slot.kept === null || slot.kept.no < no) slot.kept = { no, at, answer };
      return answer;
    } catch (error) {
      reportFailed(error, source);
      throw error;
    } finally {
      if (slot.running?.no === no) slot.running = null;
    }
  };
  // One step later, so that `running` is set before the read can end.
  slot.running = { no, at, answer: Promise.resolve().then(run) };
  return slot.running;
}

async function answerOf<T extends object>(
  slot: Slot<T>,
  source: Source<T>,
  fresh: boolean,
): Promise<Kept<T>> {
  if (fresh) return begin(slot, source).answer;
  if (slot.kept && isYoung(slot.kept)) return slot.kept.answer;
  // A read that hangs holds up those who came in its first 10 seconds, not everybody.
  const running = slot.running && isYoung(slot.running) ? slot.running : begin(slot, source);
  try {
    return await running.answer;
  } catch (error) {
    if (slot.kept) return slot.kept.answer;
    throw error;
  }
}

/** A cache: asks for `key`, or forgets what is kept under it. */
export interface KeptReads<T extends object> {
  (key: string, source: Source<T>, fresh?: boolean): Promise<Kept<T>>;
  /**
   * The next call reads anew. A read that began before writes its answer into the slot that is gone
   * here, so it cannot bring the old one back.
   */
  forget(key: string): void;
}

/**
 * A cache of its own. What it answers for a key is at most 10 seconds old. `fresh` begins a read now
 * and throws when it fails. Without it a failed read answers the one before it, which its `readAt`
 * shows, and the next call reads again; only without such an answer the failure is thrown.
 */
export function keptReads<T extends object>(): KeptReads<T> {
  /** The key asked for longest ago first. */
  const slots = new Map<string, Slot<T>>();
  forgets.push(() => slots.clear());
  const ask = (key: string, source: Source<T>, fresh = false): Promise<Kept<T>> => {
    const slot = slots.get(key) ?? { kept: null, running: null };
    slots.delete(key);
    slots.set(key, slot);
    if (slots.size > MAX_KEPT) {
      const [oldest] = slots.keys();
      slots.delete(oldest as string);
    }
    return answerOf(slot, source, fresh);
  };
  return Object.assign(ask, { forget: (key: string) => void slots.delete(key) });
}

/**
 * The reads of one file, with a test seam: `replace` puts others in their place, sets the one clock
 * of all caches when it is given, and forgets everything kept. Its undo puts the clock and the
 * reads of **every** file back, so no file is left with the time or the rows of another one's test.
 */
export function seamOf<S extends object>(real: S) {
  const seam = {
    reads: real,
    replace(over: Partial<S> & { clock?: () => number }): () => void {
      const { clock: other = clock, ...reads } = over;
      clock = other;
      seam.reads = { ...real, ...reads };
      for (const forget of forgets) forget();
      return () => {
        clock = realClock;
        for (const undo of undos) undo();
        for (const forget of forgets) forget();
      };
    },
  };
  undos.push(() => {
    seam.reads = real;
  });
  return seam;
}
