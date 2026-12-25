// The words of a pack in one language, and the placeholders `$t(words:<word>.<form>)` of a text
// (Q48.102). Nothing here throws for what a pack or a text brings, and every lookup by such a key
// asks for an own member.
import type { FormName, IndustryPack, WordForms, Words, WordView } from '../types.ts';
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

const OPENING = '$t(words:';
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

function cased(text: string, language: string, to: 'Upper' | 'Lower'): string {
  try {
    return text[`toLocale${to}Case`](language);
  } catch {
    // The runtime refuses the language tag.
    return text[`to${to}Case`]();
  }
}

/** The form with its first character as a capital, by the rule of the language it came from. */
function capital(form: string, language: string): string {
  const first = String.fromCodePoint(form.codePointAt(0) as number);
  const [head = '', ...tail] = cased(first, language, 'Upper');
  // More than one character, as for a sharp s: only the first stays a capital.
  const after = tail.length > 0 ? cased(tail.join(''), language, 'Lower') : '';
  return head + after + form.slice(first.length);
}

/** Where a form is looked for, in this order; each place knows its language. */
function places(
  word: WordDefinition,
  given: unknown,
  language: string,
): { forms: unknown; language: string }[] {
  const base = language.split('-')[0] as string;
  const packs = (tag: string) => ({ forms: own(given, tag), language: tag });
  const neutral = (tag: string) => ({ forms: own(word.neutral, tag), language: tag });
  return [
    packs(language),
    packs(base),
    neutral(language),
    neutral(base),
    packs('en'),
    neutral('en'),
  ];
}

function view(word: WordDefinition, given: unknown, language: string): WordView {
  const from = places(word, given, language);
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
 * Every word with all ten forms in a language, whatever the pack and the language are. Form by form
 * the first that exists of: the pack's in the language and in its base language, the neutral one in
 * the language and in its base language, the pack's in English, the neutral one in English.
 */
export function wordsFor(pack: IndustryPack | null, language: string): Words {
  const given = own(pack, 'words');
  return Object.freeze(
    Object.fromEntries(
      Object.values(WORDS).map((word) => [word.key, view(word, own(given, word.key), language)]),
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
}

/**
 * Every place of a text that begins a placeholder, in order. The next dot and the next bracket are
 * each searched for only once they lie behind, so the whole text is read a fixed number of times.
 */
function* placesIn(text: string): Generator<Place> {
  let dot = 0;
  let close = 0;
  const next = (found: number, sign: string, from: number): number => {
    if (found >= from) return found;
    const index = text.indexOf(sign, from);
    return index === -1 ? Number.POSITIVE_INFINITY : index;
  };
  for (let at = text.indexOf(OPENING); at !== -1; at = text.indexOf(OPENING, at + OPENING.length)) {
    const start = at + OPENING.length;
    close = next(close, ')', start);
    dot = next(dot, '.', start);
    const end = Math.min(close, text.length);
    yield { at, start, end, dot: dot < end ? dot : -1, closed: close < text.length };
  }
}

/** Word and form of a place that is closed and short enough to name something, else null. */
function named(text: string, place: Place): { word: string; form: string } | null {
  const { start, dot, end, closed } = place;
  if (!closed || dot === -1) return null;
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

/** Every place of a text that begins `$t(words:`, whether or not it can be replaced. */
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
