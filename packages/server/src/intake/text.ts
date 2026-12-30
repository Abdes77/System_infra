// intakeText(key, lang?): the built-in text the import writes itself (the name of a pasted text). The
// catalog is locales/en.json beside this file, looked up by `catalogText` of emails/text.ts; a
// missing key throws.
import { catalogText, type TextCatalog } from '../emails/text.ts';
import en from './locales/en.json' with { type: 'json' };

const catalogs: Readonly<Record<string, TextCatalog>> = { en };

/** The text of `key` (dotted) in `lang`, else in English. */
export function intakeText(key: string, lang = 'en'): string {
  const text = catalogText(catalogs, key, lang);
  if (text === null) throw new Error(`intakeText: no text for "${key}"`);
  return text;
}
