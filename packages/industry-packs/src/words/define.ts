// One word of an industry and the judgement of a form (Q48.102). A part that adds words has a file
// of its own beside this one, with one `defineWord` per word, and one entry in `index.ts`.
import { PACK_LIMITS } from '../lists.ts';
import type { WordForms } from '../types.ts';
import { CAPITAL_RULES, capital } from './capital.ts';

/** A word and what it is called when no pack names it. */
export interface WordDefinition {
  readonly key: string;
  readonly neutral: { readonly en: WordForms; readonly sv: WordForms };
}

/** Why a text cannot be a form of a word; null: it can. */
export type WordFormFault = 'empty' | 'long' | 'placeholder' | 'format' | null;

const KEY = /^[a-z][a-z0-9_]{0,39}$/;
// Control characters and line breaks, the marks that change the direction of a text, and half of a
// surrogate pair (with the flag `u` a whole pair is one character and no `Cs`).
const CONTROL = /[\p{Cc}\p{Cs}\u061C\u200E\u200F\u2028-\u202E\u2066-\u2069]/u;
// A letter or a digit that a reader sees; some letters are blank by definition.
const SEEN = /(?!\p{Default_Ignorable_Code_Point})[\p{L}\p{N}]/u;

/** Whether a text of any length holds a sign that no text shown to a person may have. */
export function hasControlSign(text: string): boolean {
  return CONTROL.test(text);
}

/** Whether a form, or the form with a capital in any language, has too many characters. */
function tooLong(form: string): boolean {
  const limit = PACK_LIMITS.wordForm;
  // A capital first letter adds two UTF-16 units at most, so a short form needs no count.
  if (form.length <= limit - 2) return false;
  // A character is at most two UTF-16 units, so a very long text is not counted through.
  if (form.length > 2 * limit || [...form].length > limit) return true;
  return CAPITAL_RULES.some((language) => [...capital(form, language)].length > limit);
}

/** The one judgement of a form of a word: the first fault in the order of the type. */
export function wordFormFault(form: string): WordFormFault {
  if (!SEEN.test(form)) return 'empty';
  if (tooLong(form)) return 'long';
  if (form.includes('$t(') || form.includes('{{')) return 'placeholder';
  if (form.trim() !== form || hasControlSign(form)) return 'format';
  return null;
}

function neutralForms(key: string, forms: WordForms): WordForms {
  const { one, many, a, the, theMany } = forms;
  const copy = { one, many, a, the, theMany };
  for (const [name, form] of Object.entries(copy)) {
    const fault = typeof form === 'string' ? wordFormFault(form) : 'format';
    if (fault !== null) throw new TypeError(`the form ${name} of the word ${key}: ${fault}`);
  }
  return Object.freeze(copy);
}

/** A new word, frozen. Throws a `TypeError` for a key or a form that cannot be one. */
export function defineWord(
  key: string,
  neutral: { readonly en: WordForms; readonly sv: WordForms },
): WordDefinition {
  if (!KEY.test(key)) throw new TypeError(`not a key of a word: ${key}`);
  return Object.freeze({
    key,
    neutral: Object.freeze({
      en: neutralForms(key, neutral.en),
      sv: neutralForms(key, neutral.sv),
    }),
  });
}
