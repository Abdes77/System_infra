// Characters a reader does not see: control and format characters, line breaks, zero-width and
// direction-changing characters, and halves of a surrogate pair (Q41.306).

/** Cc, Cf, the line and paragraph separators, lone surrogates, and all that shows as nothing. */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Default_Ignorable_Code_Point}]/u;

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

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

export interface HiddenCharacter {
  from: number;
  to: number;
  codePoint: number;
}

/** `part` with its valid emoji blanked, every other character at its place. */
function withoutEmoji(part: string): string {
  // The patterns below are slow; most hidden characters have no emoji (or keycap digit) with them.
  if (!/\p{Emoji}/u.test(part)) return part;
  if (EMOJI_WHOLE.test(part.replace(UNQUALIFIED, '$&\uFE0F'))) return ' '.repeat(part.length);
  return part.replace(EMOJI_INSIDE, (emoji) => ' '.repeat(emoji.length));
}

/**
 * The hidden characters of a text in order. The joiners, variation selectors and tags that belong
 * to one valid emoji are not among them; the same characters anywhere else are.
 */
export function hiddenCharacters(text: string): HiddenCharacter[] {
  const found: HiddenCharacter[] = [];
  if (!HIDDEN.test(text)) return found;
  for (const { segment, index } of graphemes.segment(text)) {
    if (!HIDDEN.test(segment)) continue;
    let from = index;
    for (const char of withoutEmoji(segment)) {
      const to = from + char.length;
      if (HIDDEN.test(char)) found.push({ from, to, codePoint: char.codePointAt(0) as number });
      from = to;
    }
  }
  return found;
}
