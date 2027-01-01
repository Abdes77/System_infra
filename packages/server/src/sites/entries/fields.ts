// What a person typed into the form of a page, judged (track TWS8, autobuild/SPEC.md Q45.802): the
// fields, their limits and the codes of what is wrong are those of the part (`@erp/site`). A field
// the form of the section does not have is not looked at: it is neither stored nor shown again. An
// error is the name of a field and a code, never a word of what was typed.
import { normalizeValue } from '@erp/records/model';
import {
  choicesOf,
  FORM_EITHER,
  FORM_REQUIRED,
  type FormContent,
  type FormErrorCode,
  type FormField,
  type FormQuestion,
  formFieldsOf,
  formLimit,
  isBlank,
  isCleanText,
  questionOf,
  wordsIn,
} from '@erp/site';
import { normalizeEmailKey } from '../../inbox/leads-resolve.ts';
import type { FormValues } from '../door/index.ts';
import type { EntryAnswer, EntryPerson } from './answers.ts';
import { phoneForms } from './keys.ts';

export interface FieldError {
  field: FormField;
  code: FormErrorCode;
}

export type TypedValues = Partial<Record<FormField, string>>;

export type ReadFields =
  | { ok: true; person: EntryPerson; answers: EntryAnswer[] }
  /** At most one error a field, in the order of the fields. */
  | { ok: false; errors: FieldError[] };

/**
 * The fields of this form as typed, one text each: a browser sends a field once, so of several
 * values the first counts. A line of a `<textarea>` ends with CRLF on its way here and with LF in
 * the limit, in the page and in the entry.
 */
export function typedValues(content: Shape, body: FormValues): TypedValues {
  const values: TypedValues = {};
  for (const field of formFieldsOf(content)) {
    const typed = Object.hasOwn(body, field) ? body[field]?.[0] : undefined;
    if (typed !== undefined) values[field] = typed.replace(/\r\n?/g, '\n');
  }
  return values;
}

/** What of the content says which fields there are. */
type Shape = Pick<FormContent, 'message'> & Partial<Pick<FormContent, 'questions'>>;

/** The languages of the document and the one its form was shown in. */
export interface ShownIn {
  language: string;
  languages: readonly string[];
}

const ENGLISH: ShownIn = { language: 'en', languages: ['en'] };

const EMAIL = { id: '', key: 'email', type: 'email' } as const;
const DATE = { id: '', key: 'date', type: 'date' } as const;

/** The words of the choice with this key, as the page in `shown` offered it; null for any other. */
const chosen = (question: FormQuestion, key: string, shown: ShownIn): string | null =>
  choicesOf(question.options, shown.language, shown.languages[0] ?? '').find(
    (choice) => choice.key === key,
  )?.words ?? null;

/** What is wrong with the answer to a question that is not blank, or null. */
function wrongAnswer(
  question: FormQuestion,
  value: string,
  max: number,
  shown: ShownIn,
): FormErrorCode | null {
  switch (question.kind) {
    case 'choice':
      return chosen(question, value, shown) === null ? 'bad_choice' : null;
    case 'yesNo':
      return value === 'yes' || value === 'no' ? null : 'bad_choice';
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/.test(value) && normalizeValue(DATE, value).ok
        ? null
        : 'bad_date';
    default:
      if (!isCleanText(value) || (question.kind === 'text' && value.trim().includes('\n'))) {
        return 'bad_text';
      }
      return value.length > max ? 'too_long' : null;
  }
}

/** What is wrong with a value that is not blank, or null. */
function wrongIn(
  content: Shape,
  field: FormField,
  value: string,
  shown: ShownIn,
): FormErrorCode | null {
  const question = questionOf(content, field);
  const max = formLimit(content, field);
  if (question !== undefined) return wrongAnswer(question, value, max, shown);
  // Of the fields only the message has lines.
  if (!isCleanText(value) || (field !== 'message' && value.trim().includes('\n'))) {
    return 'bad_text';
  }
  if (value.length > max) return 'too_long';
  // By the key too, which the entry asks for: in lower case an address can be longer than typed.
  if (
    field === 'email' &&
    (!normalizeValue(EMAIL, value).ok || normalizeEmailKey(value) === null)
  ) {
    return 'bad_email';
  }
  if (field === 'phone' && phoneForms(value) === null) return 'bad_phone';
  return null;
}

/** Judges what `typedValues` gave; a value nobody would see (`isBlank`, as on the pages) is none. */
export function readFields(
  content: Shape,
  values: TypedValues,
  shown: ShownIn = ENGLISH,
): ReadFields {
  const filled = (field: FormField): string | null =>
    values[field] === undefined || isBlank(values[field]) ? null : values[field];
  const fields = formFieldsOf(content);
  const noneOfTwo = FORM_EITHER.every((field) => filled(field) === null);
  const errors = fields.flatMap((field): FieldError[] => {
    const value = filled(field);
    if (value !== null) {
      const code = wrongIn(content, field, value, shown);
      return code === null ? [] : [{ field, code }];
    }
    if (FORM_REQUIRED.includes(field) || questionOf(content, field)?.required) {
      return [{ field, code: 'required' }];
    }
    return noneOfTwo && field === FORM_EITHER[0] ? [{ field, code: 'one_of_two' }] : [];
  });
  if (errors.length > 0) return { ok: false, errors };
  const message = fields.includes('message') ? filled('message') : null;
  return {
    ok: true,
    person: {
      name: filled('name')?.trim() ?? '',
      email: filled('email')?.trim() ?? null,
      phone: filled('phone')?.trim() ?? null,
    },
    answers: [
      ...fields.flatMap((field): EntryAnswer[] => {
        const question = questionOf(content, field);
        const value = filled(field);
        if (question === undefined || value === null) return [];
        const { kind } = question;
        const label = wordsIn(question.label, shown.language, shown.languages[0] ?? '');
        const answer =
          kind === 'yesNo'
            ? value === 'yes'
            : kind === 'text' || kind === 'longText'
              ? value.trim()
              : kind === 'choice'
                ? (chosen(question, value, shown) ?? '')
                : value;
        // A label nobody wrote: the name of the field.
        return [{ label: label ?? field, kind, value: answer }];
      }),
      // `kind` says what it is; the document has no words for this field that could be its label.
      ...(message === null ? [] : [{ label: 'message', kind: 'message', value: message } as const]),
    ],
  };
}
