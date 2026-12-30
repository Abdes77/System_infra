// When a code in the frames of the camera counts. A picture from a file never goes through here.
import { acceptCode } from './text.ts';
import type { CodeFormat, FoundCode } from './types.ts';

/** How long a reading is remembered. Chosen, not measured. */
const WINDOW_MS = 1500;

/** They correct their own errors. A bar code read once from a tilted frame can be a wrong one. */
const SURE: ReadonlySet<CodeFormat> = new Set(['qr', 'data_matrix', 'pdf417']);

/**
 * So many frames must have been without a code that counted before it can count again. A code that
 * lies still is not read in each frame, and the package gives its attempt up only after as many
 * (`MISSES` in `package/turns.ts`, every other frame). Chosen, not measured.
 */
export const ABSENT_FRAMES = 8;

/** What is remembered of one code, until it was not read for 1.5 s. */
interface Memory {
  /** The time and the number of the last frame that had it. */
  at: number;
  frame: number;
  /** The same among all frames, also those that held nothing. */
  look: number;
  /** The time of the reading before that one. */
  before: number;
  /** It may count; only one code of a frame does, so another one waits for its next reading. */
  ready: boolean;
  counted: boolean;
}

export interface Confirm {
  /** Give it what a frame holds, also when it is nothing, and the time the frame was taken. */
  (codes: readonly FoundCode[], at: number): FoundCode | null;
  /**
   * The readings until now confirm nothing any more. A code that counted is still known: it may be
   * in view the whole time and must not count twice.
   */
  forget(): void;
}

/**
 * Judges the frames of one opened dialog, in their order, and answers the code that counts now, or
 * null. Each code has a memory of its own, so that several in view do not hide each other:
 *
 * - A bar code counts when the frame before had it too. When another code was read in between, one
 *   of the two can be a wrong reading, and it takes a third reading within 1.5 s.
 * - A code that stays in view counts once, until it was not read for 1.5 s and `absent` frames were
 *   without it: a slow reader takes longer than 1.5 s for a few frames.
 * - A frame gives one code: the first that is ready.
 *
 * For a confirmation a frame without a code that can be used is no frame: it stands between nothing.
 */
export function createConfirm(absent = 0): Confirm {
  const known = new Map<string, Memory>();
  let frame = 0;
  let look = 0;

  /** Notes a reading. A code that is in the frame twice was read once. */
  function note(code: FoundCode, at: number): Memory {
    const key = `${code.format} ${code.text}`;
    const old = known.get(key);
    if (old?.frame === frame) return old;
    const again = old !== undefined && (old.frame === frame - 1 || at - old.before <= WINDOW_MS);
    const now: Memory = {
      at,
      frame,
      look,
      before: old?.at ?? Number.NEGATIVE_INFINITY,
      ready: again || old?.ready === true || SURE.has(code.format),
      counted: old?.counted ?? false,
    };
    known.set(key, now);
    return now;
  }

  const judge = (codes: readonly FoundCode[], at: number) => {
    look += 1;
    const usable = codes.filter((one) => acceptCode(one.text).ok);
    if (usable.length === 0) return null;
    frame += 1;
    for (const [key, { at: last, look: seen, counted }] of known) {
      const age = at - last;
      const isGone = age >= WINDOW_MS && look - seen > absent;
      if (counted ? isGone : age > WINDOW_MS) known.delete(key);
    }
    let counts: FoundCode | null = null;
    for (const code of usable) {
      const memory = note(code, at);
      if (counts || memory.counted || !memory.ready) continue;
      memory.counted = true;
      counts = code;
    }
    return counts;
  };
  const forget = () => {
    for (const [key, { counted }] of known) if (!counted) known.delete(key);
  };
  return Object.assign(judge, { forget });
}
