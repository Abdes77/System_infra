// The fields of a form, what each may hold, and the words of our catalogs for them. The server
// judges a sending by these same lists (`@erp/site` exports them).
import type { SiteTextKey } from '../../text.ts';

export const QUESTION_KINDS = ['text', 'longText', 'choice', 'yesNo', 'date'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

/** The names of the company's own questions, in the order of the document: at most these. */
export const QUESTION_FIELDS = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8'] as const;
export type QuestionField = (typeof QUESTION_FIELDS)[number];

/** In the order they stand on the page; each is the `name` of its field. */
export const FORM_FIELDS = ['name', 'email', 'phone', ...QUESTION_FIELDS, 'message'] as const;
export type FormField = (typeof FORM_FIELDS)[number];
type PersonField = Exclude<FormField, QuestionField>;

/**
 * The longest answer of a question by its kind. All eight long ones and the message, full in a
 * script of two bytes a letter, still fit the 64 KiB the door takes.
 */
export const QUESTION_LIMITS: Readonly<Record<QuestionKind, number>> = {
  text: 200,
  longText: 600,
  choice: 100,
  yesNo: 3,
  date: 10,
};

/** The longest value of each field of every form, in UTF-16 units. */
export const FORM_LIMITS: Readonly<Record<PersonField, number>> = {
  name: 120,
  email: 254,
  phone: 40,
  message: 5_000,
};

/** These must be filled. */
export const FORM_REQUIRED: readonly FormField[] = ['name'];
/** Of these at least one must be filled; when none is, the error `one_of_two` is that of the first. */
export const FORM_EITHER: readonly FormField[] = ['email', 'phone'];

/** The fields that are no field of a person: the place, the trap and the ticket of the door. */
export const FORM_HIDDEN = {
  version: '_version',
  page: '_page',
  section: '_section',
  trap: '_more',
  ticket: '_ticket',
  /** Where the person was when the form was first sent; only on the page that answers. */
  from: 'from',
} as const;

export const FORM_ERROR_CODES = [
  'required',
  'one_of_two',
  'bad_email',
  'bad_phone',
  /** Not one of the answers a choice or a yes-or-no question offers. */
  'bad_choice',
  /** Not a day written `YYYY-MM-DD`. */
  'bad_date',
  'too_long',
  /** Characters `isCleanText` refuses; the page shows the value without them. */
  'bad_text',
] as const;
export type FormErrorCode = (typeof FORM_ERROR_CODES)[number];

export const FIELD_WORDS: Readonly<Record<PersonField, SiteTextKey>> = {
  name: 'form.name',
  email: 'contact.email',
  phone: 'contact.phone',
  message: 'form.message',
};

export const ERROR_WORDS: Readonly<Record<FormErrorCode, SiteTextKey>> = {
  required: 'form.error.required',
  one_of_two: 'form.error.oneOfTwo',
  bad_email: 'form.error.email',
  bad_phone: 'form.error.phone',
  bad_choice: 'form.error.choice',
  bad_date: 'form.error.date',
  too_long: 'form.error.tooLong',
  bad_text: 'form.error.text',
};
