// What a person typed into the form of a page, judged (track TWS8, autobuild/SPEC.md Q45.802): the
// fields, their limits and the codes of what is wrong are those of the part (`@erp/site`). A field
// the form of the section does not have is not looked at: it is neither stored nor shown again. An
// error is the name of a field and a code, never a word of what was typed.
import { normalizeValue } from '@erp/records/model';
import {
  FORM_EITHER,
  FORM_LIMITS,
  FORM_REQUIRED,
  type FormContent,
  type FormErrorCode,
  type FormField,
  formFieldsOf,
  isBlank,
  isCleanText,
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
export function typedValues(content: Pick<FormContent, 'message'>, body: FormValues): TypedValues {
  const values: TypedValues = {};
  for (const field of formFieldsOf(content)) {
    const typed = Object.hasOwn(body, field) ? body[field]?.[0] : undefined;
    if (typed !== undefined) values[field] = typed.replace(/\r\n?/g, '\n');
  }
  return values;
}

const EMAIL = { id: '', key: 'email', type: 'email' } as const;

/** What is wrong with a value that is not blank, or null. */
function wrongIn(field: FormField, value: string): FormErrorCode | null {
  // Of the fields only the message has lines.
  if (!isCleanText(value) || (field !== 'message' && value.trim().includes('\n'))) {
    return 'bad_text';
  }
  if (value.length > FORM_LIMITS[field]) return 'too_long';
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
export function readFields(content: Pick<FormContent, 'message'>, values: TypedValues): ReadFields {
  const filled = (field: FormField): string | null =>
    values[field] === undefined || isBlank(values[field]) ? null : values[field];
  const fields = formFieldsOf(content);
  const noneOfTwo = FORM_EITHER.every((field) => filled(field) === null);
  const errors = fields.flatMap((field): FieldError[] => {
    const value = filled(field);
    if (value !== null) {
      const code = wrongIn(field, value);
      return code === null ? [] : [{ field, code }];
    }
    if (FORM_REQUIRED.includes(field)) return [{ field, code: 'required' }];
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
    // `kind` says what it is; the document has no words for this field that could be its label.
    answers: message === null ? [] : [{ label: 'message', kind: 'message', value: message }],
  };
}
