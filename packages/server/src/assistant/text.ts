// assistantText(key, lang, values): what the server itself says in the assistant, in the pattern of
// `../print/text.ts`: the server may not import `@erp/i18n`, so the texts live in
// locales/<lang>.json here (only `en` today), and the same texts stand in the namespace `assistant`
// of `packages/i18n` for the screens (`test/assistant/texts.test.ts` keeps both equal). A key is
// dotted, for example `assistant.actions.records.create`. A language without a catalog falls back
// to English; a key English lacks throws. `{{name}}` is replaced by `values.name`.
import { catalogText, type TextCatalog } from '../emails/text.ts';
import en from './locales/en.json' with { type: 'json' };

const catalogs: Record<string, TextCatalog> = { en };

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
