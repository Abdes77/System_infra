// What the user's own message allows to be saved without asking (docs/design/part-46.md D6). A
// model points at pieces of the message; this file checks every piece against the words the user
// typed or spoke, and the model's word counts for nothing beyond the pointing. One bad piece drops
// its whole change, and a dropped change is asked: in doubt nothing is read into the words. Every word
// the user typed must be one of a change that is left, or one of the few of the catalog that say
// nothing (`everyWord`): beside any other nothing is permitted, for it could be "not", "if", "by" or
// "tomorrow". A message is read in one language at a time.
// Pure: names of records and people are looked up by the caller (`namesIn`, then `./resolve.ts`).
import { currencyDigits, isCurrency } from '@erp/money';
import type { FieldTypeKey, Values } from '@erp/records';
import { normalizeValue } from '@erp/records/model';
import { z } from 'zod';
import type { Permit } from './rules/types.ts';
import { assistantText, WORD_LANGUAGES } from './text.ts';

/** What the model answers: pieces of the message, and the fields it takes them for. */
export const PermitAnswer = z.object({
  changes: z
    .array(
      z.object({
        kind: z.enum(['create', 'update']),
        type: z.string().optional(),
        /** The name of a record, or `this` for the open one. */
        record: z.string().optional(),
        /** `field`: the id of a field, or its name in any language. */
        values: z.array(z.object({ field: z.string(), piece: z.string() })),
      }),
    )
    .max(10),
});
export type PermitAnswer = z.infer<typeof PermitAnswer>;

/** The types the user may read, with the names people call them by in every language. */
export interface PermitSchema {
  types: {
    id: string;
    names: string[];
    create: boolean;
    update: boolean;
    /** Only the fields the user may write. */
    fields: PermitField[];
    /** The id of the text field a record is called by; without it every text needs its field named. */
    label?: string;
  }[];
}
export interface PermitField {
  id: string;
  names: string[];
  type: FieldTypeKey;
  options?: { id: string; names: string[] }[];
  targetTypeId?: string;
}

/** Who or what has a name: nobody, exactly one, or it cannot be said. */
export type NameResult = { kind: 'none' } | { kind: 'one'; id: string } | { kind: 'unclear' };

export interface PermitWords {
  /**
   * The parts of this message the user typed or spoke, made with `typedParts`: the ends of a part
   * count as the ends of a word, so a part says itself where text of another origin goes on.
   */
  typed: string[];
  /** The record that is open. */
  place: { typeId?: string; recordId?: string };
  schema: PermitSchema;
}
export interface PermitOptions extends PermitWords {
  /** By `nameKey`. A name that is missing counts as `unclear`. */
  names: ReadonlyMap<string, NameResult>;
}

/** The most characters of all typed parts together. */
export const TYPED_MAX = 1000;

/** Stands in a part where text begins that the user did not type (U+FFFC, object replacement). */
const FOREIGN = '\uFFFC';

/**
 * The parts of `text` that the user typed or spoke, by the ranges the browser gave (`from`
 * included, `to` not), for `PermitWords.typed`. Where other text follows or goes before, also past
 * a space, a mark stands: "5" typed before a pasted "000" is no 5. A line break of other text is a
 * plain space where typed text stands on both sides of it: it ends no sentence of the user. Ranges
 * that touch are one part; ranges that overlap, are out of order or lie outside the text give no
 * part at all.
 */
export function typedParts(
  text: string,
  ranges: readonly { from: number; to: number }[],
): string[] {
  const parts: { from: number; to: number }[] = [];
  for (const { from, to } of ranges) {
    const last = parts.at(-1);
    const inOrder = Number.isInteger(from) && Number.isInteger(to) && from >= (last?.to ?? 0);
    if (!inOrder || to < from || to > text.length) return [];
    if (from === to) continue;
    if (last?.to === from) last.to = to;
    else parts.push({ from, to });
  }
  return parts.map(({ from, to }, i) => {
    const before = text.slice(parts[i - 1]?.to ?? 0, from);
    const after = text.slice(to, parts[i + 1]?.from);
    const spaceOf = (space: string | undefined, outer: boolean): string =>
      space === undefined ? '' : outer ? space : ' ';
    const start =
      before === '' ? '' : FOREIGN + spaceOf(/\s$/u.exec(before)?.[0], parts[i - 1] === undefined);
    const end =
      after === '' ? '' : spaceOf(/^\s/u.exec(after)?.[0], parts[i + 1] === undefined) + FOREIGN;
    return start + text.slice(from, to) + end;
  });
}

type Change = PermitAnswer['changes'][number];
type Type = PermitSchema['types'][number];
type PermitChange = Permit['changes'][number];
/** Characters `start` to `end` of the typed part `part`. */
type Span = { part: number; start: number; end: number };
type Fits = (text: string, start: number, end: number) => boolean;
type Piece = { text: string; fits: Fits };

/** A name as names are compared: case and outer spaces aside. */
export const foldName = (name: string): string => name.trim().toLowerCase();

/** The key of a name in the map of `readPermit`: names are looked up by type (or person). */
export const nameKey = (of: string, name: string): string => `${of}:${foldName(name)}`;

const hasName = (names: readonly string[], name: string): boolean =>
  names.some((each) => foldName(each) === foldName(name));

/**
 * The words of one language (`assistant:words.<key>`, with commas between them). `this` points at the
 * open record; `filler`, `to`, `with` and `and` say nothing by themselves; `update` and `create`
 * order a change of that kind; `new` stands beside the type of a new record and `called` behind it.
 * No list may hold a word that denies, asks, sets a condition, a time or a measure ("not", "can",
 * "should", "if", "now", "by", "from"): a sentence with one of those is never permitted.
 */
const WORD_KEYS = [
  'this',
  'filler',
  'to',
  'with',
  'and',
  'update',
  'create',
  'new',
  'called',
  'minus',
] as const;
type Words = Readonly<Record<(typeof WORD_KEYS)[number], string[]>>;
const wordsOf = (lang: string): Words =>
  Object.fromEntries(
    WORD_KEYS.map((key) => [
      key,
      assistantText(`assistant.words.${key}`, lang).split(',').map(foldName),
    ]),
  ) as Words;
const LANGUAGES: readonly Words[] = WORD_LANGUAGES.map(wordsOf);
const MINUS = new Set(LANGUAGES.flatMap(({ minus }) => minus));

// ---------- where a piece stands ----------

// What may stand between a piece and the space around it. Everything else belongs to the word:
// "Bo" is not in "Bosch", "Bo-Anders", "C" not in "C++", an address not in a longer one, and an
// invisible character ends no word (U+FEFF, which `\s` takes for a space, is one).
const BEFORE = /(?:^|[^\S\ufeff])[("'“‘«„[{¿¡]*$/u;
const AFTER = /^[.,;:!?…)\]}"'”’»]*(?:[^\S\ufeff]|$)/u;
const POSSESSIVE = /^['’]s/;
const WORD_END = /[\p{L}\p{M}\p{N}]$/u;
const WORD_START = /^[\p{L}\p{M}\p{N}]/u;

/** The piece is whole words of the message. */
const whole: Fits = (text, start, end) =>
  BEFORE.test(text.slice(0, start)) && AFTER.test(text.slice(end));

/** The name of a type or a record: "Acme's" names Acme. */
const wholeName: Fits = (text, start, end) =>
  BEFORE.test(text.slice(0, start)) && AFTER.test(text.slice(end).replace(POSSESSIVE, ''));

/**
 * No digit, sign, percent sign or currency stands across the space on either side, as in "5 000",
 * "12 5", "- 5", "minus 5", "5 %" and "100 SEK 500".
 */
const apart: Fits = (text, start, end) => {
  const last = /(\S+)\s+$/u.exec(text.slice(0, start))?.[1] ?? '';
  const before = last.replace(/[.,;:=!?"'”’)\]]+$/u, '');
  const next = /^\s+(\S+)/u.exec(text.slice(end))?.[1] ?? '';
  const after = next.replace(/^[;:=!?"'“‘([]+/u, '');
  const wordBefore = /[\p{L}\p{M}]+$/u.exec(before)?.[0] ?? '';
  const wordAfter = /^[\p{L}\p{M}]+/u.exec(after)?.[0] ?? '';
  return (
    (before === '' || wordBefore !== '') &&
    (after === '' || wordAfter !== '') &&
    !isCurrency(wordBefore) &&
    !isCurrency(wordAfter) &&
    !MINUS.has(foldName(wordBefore))
  );
};

/** A telephone number, whole: not a part of a longer one, also past a bracket or a point. */
const wholePhone: Fits = (text, start, end) => {
  const before = text.slice(0, start).replace(/[^\s\p{L}\p{M}\p{N}]+$/u, '');
  const after = /^[^\s\p{L}\p{M}\p{N}]*/u.exec(text.slice(end))?.[0] ?? '';
  return whole(text, start, end) && apart(text, before.length, end + after.length);
};

/** A number or an amount: its digits touch nothing but space. */
const wholeNumber: Fits = (text, start, end) =>
  /(?:^|[^\S\ufeff])$/u.test(text.slice(0, start)) &&
  (/\d$/.test(text.slice(start, end)) ? /^(?:[^\S\ufeff]|$)/u : AFTER).test(text.slice(end)) &&
  apart(text, start, end);

/** No text the user did not type stands beside the piece, also past a space or a quotation mark. */
const ownText: Fits = (text, start, end) =>
  !/\uFFFC[\s"'“‘«„([{]*$/u.test(text.slice(0, start)) &&
  !/^[\s"'”’»)\]}]*\uFFFC/u.test(text.slice(end));

const fitsOf = (type: FieldTypeKey): Fits =>
  type === 'number' || type === 'money' ? wholeNumber : type === 'phone' ? wholePhone : whole;

const overlap = (a: Span, b: Span): boolean =>
  a.part === b.part && a.start < b.end && b.start < a.end;

/** Every place where `piece` stands literally in one part. */
function placesOf(parts: readonly string[], { text, fits }: Piece): Span[] {
  const wanted = text.trim();
  if (wanted === '' || wanted.includes(FOREIGN)) return [];
  return parts.flatMap((typed, part) => {
    const found: Span[] = [];
    for (let at = typed.indexOf(wanted); at >= 0; at = typed.indexOf(wanted, at + 1)) {
      const end = at + wanted.length;
      if (fits(typed, at, end) && ownText(typed, at, end)) found.push({ part, start: at, end });
    }
    return found;
  });
}

/**
 * A place of its own for every piece, in the order given: a word of the message is good for one
 * piece only. The longest choose first; null when one has no place.
 */
function claim(parts: readonly string[], pieces: readonly Piece[]): Span[] | null {
  const used: Span[] = [];
  const claimed = new Map<Piece, Span>();
  for (const piece of [...pieces].sort((a, b) => b.text.length - a.text.length)) {
    const free = placesOf(parts, piece).find((span) => !used.some((other) => overlap(span, other)));
    if (!free) return null;
    used.push(free);
    claimed.set(piece, free);
  }
  return pieces.flatMap((piece) => claimed.get(piece) ?? []);
}

/** Lower case with every character in its place. */
const lowerInPlace = (text: string): string =>
  Array.from(text, (c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join('');

/** Every place of a name, in any case, that is not within a longer word. */
function wordPlaces(texts: readonly string[], name: string): Span[] {
  if (name === '') return [];
  return texts.flatMap((text, part) => {
    const found: Span[] = [];
    for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
      const end = at + name.length;
      const inWord =
        (WORD_START.test(name) && WORD_END.test(text.slice(0, at))) ||
        (WORD_END.test(name) && WORD_START.test(text.slice(end)));
      if (!inWord) found.push({ part, start: at, end });
    }
    return found;
  });
}

// ---------- the types the message names ----------

/** A text for finding a name in it, however it is written: wide letters, invisible characters. */
const plain = (text: string): string =>
  text
    .normalize('NFKC')
    .replace(/[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu, '')
    .toLowerCase();

/** The names of types the message holds; "order" within the name "order line" is not one. */
function typeNamesIn(parts: readonly string[], schema: PermitSchema): Set<string> {
  let texts = parts.map(plain);
  const names = new Set(schema.types.flatMap((t) => t.names.map((n) => plain(n).trim())));
  const found = new Set<string>();
  for (const name of [...names].sort((a, b) => b.length - a.length)) {
    const spans = wordPlaces(texts, name);
    if (spans.length === 0) continue;
    found.add(name);
    texts = texts.map((text, part) =>
      spans
        .filter((span) => span.part === part)
        .reduce((t, s) => t.slice(0, s.start) + '\n'.repeat(name.length) + t.slice(s.end), text),
    );
  }
  return found;
}

// ---------- values ----------

// One reading each. A comma or a point before other than three digits can only be the decimal
// sign; with one to three digits before it and three after it, it could also group thousands.
const NUMBER = /^-?(?:0|[1-9]\d*)(?:[.,]\d+)?$/;
const GROUPED = /^-?[1-9]\d{0,2}[.,]\d{3}$/;
/** More digits than these do not survive as a number. */
const NUMBER_DIGITS = 15;

/** Signs that stand for one currency only: not `$`, `£`, `¥`, `₩` or `kr`. */
export const CURRENCY_SIGNS: Readonly<Record<string, string>> = {
  '€': 'EUR',
  '₹': 'INR',
  '₪': 'ILS',
  '₫': 'VND',
  '₱': 'PHP',
  '₴': 'UAH',
  '₸': 'KZT',
  '₺': 'TRY',
  '₽': 'RUB',
  '₦': 'NGN',
  '₡': 'CRC',
  '₲': 'PYG',
  '₾': 'GEL',
  '₼': 'AZN',
  '₭': 'LAK',
  '₮': 'MNT',
  '฿': 'THB',
  '៛': 'KHR',
};
const CURRENCY = `([A-Z]{3}|[${Object.keys(CURRENCY_SIGNS).join('')}])`;
const SPACE = '[ \\u00a0\\u202f]?';
const AMOUNT = new RegExp(`^(?:${CURRENCY}${SPACE})?(-?\\d[\\d.,]*)(?:${SPACE}${CURRENCY})?$`, 'u');

const isDecimal = (text: string): boolean => NUMBER.test(text) && !GROUPED.test(text);

function numberOf(piece: string): number | null {
  if (!isDecimal(piece) || piece.replace(/\D/g, '').length > NUMBER_DIGITS) return null;
  return Number(piece.replace(',', '.'));
}

function moneyOf(piece: string): { amount: number; currency: string } | null {
  const [, before, digits = '', after] = AMOUNT.exec(piece) ?? [];
  if (!isDecimal(digits) || (before === undefined) === (after === undefined)) return null;
  const given = before ?? after ?? '';
  const currency = CURRENCY_SIGNS[given] ?? given;
  if (!isCurrency(currency)) return null;
  const [units = '', decimals = ''] = digits.split(/[.,]/);
  const places = currencyDigits(currency);
  if (decimals.length > places) return null;
  return { amount: Number(units + decimals.padEnd(places, '0')), currency };
}

/** What a piece is before `normalizeValue` judges it; null for no reading, or more than one. */
function readingOf(field: PermitField, piece: string, names: PermitOptions['names']): unknown {
  const idOf = (of: string | undefined): string | null => {
    const found = of === undefined ? undefined : names.get(nameKey(of, piece));
    return found?.kind === 'one' ? found.id : null;
  };
  switch (field.type) {
    case 'text':
    case 'longText':
    case 'date':
    case 'email':
    case 'phone':
    case 'url':
      return piece;
    case 'choice': {
      const [option, ...more] = (field.options ?? []).filter((o) => hasName(o.names, piece));
      return option && more.length === 0 ? option.id : null;
    }
    case 'reference':
      return idOf(field.targetTypeId);
    case 'user':
      return idOf('person');
    case 'number':
      return numberOf(piece);
    case 'money':
      return moneyOf(piece);
    default:
      return null;
  }
}

function storedValue(
  field: PermitField,
  piece: string,
  names: PermitOptions['names'],
): Values[string] | null {
  const { id, type, options } = field;
  const def = {
    id,
    key: '',
    type,
    ...(options && { options: options.map((o) => ({ id: o.id })) }),
  };
  const result = normalizeValue(def, readingOf(field, piece.trim(), names));
  return result.ok ? result.value : null;
}

/** The writable field a change means, by its id or by a name only one of them has. */
function fieldOf(type: Type, field: string): PermitField | null {
  const byId = type.fields.find((f) => f.id === field);
  if (byId) return byId;
  const [named, ...more] = type.fields.filter((f) => hasName(f.names, field));
  return named && more.length === 0 ? named : null;
}

// ---------- a change ----------

/** The pieces of a change: its type, its record and its values, last and in their order. */
function piecesOf(change: Change, type: Type | null): Piece[] {
  const { type: typeName, record, values } = change;
  return [
    ...(typeName === undefined ? [] : [{ text: typeName, fits: wholeName }]),
    ...(record === undefined || isThis(change) ? [] : [{ text: record, fits: wholeName }]),
    ...values.map(({ field: name, piece }) => {
      const field = type && fieldOf(type, name);
      return { text: piece, fits: field ? fitsOf(field.type) : whole };
    }),
  ];
}

const isThis = (change: Change): boolean =>
  change.record !== undefined && foldName(change.record) === 'this';

/** The one type the model's `type` names; null without one. */
function namedType(schema: PermitSchema, name: string): Type | null {
  const [type, ...more] = schema.types.filter((t) => hasName(t.names, name));
  return type && more.length === 0 ? type : null;
}

/** The type and record of a change; null when they are not exactly one. */
function targetOf(change: Change, opts: PermitOptions): Target | null {
  const { schema, place, names } = opts;
  const given = change.type === undefined ? null : namedType(schema, change.type);
  if (change.type !== undefined && !given) return null;
  if (change.kind === 'create') {
    return given?.create && change.record === undefined ? { type: given } : null;
  }
  if (change.record === undefined) return null;
  if (isThis(change)) {
    const type = schema.types.find((t) => t.id === place.typeId);
    if (!type?.update || !place.recordId || (given && given !== type)) return null;
    return { type, recordId: place.recordId };
  }
  let found: { type: Type; recordId: string } | null = null;
  // Without a type the name must be the only one among everything the user may read.
  for (const type of given ? [given] : schema.types) {
    const result = names.get(nameKey(type.id, change.record));
    if (!result || result.kind === 'unclear') return null;
    if (result.kind === 'none') continue;
    if (found) return null;
    found = { type, recordId: result.id };
  }
  return found?.type.update ? found : null;
}

/**
 * Whether the names of types in the message fit the change: each is one the model gave. With a type
 * of its own a change may use a field that is called like a type ("with project Roof");
 * without one every such name must be the type of the record found.
 */
function typesFit(change: Change, type: Type, fields: PermitField[], ctx: Reading): boolean {
  return [...ctx.typeNames].every((name) => {
    const isOneOf = (names: string[]) => names.some((each) => plain(each).trim() === name);
    if (change.type === undefined) return ctx.givenNames.has(name) && isOneOf(type.names);
    return ctx.givenNames.has(name) || fields.some((f) => isOneOf(f.names));
  });
}

/** What is the same for every change of one message. */
interface Reading {
  parts: string[];
  /** The parts in lower case, each character in its place. */
  lower: string[];
  /** The names of types in the message, and those of the changes that stand in it (`standsIn`). */
  typeNames: Set<string>;
  givenNames: Set<string>;
  /** Where the pieces stand of every change whose record is found, or that makes one. */
  places: ReadonlyMap<Change, Span[]>;
  /** The type and the record of those changes. */
  targets: ReadonlyMap<Change, Target>;
  words: Words;
  /** The places in the message of the words of a few lists (`smallWords`). */
  small: Readonly<Record<'filler' | 'to' | 'with' | 'and' | Change['kind'], Span[]>>;
  /** Those that say nothing, together. */
  filler: Span[];
}
type Target = { type: Type; recordId?: string };

/** Small as written: a word in capitals, a number or a script without them may be part of a name. */
const isSmall = (word: string): boolean => /^\p{Ll}/u.test(word);
/** Whether a sentence begins after this text. */
const SENTENCE_START = /(?:^|[.!?\n])\s*$/u;

/**
 * The places of words of the catalog that say nothing by themselves. "Mark's", "for Can": a name
 * can be spelled like one. So such a word is written small, unless a sentence starts with it, and
 * nothing is its own.
 */
const smallWords = (parts: readonly string[], lower: readonly string[], words: string[]): Span[] =>
  words
    .flatMap((word) => wordPlaces(lower, word))
    .filter(({ part, start, end }) => {
      const text = parts[part] ?? '';
      const small = text.slice(start, end) === lower[part]?.slice(start, end);
      return (
        (small || SENTENCE_START.test(text.slice(0, start))) && !POSSESSIVE.test(text.slice(end))
      );
    });

/** "New" beside the type of a new record, and "called" behind it; elsewhere both are other words. */
function newWords(ctx: Reading, type: Type): Span[] {
  const { parts, lower, words } = ctx;
  const beside = type.names.flatMap((name) => wordPlaces(lower, foldName(name)));
  const touch = (a: Span, b: Span): boolean =>
    a.part === b.part && /^\s+$/u.test(parts[a.part]?.slice(a.end, b.start) ?? '');
  const news = smallWords(parts, lower, words.new).filter((s) =>
    beside.some((t) => touch(s, t) || touch(t, s)),
  );
  const called = smallWords(parts, lower, words.called).filter((s) =>
    [...beside, ...news].some((t) => touch(t, s)),
  );
  return [...news, ...called];
}

// ---------- which value is whose ----------

/** A value of a change, and what it is looked for by. */
type Sought = { field: PermitField; text: string; fits: Fits };
/** Where the pieces of a change stand together: one reading of the message. */
interface Arranged {
  /** The type when it is given, the record or the word for "this", and the values in their order. */
  spans: Span[];
  /** For each value whether the message names its field for it. */
  named: boolean[];
}
/** What may stand between the words of a change: no point, so a change is in one sentence. */
const BETWEEN = /[\s,:;"'“”‘’«»„()[\]{}]/u;
/** The end of a sentence; an ellipsis is none. */
const SENTENCE_END = /(?<![.…])[.!?](?=\s|$)|\n/gu;

const soughtOf = (change: Change, type: Type): Sought[] =>
  change.values.flatMap(({ field: name, piece }) => {
    const field = fieldOf(type, name);
    return field ? [{ field, text: piece.trim(), fits: fitsOf(field.type) }] : [];
  });

/** Whether all of the sentences these places stand in was typed: "Do [not] mark Acme as Lost". */
function allTyped(parts: readonly string[], spans: readonly Span[]): boolean {
  return spans.every(({ part, start, end }) => {
    const text = parts[part] ?? '';
    const ends = [...text.matchAll(SENTENCE_END)].map(({ index }) => index);
    const from = ends.filter((at) => at < start).at(-1) ?? 0;
    const to = ends.find((at) => at >= end) ?? text.length;
    return !text.slice(from, to).includes(FOREIGN);
  });
}

/**
 * The places of the pieces of a change when the message ties them together, or null. From the name
 * of the record (for a new one the name of its type) the words are read one after the other: each
 * is a value, the name of a field, or says nothing by itself; at any other word the reading ends.
 * A value belongs to the last field named before it, or to the one named right behind it ("with 5
 * employees"). So "set Acme's status to Won and Bosch's status to Lost" gives Acme no "Lost", and
 * "city to Oslo and note to Bergen" gives the city no "Bergen", whatever the model says. Records
 * joined by "and" or a comma share what follows.
 */
function arrange(change: Change, target: Target, ctx: Reading): Arranged | null {
  const { type, recordId } = target;
  const { parts, lower } = ctx;
  const isNew = change.kind === 'create';
  const wanted = soughtOf(change, type);
  if (wanted.length < change.values.length) return null;

  const key = (part: number, start: number): string => `${part} ${start}`;
  /** The end of a place, with the "'s" that follows it. */
  const past = ({ part, end }: Span): number =>
    end + (POSSESSIVE.exec(parts[part]?.slice(end) ?? '')?.[0].length ?? 0);
  /** The longest place at each start. */
  const byStart = (places: Span[]): Map<string, Span> => {
    const longest = new Map<string, Span>();
    for (const span of places) {
      const at = key(span.part, span.start);
      if (span.end > (longest.get(at)?.end ?? 0)) longest.set(at, span);
    }
    return longest;
  };
  const placesOfNames = (names: string[]) => names.flatMap((n) => wordPlaces(lower, foldName(n)));

  /** The words that say nothing by themselves. */
  const silent = byStart([
    ...ctx.filler,
    ...ctx.small.update,
    ...ctx.small.create,
    ...(isNew ? newWords(ctx, type) : []),
    ...placesOfNames(ctx.words.this),
    ...placesOfNames(type.names),
  ]);
  const fieldNames = byStart(placesOfNames(type.fields.flatMap((f) => f.names)));
  /** The field a place names; null when two are called so. */
  const fieldAt = ({ part, start, end }: Span): PermitField | null =>
    fieldOf(type, lower[part]?.slice(start, end) ?? '');

  /** What a list can hold beside this change's own: other records, or the texts of other new ones. */
  const beside = new Map<string, { change: Change; span: Span }>();
  for (const [other, { type: otherType }] of ctx.targets) {
    if (other === change || other.kind !== change.kind || (isNew && otherType !== type)) continue;
    const pieces = isNew
      ? soughtOf(other, otherType)
      : isThis(other)
        ? []
        : [{ text: other.record ?? '', fits: wholeName }];
    for (const span of pieces.flatMap((piece) => placesOf(parts, piece))) {
      beside.set(key(span.part, span.start), { change: other, span });
    }
  }
  const and = ctx.words.and.join('|');
  const joiner = new RegExp(`^(?:\\s*,\\s*(?:(?:${and})\\s+)?|\\s+(?:${and})\\s+)`, 'u');
  /** The length of the comma or "and" at `from`; 0 without one. */
  const joinerAt = (part: number, from: number): number =>
    joiner.exec(parts[part]?.slice(from) ?? '')?.[0].length ?? 0;

  /** Whether only words that say nothing, and other records, stand between two characters. */
  const near = (part: number, from: number, to: number): boolean => {
    let i = from;
    while (i < to) {
      const next = silent.get(key(part, i)) ?? beside.get(key(part, i))?.span;
      if (next) i = past(next);
      else if (BETWEEN.test(parts[part]?.[i] ?? '')) i += 1;
      else return false;
    }
    return i === to;
  };
  /** The last of `places` before `to` that is no part of a longer one, when nothing else is near. */
  const before = (places: Span[], to: Span): Span | undefined => {
    const last = places
      .filter((s) => s.part === to.part && s.end <= to.start)
      .filter((s) => !places.some((o) => o !== s && o.end >= s.end && o.start < s.start))
      .sort((a, b) => a.start - b.start)
      .at(-1);
    return last && near(to.part, past(last), to.start) ? last : undefined;
  };

  const readFrom = (anchor: Span): Pick<Arranged, 'named'> & { values: Span[] } => {
    const { part } = anchor;
    const text = parts[part] ?? '';
    const found = new Map<Sought, { span: Span; named: boolean }>();
    let i = past(anchor);
    const standsHere = (s: Sought): boolean => {
      const end = i + s.text.length;
      return text.startsWith(s.text, i) && s.fits(text, i, end) && ownText(text, i, end);
    };
    const nameOf = isNew ? undefined : before([...fieldNames.values()], anchor);
    /** The field named last that has no value yet; null when two are called so. */
    let field: PermitField | null | undefined = nameOf && fieldAt(nameOf);

    // Values the message gives this record in another change, or a record of the same list.
    const known: Sought[] = [];
    for (const [other, its] of ctx.targets) {
      const same = recordId !== undefined && its.recordId === recordId && its.type === type;
      if (other !== change && same) known.push(...soughtOf(other, its.type));
    }
    for (let next = joinerAt(part, i); !isNew && next > 0; next = joinerAt(part, i)) {
      const listed = beside.get(key(part, i + next));
      const its = listed && ctx.targets.get(listed.change);
      if (!listed || !its) break;
      known.push(...soughtOf(listed.change, its.type));
      i = past(listed.span);
    }

    /** The value of this change that stands here, and whether its field is named. */
    const valueHere = (): { value: Sought; named: boolean } | null => {
      const here = wanted.filter((s) => !found.has(s) && standsHere(s));
      if (field !== undefined) {
        const value = here.find((s) => s.field === field);
        return value ? { value, named: true } : null;
      }
      const isNamedLater = (s: Sought): boolean =>
        [...fieldNames.values()].some(
          (f) => f.part === part && f.start >= i + s.text.length && fieldAt(f) === s.field,
        );
      here.sort(
        (a, b) =>
          b.text.length - a.text.length || Number(isNamedLater(a)) - Number(isNamedLater(b)),
      );
      for (const value of here) {
        const end = i + value.text.length;
        const space = /^\s+/u.exec(text.slice(end))?.[0].length ?? 0;
        const behind = space > 0 ? fieldNames.get(key(part, end + space)) : undefined;
        const named = behind !== undefined && fieldAt(behind) === value.field;
        // "5 offices" is not the number of employees.
        if (behind === undefined || named || isText(value.field)) return { value, named };
      }
      return null;
    };

    while (i < text.length && found.size < wanted.length) {
      const own = valueHere();
      if (own) {
        const end = i + own.value.text.length;
        found.set(own.value, { span: { part, start: i, end }, named: own.named });
        [i, field] = [end, undefined];
        continue;
      }
      const other = known.find(standsHere);
      if (other) {
        [i, field] = [i + other.text.length, undefined];
        continue;
      }
      // "Create customer Norr and Nord": past the new ones listed before this one.
      const listed = isNew && found.size === 0 ? beside.get(key(part, i)) : undefined;
      if (listed) {
        const from = past(listed.span);
        const next = joinerAt(part, from);
        i = from + next;
        if (next === 0 || !(wanted.some(standsHere) || beside.has(key(part, i)))) break;
        continue;
      }
      const name = fieldNames.get(key(part, i));
      const word = name ?? silent.get(key(part, i));
      if (name) field = fieldAt(name);
      if (word) i = past(word);
      else if (BETWEEN.test(text[i] ?? '')) i += 1;
      else break;
    }
    const all = wanted.flatMap((s) => found.get(s) ?? []);
    return { values: all.map(({ span }) => span), named: all.map(({ named }) => named) };
  };

  const typePlaces =
    change.type === undefined ? [] : placesOf(parts, { text: change.type, fits: wholeName });
  /** The type beside the record: "customer Acme", "this customer". */
  const typeOf = (record: Span): Span | undefined =>
    before(typePlaces, record) ??
    typePlaces.find(
      ({ part, start }) =>
        part === record.part && /^\s+$/u.test(parts[part]?.slice(record.end, start) ?? ''),
    );
  /** The words for "this" that point at something: not "after this, set …". */
  const pointers = () =>
    placesOfNames(ctx.words.this).filter(({ part, start, end }) => {
      const text = parts[part] ?? '';
      return wholeName(text, start, end) && !/^\s*[,;:]/u.test(text.slice(end));
    });
  /** Whether the last order before a place is one of this kind: "set order Acme …" makes no order. */
  const isOrdered = (anchor: Span, values: Span[]): boolean => {
    const lastOf = (kind: Change['kind']): number =>
      Math.max(
        -1,
        ...ctx.small[kind]
          .filter((s) => s.part === anchor.part && s.end <= anchor.start)
          .filter((s) => !values.some((value) => overlap(s, value)))
          .map((s) => s.start),
      );
    return lastOf(change.kind) > lastOf(isNew ? 'update' : 'create');
  };
  const anchors = isNew
    ? typePlaces
    : isThis(change)
      ? pointers()
      : placesOf(parts, { text: change.record ?? '', fits: wholeName });
  for (const anchor of anchors) {
    const ofType = isNew || change.type === undefined ? undefined : typeOf(anchor);
    if (!isNew && change.type !== undefined && !ofType) continue;
    const { values, named } = readFrom(anchor);
    if (values.length < wanted.length || !allTyped(parts, [anchor, ...values])) continue;
    if (!isOrdered(anchor, values)) continue;
    const names = [...(ofType ? [ofType] : []), ...(isThis(change) ? [] : [anchor])];
    return { spans: [...names, ...values], named };
  }
  return null;
}

/** The words of the message a change accounts for: its pieces, its names and the filler. */
function accountOf(change: Change, ctx: Reading, spans: Span[], type: Type, fields: PermitField[]) {
  const placesOfAll = (names: string[]) => names.flatMap((n) => wordPlaces(ctx.lower, foldName(n)));
  const namesOf = (some: PermitField[]) => placesOfAll(some.flatMap((f) => f.names));
  const pointers = placesOfAll(ctx.words.this);
  const own = [
    ...spans,
    ...placesOfAll(type.names),
    ...pointers,
    ...namesOf(fields),
    ...(change.kind === 'create' ? newWords(ctx, type) : []),
  ];
  /** What may come next in the sentence: another field too ("to 5 and city to Oslo"). */
  const next = [...own, ...namesOf(type.fields)];
  /** The words of the other changes ("Acme and Bosch"). */
  const others = [...ctx.places].flatMap(([other, places]) => (other === change ? [] : places));
  const filler = [...ctx.filler, ...ctx.small.update, ...ctx.small.create];
  const covers = (places: Span[], part: number, at: number): boolean =>
    places.some((s) => {
      const tail = POSSESSIVE.exec(ctx.parts[part]?.slice(s.end) ?? '')?.[0].length ?? 0;
      return s.part === part && at >= s.start && at < s.end + tail;
    });
  /**
   * Whether the words after a place, up to a punctuation mark, go on with something known: past
   * the filler comes no unknown word ("5 million", "5 and a half"), but the record of another
   * change may ("5 and Bosch's to 6").
   */
  const nextKnown = ({ part, end }: Span): boolean => {
    const rest = ctx.parts[part]?.slice(end) ?? '';
    const [run] = /^(?:\s+["'“‘([]*[\p{L}\p{M}\p{N}]+)*/u.exec(rest) ?? [''];
    let past = false;
    for (const word of run.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
      if (covers(next, part, end + word.index)) return true;
      if (past && covers(others, part, end + word.index)) return true;
      if (!covers(filler, part, end + word.index)) return false;
      past = true;
    }
    return true;
  };
  /**
   * Whether a place holds a whole name and no part of a longer one: "Acme" is not in "Acme Nordic",
   * "Smith" not in "Smith & Partners" or "Smith and Partners", "New" not in "New York". What
   * follows, past the filler, must be known, or the sentence ends; a small word may come after a
   * comma. What goes before must be known, written small or the first word of its sentence, which
   * is where a verb stands ("Mark Acme as Lost").
   */
  const isWhole = ({ part, start, end }: Span): boolean => {
    const text = ctx.parts[part] ?? '';
    const from = end + (POSSESSIVE.exec(text.slice(end))?.[0].length ?? 0);
    const tokensOf = (piece: string, offset: number) =>
      [...piece.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’]s\b)?|[^\p{L}\p{M}\p{N}]/gu)].map((token) => ({
        text: token[0],
        at: offset + token.index,
      }));
    const side = (tokens: { text: string; at: number }[], after: boolean): boolean => {
      let apart = false;
      let comma = false;
      for (const token of tokens) {
        if (/^[.!?…\n]$/u.test(token.text)) return true;
        if (/^[,;:]$/u.test(token.text)) {
          if (!after) return true;
          apart = true;
          comma = true;
        } else if (/^[\p{L}\p{M}\p{N}]/u.test(token.text)) {
          if (covers(next, part, token.at)) return true;
          // Two names side by side can be one name: something stands between those of two changes.
          if (apart && covers(others, part, token.at)) return true;
          if (covers(filler, part, token.at)) apart = true;
          else if (after) return comma && isSmall(token.text);
          else return isSmall(token.text) || SENTENCE_START.test(text.slice(0, token.at));
        } else if (!/^[\s"'“”‘’«»„()[\]{}]$/u.test(token.text)) return false;
      }
      return true;
    };
    return (
      side(tokensOf(text.slice(from), from), true) &&
      side(tokensOf(text.slice(0, start), 0).reverse(), false)
    );
  };
  return { nextKnown, isWhole };
}

/** Whether quotation marks stand around a place: the user says where the name or text ends. */
const isQuoted = ({ part, start, end }: Span, parts: readonly string[]): boolean =>
  /["'“”„‘’«»]$/u.test((parts[part] ?? '').slice(0, start)) &&
  /^["'“”‘’«»]/u.test((parts[part] ?? '').slice(end));

/**
 * Whether the name of a record is written as one. "Mark the new offer as Lost" does not mean the offer
 * that is called New: a name has a capital that does not only begin the sentence, a digit alone, an
 * "'s", or quotation marks, which is what a script without capitals needs.
 */
function isNameLike(span: Span, parts: readonly string[]): boolean {
  const text = parts[span.part] ?? '';
  const name = text.slice(span.start, span.end);
  if (isQuoted(span, parts) || POSSESSIVE.test(text.slice(span.end))) return true;
  if (!/\p{L}/u.test(name)) return true;
  const inside = SENTENCE_START.test(text.slice(0, span.start)) ? name.slice(1) : name;
  return /[\p{Lu}\p{Lt}]/u.test(inside);
}

/**
 * Whether a text of the user is taken whole: no small word beside it that could be its own first or
 * last one ("to the Hague" for "Hague", "to buy on" for "buy"). One "to" or "with" goes before it,
 * and behind it comes a mark, the end, or "and" or "with" with what goes on (`isWhole`). What a new
 * record is called stands without one: "create customer in Oslo" makes none called Oslo.
 */
function isWholeText(span: Span, named: boolean, type: Type, ctx: Reading): boolean {
  const { part, start, end } = span;
  const text = ctx.parts[part] ?? '';
  const { filler, to, with: withs, and } = ctx.small;
  const linking = [...to, ...withs];
  const endingAt = (places: Span[], at: number): Span | undefined =>
    places.find((s) => s.part === part && s.end === at);
  const spaceBefore = (at: number): number => /\s*$/u.exec(text.slice(0, at))?.index ?? at;
  const before = spaceBefore(start);
  if (isQuoted(span, ctx.parts)) return true;
  if (tooMuch(span, named, type, ctx)) return false;
  if (endingAt(filler, before)) return false;
  const link = endingAt(linking, before);
  if (link && !named) return false;
  if (link && endingAt([...linking, ...filler], spaceBefore(link.start))) return false;
  const next = end + (/^\s*/u.exec(text.slice(end))?.[0].length ?? 0);
  const goesOn = [...and, ...withs].find((s) => s.part === part && s.start === next);
  if (goesOn) return /^\s+[\p{L}\p{N}]/u.test(text.slice(goesOn.end));
  return ![...filler, ...to].some((s) => s.part === part && s.start === next);
}

/**
 * Whether a text takes words that are not its own: it begins with one that leads up to it ("to
 * customer", "called Norr"), goes on past the "and" or "with" of another field ("call and stage to
 * Lost"), or is the name of a new record and holds a small word at all ("Roof with stage Won").
 */
function tooMuch({ part, start, end }: Span, named: boolean, type: Type, ctx: Reading): boolean {
  const { parts, lower, words, small } = ctx;
  const inside = (span: Span): boolean =>
    span.part === part && span.start >= start && span.end <= end;
  const leads = [
    ...ctx.filler,
    ...smallWords(parts, lower, words.called),
    ...(named ? [] : smallWords(parts, lower, words.new)),
  ].filter(inside);
  if (leads.some((span) => !named || span.start === start)) return true;
  const text = parts[part] ?? '';
  const joins = [...small.and, ...small.with].filter(inside).map((span) => span.end);
  for (let at = text.indexOf(',', start); at >= 0 && at < end; at = text.indexOf(',', at + 1))
    joins.push(at + 1);
  return type.fields
    .flatMap((field) => field.names.flatMap((name) => wordPlaces(lower, foldName(name))))
    .filter(inside)
    .some((field) => {
      const between = (from: number): boolean => {
        const skipped = text.slice(from, field.start);
        return (
          from <= field.start &&
          skipped.split(/\s+/u).every((word) => word === '' || words.filler.includes(word))
        );
      };
      return !named || joins.some(between);
    });
}

const isText = ({ type }: PermitField): boolean => type === 'text' || type === 'longText';
const isNamed = ({ type }: PermitField): boolean => type === 'reference' || type === 'user';

/**
 * Whether each value can only go to the field the model gave it: the message names that field for it
 * (`arrange`), by a name no other has. Two kinds need no name: an option no other field could take
 * ("mark Acme as Lost"), and what a new record is called (`label`).
 */
function fieldsFit(
  change: Change,
  { fields, named, type }: { fields: PermitField[]; named: boolean[]; type: Type },
  opts: PermitOptions,
): boolean {
  const couldTake = (field: PermitField, piece: string, given: PermitField): boolean => {
    if (isText(field)) return false;
    if (!isNamed(field)) return storedValue(field, piece, opts.names) !== null;
    const of = field.type === 'user' ? 'person' : (field.targetTypeId ?? '');
    const found = opts.names.get(nameKey(of, piece));
    // The name of a person nobody looked up may well be that of a record too.
    return found ? found.kind !== 'none' : isNamed(given);
  };
  const unnamed = fields.flatMap((field, i) =>
    named[i] ? [] : [{ field, piece: change.values[i]?.piece ?? '' }],
  );
  return unnamed.every(
    ({ field, piece }) =>
      (change.kind === 'create' && isText(field) && field.id === type.label) ||
      (field.type === 'choice' &&
        !type.fields.some((other) => other !== field && couldTake(other, piece, field))),
  );
}

/** The most characters of a piece that is looked up as the name of a record. */
const LOOKUP_MAX = 200;
/** The texts of a new record that could be its name; a record may have that name already. */
const namesOfNew = (type: Type, values: Change['values']): string[] =>
  values.flatMap(({ field: given, piece }) => {
    const field = fieldOf(type, given);
    return field && isText(field) && piece.trim().length <= LOOKUP_MAX ? [piece] : [];
  });

/** A change that is permitted, and the words of the message that are its own. */
interface Read {
  change: Change;
  result: PermitChange;
  words: Span[];
}

function readChange(change: Change, opts: PermitOptions, ctx: Reading): Read | null {
  const target = targetOf(change, opts);
  if (!target || change.values.length === 0) return null;
  const { type, recordId } = target;

  const fields: PermitField[] = [];
  const values: PermitChange['values'] = [];
  for (const { field: given, piece } of change.values) {
    const field = fieldOf(type, given);
    if (!field || fields.includes(field)) return null;
    const value = storedValue(field, piece, opts.names);
    if (value === null) return null;
    fields.push(field);
    values.push({ fieldId: field.id, value });
  }
  if (!typesFit(change, type, fields, ctx)) return null;

  const arranged = arrange(change, target, ctx);
  if (!arranged) return null;
  const { spans, named } = arranged;
  const account = accountOf(change, ctx, spans, type, fields);
  const ofValues = spans.slice(-fields.length);
  if (isThis(change)) {
    // Clause 5.7 of docs/contracts/permissions.md: the record too stands in the message, here as a
    // word for "this" (`arrange`). A pasted text can be what it points at.
    if (ctx.parts.some((text) => text.includes(FOREIGN))) return null;
  } else if (change.record !== undefined) {
    // "set status to Lost": a record that is called "Status" is not what the words name.
    const place = spans[spans.length - fields.length - 1] as Span;
    const others = [...type.fields.flatMap((f) => f.names), ...Object.values(ctx.words).flat()];
    if (hasName(others, change.record) && !isQuoted(place, ctx.parts)) return null;
    if (!isNameLike(place, ctx.parts) || !account.isWhole(place)) return null;
  }
  if (!fieldsFit(change, { fields, named, type }, opts)) return null;
  if (change.kind === 'create') {
    // "Set project Roof to Lost" is no new project while there is one of that name.
    const taken = namesOfNew(type, change.values).some(
      (name) => opts.names.get(nameKey(type.id, name))?.kind !== 'none',
    );
    if (taken) return null;
  }
  for (const [i, field] of fields.entries()) {
    const span = ofValues[i] as Span;
    if ((isText(field) || isNamed(field)) && !account.isWhole(span)) return null;
    if (isText(field) && !isWholeText(span, named[i] === true, type, ctx)) return null;
    // "Not lost" and "Lost" can both be options.
    const longer = (field.options ?? []).flatMap((o) => o.names).map(foldName);
    const inLonger = longer
      .filter((name) => name.length > span.end - span.start)
      .some((name) => wordPlaces(ctx.lower, name).some((at) => overlap(at, span)));
    if (field.type === 'choice' && inLonger) return null;
    // "5 million", "5 kg", "5 EUR per person": a word nobody knows after it can change what it says.
    if (['number', 'money'].includes(field.type) && !account.nextKnown(span)) return null;
  }
  const placesOfAll = (names: string[]) => names.flatMap((n) => wordPlaces(ctx.lower, foldName(n)));
  const isNew = change.kind === 'create';
  const words = [
    ...spans,
    ...placesOfAll(type.names),
    ...placesOfAll(fields.flatMap((f) => f.names)),
    ...ctx.small[change.kind],
    ...(isThis(change) ? placesOfAll(ctx.words.this) : []),
    ...(isNew ? newWords(ctx, type) : []),
  ];
  const { kind } = change;
  const result = { kind, typeId: type.id, ...(recordId && { recordId }), values, used: false };
  return { change, result, words };
}

/** What may stand beside the words: no question mark, and no sign that strikes out or compares. */
const MARK = /[.,:!'"“”‘’«»„()\uFFFC]|[^\S\ufeff]/u;

/** Whether every word the user typed belongs to one of the changes, or says nothing by itself. */
function everyWord(ctx: Reading, read: readonly Read[]): boolean {
  const known = [...ctx.filler, ...read.flatMap(({ words }) => words)];
  return ctx.parts.every((text, part) => {
    const here = known.filter((s) => s.part === part);
    for (let i = 0; i < text.length; ) {
      const at = i;
      const end = Math.max(0, ...here.filter((s) => s.start <= at && s.end > at).map((s) => s.end));
      if (end > 0) i = end + (POSSESSIVE.exec(text.slice(end))?.[0].length ?? 0);
      else if (MARK.test(text[i] ?? '')) i += 1;
      else return false;
    }
    return true;
  });
}

/** The parts to read; null without any, or with too much text. */
function partsOf(typed: readonly string[]): string[] | null {
  const parts = typed.filter((part) => part.trim() !== '');
  const length = typed.reduce((sum, part) => sum + part.replaceAll(FOREIGN, '').length, 0);
  return parts.length === 0 || length > TYPED_MAX ? null : parts;
}

/**
 * The names a permit needs to know of, by type id or `person`, each once: the caller resolves them
 * (`resolveNames`). A name that does not stand in the message is not among them.
 */
export function namesIn(answer: unknown, opts: PermitWords): { of: string; name: string }[] {
  const parts = partsOf(opts.typed);
  const parsed = PermitAnswer.safeParse(answer);
  if (!parts || !parsed.success) return [];
  const { types } = opts.schema;
  const stands = (text: string, fits: Fits) => placesOf(parts, { text, fits }).length > 0;
  const wanted = new Map<string, { of: string; name: string }>();
  const want = (of: string, name: string) =>
    wanted.set(nameKey(of, name), { of, name: name.trim() });

  for (const change of parsed.data.changes) {
    const { record, values } = change;
    const given = change.type === undefined ? null : namedType(opts.schema, change.type);
    const named = record !== undefined && !isThis(change);
    if (change.type !== undefined && !(given && stands(change.type, wholeName))) continue;
    if (change.kind === 'create' ? !given || record !== undefined : record === undefined) continue;
    if (named && !stands(record, wholeName)) continue;
    if (!values.every(({ piece }) => stands(piece, whole))) continue;
    const among = given ? [given] : named ? types : types.filter((t) => t.id === opts.place.typeId);
    for (const type of among) {
      if (named) want(type.id, record);
      if (change.kind === 'create')
        for (const name of namesOfNew(type, values)) want(type.id, name);
      for (const { field: name, piece } of values) {
        const field = fieldOf(type, name);
        if (field?.type === 'user') want('person', piece);
        if (field?.type !== 'reference') continue;
        if (types.some((t) => t.id === field.targetTypeId)) want(field.targetTypeId ?? '', piece);
      }
    }
  }
  return [...wanted.values()];
}

/** Whether the message holds every piece of a change that gives its type, and a value at least. */
function standsIn(parts: string[], schema: PermitSchema, change: Change): boolean {
  if (change.type === undefined || change.values.length === 0) return false;
  return claim(parts, piecesOf(change, namedType(schema, change.type))) !== null;
}

/**
 * Whether the message has words enough for these changes together: a word that names a type or a
 * record, or that is a value, is nothing else in another change. Changes may share the name of
 * their type or record, and updates of several records the value of one field ("set Acme and Bosch
 * to Lost"); a new record has values of its own, so "create project Roof" is one project however
 * often the model lists it.
 */
function wordsSuffice(parts: string[], changes: { change: Change; type: Type | null }[]): boolean {
  const pieces = new Map<string, Piece>();
  for (const [i, { change, type }] of changes.entries()) {
    const all = piecesOf(change, type);
    const names = all.length - change.values.length;
    for (const [k, piece] of all.entries()) {
      const value = change.values[k - names];
      let use = k === 0 && change.type !== undefined ? 'type' : 'record';
      if (value) use = change.kind === 'create' ? `${i} ${k}` : useOf(type, value.field);
      pieces.set(JSON.stringify([use, piece.text.trim()]), piece);
    }
  }
  return claim(parts, [...pieces.values()]) !== null;
}

/** What tells the fields of a type apart and is the same for fields of one name in two types. */
function useOf(type: Type | null, given: string): string {
  const field = type && fieldOf(type, given);
  if (!field) return `field ${given}`;
  const name = foldName(field.names[0] ?? field.id);
  const twins = type.fields.filter((f) => hasName(f.names.slice(0, 1), name));
  return `field ${name} ${twins.indexOf(field)}`;
}

/** The fields of a record a change gives, for finding two that give the same one. */
const givenOf = (typeId: string, recordId: string | undefined, fieldIds: string[]): string[] =>
  recordId === undefined ? [] : fieldIds.map((id) => `${typeId} ${recordId} ${id}`);

/** Whether one field of one record is given twice, also by a change that was dropped (`dropped`). */
function givesTwice(read: PermitChange[], dropped: string[]): boolean {
  const keys = read.flatMap(({ typeId, recordId, values }) =>
    givenOf(
      typeId,
      recordId,
      values.map((v) => v.fieldId),
    ),
  );
  return new Set([...keys, ...dropped]).size < keys.length + new Set(dropped).size;
}

/** The changes the user's own words name literally; null when there is none. */
export function readPermit(answer: unknown, opts: PermitOptions): Permit | null {
  const parts = partsOf(opts.typed);
  const parsed = PermitAnswer.safeParse(answer);
  if (!parts || !parsed.success) return null;
  // One language for the whole message: "die" is nothing in German and something in English.
  const [permit, ...more] = LANGUAGES.flatMap(
    (words) => readIn(words, parts, parsed.data.changes, opts) ?? [],
  );
  const same = more.every((other) => JSON.stringify(other) === JSON.stringify(permit));
  return permit && same ? permit : null;
}

function readIn(
  words: Words,
  parts: string[],
  changes: Change[],
  opts: PermitOptions,
): Permit | null {
  const { schema } = opts;
  const standing = changes.filter((change) => standsIn(parts, schema, change));
  const placed = changes.flatMap((change) => {
    const target = targetOf(change, opts);
    const spans = target && claim(parts, piecesOf(change, target.type));
    return spans ? [[change, spans] as const] : [];
  });
  const lower = parts.map(lowerInPlace);
  const placesOfWords = (key: keyof Words): Span[] => smallWords(parts, lower, words[key]);
  const small = {
    filler: placesOfWords('filler'),
    to: placesOfWords('to'),
    with: placesOfWords('with'),
    and: placesOfWords('and'),
    update: placesOfWords('update'),
    create: placesOfWords('create'),
  };
  const ctx: Reading = {
    parts,
    places: new Map(placed),
    targets: new Map(
      changes.flatMap((change) => {
        const target = targetOf(change, opts);
        return target ? [[change, target] as const] : [];
      }),
    ),
    lower,
    words,
    small,
    filler: [...small.filler, ...small.to, ...small.with, ...small.and],
    typeNames: typeNamesIn(parts, schema),
    givenNames: new Set(standing.map((c) => plain(c.type ?? '').trim())),
  };
  const read = changes.flatMap((change) => readChange(change, opts, ctx) ?? []);
  if (!everyWord(ctx, read)) return null;
  // A dropped change whose pieces all stand in the message still takes its words: the message
  // does not say which of the two is right.
  const kept = new Set(read.map(({ change }) => change));
  const counted = changes
    .filter((change) => kept.has(change) || standing.includes(change) || ctx.places.has(change))
    .map((change) => ({
      change,
      type: targetOf(change, opts)?.type ?? namedType(schema, change.type ?? ''),
    }));
  if (!wordsSuffice(parts, counted)) return null;
  const points = words.this.some((word) => wordPlaces(lower, word).length > 0);
  const dropped = [...ctx.targets].flatMap(([change, { type, recordId }]) =>
    kept.has(change) || !ctx.places.has(change) || (isThis(change) && !points)
      ? []
      : givenOf(
          type.id,
          recordId,
          soughtOf(change, type).map(({ field }) => field.id),
        ),
  );
  const result = read.map((r) => r.result);
  if (result.length === 0 || givesTwice(result, dropped)) return null;
  return { source: 'words', changes: result };
}
