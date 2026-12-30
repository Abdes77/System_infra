// Why a code in the frames of the camera cannot be used. `confirm.ts` passes over it without a word.
import { acceptCode } from './text.ts';
import type { FoundCode } from './types.ts';

/** As long as a found code is remembered. */
const WINDOW_MS = 1500;

export type Refusal = 'tooLong' | 'unusable';

/** The sentence for a refusal of `acceptCode`; an empty text has none of its own. */
export function refusalOf(reason: 'empty' | 'too_long' | 'unusable'): Refusal | null {
  if (reason === 'empty') return null;
  return reason === 'too_long' ? 'tooLong' : 'unusable';
}

/**
 * Judges the frames of one opened dialog, in their order. It answers a refusal when a frame holds no
 * code that can be used and one that was not in view for 1.5 s. `forget` when a code counted.
 */
export function createRefusals() {
  const seen = new Map<string, number>();
  return {
    forget: () => seen.clear(),
    judge(codes: readonly FoundCode[], at: number): Refusal | null {
      for (const [text, when] of seen) if (at - when >= WINDOW_MS) seen.delete(text);
      let usable = false;
      let news: Refusal | null = null;
      for (const { text } of codes) {
        const answer = acceptCode(text);
        if (answer.ok) {
          usable = true;
          continue;
        }
        const refusal = refusalOf(answer.reason);
        if (!refusal) continue;
        if (!seen.has(text)) news ??= refusal;
        seen.set(text, at);
      }
      return usable ? null : news;
    },
  };
}
