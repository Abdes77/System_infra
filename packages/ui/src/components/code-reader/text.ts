// What a code is as text. A code is foreign: it is refused or handed on unchanged, never repaired,
// and it is never opened here.

/** The most a code may hold, counted as `text.length` (UTF-16 units). */
const MAX_LENGTH = 2000;
const MAX_SHOWN = 80;

// NUL and lone surrogates (with the `u` flag a whole pair is not \p{Cs}): the database refuses both.
const UNUSABLE = /[\0\p{Cs}]/u;
// With what is drawn as nothing though it is no control: fillers, selectors, the empty Braille sign.
const UNSEEN = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800]/gu;
const STAND_IN = '\uFFFD';
const HALF_AT_END = /\p{Cs}$/u;

export type AcceptedCode =
  | { ok: true; text: string }
  | { ok: false; reason: 'empty' | 'too_long' | 'unusable' };

/** Whether a text can be a code. A text that is too long is refused: a cut code is a wrong code. */
export function acceptCode(raw: string): AcceptedCode {
  if (raw.length === 0) return { ok: false, reason: 'empty' };
  if (raw.length > MAX_LENGTH) return { ok: false, reason: 'too_long' };
  if (UNUSABLE.test(raw)) return { ok: false, reason: 'unusable' };
  return { ok: true, text: raw };
}

/**
 * A code for showing and speaking only, never for using: what is drawn as nothing or turns the
 * direction of the line becomes a sign one can see, and the text has at most 80 characters.
 */
export function shownCode(text: string): string {
  const drawn = text.replace(UNSEEN, STAND_IN);
  if (drawn.length <= MAX_SHOWN) return drawn;
  return `${drawn.slice(0, MAX_SHOWN - 1).replace(HALF_AT_END, '')}…`;
}
