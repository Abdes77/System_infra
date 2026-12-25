// When a code in the frames of the camera counts. A picture from a file never goes through here.
import { acceptCode } from './text.ts';
import type { CodeFormat, FoundCode } from './types.ts';

/** How long a reading is remembered. */
const WINDOW_MS = 1500;

/** They correct their own errors. A bar code read once from a tilted frame can be a wrong one. */
const SURE: ReadonlySet<CodeFormat> = new Set(['qr', 'data_matrix', 'pdf417']);

interface Reading extends FoundCode {
  at: number;
}

const same = (a: FoundCode, b: FoundCode) => a.text === b.text && a.format === b.format;

/**
 * Judges the frames of one opened dialog, in their order: give it what a frame holds and the time
 * the frame was taken, and it answers the code that counts now, or null. A code that stays in view
 * counts once, until it was not read for 1.5 s or another one counted.
 */
export function createConfirm(): (codes: readonly FoundCode[], at: number) => FoundCode | null {
  let last: Reading | null = null;
  let counted: Reading | null = null;

  return (codes, at) => {
    const code = codes.find((one) => acceptCode(one.text).ok);
    if (!code) return null;
    const again = last !== null && same(last, code) && at - last.at <= WINDOW_MS;
    last = { ...code, at };
    if (counted && same(counted, code) && at - counted.at < WINDOW_MS) {
      counted.at = at;
      return null;
    }
    if (!again && !SURE.has(code.format)) return null;
    counted = { ...code, at };
    return code;
  };
}
