// Characters a reader does not see: control and format characters, line breaks, zero-width and
// direction-changing characters, and halves of a surrogate pair (Q41.306).

import { charactersOf, IS_HIDDEN, type Kinds, kindsBetween, kindsOf, remembered } from './match.ts';

// Built from strings: the language level of the project has no literal for the flag `v`, which
// `RGI_Emoji` (the emoji Unicode recommends, joined ones included) needs.
const EMOJI = [
  '\\p{Extended_Pictographic}\\uFE0E',
  // Keyboards also write U+FE0F after an emoji that needs none (a star, a coffee cup).
  '[\\p{Emoji_Presentation}&&\\p{Extended_Pictographic}]\\uFE0F(?!\\u200D)',
  '\\p{RGI_Emoji}',
].join('|');
const EMOJI_INSIDE = new RegExp(EMOJI, 'gv');
const EMOJI_WHOLE = new RegExp(`^(?:${EMOJI})$`, 'v');

/** A sign that is an emoji only by the selector U+FE0F, where that selector is left out. */
const UNQUALIFIED =
  /(?!\p{Emoji_Presentation})\p{Extended_Pictographic}(?![\uFE0E\uFE0F\p{Emoji_Modifier}])/gu;

export interface HiddenCharacter {
  from: number;
  to: number;
  codePoint: number;
}

/** The hidden characters an emoji may have; without one of these no part of a line has to be one. */
const IN_EMOJI = /[\u200D\uFE0E\uFE0F\u{E0020}-\u{E007F}]/u;
const HAS_EMOJI = /\p{Emoji}/u;
/** UTF-16 units; the longest is a kiss of two people with a skin tone each. */
const LONGEST_EMOJI = 16;

/** `part` with its valid emoji blanked, every other character at its place. */
const withoutEmoji = remembered((part) => {
  // The patterns below are slow; most hidden characters have no emoji (or keycap digit) with them.
  if (!HAS_EMOJI.test(part)) return part;
  if (EMOJI_WHOLE.test(part.replace(UNQUALIFIED, '$&\uFE0F'))) return ' '.repeat(part.length);
  return part.replace(EMOJI_INSIDE, (emoji) => ' '.repeat(emoji.length));
});

/**
 * The hidden characters of a text in order. The joiners, variation selectors and tags that belong
 * to one valid emoji are not among them; the same characters anywhere else are. `graphemes` gives the
 * `graphemeStarts` of the text; it is asked for them only when they are needed.
 */
export function hiddenCharacters(
  text: string,
  kinds: Kinds,
  graphemes: () => Int32Array,
): HiddenCharacter[] {
  if ((kinds.all & IS_HIDDEN) === 0) return [];
  const found: HiddenCharacter[] = [];
  /** The hidden characters of a part that begins at `start` of the text. */
  const addAll = (part: string, its: Kinds, start: number) => {
    for (const { from, to } of charactersOf(its, IS_HIDDEN)) {
      const codePoint = part.codePointAt(from) as number;
      found.push({ from: start + from, to: start + to, codePoint });
    }
  };
  if (!IN_EMOJI.test(text)) {
    addAll(text, kinds, 0);
    return found;
  }
  const starts = graphemes();
  for (let at = 1; at < starts.length; at++) {
    const from = starts[at - 1] as number;
    const to = starts[at] as number;
    if ((kindsBetween(kinds, from, to) & IS_HIDDEN) === 0) continue;
    const segment = text.slice(from, to);
    // More characters joined to one than any emoji has are none, whatever parts of it might be.
    const part = segment.length > LONGEST_EMOJI ? segment : withoutEmoji(segment);
    addAll(part, kindsOf(part), from);
  }
  return found;
}
