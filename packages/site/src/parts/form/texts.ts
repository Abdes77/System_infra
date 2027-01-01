// The fields of a form, what each may hold, and the words of our catalogs for them. The server
// judges a sending by these same lists (`@erp/site` exports them).
import type { SiteTextKey } from '../../text.ts';

/** In the order they stand on the page; each is the `name` of its field. */
export const FORM_FIELDS = ['name', 'email', 'phone', 'message'] as const;
export type FormField = (typeof FORM_FIELDS)[number];

/** The longest value of each, in UTF-16 units. */
export const FORM_LIMITS: Readonly<Record<FormField, number>> = {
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
  'too_long',
  /** Characters `isCleanText` refuses; the page shows the value without them. */
  'bad_text',
] as const;
export type FormErrorCode = (typeof FORM_ERROR_CODES)[number];

export const FIELD_WORDS: Readonly<Record<FormField, SiteTextKey>> = {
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
  too_long: 'form.error.tooLong',
  bad_text: 'form.error.text',
};
