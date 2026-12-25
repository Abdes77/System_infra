// Which column fits which field, why, and which type a table is (design part 40, 14.3). A column
// that could be two things stays open: a question costs a person less than a wrong value.
import leven from 'leven';
import type {
  ColumnKind,
  ColumnMatch,
  ColumnProfile,
  Dictionary,
  TargetField,
  TargetType,
} from './types.ts';

type FieldType = TargetField['type'];

// ---- names

/** Lower case, accents folded, every run of anything but letters and digits one space, trimmed. */
export function normalizeHeader(text: string): string {
  return text
    .normalize('NFKD') // first: it makes capitals of signs such as U+2121 (TEL)
    .toLowerCase()
    .replace(/\p{M}+/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** The longest header that is compared with names it only resembles. */
const MAX_HEADER = 200;
export const MAX_NAME = 10_000;
/**
 * The normalized form of a header that can be a name; empty for one of over `MAX_NAME` characters
 * (compatibility signs written out), which is a text in the wrong place. One sign can stand for 18
 * letters (U+FDFA): the longest headers a file can hold, written out, would not fit in memory.
 */
export function normalizeName(header: string): string {
  const name = header.trim();
  const isLong = name.length > MAX_NAME || name.normalize('NFKD').length > MAX_NAME;
  return isLong ? '' : normalizeHeader(name);
}

/** What two equal headers share: `firstName`, `First name` and `first_name` are one. */
const withoutSpaces = (normalized: string) => normalized.replaceAll(' ', '');

/** The name a reader gives to a column without one. */
export const isPlaceholder = (name: string) => /^column_\d+$/.test(name);

/** The entry of `key`, made on first use. */
function entryOf<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  let entry = map.get(key);
  if (entry === undefined) {
    entry = make();
    map.set(key, entry);
  }
  return entry;
}

// ---- kinds

const EVERY_KIND: readonly ColumnKind[] = [
  'text',
  'longText',
  'number',
  'money',
  'date',
  'dateTime',
  'boolean',
  'email',
  'phone',
  'url',
  'choice',
  'multiChoice',
  'identifier',
];
const SHORT_KINDS = EVERY_KIND.filter((kind) => kind !== 'longText');

/** The kinds that fill a field whatever the profile says further; `kindFits` adds the others. */
const KINDS: Record<FieldType, readonly ColumnKind[]> = {
  text: SHORT_KINDS,
  longText: EVERY_KIND,
  email: ['email', 'text'],
  phone: ['phone', 'text', 'number', 'identifier'],
  url: ['url', 'text'],
  number: ['number'],
  money: ['money', 'number'],
  date: ['date', 'dateTime'],
  dateTime: ['date', 'dateTime'],
  boolean: ['boolean'],
  choice: ['choice', 'boolean'],
  multiChoice: ['multiChoice', 'choice'],
  reference: SHORT_KINDS,
  user: ['email'],
  multiReference: [],
  attachment: [],
  orgUnit: [],
  legalEntity: [],
};
const MAX_CHOICES = 20;

/** Whether a column of this kind may fill a field of this type; an empty column fills none. */
export function kindFits(
  profile: Pick<ColumnProfile, 'kind' | 'distinct' | 'format'>,
  fieldType: FieldType,
): boolean {
  if (KINDS[fieldType].includes(profile.kind)) return true;
  if (fieldType === 'number' || fieldType === 'money') {
    return profile.kind === 'identifier' && profile.format?.decimal !== undefined;
  }
  return fieldType === 'choice' && profile.kind === 'text' && profile.distinct <= MAX_CHOICES;
}

// ---- the dictionary

interface DictionaryIndex {
  concepts: Map<string, Set<string>>; // by header without spaces
  words: Set<string>;
}

/** Indexes of dictionaries that cannot change any more, as `loadDictionary` gives them. */
const frozenIndexes = new WeakMap<Dictionary, DictionaryIndex>();

function indexDictionary(dictionary: Dictionary): DictionaryIndex {
  const known = frozenIndexes.get(dictionary);
  if (known) return known;
  const index: DictionaryIndex = { concepts: new Map(), words: new Set() };
  for (const [concept, headers] of Object.entries(dictionary)) {
    for (const header of headers) {
      const normalized = normalizeHeader(header);
      if (normalized === '') continue;
      entryOf(index.concepts, withoutSpaces(normalized), () => new Set<string>()).add(concept);
      for (const word of normalized.split(' ')) index.words.add(word);
    }
  }
  // `Kontraktsdatum` and `Datum` say that `kontrakt` is a word, which stands nowhere by itself.
  const parts = [...index.words].flatMap((word) => firstParts(word, index.words));
  for (const part of parts) index.words.add(part);
  if (Object.isFrozen(dictionary) && Object.values(dictionary).every(Object.isFrozen)) {
    frozenIndexes.set(dictionary, index);
  }
  return index;
}

/** The concepts the dictionary gives a header; none for a placeholder or an unknown header. */
export function conceptsOf(
  header: string,
  dictionary: Dictionary,
  known: Known = newKnown(),
): Set<string> {
  return new Set(readName(header, indexIn(known, dictionary), known).concepts);
}

/** Whether the normalized header is one of `texts` and the dictionary gives it this concept. */
export function saysOnly(
  header: string,
  texts: ReadonlySet<string>,
  concept: string,
  dictionary: Dictionary,
  known: Known,
): boolean {
  const { text, concepts } = readName(header, indexIn(known, dictionary), known);
  return texts.has(text) && concepts.has(concept);
}

// ---- what is looked up: the columns and the target, each normalized once

/** What a header says by itself, whatever the table and its cells. */
interface ReadName {
  text: string; // the normalized header, empty for a column without one
  key: string; // the same without spaces
  words: string[]; // these three only for a text of at most `MAX_HEADER`
  known: boolean[]; // by word: whether the dictionary has it, by itself or as a compound
  letters: Letters;
  concepts: ReadonlySet<string>;
}

interface Column extends ReadName {
  profile: ColumnProfile;
}

/** One key or label of a target; `fields` are the positions of the fields that have it. */
interface Name {
  text: string;
  words: string[];
  letters: Letters;
  fields: Set<number>;
}

interface TargetIndex {
  target: TargetType;
  exact: Map<string, Map<number, 'key' | 'label'>>; // by name without spaces, then field
  concepts: Map<string, Set<number>>;
  names: Map<string, Map<number, Name[]>>; // by `shapeOf`, then length
  words: Set<string>;
}

const NO_CONCEPTS: ReadonlySet<string> = new Set();

const LETTERS = 32;
/** Which letters occur, a bit each, and how often; letters share the 32 places. */
interface Letters {
  present: number;
  counts: Uint16Array;
}
function countLetters(text: string): Letters {
  const letters: Letters = { present: 0, counts: new Uint16Array(LETTERS) };
  for (let i = 0; i < text.length; i++) {
    const place = text.charCodeAt(i) % LETTERS;
    letters.present |= 1 << place;
    letters.counts[place] = (letters.counts[place] ?? 0) + 1;
  }
  return letters;
}

const MIN_PART = 4;
/** What stands before a known word at the end of `word`, also without the `s` Swedish puts between. */
function firstParts(word: string, known: ReadonlySet<string>): string[] {
  const parts: string[] = [];
  for (let at = MIN_PART; at <= word.length - MIN_PART; at++) {
    if (!known.has(word.slice(at))) continue;
    const first = word.slice(0, at);
    parts.push(first);
    if (at > MIN_PART && first.endsWith('s')) parts.push(first.slice(0, -1));
  }
  return parts;
}

/**
 * Whether a word is two known words written as one: `Kontaktnummer` is spelt right and so no
 * misspelling of `Kontraktsnummer`.
 */
const isCompound = (word: string, known: ReadonlySet<string>) =>
  firstParts(word, known).some((part) => known.has(part));

/**
 * What a header says, read once in a call while there is room: the tables of a file often repeat
 * their headers, and one of 10,000 signs takes long to normalize. A long one is only ever looked up
 * whole, never compared, so its words and letters are not read. One of over `MAX_NAME` signs is not
 * kept: an engine may hash texts that long by their length alone, and a Map of them compares each
 * with every other.
 */
function readName(header: string, dictionary: DictionaryIndex, call: Known): ReadName {
  const isKept = header.length <= MAX_NAME;
  const before = isKept ? call.names.get(header) : undefined;
  if (before !== undefined) return before;
  const text = isPlaceholder(header) ? '' : normalizeName(header);
  const key = withoutSpaces(text);
  const compared = text.length > MAX_HEADER ? '' : text;
  const words = compared.split(' ');
  const name: ReadName = {
    text,
    key,
    words,
    known: words.map((word) => dictionary.words.has(word) || isCompound(word, dictionary.words)),
    letters: countLetters(compared),
    concepts: dictionary.concepts.get(key) ?? NO_CONCEPTS,
  };
  if (isKept && text.length <= call.room) {
    call.room -= text.length;
    call.names.set(header, name);
  }
  return name;
}

const readColumns = (
  profiles: readonly ColumnProfile[],
  dictionary: DictionaryIndex,
  known: Known,
): Column[] =>
  profiles.map((profile) => ({ profile, ...readName(profile.name, dictionary, known) }));

/** What a misspelling keeps: the number of words, and the digits in their order. */
const shapeOf = (text: string, words: readonly string[]) =>
  `${words.length} ${text.replace(/\P{N}/gu, '')}`;

function indexTarget(target: TargetType): TargetIndex {
  const index: TargetIndex = {
    target,
    exact: new Map(),
    concepts: new Map(),
    names: new Map(),
    words: new Set(),
  };
  const names = new Map<string, Name>();
  const add = (field: number, name: string, reason: 'key' | 'label') => {
    const text = normalizeHeader(name);
    if (text === '') return;
    const reasons = entryOf(index.exact, withoutSpaces(text), () => new Map());
    if (!reasons.has(field)) reasons.set(field, reason); // the key is added first
    entryOf(names, text, () => ({
      text,
      words: text.split(' '),
      letters: countLetters(text),
      fields: new Set(),
    })).fields.add(field);
  };
  target.fields.forEach((field, f) => {
    add(f, field.key, 'key');
    for (const label of field.labels) add(f, label, 'label');
    for (const concept of field.concepts ?? []) {
      entryOf(index.concepts, concept, () => new Set<number>()).add(f);
    }
  });
  for (const name of names.values()) {
    for (const word of name.words) index.words.add(word);
    const lengths = entryOf(index.names, shapeOf(name.text, name.words), () => new Map());
    entryOf(lengths, name.text.length, () => [] as Name[]).push(name);
  }
  return index;
}

/**
 * What one call has read already: its one dictionary, the indexes of its types, as every table of a
 * file is held against the same, and its headers.
 */
export interface Known {
  dictionary?: DictionaryIndex;
  targets: Map<TargetType, TargetIndex>;
  names: Map<string, ReadName>;
  /** How many signs of normalized headers may still be kept. */
  room: number;
}
/** 500 of the longest headers: a file of nothing but long ones is not held in memory twice. */
const MAX_KEPT = 5_000_000;
export const newKnown = (): Known => ({ targets: new Map(), names: new Map(), room: MAX_KEPT });

function indexIn(known: Known, dictionary: Dictionary): DictionaryIndex {
  known.dictionary ??= indexDictionary(dictionary);
  return known.dictionary;
}

// ---- likeness

/** The largest distance that still is a likeness of 0.85, in whole numbers. */
const maxDistance = (longer: number) => Math.floor((longer * 3) / 20);

/** Whether more than `limit` bits are set. */
function hasMoreBits(bits: number, limit: number): boolean {
  let left = bits;
  // Each round takes the lowest bit away.
  for (let n = 0; left !== 0; n++) {
    if (n === limit) return true;
    left &= left - 1;
  }
  return false;
}

/**
 * Whether the letters alone put two names further apart than `limit`: one edit removes at most one
 * letter that the other name lacks, and adds at most one that it has more often. Most pairs are
 * settled by the letters that occur in one name only, without a look at how often.
 */
function lettersDiffer(a: Letters, b: Letters, limit: number): boolean {
  if (hasMoreBits(a.present & ~b.present, limit)) return true;
  if (hasMoreBits(b.present & ~a.present, limit)) return true;
  let more = 0;
  let fewer = 0;
  for (let i = 0; i < LETTERS; i++) {
    const difference = (a.counts[i] as number) - (b.counts[i] as number);
    if (difference > 0) more += difference;
    else fewer -= difference;
  }
  return more > limit || fewer > limit;
}

/**
 * Whether two words may be one word misspelt: more than three quarters alike. In a long name the
 * likeness of the whole hides another word: `Minimum order quantity` is not `Maximum order
 * quantity`, `Address B` not `Address A`.
 */
const isMisspelling = (word: string, other: string) =>
  leven(word, other) * 4 < Math.max(word.length, other.length);

/** Endings and beginnings that turn a word into its opposite, English and Swedish. */
const OPPOSITES = [
  [/ee$/, /[eo]r$/], // payee and payer, consignee and consignor
  [/^maxi/, /^mini/],
  [/^ut/, /^in/], // utbetalning and inbetalning
] as const;
/** Whether two words are spelt right and mean the opposite, which no dictionary has to know. */
const areOpposites = (word: string, other: string) =>
  OPPOSITES.some(([a, b]) => {
    const [one, two] = a.test(word) ? [word, other] : [other, word];
    return a.test(one) && b.test(two) && one.replace(a, '') === two.replace(b, '');
  });

/** The fields whose key or label is most like the header, and how much; none under 0.85. */
function mostSimilar(
  column: Column,
  target: TargetIndex,
): { likeness: number; fields: Set<number> } {
  const best = { likeness: 0, fields: new Set<number>() };
  const { text, words } = column;
  if (text === '' || text.length > MAX_HEADER || column.profile.name.length > MAX_HEADER) {
    return best;
  }
  const lengths = target.names.get(shapeOf(text, words));
  if (!lengths) return best;
  // A known word is no misspelling: a name must have the same word in its place.
  const known = words.map((word, w) => column.known[w] === true || target.words.has(word));
  if (!known.includes(false)) return best; // the name would be equal, and that is asked before
  for (const [length, names] of lengths) {
    const longer = Math.max(length, text.length);
    const limit = maxDistance(longer);
    if (limit === 0 || Math.abs(length - text.length) > limit) continue;
    for (const name of names) {
      if (lettersDiffer(column.letters, name.letters, limit)) continue;
      if (words.some((word, w) => known[w] && word !== name.words[w])) continue;
      // One more than the limit: `leven` answers `maxDistance` for everything beyond it.
      const distance = leven(text, name.text, { maxDistance: limit + 1 });
      if (distance > limit) continue;
      const isOther = (word: string, w: number) => {
        const there = name.words[w] ?? '';
        return word !== there && (!isMisspelling(word, there) || areOpposites(word, there));
      };
      if (words.some(isOther)) continue;
      const likeness = 1 - distance / longer;
      if (likeness < best.likeness) continue;
      if (likeness > best.likeness) {
        best.likeness = likeness;
        best.fields = new Set();
      }
      for (const field of name.fields) best.fields.add(field);
    }
  }
  return best;
}

// ---- one column

/** What the header of a column says; `field` is a position in the target's fields. */
interface Choice {
  field: number | null;
  score: number;
  reason: ColumnMatch['reason'];
  /** Whether the header is a key or a label of a field. */
  exact: boolean;
  /** Every field the header may mean, also those that cannot take the column. */
  means: ReadonlySet<number>;
  tied: boolean;
}

const NOTHING: Choice = {
  field: null,
  score: 0,
  reason: 'none',
  exact: false,
  means: new Set(),
  tied: false,
};

function chooseByHeader(column: Column, target: TargetIndex): Choice {
  const isCandidate = (f: number) => {
    const field = target.target.fields[f];
    return field?.writable === true && kindFits(column.profile, field.type);
  };

  const exact = column.key === '' ? undefined : target.exact.get(column.key);
  if (exact) {
    const [first] = exact;
    const choice = { ...NOTHING, exact: true, means: new Set(exact.keys()), tied: exact.size > 1 };
    if (!first || exact.size > 1 || !isCandidate(first[0])) return choice;
    return { ...choice, field: first[0], score: 1, reason: first[1] };
  }

  if (column.concepts.size > 0) {
    const means = new Set<number>();
    for (const concept of column.concepts) {
      for (const f of target.concepts.get(concept) ?? []) means.add(f);
    }
    const [first, second] = [...means].filter(isCandidate);
    const choice = { ...NOTHING, means, tied: second !== undefined };
    if (first === undefined || second !== undefined) return choice;
    return { ...choice, field: first, score: 0.9, reason: 'concept' };
  }

  const { likeness, fields } = mostSimilar(column, target);
  const [first] = fields;
  if (first === undefined) return NOTHING;
  const choice = { ...NOTHING, means: fields, tied: fields.size > 1 };
  if (fields.size > 1 || !isCandidate(first)) return choice;
  return { ...choice, field: first, score: 0.8 * likeness, reason: 'similar' };
}

// ---- all columns of a table

/** A column's match and what a later step needs to know about a column without one. */
export interface ColumnResolution {
  match: ColumnMatch;
  hasData: boolean;
  /** The header is a key or a label of a field. */
  exact: boolean;
  /** The header means several fields alike. */
  tied: boolean;
  /** The column chose a field that another column got, or that none got. */
  lost: boolean;
}

/** Gives each chosen field to the column with the highest score; a shared highest gives it to none. */
function settle(choices: readonly Choice[]): { winners: Map<number, number>; chosen: Set<number> } {
  const best = new Map<number, { score: number; column: number | null }>();
  choices.forEach(({ field, score }, column) => {
    if (field === null) return;
    const current = best.get(field);
    if (!current || score > current.score) best.set(field, { score, column });
    else if (score === current.score) current.column = null;
  });
  const winners = new Map<number, number>();
  for (const [field, { column }] of best) if (column !== null) winners.set(field, column);
  return { winners, chosen: new Set(best.keys()) };
}

/** Kinds that say by themselves what a column is; money, dates and text say too little. */
const TELLING_KINDS: ReadonlySet<ColumnKind> = new Set(['email', 'phone', 'url']);

/** Whether a number is written as one to call: `01234567` may be an article number. */
const looksDialled = (example: string) => /^00|[+\s\-/.()]/.test(example.trim());

/** Whether the cells alone say what the column is: a telling kind and nearly all values different. */
function tellsByKind({ kind, filled, distinct, examples }: ColumnProfile): boolean {
  if (!TELLING_KINDS.has(kind) || distinct * 10 < Math.min(filled, 1000) * 9) return false;
  return kind !== 'phone' || examples.filter(looksDialled).length * 2 > examples.length;
}

function resolve(columns: readonly Column[], target: TargetIndex): ColumnResolution[] {
  const { fields } = target.target;
  const choices = columns.map((column) => chooseByHeader(column, target));
  const { winners, chosen } = settle(choices);
  const kinds = new Map<ColumnKind, number>();
  for (const { profile } of columns) kinds.set(profile.kind, (kinds.get(profile.kind) ?? 0) + 1);
  const meant = new Set(choices.flatMap((choice) => [...choice.means]));

  /**
   * The one free field of the column's kind, for a column without a header, unless the header of
   * another column means it. A header nobody knows says that the column is something else more often
   * than not: `Revisorns mejl` is not the e-mail of the organisation, `Logo` not its web page.
   */
  const byKind = ({ profile, text }: Column): number | null => {
    if (text !== '' || kinds.get(profile.kind) !== 1 || !tellsByKind(profile)) return null;
    const free = fields.flatMap((field, f) =>
      field.writable && field.type === profile.kind && !chosen.has(f) ? [f] : [],
    );
    const [only] = free;
    return only === undefined || free.length > 1 || meant.has(only) ? null : only;
  };

  return columns.map((column, c) => {
    const { index, kind } = column.profile;
    const choice = choices[c] ?? NOTHING;
    const { exact, tied } = choice;
    const rest = { hasData: kind !== 'empty', exact, tied };
    const match = (field: number, score: number, reason: ColumnMatch['reason']): ColumnMatch => ({
      index,
      fieldKey: fields[field]?.key ?? null,
      score,
      reason,
    });
    if (choice.field !== null && winners.get(choice.field) === c) {
      return { ...rest, match: match(choice.field, choice.score, choice.reason), lost: false };
    }
    const field = byKind(column);
    if (field !== null) return { ...rest, match: match(field, 0.6, 'kind'), lost: false };
    const none: ColumnMatch = { index, fieldKey: null, score: 0, reason: 'none' };
    return { ...rest, match: none, lost: choice.field !== null };
  });
}

/** `matchHeaders` with what `isContested` needs, one entry per profile, in order. */
export function resolveHeaders(
  profiles: readonly ColumnProfile[],
  target: TargetType,
  dictionary: Dictionary,
  known: Known = newKnown(),
): ColumnResolution[] {
  const index = indexIn(known, dictionary);
  const columns = readColumns(profiles, index, known);
  return resolve(
    columns,
    entryOf(known.targets, target, () => indexTarget(target)),
  );
}

/**
 * Whether a column with data has no field although its header names one exactly, means several
 * alike, or lost its field to another column. A known header without a field in the target is not.
 */
export function isContested({ match, hasData, exact, tied, lost }: ColumnResolution): boolean {
  return hasData && match.fieldKey === null && (exact || tied || lost);
}

/** Which field each column fills and why, one entry per profile, in order. */
export function matchHeaders(
  profiles: readonly ColumnProfile[],
  target: TargetType,
  dictionary: Dictionary,
): ColumnMatch[] {
  return resolveHeaders(profiles, target, dictionary).map(({ match }) => match);
}

interface TypeScore {
  typeKey: string;
  score: number;
}
/** `alike` is the score with every key, label and concept counted as 1. */
export interface RankedType extends TypeScore {
  alike: number;
}
const NAMED: ReadonlySet<ColumnMatch['reason']> = new Set(['key', 'label', 'concept']);

/** The types by the mean score of the columns with data, best first, ties in the order given. */
export function rankTypes(
  profiles: readonly ColumnProfile[],
  targets: readonly TargetType[],
  dictionary: Dictionary,
): TypeScore[] {
  const ranked = rankWith(profiles, targets, dictionary, newKnown());
  return ranked.map(({ typeKey, score }) => ({ typeKey, score }));
}

/** `rankTypes` with what the call has read already, kept in `known`. */
export function rankWith(
  profiles: readonly ColumnProfile[],
  targets: readonly TargetType[],
  dictionary: Dictionary,
  known: Known,
): RankedType[] {
  const index = indexIn(known, dictionary);
  const columns = readColumns(profiles, index, known);
  const withData = profiles.filter(({ kind }) => kind !== 'empty').length;
  // Rounded, so that the order in which equal scores were added never decides a tie.
  const mean = (sum: number) => (withData === 0 ? 0 : Math.round((sum / withData) * 1e12) / 1e12);
  return targets
    .map((target) => {
      let sum = 0;
      let alike = 0;
      const names = entryOf(known.targets, target, () => indexTarget(target));
      for (const { match } of resolve(columns, names)) {
        sum += match.score;
        alike += NAMED.has(match.reason) ? 1 : match.score;
      }
      return { typeKey: target.key, score: mean(sum), alike: mean(alike) };
    })
    .sort((a, b) => b.score - a.score);
}
