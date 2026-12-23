// How long a text is for a platform (Q41.305). The text is counted as it will be sent: no trimming
// and no normalising, so a decomposed accent, a joiner and a variation selector each count.
import { eastAsianWidth } from 'get-east-asian-width';
import { rememberedAt } from './match.ts';

export type Count = 'characters' | 'double_width';

/**
 * Microsoft counts an emoji double. The width table gives 1 to the halves of a flag and to signs
 * that are an emoji only by a variation selector (a heart, a telephone, also ©, ® and ™). They
 * count 2 here: doubt makes a text longer, never shorter.
 */
const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u;

/** Printable ASCII has no wide character and no emoji, though some of it may be one: "1️⃣". */
const width = rememberedAt((char): 1 | 2 =>
  char >= '\x7f' && (eastAsianWidth(char.codePointAt(0) as number) === 2 || EMOJI.test(char))
    ? 2
    : 1,
);

/** As the platform counts: code points, or code points with the wide ones and emoji as 2. */
export function textLength(text: string, count: Count): number {
  let length = 0;
  for (let at = 0; at < text.length; length++) {
    const codePoint = text.codePointAt(at) as number;
    if (count === 'double_width' && width(codePoint) === 2) length++;
    at += codePoint > 0xffff ? 2 : 1;
  }
  return length;
}

/**
 * The UTF-16 offset of the first character that does not fit in `max`, in the same count;
 * `text.length` when all of it fits.
 */
export function offsetBeyond(text: string, count: Count, max: number): number {
  let length = 0;
  let offset = 0;
  for (const char of text) {
    length += count === 'double_width' ? width(char.codePointAt(0) as number) : 1;
    if (length > max) return offset;
    offset += char.length;
  }
  return offset;
}
