// How a text is given to a model: its signs, and where a long one is cut. `clip` cuts the results of
// `list_records`, `modelText` those of the actions (`forModel` of `../assistant/run.ts`). What the
// proposing tools need to know about it stands here too (`./actions.ts`): a cut text must not
// overwrite a whole one.
import { visibleText } from '../assistant/unseen.ts';
import { neutral } from '../knowledge/model.ts';

/** Text values longer than this are cut in tool results. */
export const MAX_TEXT = 500;

/** Where a text longer than `MAX_TEXT` is cut: there, or before a surrogate pair it would split. */
export function cutAt(text: string): number {
  const last = text.charCodeAt(MAX_TEXT - 1);
  return last >= 0xd800 && last <= 0xdbff ? MAX_TEXT - 1 : MAX_TEXT;
}

/** `value` with every text in it that is longer than `MAX_TEXT` cut and ending in "…". */
export function clip(value: unknown): unknown {
  if (typeof value === 'string')
    return value.length > MAX_TEXT ? `${value.slice(0, cutAt(value))}…` : value;
  if (Array.isArray(value)) return value.map(clip);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clip(v)]));
  }
  return value;
}

/** The end of a text that was cut. */
const MARK = '…';
/** The characters before the cut that, with the mark, tell a text that was cut. */
const CUT_PLACE = 20;

/** At most `max` characters, `mark` (its end when cut) included; never half a surrogate pair. */
export function cutText(value: string, max: number, mark = ''): string {
  if (value.length <= max) return value;
  const end = max - mark.length;
  const last = value.charCodeAt(end - 1);
  return value.slice(0, last >= 0xd800 && last <= 0xdbff ? end - 1 : end) + mark;
}

/** A text as every tool of a turn gives it: without `<` and `>`, what a reader does not see as escapes. */
export const givenText = (text: string): string => visibleText(neutral(text));

/** `givenText`, cut: at most `MAX_TEXT` characters with the mark. */
export const modelText = (text: string): string => cutText(givenText(text), MAX_TEXT, MARK);

/**
 * Whether `sent` holds the cut place of `stored`, a text the model was given cut. In a turn both ways
 * to cut it count, and both sides are compared as a turn gives them.
 */
export function holdsCutOf(stored: string, sent: string, inTurn: boolean): boolean {
  const given = inTurn ? givenText : (text: string) => text;
  const heads: string[] = [];
  // Cut before `given`, as `clip` does it: the place may begin inside a surrogate pair.
  if (stored.length > MAX_TEXT) heads.push(given(stored.slice(0, cutAt(stored))));
  if (inTurn && given(stored).length > MAX_TEXT) heads.push(modelText(stored).slice(0, -1));
  const text = given(sent);
  return heads.some((head) => text.includes(`${head.slice(-CUT_PLACE)}${MARK}`));
}

/**
 * Whether a text anywhere in `value` can be one that the model was given cut, where nobody can say
 * which stored text it came from: the mark stands where a cut puts it, or behind that.
 */
export function mayHoldCut(value: unknown): boolean {
  // One less than the shortest cut: it may have left out half a pair.
  if (typeof value === 'string') return value.indexOf(MARK, MAX_TEXT - 2) >= 0;
  return typeof value === 'object' && value !== null && Object.values(value).some(mayHoldCut);
}
