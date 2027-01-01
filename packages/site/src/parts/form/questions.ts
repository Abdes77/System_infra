// The questions a company adds to its form: what one may be, what the schema refuses, and the
// words of a choice, which the page draws and the server takes back.
import { z } from 'zod';
import type { Text } from '../../doc.ts';
import { textField } from '../../fields.ts';
import { isBlank } from '../../limits.ts';
import { cleanText, member } from '../../render/clean.ts';
import { asksForbidden } from './forbidden.ts';
import { QUESTION_KINDS, type QuestionKind } from './texts.ts';

export type FormQuestion = {
  kind: QuestionKind;
  label: Text;
  required: boolean;
  /** 2 to 12 for a `choice`, else null. */
  options: Text[] | null;
};

/**
 * Whether the words ask for a forbidden thing in any language. A refinement runs on a content whose
 * members the schema refused too, so this takes anything; a text over every limit is refused for
 * that and not read.
 */
const askedIn = (text: unknown): boolean =>
  typeof text === 'object' &&
  text !== null &&
  Object.values(text).some(
    (words) => typeof words === 'string' && words.length <= 1_000 && asksForbidden(words),
  );

export const questionSchema: z.ZodType<FormQuestion> = z
  .strictObject({
    kind: z.enum(QUESTION_KINDS),
    label: textField(200),
    required: z.boolean(),
    options: z.array(textField(100)).min(2).max(12).nullable(),
  })
  .superRefine(({ kind, label, options }, context) => {
    const wrong = (message: string, ...path: (string | number)[]) =>
      context.addIssue({ code: 'custom', message, path });
    if ((kind === 'choice') !== (options !== null)) wrong('bad_value', 'options');
    if (askedIn(label)) wrong('form_question_forbidden', 'label');
    if (!Array.isArray(options)) return;
    options.forEach((option, at) => {
      if (askedIn(option)) wrong('form_question_forbidden', 'options', at);
    });
  });

/**
 * A text of a question as a page in `language` shows it: in the default language of the site where
 * this one has none, null where both are blank. A line ends with LF.
 */
export function wordsIn(text: Text, language: string, fallback: string): string | null {
  for (const one of [language, fallback]) {
    const words = cleanText(member(text, one)).replace(/\r\n?/g, '\n');
    if (!isBlank(words)) return words;
  }
  return null;
}

/**
 * The options of a choice as the page offers them: each under its number in the document, which is
 * all a sending says of it, and in its words. One without words is left out.
 */
export function choicesOf(
  options: readonly Text[] | null,
  language: string,
  fallback: string,
): { key: string; words: string }[] {
  return (options ?? []).flatMap((option, at) => {
    const words = wordsIn(option, language, fallback);
    return words === null ? [] : [{ key: String(at + 1), words }];
  });
}
