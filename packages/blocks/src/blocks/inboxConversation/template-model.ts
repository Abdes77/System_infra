// The rules of the WhatsApp templates (TUI17, QU17.14) without React: the search, the name of a
// language, the rules of a value, the filled text and what is sent. The rules of a value and of the
// place holders are those of the server (`checkTemplateParams`, `renderTemplateBody`), which the
// block may not import; the server decides.
import type { InboxDraft, InboxReplyOptions, InboxTemplate } from '../../inbox.ts';

export type TemplateOption = InboxReplyOptions['templates'][number];
export type TemplateValues = Readonly<Record<string, string>>;

/** The most characters of one value, as the server counts them. */
export const VALUE_MAX = 1024;
/** A line break, a tab, or more spaces in a row than WhatsApp takes in a value. */
const LINES = /[\n\r\t\u2028\u2029]| {5,}/;
/** A place holder, `{{1}}` or `{{first_name}}`. */
const VARIABLE = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

/** Tells a template apart from the others of its channel. */
export const templateId = ({ name, language }: { name: string; language: string }): string =>
  `${name}:${language}`;

/** The one kept in the draft, when this conversation offers it; else null. */
export const chosenTemplate = (
  templates: readonly TemplateOption[],
  kept: InboxDraft['template'],
): TemplateOption | null =>
  (kept && templates.find((t) => templateId(t) === templateId(kept))) || null;

// Names are written `order_update`; a member types "order update".
const searched = (text: string): string => text.toLowerCase().replaceAll('_', ' ').trim();

export function searchTemplates(
  templates: readonly TemplateOption[],
  query: string,
): readonly TemplateOption[] {
  const wanted = searched(query);
  return templates.filter((t) => searched(t.name).includes(wanted));
}

/** The name of a language code like `en_US`, in the member's language; else the code. */
export function languageName(code: string, lang: string): string {
  try {
    const names = new Intl.DisplayNames(lang, { type: 'language' });
    return names.of(code.replaceAll('_', '-')) ?? code;
  } catch {
    return code;
  }
}

/** The value of a place holder; a name like `constructor` has none until one is typed. */
export const valueFor = (values: TemplateValues, key: string): string =>
  (Object.hasOwn(values, key) && values[key]) || '';

export type ValueProblem = 'valueRequired' | 'valueTooLong' | 'valueLines';

/** A value as the server takes it: every blank a space, and one at a time. */
const clean = (value: string): string => value.replace(/\s+/gu, ' ').trim();

/** Why a value cannot be sent, as a key of `inbox:templates`; null: it can. */
export function valueProblem(value: string): ValueProblem | null {
  const text = value.trim();
  if (text === '') return 'valueRequired';
  if (LINES.test(text)) return 'valueLines';
  return clean(text).length > VALUE_MAX ? 'valueTooLong' : null;
}

/** The place holders' names; positions in number order, whatever the order in the text. */
export function paramKeys({ params, positional }: TemplateOption): string[] {
  const keys = params.map((p) => p.key);
  return positional ? keys.sort((a, b) => Number(a) - Number(b)) : keys;
}

/** The text as it goes out; a value that is empty stays visible as its place holder. */
export function fillTemplate(body: string, values: TemplateValues): string {
  return body.replace(VARIABLE, (whole, key: string) => clean(valueFor(values, key)) || whole);
}

/** What "Send" sends; null while a value cannot be sent. */
export function templateToSend(
  template: TemplateOption,
  values: TemplateValues,
): InboxTemplate | null {
  const keys = paramKeys(template);
  if (keys.some((key) => valueProblem(valueFor(values, key)) !== null)) return null;
  const value = (key: string) => valueFor(values, key).trim();
  const { name, language, body, positional } = template;
  return {
    name,
    language,
    params: positional ? keys.map(value) : Object.fromEntries(keys.map((k) => [k, value(k)])),
    preview: body === null ? null : fillTemplate(body, values).trim() || name,
  };
}

/** Two presses of a key closer together than this are one. */
const ONE_PRESS_MS = 500;

/**
 * Whether Enter belongs to the press before it, at `before` (milliseconds): it is held down, or was
 * pressed twice. The focus goes from "Send" to the list and from the list to "Send", so each
 * further Enter would choose and send once more.
 */
export const isSamePress = (
  { key, repeat }: { key: string; repeat: boolean },
  before: number,
  now: number,
): boolean => key === 'Enter' && (repeat || Math.abs(now - before) < ONE_PRESS_MS);
