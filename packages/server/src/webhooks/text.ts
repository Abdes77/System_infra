// webhookText(key, lang?, values?): the built-in text of the outgoing webhooks (the names of the
// events a workspace subscribes to). The catalog is locales/en.json beside this file, looked up by
// `catalogText` of emails/text.ts; a missing key throws.
import { catalogText, type TextCatalog } from '../emails/text.ts';
import en from './locales/en.json' with { type: 'json' };

const catalogs: Readonly<Record<string, TextCatalog>> = { en };

/** The text of `key` (dotted, a `WebhookEventDef.labelKey`) in `lang`, with `values` filled in. */
export function webhookText(
  key: string,
  lang = 'en',
  values: Readonly<Record<string, string | number>> = {},
): string {
  const text = catalogText(catalogs, key, lang, values);
  if (text === null) throw new Error(`webhookText: no text for "${key}"`);
  return text;
}
