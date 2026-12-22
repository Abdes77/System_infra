// Names of what we make (Q41.910). Refused when TikTok would refuse them, never cut: the marker
// stands at the end.
import { holds } from './marker.ts';
import { refuse } from './refuse.ts';

/**
 * Emoji, alone or in a sequence: with a colour of skin, U+FE0F, a keycap or the letters of a flag.
 * Digits, `#` and `*` are none, nor are the signs ©, ® and ™ of ordinary names.
 */
const EMOJI =
  /\p{Emoji_Presentation}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\u{FE0F}|\u{20E3}|[\u{E0020}-\u{E007F}]|(?![©®™])\p{Extended_Pictographic}/u;

/** Chinese, Japanese and Korean, with their punctuation, signs like ㈱ and the wide and narrow forms. */
const COUNTS_TWO =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\u{3000}-\u{303F}\u{3200}-\u{33FF}\u{30FB}\u{30FC}\u{FF01}-\u{FFEF}]/u;

/** The length as TikTok counts it. A character outside the basic plane is taken for two. */
function lengthOf(text: string): number {
  let length = 0;
  for (const char of text) length += COUNTS_TWO.test(char) ? 2 : char.length;
  return length;
}

/** `name` when TikTok takes it: no emoji and at most `max` long. */
export function checkName(name: string, field: string, max = 512): string {
  if (typeof name !== 'string') refuse('text_not_supported', field);
  if (EMOJI.test(name)) refuse('emoji', field);
  if (lengthOf(name) > max) refuse('too_long', field);
  return name;
}

/** `name` when `findByMarker` can find it again: after a lost answer nothing else can. */
export function checkMarked(name: string, marker: string): string {
  if (typeof marker !== 'string' || marker.trim() === '') refuse('marker_missing', 'marker');
  if (typeof name !== 'string' || !holds(name, marker)) refuse('marker_missing', 'name');
  return name;
}
