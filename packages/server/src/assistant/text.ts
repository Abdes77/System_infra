// assistantText(key, lang, values): what the server itself says in the assistant, in the pattern of
// `../print/text.ts`: the server may not import `@erp/i18n`, so the texts live in
// locales/<lang>.json here, and the same English texts stand in the namespace `assistant` of
// `packages/i18n` for the screens (`test/assistant/texts.test.ts` keeps both equal). The other
// languages hold only `assistant.words`, the words `./permit.ts` reads in a message. A key is
// dotted, for example `assistant.actions.records.create`. A language without a catalog falls back
// to English; a key English lacks throws. `{{name}}` is replaced by `values.name`.
import { catalogText, type TextCatalog } from '../emails/text.ts';
import ar from './locales/ar.json' with { type: 'json' };
import de from './locales/de.json' with { type: 'json' };
import en from './locales/en.json' with { type: 'json' };
import sv from './locales/sv.json' with { type: 'json' };

const catalogs: Record<string, TextCatalog> = { en, sv, de, ar };
/** The languages a message is read in. */
export const WORD_LANGUAGES: readonly string[] = Object.keys(catalogs);

/** The text of `key` (`assistant.actions.records.create`) in `lang`, with `values` filled in. */
export function assistantText(
  key: string,
  lang = 'en',
  values: Readonly<Record<string, string | number>> = {},
): string {
  const text = catalogText(catalogs, key, lang, values);
  if (text === null) throw new Error(`assistantText: no text for "${key}"`);
  return text;
}

/** Whether the server's catalog holds a text at `key`. */
export function hasAssistantText(key: string): boolean {
  return catalogText(catalogs, key) !== null;
}
