// The fixed part of a letter, the stop page, the caller's text and the rule hash (design part 39,
// 4.5, 5 and 6.3). Every text for people stands in data/fixed-texts.json: it is what a lawyer
// approves, so a change of it changes the hash of the countries that use it.
import raw from './data/fixed-texts.json' with { type: 'json' };
import { dayNumber } from './internal/dates.ts';
import { ALWAYS, DUTIES } from './internal/duties.ts';
import { languagesOf, toFinderLanguage } from './internal/languages.ts';
import { hashOfRule, ruleParts } from './internal/rule.ts';
import { lawRowOf } from './law.ts';
import type {
  CallerFacts,
  Duty,
  FinderChannel,
  FinderLanguage,
  FixedPart,
  FoundWhere,
  LetterDraft,
  StopFacts,
  StopPage,
} from './types.ts';

const RIGHTS = [
  'right_see',
  'right_correct',
  'right_erase',
  'right_restrict',
  'right_object',
] as const;
const COMPLAINTS: Record<string, Partial<Record<FinderLanguage, string>>> = raw.complaint;

/** The language of a code or of the tag a plan has (`sv-FI`); null for anything else, never throws. */
const languageIn = (wanted: unknown): FinderLanguage | null =>
  typeof wanted === 'string' ? toFinderLanguage(wanted) : null;

// Not `raw[language]` alone: the file has more groups than languages (`complaint`).
const textsOf = (language: FinderLanguage) => raw[languageIn(language) ?? 'en'];

/** A copy of the groups of one language. */
export function fixedTexts(language: FinderLanguage) {
  const { letter, stopPage, caller } = textsOf(language);
  return { letter: { ...letter }, stopPage: { ...stopPage }, caller: { ...caller } };
}

/**
 * `wanted`, also as the tag a plan has (`sv-FI`), when the country writes it, else the country's
 * first language, else English.
 */
export function fixedLanguageOf(country: string, wanted: string): FinderLanguage {
  const languages = languagesOf(country);
  const asked = languageIn(wanted);
  return languages.find((language) => language === asked) ?? languages[0] ?? 'en';
}

/** Puts the values into the places of a text, once: a place inside a value stays as it is. */
const fill = (text: string, values: Readonly<Record<string, string>>) =>
  text.replace(/\{(\w+)\}/g, (place, key: string) =>
    Object.hasOwn(values, key) ? String(values[key]) : place,
  );

const refuse = (what: string): never => {
  throw new TypeError(`finishLetter: ${what}`);
};

const value = (name: string, given: unknown): string => {
  if (typeof given !== 'string' || given.trim() === '') return refuse(`${name} is blank`);
  if (/[\n\v\f\r\u0085\u2028\u2029]/.test(given)) return refuse(`${name} holds a line break`);
  return given;
};

// Not URL.canParse: in our Node it turns false for good for a host with an umlaut after many calls.
const parses = (url: string): boolean => {
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
};

const address = (name: string, given: unknown): string => {
  const url = value(name, given);
  const web = /^https?:\/\/\S+$/i.test(url) && parses(url);
  return web ? url : refuse(`${name} is no web address`);
};

/** Adds the fixed part to a checked draft: one line per duty. The result is what is sent. */
export function finishLetter(
  draft: LetterDraft,
  duties: Duty[],
  fixed: FixedPart,
): { subject: string; text: string } {
  if (!languagesOf(fixed.country).includes(fixed.language)) {
    refuse(`${fixed.country} does not write ${fixed.language}`);
  }
  for (const duty of duties) {
    if (!DUTIES.includes(duty)) refuse(`unknown duty ${duty}`);
  }
  for (const duty of ALWAYS) {
    if (!duties.includes(duty)) refuse(`the duty ${duty} is missing`);
  }
  const on = value('found.on', fixed.found.on);
  if (dayNumber(on) === null) refuse('found.on is no day');
  const values = {
    legalName: value('sender.legalName', fixed.sender.legalName),
    postalAddress: value('sender.postalAddress', fixed.sender.postalAddress),
    url: address('found.url', fixed.found.url),
    on,
    stopUrl: address('stopUrl', fixed.stopUrl),
  };
  const { letter } = textsOf(fixed.language);
  const lines = DUTIES.filter((duty) => duties.includes(duty)).map((duty) =>
    letter[duty].trim() === '' ? refuse(`${duty} has no text`) : fill(letter[duty], values),
  );
  return { subject: draft.subject, text: [...draft.paragraphs, lines.join('\n')].join('\n\n') };
}

const sourceOf = (
  texts: { source_page: string; source_open_data: string },
  found: FoundWhere,
): string =>
  found.kind === 'page'
    ? fill(texts.source_page, { url: found.url, on: found.on })
    : fill(texts.source_open_data, { name: found.name, on: found.on });

const complaintOf = (country: string, language: FinderLanguage): string | null =>
  (Object.hasOwn(COMPLAINTS, country) && COMPLAINTS[country]?.[language]) || null;

/**
 * What the stop page shows, as plain text. With `facts` null the approach is no longer known. A
 * country with a complaint line gets the page in one of its own languages.
 */
export function stopPage(
  facts: StopFacts | null,
  language: FinderLanguage,
  country: string | null,
): StopPage {
  const known = country !== null && Object.hasOwn(COMPLAINTS, country);
  const used = known ? fixedLanguageOf(country, language) : language;
  const texts = textsOf(used).stopPage;
  const { title, button, done } = texts;
  const complaint = (known && complaintOf(country, used)) || texts.complain_general;
  const rights = RIGHTS.map((right) => texts[right]);
  if (!facts) {
    return { title, paragraphs: [texts.gone], data: [], rights, complaint, button, done };
  }
  const { legalName, postalAddress } = facts.sender;
  const paragraphs = [
    fill(texts.who, { legalName }),
    fill(texts.reach, { postalAddress }),
    texts.data,
    sourceOf(texts, facts.found),
    texts.purpose,
    texts.basis,
    texts.recipients,
    texts.transfer,
    texts.kept,
    texts.scored,
  ];
  const data = facts.data.map(({ kind, value }) => `${texts[`data_${kind}`]}: ${value}`);
  return { title, paragraphs, data, rights, complaint, button, done };
}

/** What a person reads before and during a call. */
export function callerText(language: FinderLanguage, facts: CallerFacts): string[] {
  const texts = textsOf(language).caller;
  return [
    fill(texts.who, { legalName: facts.sender.legalName }),
    sourceOf(texts, facts.found),
    texts.no,
  ];
}

/** What a lawyer approves of a country and channel: the law row and the texts, as one hash. */
export function ruleHash(country: string, channel: FinderChannel): string {
  const { texts, rendered } = ruleParts(country, channel, {
    texts: fixedTexts,
    complaint: complaintOf,
    finishLetter,
    stopPage,
    callerText,
  });
  return hashOfRule(lawRowOf(country, channel), texts, rendered);
}
