import { ABSENT_FRAMES, createConfirm } from './confirm.ts';
import type { CodeFormat, FoundCode } from './types.ts';

/** As long as a found code is remembered. */
const WINDOW_MS = 1500;

const keyOf = ({ format, text }: FoundCode) => `${format} ${text}`;

/**
 * `confirm.ts` for a camera whose formats may change. A reader that does not look for a format
 * tells of no code of it, also when one is in view: such a frame is not one without the code. So a
 * code that counted counts again only after frames whose reader looked for its format.
 */
export function createCounting() {
  const confirm = createConfirm(ABSENT_FRAMES);
  /** How many frames were looked at for each format. */
  const looks = new Map<CodeFormat, number>();
  /** The codes that counted and may still be in view, with their last reading. */
  const inView = new Map<string, { at: number; look: number }>();

  return {
    /** Give it every frame, also one that holds nothing, with the formats its reader looks for. */
    judge(codes: readonly FoundCode[], at: number, formats: readonly CodeFormat[]) {
      for (const one of new Set(formats)) looks.set(one, (looks.get(one) ?? 0) + 1);
      for (const code of codes) {
        const last = inView.get(keyOf(code));
        if (!last) continue;
        const look = looks.get(code.format) ?? 0;
        const isGone = at - last.at >= WINDOW_MS && look - last.look > ABSENT_FRAMES;
        if (isGone) inView.delete(keyOf(code));
        else inView.set(keyOf(code), { at, look });
      }
      const code = confirm(codes, at);
      if (!code || inView.has(keyOf(code))) return null;
      inView.set(keyOf(code), { at, look: looks.get(code.format) ?? 0 });
      return code;
    },
    forget: confirm.forget,
  };
}
