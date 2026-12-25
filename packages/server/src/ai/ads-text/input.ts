// The input of the AI task `ads.text` before a request is made of it (Q41.311, Q41.312 point 4): its
// limits, and the business name the ad will carry. Pure.
import { type AdText, checkAdText, lengthRules, type TextIssue } from '@erp/ads-text';
import type { AdsTextInput } from './types.ts';

/** What is beyond a limit is cut off; an input is never refused for its size. */
export const ADS_TEXT_INPUT_LIMITS = {
  /** UTF-16 units of any one string. */
  stringChars: 2000,
  keywords: 100,
  proven: 100,
  brands: 100,
  otherBrands: 100,
  earlier: 10,
  /** Lines in one field of an earlier text: no platform takes more. */
  earlierLines: 15,
  minVariants: 1,
  maxVariants: 3,
} as const;

/** Control and format characters and all that shows as nothing, but for what an emoji needs. */
const UNSEEN =
  /(?!\n|\t|\uFE0E|\uFE0F|(?<=\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F)\u200D(?=\p{Extended_Pictographic}))[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;
/** Every way to end a line. Left out, they would make one word of the last and the first one. */
const LINE_BREAK = /\r\n?|[\v\f\u0085\u2028\u2029]/g;
/**
 * What the model gets of a string: what a person would see of it. A website can hold orders in
 * characters nobody sees (tags, zero-width letters), and "＜/brief＞" with the brackets of another width
 * would go past the escaping of the prompt, which knows "<" and ">".
 */
const seen = (value: string): string =>
  value
    .replace(LINE_BREAK, '\n')
    .replace(UNSEEN, '')
    .replace(/[＜﹤]/g, '<')
    .replace(/[＞﹥]/g, '>');

/** The first `max` units of what can be seen, never ending inside a surrogate pair. */
function cut(given: string, max: number = ADS_TEXT_INPUT_LIMITS.stringChars): string {
  const value = seen(given);
  if (value.length <= max) return value;
  const last = value.charCodeAt(max - 1);
  return value.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

const cutAll = (values: readonly string[], max: number): string[] =>
  values.slice(0, max).map((value) => cut(value));

function boundedText(text: AdText): AdText {
  const lines = (values: readonly string[]) => cutAll(values, ADS_TEXT_INPUT_LIMITS.earlierLines);
  return {
    headlines: lines(text.headlines),
    longHeadlines: lines(text.longHeadlines),
    descriptions: lines(text.descriptions),
    primaryTexts: lines(text.primaryTexts),
    paths: lines(text.paths),
    businessName: cut(text.businessName),
  };
}

function boundedVariants(variants: number): number {
  const { minVariants, maxVariants } = ADS_TEXT_INPUT_LIMITS;
  return Math.min(maxVariants, Math.max(minVariants, Math.trunc(variants) || minVariants));
}

/**
 * A copy of the input within `ADS_TEXT_INPUT_LIMITS`, without what a person would not see. It is built
 * member by member, so whatever else the caller's object holds (an id, a record) is not in it.
 */
export function boundedInput(input: AdsTextInput): AdsTextInput {
  const { business, facts, offer } = input;
  const limits = ADS_TEXT_INPUT_LIMITS;
  return {
    platform: input.platform,
    textKind: input.textKind,
    language: cut(input.language),
    categories: [...input.categories],
    goal: input.goal,
    business: {
      name: cut(business.name),
      what: cut(business.what),
      where: cut(business.where),
      tone: business.tone === null ? null : cut(business.tone),
    },
    offer: offer === null ? null : cut(offer),
    audience: cut(input.audience),
    keywords: cutAll(input.keywords, limits.keywords),
    facts: {
      proven: cutAll(facts.proven, limits.proven),
      brands: cutAll(facts.brands, limits.brands),
      otherBrands: cutAll(facts.otherBrands, limits.otherBrands),
    },
    earlier: input.earlier
      .slice(0, limits.earlier)
      .map(({ text, verdict }) => ({ text: boundedText(text), verdict })),
    variants: boundedVariants(input.variants),
  };
}

/** The errors the checker finds on `name` as the `businessName` of this ad. */
function nameErrors(name: string, input: AdsTextInput): TextIssue[] {
  const { platform, textKind, language, categories, facts } = input;
  const text: AdText = {
    headlines: [],
    longHeadlines: [],
    descriptions: [],
    primaryTexts: [],
    paths: [],
    businessName: name,
  };
  return checkAdText({ platform, textKind, language, categories, text, facts }).filter(
    ({ field, severity }) => field === 'businessName' && severity === 'error',
  );
}

/** "Quillmar (Plumbing and" and `Quillmar "Plumbing`: a bracket or quotation left open by the cut. */
const LEFT_OPEN = /[(“«][^)”»]*$|(?<!\S)"[^"]*$/u;
/** At the end of a cut name: signs and small words that joined it to the next word. */
const JOINING =
  /(?:[\s,;:&+/|‐‑‒–—-]|(?<=\s)(?:and|or|of|the|for|in|at|by|y|o|de|del|la|el|los|las|en|para)(?!\S))+$/u;

/** The whole words before `end`, without what only made sense with the words after it. */
function wordsBefore(name: string, end: number): string {
  // One character more, to see whether a word ends at `end`.
  const whole = /^.*\S(?=\s)/su.exec(name.slice(0, end + 1))?.[0] ?? '';
  return whole.trimStart().replace(LEFT_OPEN, '').replace(JOINING, '');
}

/**
 * The name the ad carries. It is a fact and never the model's (Q41.312 point 4): the business's own
 * name when the checker has no error on it, else the first own brand without one, else, when the name
 * is only too long, its first words. `''` when the platform shows no name. The input is the caller's,
 * not the bounded one, so that every brand that must not be named counts.
 */
export function businessNameOf(
  input: AdsTextInput,
): { ok: true; name: string } | { ok: false; issues: TextIssue[] } {
  const { platform, textKind, business, facts } = input;
  if (!lengthRules(platform, textKind).some(({ field }) => field === 'businessName')) {
    return { ok: true, name: '' };
  }
  const isRight = (name: string) => nameErrors(name, input).length === 0;

  const issues = nameErrors(business.name, input);
  if (issues.length === 0) return { ok: true, name: business.name };
  const brand = facts.brands.find(isRight);
  if (brand !== undefined) return { ok: true, name: brand };
  const [first] = issues;
  if (first !== undefined && issues.every(({ code }) => code === 'too_long')) {
    // A `too_long` begins at the first character that does not fit.
    const short = wordsBefore(business.name, first.from);
    if (isRight(short)) return { ok: true, name: short };
  }
  return { ok: false, issues };
}
