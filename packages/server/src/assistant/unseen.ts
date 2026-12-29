// Characters a reader does not see: they are written as escapes, on the card (`names.ts`, `card.ts`)
// and in what a model is given (`run.ts`), so that nobody reads what another cannot.

/**
 * What draws nothing or turns the direction of the writing; not the two joiners, which are letters
 * of some scripts and hold emoji together, and not the variation selectors.
 */
const UNSEEN =
  /(?!\n|\u200c|\u200d|[\ufe00-\ufe0f])[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;

const escaped = (char: string): string => {
  const code = (char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0');
  return code.length > 4 ? `\\u{${code}}` : `\\u${code}`;
};

/** A text whose control, invisible and direction characters are escapes to be seen; lines stay. */
export const visible = (text: string): string =>
  text.replaceAll('\r\n', '\n').replace(UNSEEN, escaped);

/** `visible` on one line, for a name: a line of its own could pass as a row of the card. */
export const oneLine = (text: string): string => visible(text).replaceAll('\n', escaped('\n'));

/** `visible`, with the tab and the line break of a text as they are: they are no hidden words. */
export const visibleText = (text: string): string =>
  text.replace(UNSEEN, (char) => (char === '\t' || char === '\r' ? char : escaped(char)));
