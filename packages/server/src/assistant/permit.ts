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
  /** The user may read it and not write it: a sentence that could mean it is asked. */
  readOnly?: boolean;
}

/** Who or what has a name: nobody, exactly one, or it cannot be said. */
export type NameResult = { kind: 'none' } | { kind: 'one'; id: string } | { kind: 'unclear' };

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
  if (typed.reduce((sum, part) => sum + part.length, 0) > TYPED_MAX) return null;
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
}

/** The shapes the language gives a name of a type or a field, in their spellings. */
function shapesOf(name: string, { ends, article }: Language, owns: readonly string[] = ['']) {
  const starts = spellingsOf(name).flatMap((word) => {
    const bare = article && word.startsWith(article) ? word.slice(article.length) : word;
    return article ? [bare, article + bare] : [bare];
  });
  return starts.flatMap((start) => ends.flatMap((end) => owns.map((own) => start + end + own)));
}
const isShapeOf = (name: string, typed: string, { language }: Places): boolean =>
  shapesOf(name, language).includes(lookOf(typed));

/** What the schema can put in the places of a sentence of one language. */
interface Places {
  language: Language;
  shapes: Readonly<
    Record<'type' | 'type:bare' | 'type’s' | 'field' | 'option', ReadonlySet<string>>
  >;
}
/** Made once for a schema, which is not changed after it was given here. */
const PLACES = new WeakMap<PermitSchema, Places[]>();
function placesOf(schema: PermitSchema): Places[] {
  const made = PLACES.get(schema);
  if (made) return made;
  const types = schema.types.flatMap((t) => t.names);
  const fields = schema.types.flatMap((t) => t.fields);
  const names = fields.flatMap((f) => f.names);
  const options = fields.flatMap((f) => f.options ?? []).flatMap((o) => o.names);
  const places = LANGUAGES.map((language) => ({
    language,
    shapes: {
      type: new Set(types.flatMap((name) => shapesOf(name, language))),
      'type:bare': new Set(types.flatMap(spellingsOf)),
      'type’s': new Set(types.flatMap((name) => shapesOf(name, language, language.owns))),
      field: new Set(names.flatMap((name) => shapesOf(name, language))),
      option: new Set(options.flatMap(spellingsOf)),
    },
  }));
  PLACES.set(schema, places);
  return places;
}

/**
 * Whether words are surely a name: in quotation marks always; without them only words of a script
 * with capitals, none of them a common one, that together are no name of the schema. Others can be
 * a name too ("The Hub"): a record that has it is a second one to mean, and never the one changed.
 */
const isName = ({ text, quoted }: Token, { shapes }: Places): boolean =>
  quoted ||
  (/\p{L}/u.test(text) &&
    text
      .split(' ')
      .every(
        (word) =>
          /^[\p{Lu}\p{Lt}\p{Ll}\p{N}][\p{L}\p{M}\p{N}'’&+._/@-]*$/u.test(word) &&
          !COMMON.has(lookOf(word)),
      ) &&
    ![shapes.type, shapes.field, shapes.option].some((names) => names.has(lookOf(text))));

/** Whether a name is written as one: in quotation marks, or each word with a capital or a digit. */
const isWrittenAsName = ({ text, quoted }: Token): boolean =>
  quoted || text.split(' ').every((word) => /^[\p{Lu}\p{Lt}\p{N}]/u.test(word));

/** Everything the tokens can say in a place; nothing when they cannot stand there. */
function inPlace(slot: string, tokens: readonly Token[], places: Places): Partial<Found>[] {
  const { language, shapes } = places;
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
  if (slot === 'option')
    return shapes.option.has(lookOf(text)) ? [{ option: true, value: token }] : [];
  // What is left are words of the language and of the schema, which nobody quotes.
  if (quoted) return [];
  if (slot.startsWith('this')) {
    const words = slot === 'this' ? language.this : slot.slice('this:'.length).split(',');
    return isThis(words) ? [{ isThis: true }] : [];
  }
  if (slot === 'type' || slot === 'field' || slot === 'type:bare') {
    const key = slot === 'field' ? 'field' : 'type';
    return shapes[slot].has(lookOf(text)) ? [{ [key]: text }] : [];
  }
  const own = language.owns.find((each) => text.endsWith(each));
  if (own === undefined) return [];
  const owner = text.slice(0, -own.length);
  if (slot === 'type’s') return shapes[slot].has(lookOf(text)) ? [{ type: owner }] : [];
  // Where the ending is a letter alone, a name that ends with it can be whole ("Mats", "Hans").
  return [...named(owner), ...(/^\p{L}+$/u.test(own) ? named(text) : [])];
}

/** Every way the tokens are the rest of a form, with nothing left over on either side. */
function matches(items: readonly Item[], tokens: readonly Token[], found: Found): Found[] {
  const [item, ...rest] = items;
  if (!item) return tokens.length === 0 ? [found] : [];
  return item.flatMap(([atom, ...more]) => {
    if (!atom) return matches(rest, tokens, found);
    const next: Item[] = more.length > 0 ? [[more], ...rest] : rest;
    if ('words' in atom) {
      const [first, ...after] = tokens;
      const isWord = first && !first.quoted && atom.words.includes(lookOf(first.text));
      return isWord ? matches(next, after, found) : [];
    }
    return tokens.flatMap((_, i) =>
      inPlace(atom.slot, tokens.slice(0, i + 1), found.places).flatMap((held) =>
        matches(next, tokens.slice(i + 1), { ...found, ...held }),
      ),
    );
  });
}

/** The last message read with a schema: `namesIn` and `readPermit` read the same one. */
const LAST = new WeakMap<PermitSchema, { message: string; found: Found[] }>();

/** Every way to read the message as a form, in any language. */
function readingsOf({ typed, schema }: Pick<PermitWords, 'typed' | 'schema'>): Found[] {
  const message = JSON.stringify(typed);
  const last = LAST.get(schema);
  if (last?.message === message) return last.found;
  const tokens = tokensOf(typed);
  const found = tokens ? readTokens(tokens, schema) : [];
  LAST.set(schema, { message, found });
  return found;
}

function readTokens(tokens: Token[], schema: PermitSchema): Found[] {
  return placesOf(schema).flatMap((places) => {
    const { forms, please } = places.language;
    const starts = [tokens];
    for (const words of please) {
      const count = words.split(' ').length;
      const start = tokens.slice(0, count);
      const said = start.map((t) => t.text).join(' ');
      const isSaid = !start.some((t) => t.quoted) && isSame(words, said.replace(/[,،]$/u, ''));
      if (isSaid) starts.push(tokens.slice(count));
    }
    return starts.flatMap((rest) =>
      forms.flatMap(({ kind, items }) => matches(items, rest, { places, kind })),
    );
  });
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
function targetOf({ type, targetTypeId }: PermitField, { types }: PermitSchema): string | null {
  if (type === 'user') return 'person';
  if (type === 'orgUnit' || type === 'legalEntity') return type;
  const isLink = type === 'reference' || type === 'multiReference';
  return isLink && types.some((t) => t.id === targetTypeId) ? (targetTypeId ?? null) : null;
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
    const of = targetOf(field, ctx.schema);
    const who = of === null ? undefined : ctx.names.get(nameKey(of, token.text));
    const isSure = isName(token, ctx.places) && isWrittenAsName(token);
    return isSure && who?.kind === 'one' ? who.id : null;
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
}
/** A change the sentence can mean; without `result` it is one that is not permitted. */
interface Read {
  found: Found;
  type: Type;
  field?: PermitField;
  result?: PermitChange;
}

const typesOf = ({ type, places }: Found, { types }: PermitSchema): Type[] =>
  type === undefined
    ? types
    : types.filter((t) => t.names.some((name) => isShapeOf(name, type, places)));

/** The fields a sentence can mean on a record of `type`: by their name, or by the option alone. */
function fieldsOf({ field, option, value, places }: Found, type: Type): PermitField[] {
  const isCalled = (f: PermitField, name: string) =>
    f.names.some((n) => isShapeOf(n, name, places));
  if (field !== undefined) return type.fields.filter((f) => isCalled(f, field));
  // An option that is a number, a sign or empty says nothing without its field.
  const text = value?.text ?? '';
  if (!option || !/\p{L}/u.test(text)) return [];
  // "Mark it as Paid" can also mean the field "Paid".
  return type.fields.filter(
    (f) => isCalled(f, text) || f.options?.some((o) => o.names.some((name) => isSame(name, text))),
  );
}

/** What an update can mean on a record of `type`; `id` is null for one that is not to be changed. */
function updatesOf(found: Found, type: Type, id: string | null, ctx: Meaning): Read[] {
  const { value, option } = found;
  if (!value) return [];
  const reads = fieldsOf(found, type).map((field): Read => {
    const isFree = id !== null && type.update && !field.readOnly;
    const stored = isFree ? storedValue(field, value, ctx) : null;
    if (id === null || stored === null) return { found, type, field };
    const values = [{ fieldId: field.id, value: stored }];
    const change = { kind: 'update' as const, typeId: type.id, recordId: id, values, used: false };
    return { found, type, field, result: change };
  });
  // The words can also be the name of something the type links to: without their field, or with
  // the mark that ends the sentence. So can an option that ends with it.
  const fields = option ? type.fields : fieldsOf(found, type);
  const isOther = fields.some((field) => {
    const of = targetOf(field, ctx.schema);
    const texts = [...(option ? [value.text] : []), ...(value.other ? [value.other] : [])];
    return texts.some(
      (text) =>
        (of !== null && ctx.names.get(nameKey(of, text))?.kind !== 'none') ||
        (text === value.other && field.options?.some((o) => o.names.some((n) => isSame(n, text)))),
    );
  });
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
    const isField = open?.fields.some((f) =>
      f.names.some((n) => isShapeOf(n, found.type ?? '', places)),
    );
    return type && !isField ? [createOf(found, type, ctx)] : 'unclear';
  }
  if (isThis) {
    const open = types.find((t) => t.id === place.typeId);
    return open && place.recordId ? updatesOf(found, open, place.recordId, ctx) : [];
  }
  if (!record) return [];
  // Without a type the name must be the only one among all types; one that is unclear stops it.
  const known = types.map((t) => ({ t, who: names.get(nameKey(t.id, record.text)) }));
  if (known.some(({ who }) => who === undefined || who.kind === 'unclear')) return 'unclear';
  // A name typed small is one only behind its type: "set the order acme to Lost".
  const isSure = isName(record, places) && (found.type !== undefined || isWrittenAsName(record));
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
  const { places } = found;
  const [value, ...more] = change.values;
  if (change.kind !== found.kind || !value || more.length > 0) return false;
  const isType =
    found.type === undefined
      ? change.type === undefined
      : change.type !== undefined &&
        (foldName(change.type) === foldName(found.type) ||
          type.names.some(
            (name) => isSame(name, change.type ?? '') && isShapeOf(name, found.type ?? '', places),
          ));
  const isRecord = found.isThis
    ? foldName(change.record ?? '') === 'this'
    : change.record?.trim() === found.record?.text;
  // By its id, or by a name only one field has.
  const meant = type.fields.some((f) => f.id === value.field)
    ? type.fields.filter((f) => f.id === value.field)
    : type.fields.filter((f) => f.names.some((name) => isSame(name, value.field)));
  const isField = meant.length === 1 && (field === undefined || meant[0]?.id === field.id);
  return isType && isRecord && isField && value.piece.trim() === found.value?.text;
}

/** The one change of an answer; null for an answer of another form, or with none or several. */
function changeOf(answer: unknown): Change | null {
  const parsed = PermitAnswer.safeParse(answer);
  const [change, ...more] = parsed.success ? parsed.data.changes : [];
  return change && more.length === 0 ? change : null;
}

/**
 * The names `readPermit` needs looked up: every record, of every type, that any way to read the
 * sentence could mean, a linked record or person, and what a new record is called. None when the
 * model's answer is not what one of those ways says, for then there is no permit.
 */
export function namesIn(answer: unknown, words: PermitWords): { of: string; name: string }[] {
  const { schema, place } = words;
  const change = changeOf(answer);
  if (!change) return [];
  const all = readingsOf(words);
  const typesFor = (found: Found): Type[] =>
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
  const wanted = new Map<string, { of: string; name: string }>();
  const want = (of: string, { text }: Token) => {
    const key = nameKey(of, text);
    if (!wanted.has(key)) wanted.set(key, { of, name: text });
  };
  for (const found of all) {
    for (const type of typesFor(found)) {
      if (found.record) want(type.id, found.record);
      if (!found.value) continue;
      if (found.kind === 'create') want(type.id, found.value);
      else {
        for (const field of found.option ? type.fields : fieldsOf(found, type)) {
          const of = targetOf(field, schema);
          if (of === null) continue;
          want(of, found.value);
          if (found.value.other) want(of, { ...found.value, text: found.value.other });
        }
      }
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
  for (const found of readingsOf(opts)) {
    const meanings = meaningsOf(found, { ...opts, places: found.places });
    if (meanings === 'unclear') return null;
    reads.push(...meanings);
  }
  // Two forms can read the same change; anything else beside it is another thing to mean.
  const [result, ...others] = new Set(reads.map((read) => JSON.stringify(read.result ?? null)));
  const [first] = reads;
  if (!first?.result || result === undefined || others.length > 0) return null;
  const isSaid = reads.some(({ found, type, field }) => isAnswer(change, found, type, field));
  return isSaid ? { source: 'words', changes: [first.result] } : null;
}
