// The words of the questions about the business (./questions.ts), where the server itself needs them:
// the title of the fact an answer becomes, and a question's name on a card of the assistant. The
// catalog is locales/en.json beside this file, in the pattern of ../webhooks/text.ts; the same texts
// stand in the namespace `knowledge` of `packages/i18n` for the screens, a package the server
// may not use; `test/procedures/knowledge-questions.test.ts` keeps both equal. A language without a
// catalog falls back to English.
import { catalogText, type TextCatalog } from '../emails/text.ts';
import en from './locales/en.json' with { type: 'json' };

const catalogs: Record<string, TextCatalog> = { en };

/** The words of the question `key` (such as `profile.phone`) in `lang`. */
export function questionText(key: string, lang = 'en'): string {
  const text = catalogText(catalogs, `knowledge.question.${key}`, lang);
  if (text === null) throw new Error(`questionText: no text for "${key}"`);
  return text;
}
