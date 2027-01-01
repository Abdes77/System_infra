// What the user's own message allows to be saved without asking (docs/design/part-46.md D6). A
// permit comes out only when the whole text the user typed is one sentence of the closed table
// `./permit-forms.ts`. Code reads the sentence: what a word is follows from where it stands. The
// model's answer is no more than a second reader, who must say exactly the same. One message, one
// change: a second sentence or line, a question mark, pasted text, any word that is left over, or
// two ways to read the sentence give no permit, and the change is asked.
// Pure: names of records and people are looked up by the caller (`namesIn`, then `./resolve.ts`).
import { currencyDigits, isCurrency } from '@erp/money';
import type { FieldTypeKey, Values } from '@erp/records';
import { normalizeValue } from '@erp/records/model';
import { z } from 'zod';
import { type LanguageForms, PERMIT_FORMS } from './permit-forms.ts';
import type { Permit } from './rules/types.ts';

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
    /** Every field the user may read, also one they may not write: it can be the one that is meant. */
    fields: PermitField[];
    /** The id of the text field a record is called by; without it no new record is permitted. */
    label?: string;
  }[];
}
export interface PermitField {
  id: string;
  names: string[];
  type: FieldTypeKey;
  options?: { id: string; names: string[] }[];
  targetTypeId?: string;
  /**
   * The user may read it and not write it, or the store fills it itself (`filled` of `CardType`, a
   * number it gives): a sentence that could mean it is asked.
   */
  readOnly?: boolean;
}

/** Who or what has a name: nobody, exactly one, or it cannot be said. */
export type NameResult = { kind: 'none' } | { kind: 'one'; id: string } | { kind: 'unclear' };

/** A name to look up: of a type (its id), of a `person`, an `orgUnit` or a `legalEntity`. */
export interface WantedName {
  of: string;
  name: string;
  /**
   * It stands in quotation marks wherever the message has it, so it is meant as it stands. Without
   * them the user can mean the one that is called so with a word more, and `resolveNames` answers
   * `unclear` when there is one: who leaves this out is asked more often, never less. A new name does
   * not say it: no record may have it at all.
   */
  quoted?: true;
}

export interface PermitWords {
  /**
   * The parts of this message the user typed or spoke, made with `typedParts`: a part says itself
   * where text of another origin goes on. Only a message that is one such part is read.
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

/** An honest sentence is read in fewer than ten ways; one that has more than these is asked. */
const READINGS_MAX = 50;
/** The most stretches of words tried in the places of the forms; an order needs a few hundred. */
const STEPS_MAX = 5000;
/** The most names looked up for one message: one that needs more is asked, and none is. */
export const NAMES_MAX = 200;

/** Stands in a part where text begins that the user did not type (U+FFFC, object replacement). */
const FOREIGN = '\uFFFC';

/**
 * The parts of `text` that the user typed or spoke, by the ranges the browser gave (`from`
 * included, `to` not), for `PermitWords.typed`. Where other text follows or goes before, a mark
 * stands, and a message with a mark is asked. Ranges that touch are one part; ranges that overlap,
 * are out of order or lie outside the text give no part at all.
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
    const before = from > (parts[i - 1]?.to ?? 0) ? FOREIGN : '';
    const after = to < (parts[i + 1]?.from ?? text.length) ? FOREIGN : '';
    return before + text.slice(from, to) + after;
  });
}

type Change = PermitAnswer['changes'][number];
type Type = PermitSchema['types'][number];
type PermitChange = Permit['changes'][number];

/** A name as names are compared: case and outer spaces aside. */
export const foldName = (name: string): string => name.trim().toLowerCase();

/** The key of a name in the map of `readPermit`: names are looked up by type (or person). */
export const nameKey = (of: string, name: string): string => `${of}:${foldName(name)}`;

/**
 * Words as they look: "Acme AB" with a no-break space, two spaces, wide letters or a character
 * nobody sees. Words of the table and of the schema are compared so, and two of one look are two
 * that can be meant.
 */
export const lookOf = (text: string): string =>
  text
    .normalize('NFKC')
    .replace(/[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu, '')
    .trim()
    .replace(/\s+/gu, ' ')
    .toLowerCase();

/**
 * How a word may be typed: as it is, and in Arabic without the marks that few people type ("غيّر"
 * or "غير", "إلى" or "الى"). Not the other way round: a mark that is typed and that the word does
 * not have makes another word ("أجعل" is "I make", "اجعل" is "make").
 */
const spellingsOf = (word: string): string[] => {
  const bare = lookOf(word).replace(/[\u064B-\u0652]/gu, '');
  return [lookOf(word), bare, bare.replace(/[أإآ]/gu, 'ا')];
};
const isSame = (name: string, typed: string): boolean => spellingsOf(name).includes(lookOf(typed));

// ---------- the forms ----------

/** A word of a form, in its spellings, or a place: `{record}`. */
type Atom = { words: string[] } | { slot: string };
/** One of these, each a row of words and places; the empty one for what may be left out. */
type Item = Atom[][];
type Form = { kind: Change['kind']; items: Item[] };
type Language = Omit<LanguageForms, 'update' | 'create' | 'everyday'> & { forms: Form[] };

const atomsOf = (text: string): Atom[] =>
  text
    .split(' ')
    .map((part) =>
      part.startsWith('{') ? { slot: part.slice(1, -1) } : { words: spellingsOf(part) },
    );

/** `[a|b c] {record} to` as its items. */
const itemsOf = (form: string): Item[] =>
  (form.match(/\[[^\]]*\]|\([^)]*\)|\S+/gu) ?? []).map((part) => {
    if (!/^[[(]/.test(part)) return [atomsOf(part)];
    const given = part.slice(1, -1).split('|').map(atomsOf);
    return part.startsWith('[') ? [...given, []] : given;
  });

const LANGUAGES: readonly Language[] = Object.values(PERMIT_FORMS).map(
  ({ update, create, everyday: _, ...more }) => ({
    ...more,
    forms: [
      ...update.map((form) => ({ kind: 'update' as const, items: itemsOf(form) })),
      ...create.map((form) => ({ kind: 'create' as const, items: itemsOf(form) })),
    ],
  }),
);

/** The words of the forms and of every day, of all languages: a name that holds one is quoted. */
const COMMON: ReadonlySet<string> = new Set([
  ...LANGUAGES.flatMap(({ forms }) => forms)
    .flatMap(({ items }) => items.flat(2))
    .flatMap((atom) => ('words' in atom ? atom.words : [])),
  ...Object.values(PERMIT_FORMS)
    .flatMap(({ everyday, please, this: open }) => [...everyday.split(','), ...please, ...open])
    .flatMap((words) => words.split(' ').flatMap(spellingsOf)),
]);

// ---------- the words of a message ----------

/** A word of the message, or a stretch in quotation marks without them. */
interface Token {
  text: string;
  quoted: boolean;
  /**
   * The last word read the other way: with the mark behind it, or without. "Inc." can end with
   * the point or the sentence can.
   */
  other?: string;
}

const CLOSING: Readonly<Record<string, string>> = {
  '"': '"',
  '“': '”',
  '”': '”',
  '„': '“”',
  '«': '»',
  '»': '«',
};
const QUOTE = /["“”„«»‟″〝〞〟＂‹›]/u;
/** More words than any order needs. */
const TOKENS_MAX = 40;

/**
 * The words of the one sentence the user typed; null when it is not one typed text on one line, or
 * holds a quotation mark that does not enclose a whole word or stretch. One full stop or
 * exclamation mark may end it, but not behind a digit, where it may belong to a number.
 */
function tokensOf(typed: readonly string[]): Token[] | null {
  const [part, ...others] = typed.filter((each) => each.trim() !== '');
  if (part === undefined || others.length > 0 || part.includes(FOREIGN)) return null;
  const whole = part.trim();
  const text = whole.replace(/(?<=[^\p{N}.!])[.!]$/u, '');
  // A line break, a character nobody sees, or a question, also one that an address could hold.
  if (/(?![ \u00a0\t])[\p{Cc}\p{Cf}\p{Z}\p{Default_Ignorable_Code_Point}]|[?؟]$/u.test(text))
    return null;
  const tokens: Token[] = [];
  let at = 0;
  while (at < text.length) {
    const start = text.slice(at);
    const closing = CLOSING[start[0] ?? ''];
    const quoted = closing !== undefined;
    let end = 1;
    while (
      end < start.length &&
      !(quoted ? closing.includes(start[end] ?? '') : /\s/.test(start[end] ?? ''))
    ) {
      end += 1;
    }
    if (quoted && end === start.length) return null;
    const word = start.slice(0, quoted ? end + 1 : end);
    const inner = quoted ? word.slice(1, -1) : word;
    if (inner === '' || inner !== inner.trim() || QUOTE.test(inner)) return null;
    const space = /^\s+/u.exec(start.slice(word.length))?.[0] ?? '';
    at += word.length + space.length;
    if (space === '' && at < text.length) return null;
    tokens.push({ text: inner, quoted });
  }
  const last = tokens.at(-1);
  if (last && !last.quoted && /[.!]$/.test(whole)) {
    last.other = text === whole ? last.text.slice(0, -1) : last.text + whole.slice(-1);
  }
  return tokens.length > TOKENS_MAX ? null : tokens;
}

// ---------- the sentence as a form ----------

/** What stood in the places of a form, as it was typed. */
interface Found {
  places: Places;
  kind: Change['kind'];
  type?: string;
  field?: string;
  record?: Token;
  isThis?: true;
  option?: true;
  value?: Token;
  /** The first word of the order, which has a capital in any sentence. */
  first: Token | undefined;
  /** What else has a capital that no plain sentence gives it. */
  capitals: readonly ('word' | 'type' | 'field')[];
}

/**
 * The names that a typed word of a type or a field can stand for, as `spellingsOf` gives them:
 * without what the language puts behind a name, and with its article or without.
 */
function basesOf(typed: string, { ends, article }: Language): string[] {
  const text = lookOf(typed);
  const starts = ends.flatMap((end) =>
    text.endsWith(end) ? [text.slice(0, text.length - end.length)] : [],
  );
  if (!article) return starts;
  return starts.flatMap((start) => {
    const bare = start.startsWith(article) ? start.slice(article.length) : start;
    return [...new Set([start, bare])].flatMap((each) =>
      each.startsWith(article) ? [article + each] : [each, article + each],
    );
  });
}
const isShapeOf = (name: string, typed: string, language: Language): boolean => {
  const names = spellingsOf(name);
  return basesOf(typed, language).some((base) => names.includes(base));
};

type FieldsByType = ReadonlyMap<Type, readonly PermitField[]>;
/** What is called so in the schema, by the spellings of its names. */
interface Index {
  types: ReadonlyMap<string, readonly Type[]>;
  fields: ReadonlyMap<string, FieldsByType>;
  /** The fields that have an option of the name. */
  options: ReadonlyMap<string, FieldsByType>;
  ids: ReadonlySet<string>;
  /** The types, people or units whose names can be a value of a type, each once. */
  links: ReadonlyMap<Type, readonly string[]>;
}
/** Made once for a schema, which is not changed after it was given here. */
const INDEX = new WeakMap<PermitSchema, Index>();
function indexOf(schema: PermitSchema): Index {
  const made = INDEX.get(schema);
  if (made) return made;
  // Many types have fields of the same names.
  const spelled = new Map<string, string[]>();
  const spell = (names: readonly string[]): Set<string> =>
    new Set(
      names.flatMap((name) => {
        const known = spelled.get(name) ?? [...new Set(spellingsOf(name))];
        spelled.set(name, known);
        return known;
      }),
    );
  const types = new Map<string, Type[]>();
  const fields = new Map<string, Map<Type, PermitField[]>>();
  const options = new Map<string, Map<Type, PermitField[]>>();
  const links = new Map<Type, string[]>();
  const ids = new Set(schema.types.map((type) => type.id));
  const add = (
    to: Map<string, Map<Type, PermitField[]>>,
    names: Set<string>,
    type: Type,
    field: PermitField,
  ) => {
    for (const name of names) {
      const byType = to.get(name) ?? new Map<Type, PermitField[]>();
      to.set(name, byType);
      const some = byType.get(type);
      if (some) some.push(field);
      else byType.set(type, [field]);
    }
  };
  for (const type of schema.types) {
    for (const name of spell(type.names)) types.set(name, [...(types.get(name) ?? []), type]);
    const targets = new Set<string>();
    for (const field of type.fields) {
      add(fields, spell(field.names), type, field);
      if (field.options) add(options, spell(field.options.flatMap((o) => o.names)), type, field);
      const of = targetOf(field, ids);
      if (of !== null) targets.add(of);
    }
    links.set(type, [...targets]);
  }
  const index = { types, fields, options, ids, links };
  INDEX.set(schema, index);
  return index;
}

/** The language of a way to read the sentence, and the names that can stand in it. */
interface Places {
  language: Language;
  index: Index;
}
const isType = (typed: string, { language, index }: Places): boolean =>
  basesOf(typed, language).some((base) => index.types.has(base));
const isField = (typed: string, { language, index }: Places): boolean =>
  basesOf(typed, language).some((base) => index.fields.has(base));
const isOption = (typed: string, { index }: Places): boolean => index.options.has(lookOf(typed));
/** The fields of `type` that a typed word names. */
const fieldsNamed = (typed: string, type: Type, { language, index }: Places): PermitField[] => [
  ...new Set(basesOf(typed, language).flatMap((base) => index.fields.get(base)?.get(type) ?? [])),
];
/** The words of a name alone and every row of them. */
function stretchesOf(text: string): string[] {
  const words = text.split(' ');
  return words.flatMap((_, from) =>
    words.slice(from).map((_, more) => words.slice(from, from + more + 1).join(' ')),
  );
}

/**
 * Whether words are surely a name: in quotation marks always; without them only words of a script
 * with capitals, each written with one or a digit, none a common one and none the name of a type
 * ("Acme Order" is also the order Acme), that together are no name of the schema. A word typed
 * small may belong to the sentence ("move the order Acme back to Lost"), also behind a type, and no
 * list holds all of those. Others can be a name too ("The Hub"): a record that has it is a second
 * one to mean, and never the one changed.
 */
const isName = ({ text, quoted }: Token, places: Places): boolean =>
  quoted ||
  (/\p{L}/u.test(text) &&
    text
      .split(' ')
      .every(
        (word) =>
          /^[\p{Lu}\p{Lt}\p{N}][\p{L}\p{M}\p{N}'’&+._/@-]*$/u.test(word) &&
          !COMMON.has(lookOf(word)),
      ) &&
    !stretchesOf(text).some((each) => isType(each, places)) &&
    !isField(text, places) &&
    !isOption(text, places));

const isCapital = (text: string): boolean => /^[\p{Lu}\p{Lt}]/u.test(text);
const isOneWord = ({ text }: Token): boolean => !text.includes(' ');

/**
 * Whether the name of the record is surely that and no more. In a sentence that gives its other
 * words capitals too ("Move The Order Acme Back To Lost") a capital does not say where the name
 * ends. And a name that holds a field, in a sentence without one, can be whose field it is.
 */
function isSureRecord(record: Token, { places, type, field, capitals }: Found): boolean {
  if (record.quoted) return true;
  const isPlain = isOneWord(record)
    ? type === undefined || capitals.every((each) => each === 'field')
    : capitals.length === 0;
  const isWhose =
    field === undefined && stretchesOf(record.text).some((each) => isField(each, places));
  return isPlain && !isWhose && isName(record, places);
}
/** The same of a linked record or a person: it ends the sentence, whatever its field looks like. */
const isSureValue = (value: Token, { places, capitals }: Found): boolean =>
  isName(value, places) && (value.quoted || isOneWord(value) || !capitals.includes('word'));

/**
 * A name of several words without its first and without its last one: "Anna Berg ASAP" can be Anna
 * Berg, and soon. When there is one of a shorter name, nobody knows whether the word belongs to it.
 */
const shorterOf = ({ text, quoted }: Token): string[] =>
  quoted || !text.includes(' ')
    ? []
    : [text.slice(text.indexOf(' ') + 1), text.slice(0, text.lastIndexOf(' '))];

/** The same of a record, whose name can also end with what says whose: "Acme's TOO" is Acme, too. */
const shorterRecords = (record: Token, { places }: Found): string[] =>
  shorterOf(record).flatMap((name) => [
    name,
    ...places.language.owns
      .filter((own) => name.length > own.length && name.endsWith(own))
      .map((own) => name.slice(0, -own.length)),
  ]);

/** Everything the tokens can say in a place; nothing when they cannot stand there. */
function inPlace(slot: string, tokens: readonly Token[], places: Places): Partial<Found>[] {
  const { language } = places;
  const [one, ...more] = tokens;
  // Quotation marks enclose the whole of a name or a value, or nothing of it.
  if (!one || (more.length > 0 && tokens.some((t) => t.quoted))) return [];
  const before = tokens.slice(0, -1).map((t) => `${t.text} `);
  const { text: end, other } = tokens.at(-1) ?? one;
  const { quoted } = one;
  const text = before.join('') + end;
  const token: Token = { text, quoted, ...(other && { other: before.join('') + other }) };
  const isThis = (words: readonly string[]) => !quoted && words.some((each) => isSame(each, text));
  const named = (name: string) => [{ record: { text: name, quoted } }];
  if (slot === 'value') return [{ value: token }];
  if (slot === 'name') return quoted ? [{ value: token }] : [];
  // "this" is the open record and no name.
  if (slot === 'record') return isThis(language.this) ? [] : named(text);
  if (slot === 'option') return isOption(text, places) ? [{ option: true, value: token }] : [];
  // What is left are words of the language and of the schema, which nobody quotes.
  if (quoted) return [];
  if (slot.startsWith('this')) {
    const words = slot === 'this' ? language.this : slot.slice('this:'.length).split(',');
    return isThis(words) ? [{ isThis: true }] : [];
  }
  if (slot === 'field') return isField(text, places) ? [{ field: text }] : [];
  if (slot === 'type') return isType(text, places) ? [{ type: text }] : [];
  if (slot === 'type:bare') return places.index.types.has(lookOf(text)) ? [{ type: text }] : [];
  const own = language.owns.find((each) => text.endsWith(each));
  if (own === undefined) return [];
  const owner = text.slice(0, -own.length);
  if (slot === 'type’s') return isType(owner, places) ? [{ type: owner }] : [];
  // Where the ending is a letter alone, a name that ends with it can be whole ("Mats", "Hans").
  return [...named(owner), ...(/^\p{L}+$/u.test(own) ? named(text) : [])];
}

/** What reading one message may still cost; below nothing the message is asked. */
interface Work {
  readings: number;
  steps: number;
}
const isOver = ({ readings, steps }: Work): boolean => readings < 0 || steps < 0;

/** `found` with what one more place holds, and the capitals it shows. */
function withHeld(found: Found, held: Partial<Found>): Found {
  const { nouns } = found.places.language;
  const { type, field } = held;
  const capitals = [
    ...found.capitals,
    ...(type !== undefined && !nouns && isCapital(type) ? ['type' as const] : []),
    ...(field !== undefined && !nouns && isCapital(field) ? ['field' as const] : []),
  ];
  return { ...found, ...held, capitals };
}

/** Every way the tokens are the rest of a form, with nothing left over on either side. */
function matches(
  items: readonly Item[],
  tokens: readonly Token[],
  found: Found,
  work: Work,
): Found[] {
  if (isOver(work)) return [];
  const [item, ...rest] = items;
  if (!item) {
    if (tokens.length > 0) return [];
    work.readings -= 1;
    return [found];
  }
  return item.flatMap(([atom, ...more]) => {
    if (!atom) return matches(rest, tokens, found, work);
    const next: Item[] = more.length > 0 ? [[more], ...rest] : rest;
    if ('words' in atom) {
      const [word, ...after] = tokens;
      if (!word || word.quoted || !atom.words.includes(lookOf(word.text))) return [];
      const isOdd = word !== found.first && isCapital(word.text);
      const capitals = isOdd ? [...found.capitals, 'word' as const] : found.capitals;
      return matches(next, after, { ...found, capitals }, work);
    }
    return tokens.flatMap((_, i) => {
      work.steps -= 1;
      if (isOver(work)) return [];
      return inPlace(atom.slot, tokens.slice(0, i + 1), found.places).flatMap((held) =>
        matches(next, tokens.slice(i + 1), withHeld(found, held), work),
      );
    });
  });
}

/** The last message read with a schema: `namesIn` and `readPermit` read the same one. */
const LAST = new WeakMap<PermitSchema, { message: string; found: Found[] }>();

/** Every way to read the message as a form, in any language. */
function readingsOf({ typed, schema }: Pick<PermitWords, 'typed' | 'schema'>): Found[] {
  // Before a word of it is copied or kept.
  if (typed.reduce((sum, part) => sum + part.length, 0) > TYPED_MAX) return [];
  const message = JSON.stringify(typed);
  const last = LAST.get(schema);
  if (last?.message === message) return last.found;
  const tokens = tokensOf(typed);
  const found = tokens ? readTokens(tokens, schema) : [];
  LAST.set(schema, { message, found });
  return found;
}

function readTokens(tokens: Token[], schema: PermitSchema): Found[] {
  const index = indexOf(schema);
  const work = { readings: READINGS_MAX, steps: STEPS_MAX };
  const found = LANGUAGES.flatMap((language) => {
    const { forms, please } = language;
    const places = { language, index };
    const starts = [tokens];
    for (const words of please) {
      const count = words.split(' ').length;
      const start = tokens.slice(0, count);
      const said = start.map((t) => t.text).join(' ');
      const isSaid = !start.some((t) => t.quoted) && isSame(words, said.replace(/[,،]$/u, ''));
      if (isSaid) starts.push(tokens.slice(count));
    }
    return starts.flatMap((rest) =>
      forms.flatMap(({ kind, items }) =>
        matches(items, rest, { places, kind, first: rest[0], capitals: [] }, work),
      ),
    );
  });
  return isOver(work) ? [] : found;
}

// ---------- values ----------

// One reading each. A comma or a point before three digits (or six, or nine) could also group
// thousands, however many stand before it: "1000,000" is a slip for a million or for 1000.
const NUMBER = /^-?(?:0|[1-9]\d*)(?:[.,]\d+)?$/;
const GROUPED = /^-?[1-9]\d*[.,](?:\d{3})+$/;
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

/** Arabic digits are read as the others in an Arabic sentence; both kinds in one number are not. */
const digitsOf = (piece: string, { article }: Language): string =>
  article === undefined || /[0-9]/.test(piece)
    ? piece
    : piece.replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - 0x0660));

/** A code of capitals and digits ("K7", "INV-0042"): one word that says nothing else. */
const CODE = /^(?=.*\p{N})(?=.*\p{Lu})[\p{Lu}\p{N}][\p{Lu}\p{N}-]*$/u;

/** One address and nothing beside it, not even a comma. Digits of another script are asked. */
const EMAIL = /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/;
const URL_WHOLE = /^https?:\/\/(?:[^\s<>\p{N}]|[0-9])*(?<=[\p{L}0-9/])$/u;
const PHONE = /^\+?(?:\(\d+\) ?)?\d+(?:[ -]\d+)*$/;

/** Whose names the value of a field is one of: a readable type, people, units or legal entities. */
function targetOf(
  { type, targetTypeId }: PermitField,
  types: { has(id: string): boolean },
): string | null {
  if (type === 'user') return 'person';
  if (type === 'orgUnit' || type === 'legalEntity') return type;
  const isLink = type === 'reference' || type === 'multiReference';
  return isLink && targetTypeId !== undefined && types.has(targetTypeId) ? targetTypeId : null;
}

/** What a value is before `normalizeValue` judges it; null for no reading, or more than one. */
function readingOf(field: PermitField, token: Token, ctx: Meaning): unknown {
  // Free text can hold any word, so only quotation marks say where it ends.
  if (field.type === 'text' || field.type === 'longText') {
    return token.quoted || CODE.test(token.text) ? token.text : null;
  }
  if (field.type === 'choice') {
    const isOne = (names: string[]) => names.some((name) => isSame(name, token.text));
    const options = (field.options ?? []).filter(({ names }) => isOne(names));
    return options.length === 1 ? options[0]?.id : null;
  }
  if (field.type === 'reference' || field.type === 'user') {
    const of = targetOf(field, ctx.places.index.ids);
    const who = of === null ? undefined : ctx.names.get(nameKey(of, token.text));
    const isOther = shorterOf(token).some(
      (name) => of !== null && ctx.names.get(nameKey(of, name))?.kind !== 'none',
    );
    return who?.kind === 'one' && isSureValue(token, ctx.found) && !isOther ? who.id : null;
  }
  if (token.quoted) return null;
  const { text } = token;
  const inDigits = digitsOf(text, ctx.places.language);
  switch (field.type) {
    case 'date':
      return inDigits;
    case 'email':
      return EMAIL.test(text) ? text : null;
    case 'phone':
      return PHONE.test(inDigits) ? inDigits : null;
    case 'url':
      return URL_WHOLE.test(text) ? text : null;
    case 'number':
      return numberOf(inDigits);
    case 'money':
      return moneyOf(inDigits);
    default:
      return null;
  }
}

function storedValue(field: PermitField, token: Token, ctx: Meaning): Values[string] | null {
  const { id, type, options } = field;
  const def = {
    id,
    key: '',
    type,
    ...(options && { options: options.map((o) => ({ id: o.id })) }),
  };
  const result = normalizeValue(def, readingOf(field, token, ctx));
  return result.ok ? result.value : null;
}

// ---------- what the sentence means ----------

interface Meaning extends PermitOptions {
  places: Places;
  found: Found;
}
/** A change the sentence can mean; without `result` it is one that is not permitted. */
interface Read {
  found: Found;
  type: Type;
  field?: PermitField;
  result?: PermitChange;
}

const typesOf = ({ type, places }: Found, { types }: PermitSchema): readonly Type[] =>
  type === undefined
    ? types
    : [
        ...new Set(
          basesOf(type, places.language).flatMap((base) => places.index.types.get(base) ?? []),
        ),
      ];

/** The fields a sentence can mean on a record of `type`: by their name, or by the option alone. */
function fieldsOf({ field, option, value, places }: Found, type: Type): PermitField[] {
  if (field !== undefined) return fieldsNamed(field, type, places);
  // An option that is a number, a sign or empty says nothing without its field.
  const text = value?.text ?? '';
  if (!option || !/\p{L}/u.test(text)) return [];
  // "Mark it as Paid" can also mean the field "Paid".
  const having = places.index.options.get(lookOf(text))?.get(type) ?? [];
  return [...new Set([...having, ...fieldsNamed(text, type, places)])];
}

/** The types, people and units among whose names the words of an update can also be. */
function linksOf(found: Found, type: Type): readonly string[] {
  const { index } = found.places;
  if (found.option) return index.links.get(type) ?? [];
  const targets = fieldsOf(found, type).map((field) => targetOf(field, index.ids) ?? []);
  return [...new Set(targets.flat())];
}

/** What an update can mean on a record of `type`; `id` is null for one that is not to be changed. */
function updatesOf(found: Found, type: Type, id: string | null, ctx: Meaning): Read[] {
  const { value, option, places } = found;
  if (!value) return [];
  const fields = fieldsOf(found, type);
  // Set to its own name a field is only named: "set Acme to \"Paid\"" beside a text field "Paid".
  const itself = new Set(value.text === '' ? [] : fieldsNamed(value.text, type, places));
  const reads = fields.map((field): Read => {
    const isFree = id !== null && type.update && !field.readOnly && !itself.has(field);
    const stored = isFree ? storedValue(field, value, ctx) : null;
    if (id === null || stored === null) return { found, type, field };
    const values = [{ fieldId: field.id, value: stored }];
    const change = { kind: 'update' as const, typeId: type.id, recordId: id, values, used: false };
    return { found, type, field, result: change };
  });
  // The words can also be the name of something the type links to: without their field, or with
  // the mark that ends the sentence. So can an option that ends with it.
  const { other } = value;
  const texts = [...(option ? [value.text] : []), ...(other ? [other] : [])];
  const isLinked = linksOf(found, type).some((of) =>
    texts.some((text) => ctx.names.get(nameKey(of, text))?.kind !== 'none'),
  );
  const ending = other ? (places.index.options.get(lookOf(other))?.get(type) ?? []) : [];
  const isOther = isLinked || ending.some((field) => option || fields.includes(field));
  return isOther ? [...reads, { found, type }] : reads;
}

/** What a new record of `type` can be: one that is called so, when there is none of that name. */
function createOf(found: Found, type: Type, ctx: Meaning): Read {
  const { value } = found;
  const field = type.fields.find((f) => f.id === type.label);
  const isNew = value && ctx.names.get(nameKey(type.id, value.text))?.kind === 'none';
  const stored = field && isNew && !field.readOnly ? storedValue(field, value, ctx) : null;
  if (!field || !type.create || stored === null) return { found, type };
  const values = [{ fieldId: field.id, value: stored }];
  const result = { kind: 'create' as const, typeId: type.id, values, used: false };
  return { found, type, field, result };
}

/** Everything one way to read the sentence can mean; `unclear` when a name cannot be told. */
function meaningsOf(found: Found, ctx: Meaning): Read[] | 'unclear' {
  const { schema, names, place } = ctx;
  const types = typesOf(found, schema);
  const [type] = types;
  const { kind, isThis, record, places } = found;
  // A word that names two types names none.
  if (found.type !== undefined && types.length !== 1) return 'unclear';
  if (kind === 'create') {
    // "Add a note" can also be meant for the field "Note" of the record that is open.
    const open = schema.types.find((t) => t.id === place.typeId);
    const isOfOpen = open && fieldsNamed(found.type ?? '', open, places).length > 0;
    return type && !isOfOpen ? [createOf(found, type, ctx)] : 'unclear';
  }
  if (isThis) {
    const open = types.find((t) => t.id === place.typeId);
    return open && place.recordId ? updatesOf(found, open, place.recordId, ctx) : [];
  }
  if (!record) return [];
  // Without a type the name must be the only one among all types; one that is unclear stops it.
  const known = types.map((t) => ({ t, who: names.get(nameKey(t.id, record.text)) }));
  if (known.some(({ who }) => who === undefined || who.kind === 'unclear')) return 'unclear';
  const isOther = types.some((t) =>
    shorterRecords(record, found).some((name) => names.get(nameKey(t.id, name))?.kind !== 'none'),
  );
  const isSure = isSureRecord(record, found) && !isOther;
  return known.flatMap(({ t, who }) => {
    if (who?.kind !== 'one') return [];
    const updates = updatesOf(found, t, isSure ? who.id : null, ctx);
    // A record of that name is there, but not the field: still a second one that can be meant.
    return updates.length > 0 ? updates : [{ found, type: t }];
  });
}

// ---------- the model's answer ----------

/** Whether the model points at the pieces of this way to read the sentence, names not looked up. */
function isAnswer(change: Change, found: Found, type: Type, field?: PermitField): boolean {
  const { language } = found.places;
  const [value, ...more] = change.values;
  if (change.kind !== found.kind || !value || more.length > 0) return false;
  const isRecord = found.isThis
    ? foldName(change.record ?? '') === 'this'
    : change.record?.trim() === found.record?.text;
  if (!isRecord || value.piece.trim() !== found.value?.text) return false;
  const isKind =
    found.type === undefined
      ? change.type === undefined
      : change.type !== undefined &&
        (foldName(change.type) === foldName(found.type) ||
          type.names.some(
            (name) =>
              isSame(name, change.type ?? '') && isShapeOf(name, found.type ?? '', language),
          ));
  if (!isKind) return false;
  // By its id, or by a name only one field has.
  const byId = type.fields.filter((f) => f.id === value.field);
  const called = found.places.index.fields.get(lookOf(value.field))?.get(type) ?? [];
  const [meant, ...others] = byId.length > 0 ? byId : called;
  return meant !== undefined && others.length === 0 && (field === undefined || meant === field);
}

/** The one change of an answer; null for an answer of another form, or with none or several. */
function changeOf(answer: unknown): Change | null {
  const parsed = PermitAnswer.safeParse(answer);
  const [change, ...more] = parsed.success ? parsed.data.changes : [];
  return change && more.length === 0 ? change : null;
}

/**
 * Whether `other` ends the name of the record earlier: "Acme's Stage" is the stage of Acme too, and
 * so is that of "Acme's". The shorter name is a second one to mean, also when it is not found: the
 * user can be wrong about it, or may not read it.
 */
const isShorter = (other: Found, { record }: Found): boolean => {
  if (!record || record.quoted || !other.record || other.field === undefined) return false;
  return other.record.text !== record.text && record.text.startsWith(other.record.text);
};

/**
 * The names `readPermit` needs looked up: every record, of every type, that any way to read the
 * sentence could mean, a linked record or person, and what a new record is called. None when the
 * model's answer is not what one of those ways says, for then there is no permit.
 */
export function namesIn(answer: unknown, words: PermitWords): WantedName[] {
  const { schema, place } = words;
  const change = changeOf(answer);
  if (!change) return [];
  const all = readingsOf(words);
  const typesFor = (found: Found): readonly Type[] =>
    typesOf(found, schema).filter((t) => !found.isThis || t.id === place.typeId);
  const labelOf = (type: Type) => type.fields.find((f) => f.id === type.label);
  const fieldsFor = (found: Found, type: Type): PermitField[] =>
    found.kind === 'create' ? [labelOf(type) ?? []].flat() : fieldsOf(found, type);
  const answers = all.some((found) =>
    typesFor(found).some((type) =>
      fieldsFor(found, type).some((field) => isAnswer(change, found, type, field)),
    ),
  );
  if (!answers) return [];
  const wanted = new Map<string, WantedName>();
  const want = (of: string, names: readonly string[], quoted = false) => {
    for (const name of names) {
      const key = nameKey(of, name);
      const known = wanted.get(key);
      if (!known) wanted.set(key, { of, name, ...(quoted && { quoted }) });
      else if (!quoted) delete known.quoted;
    }
  };
  for (const found of all) {
    const { kind, record, value, option } = found;
    // The shorter names only where the whole one could be taken.
    const isTaken = record && isSureRecord(record, found) && !all.some((o) => isShorter(o, found));
    const records = !record ? [] : [record.text, ...(isTaken ? shorterRecords(record, found) : [])];
    const values = !value ? [] : [value.text, ...(value.other ? [value.other] : [])];
    if (value && !option && isSureValue(value, found)) values.push(...shorterOf(value));
    for (const type of typesFor(found)) {
      want(type.id, records, record?.quoted);
      if (kind === 'create') want(type.id, value ? [value.text] : []);
      else for (const link of value ? linksOf(found, type) : []) want(link, values, value?.quoted);
      // Too many to ask the store for, and one that is missing would stop the permit anyway.
      if (wanted.size > NAMES_MAX) return [];
    }
  }
  return [...wanted.values()];
}

/**
 * The one change the message permits, or null. The sentence must mean exactly one thing among all
 * forms, records and fields, and the model must have said that.
 */
export function readPermit(answer: unknown, opts: PermitOptions): Permit | null {
  const change = changeOf(answer);
  if (!change) return null;
  const reads: Read[] = [];
  const results = new Set<string>();
  const readings = readingsOf(opts);
  for (const found of readings) {
    const meanings = meaningsOf(found, { ...opts, places: found.places, found });
    if (meanings === 'unclear') return null;
    for (const read of meanings) {
      reads.push(read);
      // Two forms can read the same change; anything else beside it is another thing to mean.
      if (!read.result) return null;
      results.add(JSON.stringify(read.result));
      if (results.size > 1) return null;
    }
  }
  const [first] = reads;
  if (!first?.result || reads.some((read) => readings.some((o) => isShorter(o, read.found)))) {
    return null;
  }
  const isSaid = reads.some(({ found, type, field }) => isAnswer(change, found, type, field));
  return isSaid ? { source: 'words', changes: [first.result] } : null;
}
