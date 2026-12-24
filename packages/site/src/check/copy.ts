// The unknown value as a plain copy. Everything after this reads only the copy, so a getter, a
// proxy or a later change of the input cannot show the check one document and the page another.
import { SITE_LIMITS } from '../limits.ts';

/** Thrown out of `JSON.stringify` to end it. */
class TooLarge extends Error {}

/**
 * The value written as JSON and read back; or `too_large` over 400,000 bytes, or `not_json` when it
 * cannot be written: nothing there, a cycle, a BigInt, a getter that throws, too deep.
 */
export function jsonCopy(value: unknown): { copy: unknown } | { code: 'not_json' | 'too_large' } {
  const max = SITE_LIMITS.docBytes;
  // Never more than the bytes to come (a member without a value counts as one), so that a small
  // value that is written out as gigabytes, `[a, a]` in itself many times, ends early.
  let least = 0;
  let json: string | undefined;
  try {
    json = JSON.stringify(value, (_name, member: unknown) => {
      least += typeof member === 'string' ? member.length + 2 : 1;
      if (least > max) throw new TooLarge();
      return member;
    });
    if (json === undefined) return { code: 'not_json' };
    if (new TextEncoder().encode(json).length > max) return { code: 'too_large' };
    return { copy: JSON.parse(json) };
  } catch (error) {
    return { code: error instanceof TooLarge ? 'too_large' : 'not_json' };
  }
}

/** Freezes a plain JSON value to its depth. For an accepted one: its schemas bound the depth. */
export function freeze(value: unknown): void {
  if (typeof value !== 'object' || value === null) return;
  Object.freeze(value);
  for (const member of Object.values(value)) freeze(member);
}
