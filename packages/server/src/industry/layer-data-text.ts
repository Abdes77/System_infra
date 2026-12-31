// The sentence of a rollback that is refused because a layer has data (configuration.md §7.15; design
// part 48, D2). The stores refuse with `LayerHasDataError`, which holds what there is to tell and no
// text, since `packages/config` has no catalog. Whoever hands such a refusal on to a person calls
// `layerHasDataText`; its callers are named in packages/server/test/industry/layer-data-text.test.ts.
//
// A sentence names the module or the pack and how many entries it has, never anything of an entry.
import { LAYER_COUNT_MAX, type LayerDataIssue, LayerHasDataError } from '@erp/config/server';
import { catalogText, type TextCatalog } from '../emails/text.ts';
import en from './locales/en.json' with { type: 'json' };

const catalogs: Readonly<Record<string, TextCatalog>> = { en };

/** `de` of `de-AT`. */
const baseOf = (language: string): string => language.toLowerCase().split('-')[0] ?? language;

/** The first language there is a text in, else English. */
const languageOf = (languages: readonly string[]): string =>
  languages.map(baseOf).find((language) => Object.hasOwn(catalogs, language)) ?? 'en';

/** The name in the first language it has, else in English, else in any, else the key. */
function nameOf({ name, key }: LayerDataIssue, languages: readonly string[]): string {
  for (const language of [...languages.flatMap((one) => [one, baseOf(one)]), 'en']) {
    if (Object.hasOwn(name, language)) return name[language] as string;
  }
  return Object.values(name)[0] ?? key;
}

function text(key: string, language: string, values: Record<string, string> = {}): string {
  const found = catalogText(catalogs, `layerHasData.${key}`, language, values);
  if (found === null) throw new Error(`layerHasDataText: no text for "${key}"`);
  return found;
}

function sentenceOf(issue: LayerDataIssue, languages: readonly string[]): string {
  const language = languageOf(languages);
  // A pack that stays in an older version is there already: to choose it again would not help.
  const group = issue.lowered ? 'lowered' : issue.kind;
  const name = nameOf(issue, languages);
  const { count } = issue;
  if (count === null) return text(`${group}.unknown`, language, { name });
  const number = new Intl.NumberFormat(language).format(Math.min(count, LAYER_COUNT_MAX));
  const form = new Intl.PluralRules(language).select(count) === 'one' ? 'one' : 'other';
  const shown = count > LAYER_COUNT_MAX ? text('moreThan', language, { count: number }) : number;
  return text(`${group}.${form}`, language, { name, count: shown });
}

/**
 * The refusal of a rollback with its sentence as the `message` of each issue, in the first of the
 * `languages` there is a text in; any other error as it is, so a caller hands on what it caught.
 * Without languages in English: the staff app does not tell the server which one it shows.
 */
export function layerHasDataText(error: unknown, languages: readonly string[] = ['en']): unknown {
  if (!(error instanceof LayerHasDataError)) return error;
  return new LayerHasDataError(
    error.issues.map((issue) => ({ ...issue, message: sentenceOf(issue, languages) })),
  );
}
