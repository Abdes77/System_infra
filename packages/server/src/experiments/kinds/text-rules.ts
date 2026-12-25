// Which mail texts can be tested together, whether a wording may be sent (Q43.604) and what the
// engine's limits judge it by. Pure: no connection, and nothing here throws on a hostile content.
// Every expression runs in linear time on a text of any size the content may have.
import { createHash } from 'node:crypto';
import { canonicalJson } from '@erp/workflow';
import { findPhoneNumbersInText } from 'libphonenumber-js';
import { find } from 'linkifyjs';
import { EMAIL_LANGUAGES, emailText, type Words } from '../../emails/text.ts';
import type { TestKind } from '../kinds.ts';

type LimitSpec = TestKind['limits'][number];
type Facts = Awaited<ReturnType<TestKind['facts']>>;

const FAULT_CODES = [
  'text_shape',
  'text_group',
  'text_key',
  'text_english',
  'text_language',
  'text_marks',
  'text_length',
  'text_link',
  'text_address',
  'text_phone',
  'text_money',
  'text_percent',
  'text_characters',
  'text_size',
  'text_ref',
] as const;

export type TextFaultCode = (typeof FAULT_CODES)[number];
export interface TextFault {
  key: string | null;
  lang: string | null;
  code: TextFaultCode;
}
export interface TextGroup {
  key: string;
  keys: readonly string[];
}
/** The content of a version of the kind `text`. */
export interface TextContent {
  group: string;
  texts: Words;
  builtIn?: string;
}

export const TEXT_KIND = 'text';
export const BUILT_IN_REF = 'builtin';

const PARTS = ['subject', 'preview', 'heading', 'intro', 'deadline', 'action'];
const billingGroup = (name: string): TextGroup =>
  Object.freeze({
    key: `mail.${name}`,
    keys: Object.freeze(PARTS.map((part) => `billingMail.${name}.${part}`)),
  });

export const TEXT_GROUPS: readonly TextGroup[] = Object.freeze([
  billingGroup('trial_ending'),
  billingGroup('payment_failed'),
]);

export function textGroup(subject: string): TextGroup | undefined {
  return TEXT_GROUPS.find((group) => group.key === subject);
}

/** The English built-in text of each key of the group. */
export function builtInTexts(group: TextGroup): Readonly<Record<string, string>> {
  return Object.fromEntries(group.keys.map((key) => [key, emailText(key)]));
}

// ---------- the content, read once ----------

const MAX_BYTES = 16_384;

interface Read {
  group: TextGroup;
  texts: [string, [string, string][]][];
  builtIn: string | undefined;
}
type Unreadable = 'text_shape' | 'text_group' | 'text_size';

/** The properties of a plain object with nothing but enumerable values; null for anything else. */
function fields(value: unknown): [string, unknown][] | null {
  if (typeof value !== 'object' || value === null) return null;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return null;
  const found: [string, unknown][] = [];
  for (const name of Reflect.ownKeys(value)) {
    if (typeof name !== 'string') return null;
    const property = Object.getOwnPropertyDescriptor(value, name);
    // A getter may answer another text at each read: not a content.
    if (!property?.enumerable || !('value' in property)) return null;
    found.push([name, property.value]);
  }
  return found;
}

const textsObject = (texts: Read['texts']): Words =>
  Object.fromEntries(texts.map(([key, langs]) => [key, Object.fromEntries(langs)]));

/** A copy of the content, or why the whole of it is refused. Later rules look at the copy only. */
function readContent(content: unknown): Read | Unreadable {
  try {
    const top = fields(content);
    if (!top) return 'text_shape';
    const own = new Map(top);
    if (top.some(([name]) => !['group', 'texts', 'builtIn'].includes(name))) return 'text_shape';
    const name = own.get('group');
    const builtIn = own.get('builtIn');
    const entries = fields(own.get('texts'));
    if (typeof name !== 'string' || !entries) return 'text_shape';
    if (builtIn !== undefined && typeof builtIn !== 'string') return 'text_shape';
    const group = textGroup(name);
    // The size is that of `{ group, texts }`: the same words are as large with their check sum as
    // without it, so what may be sent may also be put into use and tested against.
    if (builtIn !== undefined && builtIn.length > MAX_BYTES) return 'text_size';
    // Characters read so far; never more than the bytes of the JSON, so a huge content ends early.
    let seen = 0;
    const texts: Read['texts'] = [];
    for (const [key, map] of entries) {
      const langs = fields(map);
      if (!langs) return 'text_shape';
      const copy: [string, string][] = [];
      seen += key.length;
      for (const [lang, text] of langs) {
        if (typeof text !== 'string') return 'text_shape';
        seen += lang.length + text.length;
        copy.push([lang, text]);
      }
      texts.push([key, copy]);
      if (seen > MAX_BYTES) return group ? 'text_size' : 'text_group';
    }
    if (!group) return 'text_group';
    const json = JSON.stringify({ group: name, texts: textsObject(texts) });
    if (Buffer.byteLength(json) > MAX_BYTES) return 'text_size';
    return { group, texts, builtIn };
  } catch {
    return 'text_shape';
  }
}

// ---------- the rules of one text ----------

const MARK = /\{\{(\w+)\}\}/g;

/** The marks of a text, `['date', 'workspace']`, sorted, repeats kept. */
export function marksOf(text: string): string[] {
  return Array.from(text.matchAll(MARK), (match) => match[1] as string).sort();
}

/** Characters nobody sees or knows, ones that steer the direction, `<`, `>`, a space at either end. */
const CHARACTERS =
  /[<>\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\p{Bidi_Control}\p{Co}\p{Cn}\u2800\u{16fe4}\u{1d159}]|^\s|\s$/u;

const DIGIT = /\p{Nd}/u;
/** Every decimal digit of any script as 0 to 9: they stand in blocks of ten that start at zero. */
function asciiDigit(digit: string): string {
  const code = digit.codePointAt(0) as number;
  let start = code;
  while (DIGIT.test(String.fromCodePoint(start - 1))) start -= 1;
  return String((code - start) % 10);
}

/** Digits in a black, sans-serif or double circle, which NFKC leaves as they are: [first, its value]. */
const CIRCLED = [
  [0x24eb, 11],
  [0x24f5, 1],
  [0x24ff, 0],
  [0x2776, 1],
  [0x2780, 1],
  [0x278a, 1],
  [0x1f10b, 0],
  [0x1f10c, 0],
] as const;
function circledDigit(digit: string): string {
  const code = digit.codePointAt(0) as number;
  const [first, value] = CIRCLED.findLast(([start]) => start <= code) as readonly [number, number];
  return String(value + code - first);
}

// A line or a ring laid over a character (`4\u03329\u0332`) does not make it another one to a reader.
const LAID_OVER = /(?=\p{M})\p{Script=Inherited}|\p{Me}/gu;
// Nor does a mark of any script on a digit, a currency sign, a dot or an at sign.
const ON_A_SIGN = /(?<=[\p{Nd}\p{Sc}.@])\p{M}+/gu;

const folded = (text: string): string =>
  text
    // Not the currency signs: two of them, of the rial and the rupee, would become letters.
    .replace(/\P{Sc}+/gu, (part) => part.normalize('NFKC'))
    .replace(LAID_OVER, '')
    .replace(ON_A_SIGN, '')
    .replace(/\[\.\]|\(\.\)|[\u3002\u2024\uff61\ufe52\u06d4]/g, '.')
    .replace(/[\u24eb-\u24ff\u2776-\u2793\u{1f10b}\u{1f10c}]/gu, circledDigit)
    .replace(/\p{Nd}/gu, asciiDigit);

/** Each of `shapes` with the marks as a word and as a number. */
const filled = (shapes: readonly string[]): string[] => [
  ...new Set(
    shapes.flatMap((shape) => ['acme', '2026'].map((value) => shape.replace(MARK, value))),
  ),
];

type Found = 'text_link' | 'text_address' | 'text_phone' | 'text_money' | 'text_percent';
type Note = (code: Found, value: string) => void;

// A digit before the scheme hides it from nobody: `2026https://…`.
const SCHEME =
  /(?<![a-z])(?:https?|ftp|mailto|tel|sms|javascript|data|file):(?=\S)\S*|[a-z0-9+.-]:\/\/\S*/gi;
// What linkify leaves out and a mail program may still link: `www.`, a name written in punycode, and
// the endings of domains that are missing in its list (compared with the public suffix list).
const OTHER_LINK = [
  /(?<![\p{L}\p{N}])www\.(?=[\p{L}\p{N}])|\.xn--[a-z0-9-]+|xn--[a-z0-9-]{1,59}\./giu,
  /(?<=[\p{L}\p{M}\p{N}-])\.(?:hotel|onion|澳门|臺灣|پاكستان|السعوديه|السعودیة|السعودیۃ|سوريا|اليمن|ايران)(?![\p{L}\p{M}\p{N}-])/giu,
] as const;
const IPV4 = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?!\d|\.\d)/g;
const JOINED = [/\{\{\w+\}\}[.@/:]+(?=\p{L})/gu, /\p{L}\p{M}*[.@/:]+\{\{\w+\}\}/gu] as const;
const ADDRESS =
  /(?<=[\p{L}\p{N}._%+-])@(?:localhost|(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}|(?:\d{1,3}\.){3}\d{1,3})/giu;

/** IPv6 and IPv4 addresses that stand as a word of their own. */
function ipsOf(text: string, note: Note): void {
  for (const [ip] of text.matchAll(IPV4)) {
    if (ip.split('.').every((part) => Number(part) <= 255)) note('text_link', ip);
  }
  for (const [token] of text.matchAll(/(?<![a-z0-9])[0-9a-f:.]+(?![a-z0-9])/gi)) {
    let end = token.length;
    while (end > 0 && token[end - 1] === '.') end -= 1;
    const word = token.slice(0, end);
    // The URL parser of the platform is the judge of what an IPv6 address is.
    if (word.includes(':') && /[0-9a-f]/i.test(word) && URL.canParse(`http://[${word}]`)) {
      note('text_link', word);
    }
  }
}

// Separators of a telephone number; the second line is stricter than the usual ones.
const SEPARATOR = String.raw`[\p{Zs}\p{Pd}\u2212\-./()_\u00b7\u2022\u2219]`;
const JOINER = String.raw`(?:${SEPARATOR}|[:|~*+\\\[\]\u2044\u2215]|,(?=\d))`;
const NUMBER_RUN = new RegExp(String.raw`\+?\d(?:${JOINER}*\d)*`, 'gu');
/**
 * A number with commas in threes, `1,000,000`, or two of them, `1,000,000-2,000,000`. A mark after a
 * comma may go on with it: `123,456,{{workspace}}`.
 */
const THREES = String.raw`[1-9]\d{0,2}(?:,\d{3})+(?:\.\d{1,2})?`;
const IN_THREES = new RegExp(
  String.raw`(?<![\d,])${THREES}(?:\s?[\p{Pd}/]\s?${THREES})?(?!,?(?:\d|\{\{))`,
  'gu',
);
/** Year first or last, as `2026-12-30`, `30.12.2026`, `30. 12. 2026`, `12/30/2026`. */
const DATE = `(?:${['-', '/', String.raw`\.\s?`]
  .flatMap((sep) => [
    String.raw`\d{4}${sep}\d{1,2}${sep}\d{1,2}`,
    String.raw`\d{1,2}${sep}\d{1,2}${sep}\d{4}`,
  ])
  .join('|')})`;
const DATES = new RegExp(String.raw`(?<!\d)${DATE}(?:\s?[\p{Pd}/]\s?${DATE})?(?!\d)`, 'gu');
const ONE_DATE = new RegExp(DATE, 'g');
const TIME = String.raw`(?:[01]?\d|2[0-3])[.:][0-5]\d`;
const CLOCK = String.raw`(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?`;
// Times with colons may follow each other: `08:00-12:00 13:00-17:00`.
const TIMES = new RegExp(
  String.raw`(?<!\d)(?:${CLOCK}(?:[\s\p{Pd}]{1,3}${CLOCK})*|${TIME}(?:\s*[\p{Pd}]\s*${TIME})?)(?!\d)`,
  'gu',
);
// Dates and times are looked for before the marks are filled in: a mark may stand for digits, but
// a time some way after one is a time, as in `{{date}} (23:59 UTC)`.
const DIGIT_BEFORE = /(?:\d|\}\})[.:/-]?$/;
const DIGIT_AFTER = /^[.:/-]?(?:\d|\{\{)/;
const DIGITS_BEFORE = new RegExp(String.raw`\d{2}${SEPARATOR}{1,3}$`, 'u');
const DIGITS_AFTER = new RegExp(String.raw`^${SEPARATOR}{1,3}(?:\d{2}|\{\{)`, 'u');
// What stands after a year is no part of it: `30 December 2026 10.30`.
const YEAR_BEFORE = /(?<!\d)20\d\d\s$/;

function isRealDate(value: string): boolean {
  const parts = value.split(/[-./]/).map(Number);
  const isYearFirst = /^\d{4}/.test(value);
  const [year = 0, ...rest] = isYearFirst ? parts : [...parts].reverse();
  if (year < 1900 || year > 2199) return false;
  const isDay = ([month = 0, day = 0]: number[]): boolean => {
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  };
  // The United States write the month first, and with slashes.
  return isDay(rest) || (!isYearFirst && value.includes('/') && isDay([...rest].reverse()));
}

/** `text` with `;` for each match that `goes`; a part of a longer number stays. */
function without(
  text: string,
  pattern: RegExp,
  goes: (found: string, before: string, after: string) => boolean,
): string {
  return text.replace(pattern, (found: string, at: number) => {
    const before = text.slice(Math.max(0, at - 6), at);
    const after = text.slice(at + found.length, at + found.length + 5);
    if (DIGIT_BEFORE.test(before) || DIGIT_AFTER.test(after)) return found;
    return goes(found, before, after) ? ';' : found;
  });
}

/** Other digits beside it: how a telephone number is written in groups. */
const isAmongDigits = (before: string, after: string): boolean =>
  (DIGITS_BEFORE.test(before) && !YEAR_BEFORE.test(before)) || DIGITS_AFTER.test(after);

/**
 * The text without its real dates, its times and its numbers in threes. The dates go first, so a time
 * may follow one.
 */
function withoutKnownNumbers(text: string): string {
  const dateless = without(text, DATES, (found) =>
    (found.match(ONE_DATE) ?? []).every((date) => isRealDate(date)),
  );
  return [TIMES, IN_THREES].reduce(
    (rest, pattern) =>
      without(rest, pattern, (_found, before, after) => !isAmongDigits(before, after)),
    dateless,
  );
}

/** A number with its country code, or seven digits and more that are nothing else. */
function phonesOf(shapes: readonly string[], note: Note): void {
  for (const text of filled(shapes)) {
    for (const { number } of findPhoneNumbersInText(text)) note('text_phone', number.number);
  }
  for (const text of filled(shapes.map(withoutKnownNumbers))) {
    for (const [run] of text.matchAll(NUMBER_RUN)) {
      const digits = run.replace(/\D/g, '');
      if (digits.length >= 7) note('text_phone', digits);
    }
  }
}

const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));
/**
 * Codes that are a common word too, `top 10`: an amount in capitals only. `ang` and `mga` stand in
 * nearly every sentence of Filipino, also beside a date or a number.
 */
const ALSO_WORDS = new Set(
  'all ang bam bob cop cup gel mad mga mop nad pen sos top try'.split(' '),
);
/** An expression for one of `words` in any case. */
const anyCase = (words: string): string =>
  words.replace(/[a-z]/g, (letter) => `[${letter.toUpperCase()}${letter}]`);
const WORDS_OF_MONEY = `(?:${anyCase(
  'dollar|euro|pound|krona|kronor|kroner|krone|yen|rupee|dirham|riyal|cent',
)})[Ss]?|${anyCase('kr')}`;
const LATIN = String.raw`\p{Script=Latin}`;
const CODE = `(?<code>[A-Za-z]{3})(?!${LATIN})`;
// Dollar, euro, riyal, dirham and pound; an ending may follow, as in `49 دولارا`.
const ARABIC = String.raw`(?:دولار|[يی]ورو|ر[يی]ال|درهم|دراهم|جن[يی]ه)[\p{L}\p{M}]{0,4}`;
// A sign, one of the words, or three letters that are looked up among the codes. A letter of
// another script beside a word or a code does not make it a longer word.
const TOKEN = String.raw`(?:\p{Sc}|${ARABIC}|(?<!${LATIN})(?:(?:${WORDS_OF_MONEY})(?!${LATIN})|${CODE}))`;
// Digits with dots and commas inside, so that the full stop of a sentence ends the number.
const AMOUNT = String.raw`(?<!\d|\d[.,])\d+(?:[.,]\d+)*`;
const DASH = String.raw`[\p{Pd}\u2212]`;
const BETWEEN = String.raw`(?:\s*|${DASH})`;
/** `49,- EUR`: a dash in the place of the cents. */
const NO_CENTS = `(?:[.,]${DASH}{1,2})?`;
// What may stand between the number and the currency: `49 US dollars`, `49 million euros`.
const QUALIFIER = String.raw`(?:(?:${anyCase(
  String.raw`hundred|thousand|million|billion|mn|bn|us|u\.s\.|american|canadian|australian|british|swedish|norwegian|danish|indian|saudi`,
)})\s+){1,2}`;
/** `49 US$`: the letters before a sign that say whose it is. */
const DOLLAR_OF = String.raw`(?:[A-Za-z]{1,3}(?=\p{Sc}))?`;
// Beside a sign or a code other marks may stand too, `EUR: 49`, `49 (EUR)`; not beside the codes
// that are English words: `Step 2: TRY it`.
const MARKS_BETWEEN = String.raw`[\s\p{Pd}\u2212:=~+*/_()\[\]"'\u2018-\u201d]{1,4}`;
const SIGN_OR_CODE = String.raw`(?:\p{Sc}|(?<!${LATIN})(?!(?:ALL|TRY|TOP|CUP|PEN|MAD)(?!${LATIN}))${CODE})`;
const MONEY = [
  String.raw`${TOKEN}(?:(?<=[Kk][Rr])\.)?(?:\s*[.,](?=\d)|${BETWEEN})${AMOUNT}`,
  String.raw`${AMOUNT}${NO_CENTS}${BETWEEN}(?:[kKmM]\s?|${QUALIFIER})?${DOLLAR_OF}${TOKEN}`,
  `${SIGN_OR_CODE}${MARKS_BETWEEN}${AMOUNT}`,
  `${AMOUNT}${NO_CENTS}${MARKS_BETWEEN}${SIGN_OR_CODE}`,
  String.raw`${AMOUNT}\s*:${DASH}|:${DASH}\s*${AMOUNT}`,
].map((pattern) => new RegExp(pattern, 'gu'));

const isCurrency = (code: string): boolean =>
  CURRENCIES.has(code.toUpperCase()) &&
  (code === code.toUpperCase() || !ALSO_WORDS.has(code.toLowerCase()));

function moneyOf(text: string, note: Note): void {
  for (const pattern of MONEY) {
    for (const match of text.matchAll(pattern)) {
      const code = match.groups?.code;
      if (code === undefined || isCurrency(code)) note('text_money', match[0]);
    }
  }
}

/** What one text holds that only the built-in text may bring along, per code, by its value. */
function detect(text: string): Map<Found, Set<string>> {
  const found = new Map<Found, Set<string>>();
  const note: Note = (code, value) => {
    const values = found.get(code) ?? new Set<string>();
    found.set(code, values.add(value));
  };
  // What the detectors read: the text as it is, and folded.
  const shapes = [text, folded(text)];
  for (const shape of shapes) {
    for (const pattern of JOINED) {
      for (const [joined] of shape.matchAll(pattern)) note('text_link', joined);
    }
  }
  phonesOf(shapes, note);
  for (const variant of filled(shapes)) {
    // In small letters: linkify knows the endings of other scripts in no others.
    for (const link of find(variant.toLowerCase())) {
      if (link.type === 'url') note('text_link', link.value);
      if (link.type === 'email') note('text_address', link.value);
    }
    for (const pattern of [SCHEME, ...OTHER_LINK]) {
      for (const [link] of variant.matchAll(pattern)) note('text_link', link);
    }
    ipsOf(variant, note);
    for (const [at] of variant.matchAll(ADDRESS)) note('text_address', at);
    moneyOf(variant, note);
    for (const [sign] of variant.matchAll(/[%\u066a\u2030\u2031\uff05\ufe6a\u0609\u060a]/g)) {
      note('text_percent', sign);
    }
  }
  return found;
}

function codesOfText(
  text: string,
  key: string,
  builtIn: string,
  allowed: Map<Found, Set<string>>,
): TextFaultCode[] {
  const codes: TextFaultCode[] = [];
  const marks = marksOf(text);
  if (marks.join() !== marksOf(builtIn).join() || /[{}]/.test(text.replace(MARK, ''))) {
    codes.push('text_marks');
  }
  const [min, max] = key.endsWith('.subject') ? [5, 120] : [10, 600];
  let length = 0;
  for (const _ of text) length += 1;
  if (length < min || length > max) codes.push('text_length');
  if (CHARACTERS.test(text)) codes.push('text_characters');
  for (const [code, values] of detect(text)) {
    if ([...values].some((value) => !allowed.get(code)?.has(value))) codes.push(code);
  }
  return codes;
}

function isCanonicalTag(lang: string): boolean {
  try {
    return Intl.getCanonicalLocales(lang)[0] === lang;
  } catch {
    return false;
  }
}

const sortKey = (fault: TextFault): string =>
  [fault.key ?? '', fault.lang ?? '', fault.code].join('\u0000');

function faultsOfRead(read: Read): TextFault[] {
  const faults: TextFault[] = [];
  const english = builtInTexts(read.group);
  for (const [key, langs] of read.texts) {
    if (!read.group.keys.includes(key)) {
      faults.push({ key, lang: null, code: 'text_key' });
      continue;
    }
    if (!langs.some(([lang]) => lang === 'en')) {
      faults.push({ key, lang: 'en', code: 'text_english' });
    }
    const builtIn = english[key] as string;
    const allowed = detect(builtIn);
    for (const [lang, text] of langs) {
      if (!isCanonicalTag(lang)) faults.push({ key, lang, code: 'text_language' });
      for (const code of codesOfText(text, key, builtIn, allowed)) {
        faults.push({ key, lang, code });
      }
    }
  }
  return faults.sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1));
}

const whole = (code: Unreadable): TextFault[] => [{ key: null, lang: null, code }];

/** The faults of `{ group, texts }`, sorted by key, language and code; [] means it may be sent. */
export function faultsOfTexts(content: unknown): TextFault[] {
  const read = readContent(content);
  if (typeof read === 'string') return whole(read);
  try {
    return faultsOfRead(read);
  } catch {
    return whole('text_shape');
  }
}

// ---------- versions ----------

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

const refOf = (group: string, texts: Words): string =>
  Object.keys(texts).length === 0 ? BUILT_IN_REF : sha256(canonicalJson({ group, texts }));

/** The check sum of the group's built-in words in every language of the catalog. */
export function builtInSum(group: TextGroup): string {
  const words = EMAIL_LANGUAGES.map((lang) => [
    lang,
    Object.fromEntries(group.keys.map((key) => [key, emailText(key, lang)])),
  ]);
  return sha256(canonicalJson(Object.fromEntries(words)));
}

/** The only maker of a version: works out `ref` and `builtIn`. */
export function textVersion(group: TextGroup, texts: Words): { ref: string; content: TextContent } {
  return {
    ref: refOf(group.key, texts),
    content: { group: group.key, texts, builtIn: builtInSum(group) },
  };
}

// ---------- the staff's forbidden words ----------

const plain = (text: string): string =>
  text
    // Signs that would become letters of the word before them: `free™`.
    .replace(/[\u2116\u2120-\u2122]/g, ' ')
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFC')
    .replace(/[\p{Pd}\u2212]/gu, '-')
    .replace(/[\u2018\u2019\u02bc\u201b\u2032\uff07\u0060\u00b4]/g, "'")
    .replace(/\s+/g, ' ');

/** Scripts written without spaces between words. */
const UNSPACED =
  /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}]/u;
const WORD_CHARACTER = /[\p{L}\p{N}\p{M}]/u;

/** The code point that ends before `at`, or ''. */
function before(text: string, at: number): string {
  return Array.from(text.slice(Math.max(0, at - 2), at)).at(-1) ?? '';
}
const after = (text: string, at: number): string => {
  const code = text.codePointAt(at);
  return code === undefined ? '' : String.fromCodePoint(code);
};

function occurs(phrase: string, entry: string): boolean {
  const characters = Array.from(entry);
  const openStart = UNSPACED.test(characters[0] as string);
  const openEnd = UNSPACED.test(characters.at(-1) as string);
  for (let at = phrase.indexOf(entry); at >= 0; at = phrase.indexOf(entry, at + 1)) {
    const startsWord = openStart || !WORD_CHARACTER.test(before(phrase, at));
    if (startsWord && (openEnd || !WORD_CHARACTER.test(after(phrase, at + entry.length)))) {
      return true;
    }
  }
  return false;
}

/** A mark ends a phrase. */
const phrasesOf = (text: string): string[] => text.split(/\{\{\w+\}\}/);

/** The entries of `list`, as written there, that occur in one of `texts`: whole words, any case. */
export function forbiddenIn(texts: readonly string[], list: readonly string[]): string[] {
  const phrases = texts.flatMap(phrasesOf).map(plain);
  return list.filter((entry) => {
    const wanted = plain(entry).trim();
    return wanted !== '' && phrases.some((phrase) => occurs(phrase, wanted));
  });
}

// ---------- languages ----------

const baseOf = (lang: string): string => lang.toLowerCase().split('-')[0] as string;

/** Whether every key of the group has a text in `lang`: laid over in it, or built in. */
export function speaks(content: TextContent, lang: string): boolean {
  const read = readContent(content);
  if (typeof read === 'string' || typeof lang !== 'string') return false;
  const wanted = [lang, baseOf(lang)];
  const laid = new Map(read.texts);
  return read.group.keys.every((key) => {
    const langs = laid.get(key);
    return langs
      ? langs.some(([own]) => wanted.includes(own))
      : wanted.some((tag) => EMAIL_LANGUAGES.includes(tag));
  });
}

// ---------- facts and limits ----------

const WORDS_IN_A_RUN = 5;
const segmenter = new Intl.Segmenter('en', { granularity: 'word' });

/** Every text anybody could get from this version: laid over, else built in, every language. */
function effectiveTexts(read: Read): string[] {
  const laid = new Map(read.texts);
  return read.group.keys.flatMap((key) => {
    const own = new Map(laid.get(key) ?? []);
    for (const lang of EMAIL_LANGUAGES) {
      if (!own.has(lang)) own.set(lang, emailText(key, lang));
    }
    return [...own.values()];
  });
}

/** Every run of 1 to 5 words, as written, in lower and upper case and with a capital first letter. */
function runsOf(texts: readonly string[]): Set<string> {
  const runs = new Set<string>();
  for (const phrase of texts.flatMap(phrasesOf)) {
    const words: { at: number; end: number }[] = [];
    for (const { segment, index, isWordLike } of segmenter.segment(phrase)) {
      if (isWordLike) words.push({ at: index, end: index + segment.length });
    }
    words.forEach(({ at }, i) => {
      for (const { end } of words.slice(i, i + WORDS_IN_A_RUN)) {
        const run = phrase.slice(at, end);
        const lower = run.toLowerCase();
        const [first = '', ...rest] = lower;
        runs.add(run).add(lower).add(run.toUpperCase());
        runs.add(first.toUpperCase() + rest.join(''));
      }
    });
  }
  return runs;
}

/** An own property of `value`; anything unreadable throws to the caller. */
const property = (value: unknown, name: string): { there: boolean; value?: unknown } =>
  typeof value === 'object' && value !== null && Object.hasOwn(value, name)
    ? { there: true, value: (value as Record<string, unknown>)[name] }
    : { there: false };

/** `forbidden`: the staff's saved list. Pure; the kind reads the list. */
export function textFacts(
  version: { ref: string; content: unknown },
  act: string,
  input: unknown,
  forbidden: readonly string[],
): Facts {
  try {
    const ref: unknown = version.ref;
    const content: unknown = version.content;
    const read = readContent(content);
    const faults = new Set<TextFaultCode>(
      typeof read === 'string' ? [read] : faultsOfRead(read).map((fault) => fault.code),
    );
    let words: string[] = [];
    if (typeof read !== 'string') {
      const expected = refOf(read.group.key, textsObject(read.texts));
      // The gate asks with a stand-in before a proposal has its true `ref`, and again with that one.
      const standIn = act === 'use' && typeof ref === 'string' && ref.startsWith('proposal:');
      const badSum = read.builtIn !== undefined && !/^[0-9a-f]{64}$/.test(read.builtIn);
      if ((ref !== expected && !standIn) || badSum) faults.add('text_ref');
      const asked = property(input, 'group');
      if (asked.there && asked.value !== read.group.key) faults.add('text_group');
      if (act === 'use') {
        const texts = effectiveTexts(read);
        words = [...new Set([...runsOf(texts), ...forbiddenIn(texts, forbidden)])];
      }
    }
    return { faults: [...faults].sort(), words };
  } catch {
    return { faults: ['text_shape'], words: [] };
  }
}

// Frozen to the last list: whoever is handed a limit cannot change it for the whole process.
const never = (code: string, act: string, fact: string, value: LimitSpec['value']): LimitSpec =>
  Object.freeze({ code, kind: 'never', act, fact, op: 'none_of', value: Object.freeze(value) });
const fixed = (codes: readonly TextFaultCode[]): LimitSpec['value'] => ({
  fixed: Object.freeze([...codes]),
});

export const TEXT_LIMITS: readonly LimitSpec[] = Object.freeze([
  ...FAULT_CODES.map((code) => never(code, 'use', 'faults', fixed([code]))),
  never('text_send', 'send', 'faults', fixed(FAULT_CODES)),
  never('text_words_never', 'use', 'words', { staff: true, type: 'list' }),
]);
