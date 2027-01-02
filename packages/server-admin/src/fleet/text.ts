// The words of the fleet (track T11D, autobuild/steps/T11D-contract.md section 5): alert titles
// and bodies, health reasons and the alert email's link label and footer, from
// `fleet/locales/en.json` only, through `catalogText` of `@erp/server/emails` (the one lookup of
// built-in server text). `{{name}}` is filled from the alert's params, which `raiseAlert` checked
// against their declared kinds, so no value from tenant data reaches a text. A code without text
// gets the generic `alerts.unknown` (or `reasons.unknown`) text, which names the code.
import { catalogText, type TextCatalog } from '@erp/server/emails';
import en from './locales/en.json' with { type: 'json' };

const catalogs: Record<string, TextCatalog> = { en };

/** A code as an alert rule or a health reason names it. */
const CODE = /^[a-z][a-z0-9_]{0,59}$/;

/** The text of `key`, which the catalog must hold (the fixed keys of this file). */
function fixed(key: string, lang: string, values: Record<string, string | number> = {}): string {
  const text = catalogText(catalogs, key, lang, values);
  if (text === null) throw new Error(`fleet text: no text for "${key}"`);
  return text;
}

/** The text of `<group>.<code><leaf>`, or null for a code that is not one or has no text. */
function ofCode(
  group: string,
  code: string,
  leaf: string,
  lang: string,
  values: Record<string, string | number>,
): string | null {
  if (typeof code !== 'string' || !CODE.test(code) || code === 'unknown') return null;
  return catalogText(catalogs, `${group}.${code}${leaf}`, lang, values);
}

/** The printable form of a code for the generic texts: the code, or `?` for anything else. */
const shown = (code: string): string => (typeof code === 'string' && CODE.test(code) ? code : '?');

/** The values a text is filled with: the numbers and strings of `params`, nothing else. */
function valuesOf(
  params: Readonly<Record<string, unknown>> | undefined,
): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(params ?? {})) {
    if (typeof value === 'number' && Number.isFinite(value)) out[name] = value;
    else if (typeof value === 'string') out[name] = value;
  }
  return out;
}

/** The title and body of an alert of `code` with its `params`, in `lang`. */
export function alertText(
  code: string,
  params: Readonly<Record<string, number | string>> = {},
  lang = 'en',
): { title: string; body: string } {
  const values = valuesOf(params);
  const title = ofCode('alerts', code, '.title', lang, values);
  const body = ofCode('alerts', code, '.body', lang, values);
  if (title !== null && body !== null) return { title, body };
  const generic = { code: shown(code) };
  return {
    title: fixed('alerts.unknown.title', lang, generic),
    body: fixed('alerts.unknown.body', lang, generic),
  };
}

/** The text of a health reason (`errors_high`, `near_limit`, ...) with its values, in `lang`. */
export function reasonText(
  code: string,
  params: Readonly<Record<string, number | string | undefined>> = {},
  lang = 'en',
): string {
  return (
    ofCode('reasons', code, '', lang, valuesOf(params)) ??
    fixed('reasons.unknown', lang, { code: shown(code) })
  );
}

/** The alert email's button label, by the page it opens, and footer reason, in `lang`. */
export function alertEmailText(
  lang = 'en',
  page: 'alert' | 'plan' = 'alert',
): { linkLabel: string; reason: string } {
  const label = page === 'plan' ? 'email.planLinkLabel' : 'email.linkLabel';
  return { linkLabel: fixed(label, lang), reason: fixed('email.reason', lang) };
}
