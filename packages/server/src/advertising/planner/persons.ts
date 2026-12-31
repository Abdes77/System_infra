// What a person's name, message, e-mail address or telephone number is: the one place of the
// planner that knows it (autobuild/steps/TADA-brief-rules.md, "Persons"; Q41.1405). Pure. The
// sentence that holds one is left out, and in doubt it holds one: a sentence of description less
// costs less than a person's name in a brief or in a request to a model.
import { comparable } from '@erp/knowledge';
import {
  finder,
  holdsDigit,
  holdsNumber,
  LINE_BREAK,
  MARK,
  matchesOf,
  mayHold,
  NUMBER_CUES,
  numbersIn,
  opener,
  Passage,
  type ReadSentence,
  type Replacer,
  read,
  replacer,
  SEEN,
  scanner,
  setOf,
  smallWordsOf,
  type Text,
  type Word,
  type WordList,
  wordMap,
} from './sentences.ts';
import trades from './trades.json' with { type: 'json' };
import phrases from './words/phrases.json' with { type: 'json' };
import places from './words/places.json' with { type: 'json' };
import restricted from './words/restricted.json' with { type: 'json' };

export interface TextRules {
  /** The business's own names and brands; for `services` its city too. They are no person's. */
  names: readonly string[];
  /**
   * Words the business's own facts write in small letters (`smallWordsOf`): with a capital they are
   * no name either. Without it a word is judged by our own lists alone, which is stricter.
   */
  known?: ReadonlySet<string>;
}
export interface SentenceRules extends TextRules {
  kind: 'claim' | 'services' | 'service_area';
  /** In a review two capitalised words in a row always are a person. */
  review?: boolean;
}

// Names that may stay are covered with one of two private characters, as long as they are, so that
// every place in the text keeps its number and nothing beside a name reads as next to another word.
const OWN = '\ue000';
const PLACE = '\ue001';
/** Stands for a mark that is an inch. */
const INCH = '\ue002';
const LINE_BREAKS = new RegExp(LINE_BREAK, 'g');

export { smallWordsOf };

const wordsOf = (entries: readonly string[]) =>
  entries.flatMap((entry) => comparable(entry).split(' '));
const NAMES = new Set(wordsOf([...phrases.firstNames.words, ...phrases.honorifics.words]));
/** What our own lists hold of trades, of a business and its places: with a capital no name. */
const KNOWN_WORDS = new Set(
  wordsOf([
    ...[
      ...[phrases.common, phrases.licence, phrases.superlative, phrases.limits, phrases.offer],
      ...[phrases.occasions, phrases.calendar, phrases.always, phrases.open, phrases.experience],
      ...[phrases.founding, phrases.own, phrases.staff, phrases.roles],
      ...[phrases.starters, phrases.placeCues, phrases.byCues],
      ...[phrases.placeStarts, phrases.placeEnds],
      ...[places.serves, places.served, places.openers, places.contrast],
    ].flatMap((list) => list.words),
    ...[
      ...Object.values(trades),
      ...[restricted.housing, restricted.employment, restricted.credit, restricted.political],
    ].flatMap(({ en, es }) => [...en, ...es]),
  ]),
);
/** Endings a thing has and hardly a name, behind three letters or more. */
const KNOWN_ENDING = /^\p{L}{3,}(?:ing|tions?|sion|ments?|ology|cion|ciones|mientos?|aje)$/u;

/** Says of a word with a capital whether it is known, so that it is no name of a person. */
type IsKnown = (word: Word) => boolean;
const knowerOf =
  (known: ReadonlySet<string> | undefined): IsKnown =>
  ({ text, code }) =>
    !NAMES.has(text) &&
    (KNOWN_WORDS.has(text) ||
      code ||
      holdsNumber(text) ||
      known?.has(text) === true ||
      KNOWN_ENDING.test(text));

const SITES = replacer(phrases.reviewSites.words);
const PLACES = replacer(phrases.knownPlaces.words);
const beginsOurs = wordMap(
  [...phrases.reviewSites.words, ...phrases.knownPlaces.words].map(
    (name) => [comparable(name).split(' ')[0] ?? '', true] as const,
  ),
);
/** May a review site or a known place stand in it? In most sentences none of their words does. */
function mayHoldOurs(text: Text): boolean {
  if (mayHold(text, MARK.strange)) return true;
  for (let at = 0; at < text.size; at += 1) if (beginsOurs(text, at)) return true;
  return false;
}
const ofLength = (by: string) => (name: string) => by.repeat(name.length);

/** The sentence with the names covered that may stay: the business's own, review sites, places. */
function covererOf(names: readonly string[], isKnown: IsKnown): (sentence: Text) => Text {
  // Made when the first sentence asks for it.
  let own: Replacer | null = null;
  /** "Marion Prieto" with the city Marion: the name of one word belongs to a longer one. */
  const goesOn = (raw: string, name: string, at: number) => {
    if (/\s/.test(name) || !/^[\s\u2010\u2011-]/.test(raw.charAt(at))) return false;
    const behind = raw.slice(at, at + 60);
    // With its apostrophe: the "O" of "O’Prieto" alone is a small word we know.
    const [, next] = /^[\s\u2010\u2011-]{1,4}(\p{Lu}[\p{L}\p{M}'’]*)/u.exec(behind) ?? [];
    return !!next && read(next).words.some((word) => word.capital && !isKnown(word));
  };
  return (sentence) => {
    const { raw } = sentence;
    own ??= replacer(names);
    const cover = (name: string, end: number) =>
      goesOn(raw, name, end) ? name : OWN.repeat(name.length);
    // A cover is as long as the name, so the words of the sentence keep their places.
    const free = own(raw, cover, sentence);
    const bare = mayHoldOurs(sentence)
      ? PLACES(SITES(free, ofLength(OWN), sentence), ofLength(PLACE), sentence)
      : free;
    if (bare === raw) return sentence;
    return mayHold(sentence, MARK.strange) ? read(bare) : sentence.uncovered(bare);
  };
}

/** Nobody sees it, and it can hide a word: "or" + zero-width space + "der". */
export const holdsInvisible = (text: string) =>
  !SEEN.test(text) &&
  (/[\p{Cf}\p{Default_Ignorable_Code_Point}]/u.test(text.replaceAll(/[\ufe0e\ufe0f]/g, '')) ||
    /\p{Cc}/u.test(text.replaceAll(LINE_BREAKS, '')));

const EMAIL =
  /[@＠]|[([]\s?(?:at|arroba)\s?[)\]]|(?<!\p{L})(?:at|arroba)\s[\p{L}\p{N}-]{2,60}\s(?:dot|punto)\s\p{L}/iu;

/** All its forms but the signs hold the word for a dot. */
const DOT_WORD = /(?:dot|punto)\s/i;
const holdsEmail = (text: Text) =>
  (mayHold(text, MARK.at) || DOT_WORD.test(text.raw)) && EMAIL.test(text.raw);

const CUES = phrases.numberCues.words.join('|');
const NUMBERED = new RegExp(
  `(?<!\\p{L})(?:${CUES})[\\s.:]{0,3}(?:n[oº]|n[uú]m(?:ber|ero)?)?[\\s.:#]{0,3}$`,
  'iu',
);
/** "Call 5550142", "Call us today at 5550142", "Llámenos al 5550142". */
const CALL =
  /(?<!\p{L})(?:call|text|dial|phone|ph|tel|telephone|mobile|mob|fax|whatsapp|ll[aá]m[ae](?:nos|me)?|m[aá]r(?:que|ca)(?:nos|me)?|tel[eé]fono|cel|celular|m[oó]v|m[oó]vil)(?:\s(?:us|me|now|today|at|on|number|is|al|hoy|ahora|n[uú]mero|es)){0,4}[\s.:]{0,3}$/iu;
/** "800-PLUMBER", "(800) PLUMBER", "1 800 PLUMBER", but not "OVER 800 ROOFS". */
const LETTER_NUMBER =
  /(?<!\p{Nd})(?:(?:1[-. ])?8\p{Nd}{2}[-.]|1[-. ]\(?8\p{Nd}{2}\)?[-. ]|\(8\p{Nd}{2}\)\s?)\p{Lu}[\p{Lu}-]{4}/u;

/** At most so many digits it holds: a character of another script may be one, and counts for all. */
function mostDigits(text: string): number {
  let count = 0;
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at);
    if (code > 0x24f) return text.length;
    if (code >= 48 && code <= 57) count += 1;
  }
  return count;
}

/** "CFC-" of "License No. CFC-1428210". */
const NUMBER_LETTERS = /\p{Lu}{1,5}[-/ ]?$/u;

const GROUPS = /\p{Nd}+(?:[\s()./*_\u00b7\u2022\u2010-\u2015\u2212-]{1,3}\p{Nd}+)*/gu;

/** Seven digits or more, set as telephone numbers are; no price, date, postal or licence number. */
function holdsPhone(text: string): boolean {
  const count = mostDigits(text);
  if (count >= 3 && LETTER_NUMBER.test(text)) return true;
  if (count < 7) return false;
  for (const m of matchesOf(GROUPS, text)) {
    const groups = m[0].match(/\p{Nd}+/gu) ?? [];
    const sizes = groups.map((g) => g.length);
    const digits = sizes.reduce((sum, size) => sum + size, 0);
    if (digits < 7) continue;
    const shape = `,${sizes.join(',')},`;
    const before = text.slice(Math.max(0, m.index - 40), m.index);
    if (shape.includes(',3,3,4,') || /[+＋][\s(]{0,2}$/.test(before) || CALL.test(before))
      return true;
    if (NUMBERED.test(before) || NUMBERED.test(before.replace(NUMBER_LETTERS, ''))) continue;
    if (shape.includes(',3,4,')) return true;
    // "5550142" in one piece, but not "$1234567".
    const isWhole = (size: number | undefined) => size === 7 || size === 8;
    if (sizes.slice(1).some(isWhole) || (isWhole(sizes[0]) && !/\p{Sc}\s?$/u.test(before)))
      return true;
    if (digits < 9 || digits > 15 || /^,(?:5,(?:4,)?)+$/.test(shape)) continue;
    if (groups.every((g) => /^(?:19|20)\p{Nd}{2}$/u.test(g))) continue;
    const between = new Set(m[0].match(/\P{Nd}+/gu));
    // "10-14 16-20 22-24" are hours; "01 23 45 67 89" is a number.
    if (Math.max(...sizes) >= 3 || (between.size === 1 && groups.length >= 4)) return true;
  }
  return false;
}

const QUOTATION = /["“”„‟«»‹›‘‚‛「」『』＂]|(?<![\p{L}\p{N}])'(?=\p{L})/u;
/**
 * The pieces between quotation marks. One of “, „ and « that is never closed holds all behind it;
 * ’ and ' close only where no letter follows, else they are an apostrophe.
 */
const QUOTED =
  /“[^”]*(?:”|$)|„[^“”]*(?:[“”]|$)|«[^»]*(?:»|$)|"[^"]*"|‘(?:[^‘’]|’(?=\p{L}))*’|(?<![\p{L}\p{N}])'(?=\p{L})(?:[^']|(?<=\p{L})'(?=\p{L}))*'/gu;
/** `6" pipes`: behind a digit it is an inch, when the other marks of the text are even in number. */
function withoutInches(text: string): string {
  let bare = '';
  let from = 0;
  let others = 0;
  for (let at = text.indexOf('"'); at >= 0; at = text.indexOf('"', at + 1)) {
    if (/\p{Nd}$/u.test(text.slice(Math.max(0, at - 2), at))) {
      bare += text.slice(from, at) + INCH;
      from = at + 1;
    } else others += 1;
  }
  return from > 0 && others % 2 === 0 ? bare + text.slice(from) : text;
}

/** Asks whether a piece of the text is part of a quotation, which may run over several sentences. */
export function quotedIn(given: string): (piece: { from: number; to: number }) => boolean {
  if (!/["'“„«‘]/.test(given)) return () => false;
  const text = withoutInches(given);
  const all = matchesOf(QUOTED, text).map((m) => ({ from: m.index, to: m.index + m[0].length }));
  return ({ from, to }) => all.some((quoted) => quoted.from < to && quoted.to > from);
}

const scan = scanner({
  said: phrases.said,
  honorifics: phrases.honorifics,
  firstNames: phrases.firstNames,
  roles: phrases.roles,
  calendar: phrases.calendar,
  placeCues: phrases.placeCues,
  byCues: phrases.byCues,
  contrast: places.contrast,
  offer: phrases.offer,
});
type Found = ReturnType<typeof scan>;
const joined = (...lists: WordList[]): WordList => ({
  words: lists.flatMap((list) => list.words),
  signs: [],
});
const opening = opener(joined(phrases.starters, phrases.placeCues, places.openers), 4);

const LINKS = setOf('and or y o');
const SERVE = setOf(
  'serve serves servicing service cover covers covering servimos servir sirviendo atendemos atendiendo cubrimos cubriendo',
);
const TALK = setOf('talk speak write call hable escriba llame pregunte');
const BEHIND = setOf('and or y o but daily only since every too pero desde cada tambien');
const SAINTS = setOf('san santa santo st');
const ASK = setOf(
  'ask meet call talk speak write by with hable escriba llame pregunte conozca por con',
);
/** Entries of `knownPlaces` that were covered. */
const COVERED_PLACES = /\ue001+/g;

const PARTICLES = new Set(phrases.particles.words.map(comparable));
/** Every word of them: "de", "la". */
const PARTICLE = new Set(wordsOf(phrases.particles.words));
const isParticle = wordMap([...PARTICLE].map((word) => [word, true]));
const PLACE_STARTS = new Set(phrases.placeStarts.words.map(comparable));
const PLACE_ENDS = new Set(phrases.placeEnds.words.map(comparable));

const isName = (word: Word) => word.capital && !holdsNumber(word.text);
/** Do the words follow one another, with nothing but blanks, hyphens, apostrophes, stops between? */
const inARow = (gap: string) => gap === ' ' || /^[\s.'’\u2010\u2011-]*$/.test(gap);
const isBlank = (gap: string) => gap === ' ' || /^\s*$/.test(gap);

/** Is the entry the title or the role of the word behind it? */
function isTitleOf({ raw, words }: Text, { to, end }: Found['roles'][number], sign: RegExp) {
  const next = words[end];
  return next && isName(next) && sign.test(raw.slice(to, next.from)) ? next : null;
}
const BEHIND_HONORIFIC = /^[\s.]*$/;
const BEHIND_ROLE = /^\s*[,:]?\s*$/;

function holdsFirstName(
  text: Text,
  hits: Found['firstNames'],
  wanted: (word: Word) => boolean,
): boolean {
  if (hits.length === 0) return false;
  const { words } = text;
  return hits.some(({ first }) => {
    const word = words[first];
    return !!word && wanted(word) && !SAINTS.has(words[first - 1]?.text ?? '');
  });
}

interface Row {
  first: number;
  /** The word behind the last. */
  end: number;
}
interface Run extends Row {
  /** Two words of it that nobody knows stand side by side, or with a particle between them. */
  mayBeName: boolean;
}

const NUMBER_WORDS = setOf('no number numero num');
/** Is there a row of two, or a particle where two may be joined? Most sentences have neither. */
function mayHoldRun(text: Text): boolean {
  for (let at = 1; at < text.size; at += 1) {
    if (text.isCapital(at - 1) && (text.isCapital(at) || isParticle(text, at))) return true;
  }
  return false;
}

/** The capitalised words in a row, without those that are never part of one; one word is a row too. */
function rowsIn(text: Text, { calendar }: Found, isKnown: IsKnown) {
  const { raw, words } = text;
  const never = new Set<number>();
  /** "April" of "April Jones". */
  const mayBeName = new Set<number>();
  const drop = ({ first, end }: Row) => {
    for (let at = first; at < end; at += 1) never.add(at);
  };
  const opened = opening(text);
  if (opened > 0) drop({ first: 0, end: opened });
  for (const day of calendar) {
    const next = words[day.end];
    const goesOn = next && isName(next) && inARow(raw.slice(day.to, next.from)) && !isKnown(next);
    if (goesOn) mayBeName.add(day.end - 1);
    else drop(day);
  }
  words.forEach((word, at) => {
    // "License No." and "License Number" before a number.
    const isWritten = NUMBER_WORDS.has(word.text);
    if (isWritten && NUMBER_CUES.has(words[at - 1]?.text ?? '')) never.add(at);
  });
  const rows: Row[] = [];
  for (let first = 0, at = 0; at <= words.length; at += 1) {
    const [word, last] = [words[at], words[at - 1]];
    const part = !!word && isName(word) && !never.has(at);
    if (part && at > first && last && inARow(raw.slice(last.to, word.from))) continue;
    if (at > first) rows.push({ first, end: at });
    first = part ? at : at + 1;
  }
  const isUnknown = (at: number) => {
    const word = words[at];
    return !!word && (mayBeName.has(at) || !isKnown(word));
  };
  return { rows, isUnknown };
}

/** The rows, joined where a particle stands between two unknown words: "Oswaldo de la Vega". */
function runsOf(
  { raw, words }: Text,
  rows: readonly Row[],
  isUnknown: (at: number) => boolean,
): Run[] {
  const isLinked = (from: number, to: number) => {
    if (to - from < 1 || to - from > 2) return false;
    const between = words.slice(from, to).map(({ text }) => text);
    return (
      PARTICLES.has(between.join(' ')) &&
      /^[\s\p{L}\p{M}]*$/u.test(raw.slice(words[from - 1]?.to, words[to]?.from))
    );
  };
  const runs: Run[] = [];
  for (const { first, end } of rows) {
    const last = runs.at(-1);
    let mayBeName = false;
    // "De La" with capitals is no part of a name that is known.
    let before = -1;
    for (let at = first; at < end; at += 1) {
      if (PARTICLE.has(words[at]?.text ?? '')) continue;
      const unknown = isUnknown(at);
      if (unknown && before >= 0) mayBeName = true;
      before = unknown ? at : -1;
    }
    if (last && isUnknown(last.end - 1) && isUnknown(first) && isLinked(last.end, first)) {
      last.end = end;
      last.mayBeName = true;
    } else runs.push({ first, end, mayBeName });
  }
  return runs;
}

/** Which runs may stay in this sentence. */
function allowance(
  text: Text,
  hits: Found,
  { kind, review }: SentenceRules,
  isKnown: IsKnown,
  runs: readonly Run[],
): (run: Run) => boolean {
  if (review) return () => false;
  const { raw, words } = text;
  /** What stands between a word and the one before it. */
  const gap = (at: number) => raw.slice(words[at - 1]?.to ?? 0, words[at]?.from ?? raw.length);
  const { placeCues: cues, byCues: by, contrast: contrasts } = hits;
  const textAt = (at: number) => words[at]?.text ?? '';
  const isPlace = ({ first, end }: Row) =>
    PLACE_STARTS.has(textAt(first)) || PLACE_ENDS.has(textAt(end - 1));

  /** How many words "the" or "all of" before this one are. */
  const between = (first: number) => {
    const [a, b] = [textAt(first - 2), textAt(first - 1)];
    return b === 'the' ? 1 : a === 'all' && b === 'of' ? 2 : 0;
  };
  /** "in the United States", "en San Antonio", "across all of Round Rock". */
  const afterPlaceCue = ({ first }: Row) => {
    const start = words[first]?.from ?? 0;
    return cues.some(
      ({ end, to }) =>
        (end === first || end === first - between(first)) &&
        /^[\s\p{L}]*$/u.test(raw.slice(to, start)),
    );
  };

  /** "Water Heater Repair", but not "Haircuts by Oswaldo Prieto", nor with "By" or "by:". */
  const written = words.every(
    (word) => word.capital || word.to - word.from < 4 || /^\p{N}/u.test(word.text),
  );
  const isBy = (run: Run) =>
    by.some(({ end }) => end === run.first || (end > run.first && run.end - end >= 2));
  const inHeading = (run: Run) =>
    written &&
    !run.mayBeName &&
    (!isBy(run) || words.slice(run.first, run.end).every((word) => isKnown(word)));

  const inRun = new Set<Word>(runs.flatMap(({ first, end }) => words.slice(first, end)));
  const isList = words.every(
    (word) =>
      isName(word) || inRun.has(word) || /^\p{N}+$/u.test(word.text) || LINKS.has(word.text),
  );
  /** Behind a capitalised word or a known place, then what `sign` allows. */
  const listed = (at: number, sign: RegExp) => {
    const known = gap(at).lastIndexOf(PLACE);
    return (known >= 0 || !!words[at - 1]?.capital) && sign.test(gap(at).slice(known + 1));
  };
  /** Does it stand as a place does in a text about places? */
  const standsAsPlace = ({ first, end }: Row) => {
    if (isList || afterPlaceCue({ first, end })) return true;
    const served = first - between(first);
    if (SERVE.has(textAt(served - 1)) && isBlank(gap(served)) && isBlank(gap(first))) return true;
    const before = isBlank(gap(first)) ? textAt(first - 1) : '';
    const opens =
      listed(first, /^\s*[,:;]\s*$/) ||
      (LINKS.has(before) && listed(first - 1, /^\s*[,;]?\s*$/)) ||
      (['to', 'a'].includes(before) && !TALK.has(textAt(first - 2))) ||
      (before !== '' && contrasts.some((hit) => hit.end === first));
    const next = words[end];
    const closes =
      /^\s*[,:;]/.test(gap(end)) ||
      (next ? isBlank(gap(end)) && BEHIND.has(next.text) : !/[\ue000\ue001]/.test(gap(end)));
    return opens && closes;
  };
  /** How many places the sentence lists beside this one. */
  const others = () => {
    const listedPlaces = runs.filter(
      (run) => !(run.end - run.first === 1 && LINKS.has(textAt(run.first))) && standsAsPlace(run),
    ).length;
    return listedPlaces + (raw.match(COVERED_PLACES)?.length ?? 0) - 1;
  };
  const says = cues.length > 0 || words.some(({ text: word }) => SERVE.has(word));
  /** "Ask Oswaldo Prieto, Tampa, Brandon" */
  const isAsked = ({ first, end }: Run) =>
    words.slice(first, end - 1).some(({ text: word }) => ASK.has(word));

  if (kind === 'service_area') {
    return (run) =>
      standsAsPlace(run) &&
      (isPlace(run) || !run.mayBeName || (!isAsked(run) && others() >= (says ? 1 : 2)));
  }
  const sells = () => numbersIn(raw).some((n) => n.kind !== 'plain') || hits.offer.length > 0;
  const headed = kind === 'services' || (!/\.\s*$/.test(raw) && sells());
  return (run) => (isPlace(run) && afterPlaceCue(run)) || (headed && inHeading(run));
}

/** Judges one sentence, given as it stands, its full stop included. */
function judgeOf(rules: SentenceRules): (sentence: Text) => boolean {
  const isKnown = knowerOf(rules.known);
  const coverNames = covererOf(rules.names, isKnown);
  return (sentence) => {
    const text = coverNames(sentence);
    const { raw } = text;
    if (mayHold(text, MARK.unseen) && holdsInvisible(raw)) return true;
    if (holdsDigit(text) && holdsPhone(raw)) return true;
    if (mayHold(text, MARK.quotation) && QUOTATION.test(raw)) return true;
    if (holdsEmail(text)) return true;
    const hits = scan(text);
    if (hits.said.length > 0 || holdsFirstName(text, hits.firstNames, isName)) return true;
    if (hits.honorifics.some((hit) => isTitleOf(text, hit, BEHIND_HONORIFIC))) return true;
    const isPersonOf = (hit: Found['roles'][number]) => {
      const next = isTitleOf(text, hit, BEHIND_ROLE);
      return !!next && !isKnown(next);
    };
    if (hits.roles.some(isPersonOf)) return true;
    if (!mayHoldRun(text)) return false;
    const { rows, isUnknown } = rowsIn(text, hits, isKnown);
    const runs = runsOf(text, rows, isUnknown);
    const long = runs.filter((run) => run.end - run.first >= 2);
    return long.length > 0 && !long.every(allowance(text, hits, rules, isKnown, runs));
  };
}

/** Says of the sentences of a text whether they hold a person's name, message, address or number. */
export type PersonsIn = (passage: Passage) => (sentence: ReadSentence) => boolean;
export function personsBy(rules: SentenceRules): PersonsIn {
  const isPersonalOne = judgeOf(rules);
  return (passage) => {
    const text = withoutInches(passage.raw);
    const isQuoted = quotedIn(text);
    return ({ from, to, words }) =>
      isQuoted({ from, to }) ||
      isPersonalOne(text === passage.raw ? words : words.as(text.slice(from, to)));
  };
}

/**
 * Does the text hold a person? It is one sentence, a title or a few sentences, given as they stand:
 * with their full stops, because a sentence with one is no heading.
 */
export function isPersonal(text: string, rules: SentenceRules): boolean {
  const passage = new Passage(text);
  return passage.sentences.some(personsBy(rules)(passage));
}

/** The text without the sentences that hold a person, else character for character as it was. */
export function withoutPersons(
  text: string,
  rules: TextRules & { kind: 'services' | 'service_area' },
): string {
  return withoutPersonsIn(new Passage(text), personsBy(rules));
}
export function withoutPersonsIn(passage: Passage, persons: PersonsIn): string {
  const text = passage.raw;
  const isOut = persons(passage);
  const all = passage.sentences.map((sentence) => ({ ...sentence, out: isOut(sentence) }));
  if (!all.some(({ out }) => out)) return text;
  let kept = '';
  let gap = '';
  let cut = false;
  all.forEach(({ from, to, out }, at) => {
    gap += text.slice(all[at - 1]?.to ?? 0, from);
    if (out) {
      cut = true;
      return;
    }
    // Where a sentence went, its line breaks stay, else one blank.
    const breaks = gap.match(LINE_BREAKS)?.join('');
    kept += (cut ? (breaks ?? ' ') : gap) + text.slice(from, to);
    gap = '';
    cut = false;
  });
  return kept.trim();
}

// --- Persons among the brands ---------------------------------------------------------------------

const praised = scanner({
  said: phrases.said,
  praised: phrases.praised,
  honorifics: phrases.honorifics,
  roles: phrases.roles,
});
/** "tested by", "probada por": what somebody did, not who makes it. */
const DONE_BY =
  /(?<![\p{L}\p{N}])(\p{L}{1,30}(?:ed|[ai]d[oa]s?))\s{1,3}(?:by|por)(?![\p{L}\p{N}])/giu;
const MADE =
  /^(?:(?:manufactur|produc|suppli|design|craft|brew)ed|(?:fabrica|diseña|produci)d[oa]s?)$/iu;

/**
 * Where a sentence about brands begins to speak of a person: from there on it names none. 0: it
 * names none at all. null: nothing in it says so.
 */
export function personFrom(sentence: string): number | null {
  return personBehind(read(sentence));
}
/** The same for a sentence that was read. */
export function personBehind(sentence: Text): number | null {
  const raw = withoutInches(sentence.raw);
  const text = raw === sentence.raw ? sentence : read(raw);
  if (mayHold(text, MARK.quotation) && QUOTATION.test(raw)) return 0;
  const hits = praised(text);
  if (hits.said.length > 0) return 0;
  const done = (/\s(?:by|por)/i.test(raw) ? matchesOf(DONE_BY, raw) : []).find(
    ([, word = '']) => !MADE.test(word),
  );
  const found = [
    hits.praised[0]?.from,
    done?.index,
    hits.honorifics.find((hit) => isTitleOf(text, hit, BEHIND_HONORIFIC))?.from,
    hits.roles.find((hit) => isTitleOf(text, hit, BEHIND_ROLE))?.from,
  ].filter((at) => at !== undefined);
  return found.length > 0 ? Math.min(...found) : null;
}

// --- Pages ---------------------------------------------------------------------------------------

const firstNames = finder(phrases.firstNames);
const HONORIFICS = new Set(phrases.honorifics.words.map(comparable));
const peoplePages = new Set(phrases.peoplePages.words.map(comparable));

/** Is the page of a website, by its path, about persons of the business? The home page never is. */
export function isPersonPage(path: string, names: readonly string[]): boolean {
  const own = names.map(comparable).filter(Boolean);
  return path
    .replace(/[?#].*$/s, '')
    .split('/')
    .some((part) => {
      let page = part.replace(/\.[a-z]{2,5}$/i, '');
      try {
        page = decodeURIComponent(page);
      } catch {
        // Not encoded: it is read as it stands.
      }
      page = comparable(page.replaceAll('_', ' '));
      if (peoplePages.has(page)) return true;
      const rest = own.reduce(
        (text, name) => ` ${text} `.replaceAll(` ${name} `, ' , ').trim(),
        page,
      );
      const [title = '', name = ''] = rest.split(' ');
      if (HONORIFICS.has(title) && /^\p{L}{2}/u.test(name)) return true;
      const text = read(rest);
      return holdsFirstName(text, firstNames(text), () => true);
    });
}
