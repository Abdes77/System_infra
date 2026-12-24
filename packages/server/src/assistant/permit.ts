// What the user's own message allows to be saved without asking (docs/design/part-46.md D6). A
// model points at pieces of the message; this file checks every piece against the words the user
// typed or spoke, and the model's word counts for nothing beyond the pointing. One bad piece drops
// its whole change, and a dropped change is asked: in doubt nothing is read into the words.
// Pure: names of records and people are looked up by the caller (`namesIn`, then `./resolve.ts`).
import { currencyDigits, isCurrency } from '@erp/money';
import type { FieldTypeKey, Values } from '@erp/records';
import { normalizeValue } from '@erp/records/model';
import { z } from 'zod';
import type { Permit } from './rules/types.ts';
import { assistantText } from './text.ts';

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
 * a space, a mark stands: "5" typed before a pasted "000" is no 5. Ranges that touch are one part;
 * ranges that overlap, are out of order or lie outside the text give no part at all.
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
    const start = before === '' ? '' : FOREIGN + (/\s$/u.exec(before)?.[0] ?? '');
    const end = after === '' ? '' : (/^\s/u.exec(after)?.[0] ?? '') + FOREIGN;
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

/** A list of the catalog, `assistant:words.<key>`: words with commas between them. */
const wordList = (key: 'this' | 'filler' | 'minus'): string[] =>
  assistantText(`assistant.words.${key}`).split(',').map(foldName);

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
    !wordList('minus').includes(foldName(wordBefore))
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
function targetOf(change: Change, opts: PermitOptions): { type: Type; recordId?: string } | null {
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
}

/** Small as written: a word in capitals, a number or a script without them may be part of a name. */
const isSmall = (word: string): boolean => /^\p{Ll}/u.test(word);
/** Whether a sentence begins after this text. */
const SENTENCE_START = /(?:^|[.!?\n])\s*$/u;

/** The words of the message a change accounts for: its pieces, its names and the filler. */
function accountOf(change: Change, ctx: Reading, spans: Span[], type: Type, fields: PermitField[]) {
  const placesOfAll = (names: string[]) => names.flatMap((n) => wordPlaces(ctx.lower, foldName(n)));
  const namesOf = (some: PermitField[]) => placesOfAll(some.flatMap((f) => f.names));
  const pointers = placesOfAll(wordList('this'));
  const own = [...spans, ...placesOfAll(type.names), ...pointers, ...namesOf(fields)];
  /** What may come next in the sentence: another field too ("to 5 and city to Oslo"). */
  const next = [...own, ...namesOf(type.fields)];
  /** The words of the other changes ("Acme and Bosch"). */
  const others = [...ctx.places].flatMap(([other, places]) => (other === change ? [] : places));
  // "Mark's", "for Can": a name can be spelled like a filler. So a filler is written small, unless a
  // sentence starts with it, and nothing is its own.
  const filler = placesOfAll(wordList('filler')).filter(({ part, start, end }) => {
    const text = ctx.parts[part] ?? '';
    const small = text.slice(start, end) === ctx.lower[part]?.slice(start, end);
    return (
      (small || SENTENCE_START.test(text.slice(0, start))) && !POSSESSIVE.test(text.slice(end))
    );
  });
  const covers = (places: Span[], part: number, at: number): boolean =>
    places.some((s) => {
      const tail = POSSESSIVE.exec(ctx.parts[part]?.slice(s.end) ?? '')?.[0].length ?? 0;
      return s.part === part && at >= s.start && at < s.end + tail;
    });
  /**
   * Whether the words after a place, up to a punctuation mark, go on with something known: past
   * the filler comes no unknown word ("5 million", "5 and a half").
   */
  const nextKnown = ({ part, end }: Span): boolean => {
    const rest = ctx.parts[part]?.slice(end) ?? '';
    const [run] = /^(?:\s+["'“‘([]*[\p{L}\p{M}\p{N}]+)*/u.exec(rest) ?? [''];
    for (const word of run.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
      if (covers(next, part, end + word.index)) return true;
      if (!covers(filler, part, end + word.index)) return false;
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
  /**
   * Whether no word is left that could name another record than the open one: each is known or
   * small, or the verb before "this" ("Mark this as Lost"), and all was typed.
   */
  const namesNoOther = (): boolean =>
    ctx.parts.every(
      (text, part) =>
        !text.includes(FOREIGN) &&
        [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].every(({ 0: word, index }) => {
          if (isSmall(word) || covers([...next, ...filler], part, index)) return true;
          const then = /^\s+/u.exec(text.slice(index + word.length))?.[0].length ?? 0;
          const points = covers(pointers, part, index + word.length + then);
          return then > 0 && points && SENTENCE_START.test(text.slice(0, index));
        }),
    );
  return { nextKnown, isWhole, namesNoOther };
}

/**
 * Whether the words mean the open record: a word for "this" (clause 5.7 of
 * docs/contracts/permissions.md: the record too stands in the message) that stands for no value and
 * is not the "this" of another word ("this week"), and no word that could name another record.
 */
function meansOpen(ctx: Reading, spans: Span[], account: ReturnType<typeof accountOf>): boolean {
  const pointed = wordList('this')
    .flatMap((word) => wordPlaces(ctx.lower, word))
    .some((span) => {
      const text = ctx.parts[span.part] ?? '';
      const free = !spans.some((other) => overlap(span, other));
      return free && wholeName(text, span.start, span.end) && account.nextKnown(span);
    });
  return pointed && account.namesNoOther();
}

const isText = ({ type }: PermitField): boolean => type === 'text' || type === 'longText';
const isNamed = ({ type }: PermitField): boolean => type === 'reference' || type === 'user';

/**
 * Whether each value can only go to the field the model gave it: the message names that field, by a
 * name no other has, or no other field could take the piece. A text fits everywhere, so its field
 * is named; only a new record may have one that is not, which is what it is called.
 */
function fieldsFit(
  change: Change,
  { fields, spans, type }: { fields: PermitField[]; spans: Span[]; type: Type },
  opts: PermitOptions,
  ctx: Reading,
): boolean {
  const inWords = (field: PermitField): boolean =>
    field.names.some(
      (name) =>
        type.fields.every((other) => other === field || !hasName(other.names, name)) &&
        wordPlaces(ctx.lower, foldName(name)).some((at) => !spans.some((s) => overlap(at, s))),
    );
  const couldTake = (field: PermitField, piece: string, given: PermitField): boolean => {
    if (isText(field)) return false;
    if (!isNamed(field)) return storedValue(field, piece, opts.names) !== null;
    const of = field.type === 'user' ? 'person' : (field.targetTypeId ?? '');
    const found = opts.names.get(nameKey(of, piece));
    // The name of a person nobody looked up may well be that of a record too.
    return found ? found.kind !== 'none' : isNamed(given);
  };
  const unnamed = fields.flatMap((field, i) =>
    inWords(field) ? [] : [{ field, piece: change.values[i]?.piece ?? '' }],
  );
  const texts = unnamed.filter(({ field }) => isText(field));
  if (texts.length > (change.kind === 'create' ? 1 : 0)) return false;
  return unnamed.every(
    ({ field, piece }) =>
      isText(field) ||
      !type.fields.some((other) => other !== field && couldTake(other, piece, field)),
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

function readChange(change: Change, opts: PermitOptions, ctx: Reading): PermitChange | null {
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

  const spans = claim(ctx.parts, piecesOf(change, type));
  if (!spans) return null;
  const account = accountOf(change, ctx, spans, type, fields);
  const ofValues = spans.slice(-fields.length);
  if (isThis(change)) {
    if (!meansOpen(ctx, spans, account)) return null;
  } else if (change.record !== undefined) {
    // "set status to Lost": a record that is called "Status" is not what the words name.
    const { record } = change;
    if (hasName([...type.fields.flatMap((f) => f.names), ...wordList('filler')], record))
      return null;
    if (!account.isWhole(spans[spans.length - fields.length - 1] as Span)) return null;
  }
  if (!fieldsFit(change, { fields, spans: ofValues, type }, opts, ctx)) return null;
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
    // "Not lost" and "Lost" can both be options.
    const longer = (field.options ?? []).flatMap((o) => o.names).map(foldName);
    const inLonger = longer
      .filter((name) => name.length > span.end - span.start)
      .some((name) => wordPlaces(ctx.lower, name).some((at) => overlap(at, span)));
    if (field.type === 'choice' && inLonger) return null;
    // "5 million", "5 kg": a word nobody knows after the digits can change what they say.
    const inDigits = /\d$/.test(ctx.parts[span.part]?.slice(span.start, span.end) ?? '');
    if (!['number', 'money'].includes(field.type) || !inDigits) continue;
    if (!account.nextKnown(span)) return null;
  }
  return { kind: change.kind, typeId: type.id, ...(recordId && { recordId }), values, used: false };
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

/** Without the changes that give one field of one record twice. */
function withoutTwice(read: PermitChange[]): PermitChange[] {
  const keysOf = ({ typeId, recordId, values }: PermitChange) =>
    recordId === undefined ? [] : values.map((v) => `${typeId} ${recordId} ${v.fieldId}`);
  const count = new Map<string, number>();
  for (const key of read.flatMap(keysOf)) count.set(key, (count.get(key) ?? 0) + 1);
  return read.filter((change) => keysOf(change).every((key) => count.get(key) === 1));
}

/** The changes the user's own words name literally; null when there is none. */
export function readPermit(answer: unknown, opts: PermitOptions): Permit | null {
  const parts = partsOf(opts.typed);
  const parsed = PermitAnswer.safeParse(answer);
  if (!parts || !parsed.success) return null;
  const { changes } = parsed.data;
  const { schema } = opts;
  const standing = changes.filter((change) => standsIn(parts, schema, change));
  const placed = changes.flatMap((change) => {
    const target = targetOf(change, opts);
    const spans = target && claim(parts, piecesOf(change, target.type));
    return spans ? [[change, spans] as const] : [];
  });
  const ctx: Reading = {
    parts,
    places: new Map(placed),
    lower: parts.map(lowerInPlace),
    typeNames: typeNamesIn(parts, schema),
    givenNames: new Set(standing.map((c) => plain(c.type ?? '').trim())),
  };
  const read = changes.flatMap((change) => {
    const result = readChange(change, opts, ctx);
    return result ? [{ change, result }] : [];
  });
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
  const result = withoutTwice(read.map((r) => r.result));
  return result.length === 0 ? null : { source: 'words', changes: result };
}
