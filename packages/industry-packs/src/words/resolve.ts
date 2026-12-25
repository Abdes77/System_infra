// The words of a pack in one language, and the placeholders `$t(words:<word>.<form>)` of a text
// (Q48.102). Nothing here throws for what a pack or a text brings, and every lookup by such a key
// asks for an own member.
import type { FormName, IndustryPack, WordForms, Words, WordView } from '../types.ts';
import { capital } from './capital.ts';
import type { WordDefinition } from './define.ts';
import { WORD_FORMS, WORDS } from './index.ts';

/** A place of a text that begins like a placeholder of a word. */
export interface WordUse {
  /** Index of its `$` in the text. */
  readonly at: number;
  readonly word: string;
  /** `''` when there is no dot. */
  readonly form: string;
  /** Whether `resolveWords` would replace it with the words of `wordsFor`. */
  readonly known: boolean;
}

const BRACKET = '$t(';
const TABLE = 'words:';
const SPACE = /\s/;
const FORM_NAMES: readonly FormName[] = ['one', 'many', 'a', 'the', 'theMany'];
const KNOWN_FORMS: ReadonlySet<string> = new Set(WORD_FORMS);
/** No key of a word and no name of a form is longer. */
const LONGEST_WORD = 40;
const LONGEST_FORM = Math.max(...WORD_FORMS.map((name) => name.length));

/** The own member of an object; undefined for anything else, also for one that cannot be read. */
function own(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  try {
    return Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
  } catch {
    // A getter or a proxy that throws.
    return undefined;
  }
}

// ---------- the words of a language ----------

/** Only this much of a language is looked at; no real tag is as long. */
const LONGEST_TAG = 100;

/** The tag itself, then without its last part, one part at a time: `sv-FI`, `sv`. */
function tagsOf(language: string): string[] {
  let tag = language.slice(0, LONGEST_TAG);
  const tags = [tag];
  for (let cut = tag.lastIndexOf('-'); cut !== -1; cut = tag.lastIndexOf('-')) {
    tag = tag.slice(0, cut);
    tags.push(tag);
  }
  return tags;
}

/** Forms, and the tag they were found under. */
interface Found {
  forms: unknown;
  language: string;
}

/**
 * Finds the forms of a tag in a table by language: under the tag as it is written, else under the
 * first key that is equal without case.
 */
function finder(table: unknown): (tag: string) => Found[] {
  const byLower = new Map<string, string>();
  if (typeof table === 'object' && table !== null) {
    try {
      for (const key of Object.keys(table)) {
        const lower = key.toLowerCase();
        if (!byLower.has(lower)) byLower.set(lower, key);
      }
    } catch {
      // A proxy that does not tell its keys: only a tag written exactly so is found.
    }
  }
  return (tag) => {
    const exact = own(table, tag);
    if (exact !== undefined) return [{ forms: exact, language: tag }];
    const key = byLower.get(tag.toLowerCase());
    return key === undefined ? [] : [{ forms: own(table, key), language: key }];
  };
}

function view(word: WordDefinition, given: unknown, tags: readonly string[]): WordView {
  const packs = finder(given);
  const neutral = finder(word.neutral);
  // Where a form is looked for, in this order.
  const from = [...tags.flatMap(packs), ...tags.flatMap(neutral), ...packs('en'), ...neutral('en')];
  const out: Partial<Record<keyof WordView, string>> = {};
  for (const name of FORM_NAMES) {
    for (const place of from) {
      const form = own(place.forms, name as keyof WordForms);
      if (typeof form !== 'string' || form === '') continue;
      out[name] = form;
      out[`${name}Cap`] = capital(form, place.language);
      break;
    }
  }
  // The neutral English words have every form, so none is missing.
  return Object.freeze(out as Record<keyof WordView, string>);
}

/**
 * Every word with all ten forms in a language, whatever the pack and the language are. Tags are
 * compared without case. Form by form the first that exists of: the pack's in the language and in
 * the language with ever fewer parts, the neutral one in the same, the pack's in English, the
 * neutral one in English.
 */
export function wordsFor(pack: IndustryPack | null, language: string): Words {
  const given = own(pack, 'words');
  const tags = tagsOf(language);
  return Object.freeze(
    Object.fromEntries(
      Object.values(WORDS).map((word) => [word.key, view(word, own(given, word.key), tags)]),
    ),
  );
}

// ---------- placeholders ----------

interface Place {
  at: number;
  /** Where the word begins. */
  start: number;
  /** The first dot before `end`, or -1. */
  dot: number;
  /** The next closing bracket, or the length of the text. */
  end: number;
  closed: boolean;
  /** White space stands after the bracket: listed, but never replaced. */
  spaced: boolean;
}

/**
 * Every place of a text that begins a placeholder, in order, also with white space after its first
 * bracket, which i18next takes away in the browser. White space is read once, and the next dot and
 * the next bracket are each searched for only once they lie behind, so the whole text is read a
 * fixed number of times.
 */
function* placesIn(text: string): Generator<Place> {
  let dot = 0;
  let close = 0;
  const next = (found: number, sign: string, from: number): number => {
    if (found >= from) return found;
    const index = text.indexOf(sign, from);
    return index === -1 ? Number.POSITIVE_INFINITY : index;
  };
  let from = 0;
  for (let at = text.indexOf(BRACKET); at !== -1; at = text.indexOf(BRACKET, from)) {
    const inside = at + BRACKET.length;
    from = inside;
    while (SPACE.test(text.charAt(from))) from += 1;
    if (!text.startsWith(TABLE, from)) continue;
    const spaced = from > inside;
    from += TABLE.length;
    const start = from;
    close = next(close, ')', start);
    dot = next(dot, '.', start);
    const end = Math.min(close, text.length);
    yield { at, start, end, dot: dot < end ? dot : -1, closed: close < text.length, spaced };
  }
}

/** Word and form of a place that is whole and short enough to name something, else null. */
function named(text: string, place: Place): { word: string; form: string } | null {
  const { start, dot, end, closed, spaced } = place;
  if (!closed || spaced || dot === -1) return null;
  if (dot - start > LONGEST_WORD || end - dot - 1 > LONGEST_FORM) return null;
  return { word: text.slice(start, dot), form: text.slice(dot + 1, end) };
}

/**
 * The text with every known `$t(words:<word>.<form>)` replaced by its form, in one pass: what was
 * put in is never looked at. Everything else stays character for character.
 */
export function resolveWords(text: string, words: Words): string {
  const pieces: string[] = [];
  let done = 0;
  for (const place of placesIn(text)) {
    // Inside what was already replaced: a table can have a key that holds the opening.
    if (place.at < done) continue;
    const use = named(text, place);
    if (use === null) continue;
    const form = own(own(words, use.word), use.form);
    if (typeof form !== 'string') continue;
    pieces.push(text.slice(done, place.at), form);
    done = place.end + 1;
  }
  pieces.push(text.slice(done));
  return pieces.join('');
}

/**
 * Every place of a text that begins `$t(words:`, whether or not it can be replaced. One with white
 * space after the bracket is listed as unknown: only i18next would replace it.
 */
export function wordsIn(text: string): WordUse[] {
  return Array.from(placesIn(text), (place) => {
    const { at, start, dot, end } = place;
    const use = named(text, place);
    return {
      at,
      word: text.slice(start, dot === -1 ? end : dot),
      form: dot === -1 ? '' : text.slice(dot + 1, end),
      known: use !== null && Object.hasOwn(WORDS, use.word) && KNOWN_FORMS.has(use.form),
    };
  });
}
