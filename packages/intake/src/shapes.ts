// How dates, times, numbers and amounts are written in text cells, and the readers of them. The
// detection of columns and the applying of a plan read the same texts, so both use this file.
// Nothing here knows a locale, a clock or a time zone. Texts are given trimmed. No pattern holds
// a repetition inside a repetition, and the longest text read is `MAX_LENGTH`.
import { isCurrency } from '@erp/money';

/** A longer text is no date, no time and no number. */
const MAX_LENGTH = 64;

// ---- dates

/** The words of the twelve months: English and Swedish, full and short, in lower case. */
const MONTH_WORDS = [
  'jan january januari',
  'feb february februari',
  'mar march mars',
  'apr april',
  'may maj',
  'jun june juni',
  'jul july juli',
  'aug august augusti',
  'sep sept september',
  'oct october okt oktober',
  'nov november',
  'dec december',
];
const MONTH_SHORT = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const MONTHS: ReadonlyMap<string, number> = new Map(
  MONTH_WORDS.flatMap((words, index) => words.split(' ').map((word) => [word, index + 1] as const)),
);

/**
 * Month words, English or Swedish, full or short, in any case and with or without a dot after
 * them, as the English short form: `5 juni 2024` is `5 Jun 2024`. Every other word stays.
 */
export function canonicalMonths(text: string): string {
  return text.replace(/(\p{L}+)\.?/gu, (word, name: string) => {
    const month = MONTHS.get(name.toLowerCase());
    return month === undefined ? word : (MONTH_SHORT[month - 1] as string);
  });
}

/** Every way a date is written, as `date-fns` patterns: day first, month first, year first. */
export const DATE_SHAPES = [
  'dd/MM/yyyy',
  'dd.MM.yyyy',
  'dd-MM-yyyy',
  'dd/MM/yy',
  'dd.MM.yy',
  'dd-MM-yy',
  'd MMM yyyy',
  'd-MMM-yyyy',
  'd MMM yy',
  'd-MMM-yy',
  'MM/dd/yyyy',
  'MM.dd.yyyy',
  'MM-dd-yyyy',
  'MM/dd/yy',
  'MM.dd.yy',
  'MM-dd-yy',
  'MMM d, yyyy',
  'MMM d yyyy',
  'yyyy/MM/dd',
  'yyyy.MM.dd',
  'yyyy-MM-dd',
  'yy-MM-dd',
] as const;
/** What stands between a date and a time, as it is written in a pattern. */
export const TIME_JOINERS = [' ', "'T'", ', '] as const;
export const TIME_SHAPES = ['HH:mm', 'HH:mm:ss', 'h:mm a', 'h:mm:ss a'] as const;

/** A day of the calendar as one pattern reads it. */
export interface DateReading {
  pattern: string;
  year: number;
  month: number;
  day: number;
}
/** The same with the wall time; a fraction of a second and an own offset are left out. */
export interface DateTimeReading extends DateReading {
  hour: number;
  minute: number;
  second: number;
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
function isDay(year: number, month: number, day: number): boolean {
  const leap = month === 2 && year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day >= 1 && day <= (MONTH_DAYS[month - 1] ?? 0) + (leap ? 1 : 0);
}

/** What the three patterns below give: the whole text and four groups, each always there. */
type Groups = [string, string, string, string, string] | null;
const NUMERIC_DATE = /^(\d{1,4})([/.-])(\d{1,2})\2(\d{1,4})$/;
const DAY_MONTH_YEAR = /^(\d{1,2})([ -])(\p{L}{3,9})\.?\2(\d{4}|\d{2})$/u;
const MONTH_DAY_YEAR = /^(\p{L}{3,9})\.? (\d{1,2})(,?) (\d{4})$/u;

/** Every reading of `text` as a date, in the order of `DATE_SHAPES`; none for a day no calendar has. */
export function dateReadings(text: string): DateReading[] {
  const out: DateReading[] = [];
  if (text.length > MAX_LENGTH) return out;
  const add = (pattern: string, yearText: string, month: number, day: number) => {
    let year = Number(yearText);
    if (yearText.length === 2) year += year < 50 ? 2000 : 1900;
    if (year >= 1000 && isDay(year, month, day)) out.push({ pattern, year, month, day });
  };

  const numeric = NUMERIC_DATE.exec(text) as Groups;
  if (numeric !== null) {
    const [, a, sign, b, c] = numeric;
    if (a.length === 4 && c.length <= 2) {
      add(`yyyy${sign}MM${sign}dd`, a, Number(b), Number(c));
    } else if (a.length <= 2 && (c.length === 4 || c.length === 2)) {
      const year = c.length === 4 ? 'yyyy' : 'yy';
      add(`dd${sign}MM${sign}${year}`, c, Number(b), Number(a));
      add(`MM${sign}dd${sign}${year}`, c, Number(a), Number(b));
      if (sign === '-' && a.length === 2 && b.length === 2 && c.length === 2) {
        add('yy-MM-dd', a, Number(b), Number(c));
      }
    }
    return out;
  }
  const dayFirst = DAY_MONTH_YEAR.exec(text) as Groups;
  if (dayFirst !== null) {
    const [, day, sign, name, year] = dayFirst;
    const pattern = `d${sign}MMM${sign}${year.length === 4 ? 'yyyy' : 'yy'}`;
    add(pattern, year, MONTHS.get(name.toLowerCase()) ?? 0, Number(day));
    return out;
  }
  const monthFirst = MONTH_DAY_YEAR.exec(text) as Groups;
  if (monthFirst !== null) {
    const [, name, day, comma, year] = monthFirst;
    add(`MMM d${comma} yyyy`, year, MONTHS.get(name.toLowerCase()) ?? 0, Number(day));
  }
  return out;
}

const TIME =
  /(, |[ T])(\d{1,2}):(\d{2})(?::(\d{2})([.,]\d+)?)?(?: ([AaPp])[Mm])?(?:Z|[+-](\d{2})(?::?(\d{2}))?)?$/;

/** Every reading of `text` as a date with a time of day; the patterns hold both. */
export function dateTimeReadings(text: string): DateTimeReading[] {
  if (text.length > MAX_LENGTH || !text.includes(':')) return [];
  const time = TIME.exec(text);
  if (time === null) return [];
  const [, joiner, hourText, minuteText, secondText, , half, offsetHour = '0', offsetMinute = '0'] =
    time;
  const minute = Number(minuteText);
  const second = Number(secondText ?? 0);
  let hour = Number(hourText);
  if (minute > 59 || second > 59 || Number(offsetHour) > 14 || Number(offsetMinute) > 59) return [];
  if (half === undefined) {
    if (hour > 23) return [];
  } else {
    if (hour < 1 || hour > 12) return [];
    hour = (hour % 12) + (half.toLowerCase() === 'p' ? 12 : 0);
  }
  const seconds = secondText === undefined ? '' : ':ss';
  const shape = half === undefined ? `HH:mm${seconds}` : `h:mm${seconds} a`;
  const tail = (joiner === 'T' ? "'T'" : joiner) + shape;
  return dateReadings(text.slice(0, time.index)).map((date) => ({
    ...date,
    pattern: date.pattern + tail,
    hour,
    minute,
    second,
  }));
}

// ---- numbers

export interface NumberFormat {
  decimal: '.' | ',';
  thousands?: string;
}
/** Every way a number is written; of several that say the same, the first is taken. */
export const NUMBER_FORMATS: readonly NumberFormat[] = [
  { decimal: '.' },
  { decimal: ',' },
  { decimal: ',', thousands: ' ' },
  { decimal: '.', thousands: ' ' },
  { decimal: '.', thousands: ',' },
  { decimal: ',', thousands: '.' },
  { decimal: '.', thousands: "'" },
  { decimal: ',', thousands: "'" },
];

/** A space also stands for the two no-break spaces, `'` for the curved one. */
const GROUP_SIGNS: ReadonlyMap<string, string> = new Map([
  [' ', '[ \\u00a0\\u202f]'],
  ["'", "['\\u2019]"],
  ['.', '\\.'],
  [',', ','],
]);
/** One pattern for each pair of signs; group 1 is the whole part, group 2 the decimals. */
const PATTERNS: ReadonlyMap<string, RegExp> = new Map(
  ['.', ','].flatMap((decimal) =>
    ['', ...GROUP_SIGNS.keys()].map((thousands) => {
      const grouped = `[1-9]\\d{0,2}(?:${GROUP_SIGNS.get(thousands)}\\d\\d\\d)+|`;
      const whole = `${thousands === '' ? '' : grouped}0|[1-9]\\d*`;
      return [decimal + thousands, new RegExp(`^(${whole})(?:\\${decimal}(\\d+))?$`)] as const;
    }),
  ),
);

/**
 * The number `text` holds when it is written with these signs, as a plain `-1234.50`; null when
 * it holds none. A sign or round brackets make it negative; a leading zero (`0123`), an exponent
 * and a per cent sign make it no number. A number without grouping reads with every `thousands`.
 */
export function readDecimal(text: string, { decimal, thousands }: NumberFormat): string | null {
  if (text.length > MAX_LENGTH) return null;
  const first = text[0];
  const brackets = first === '(' && text.endsWith(')');
  const minus = first === '-' || first === '\u2212';
  const digits = brackets ? text.slice(1, -1) : minus || first === '+' ? text.slice(1) : text;
  const parts = PATTERNS.get(decimal + (thousands ?? ''))?.exec(digits);
  if (!parts) return null;
  const whole = (parts[1] as string).replace(/\D/g, '');
  const sign = brackets || minus ? '-' : '';
  return parts[2] === undefined ? sign + whole : `${sign}${whole}.${parts[2]}`;
}

// ---- amounts

const KRONOR = ['SEK', 'NOK', 'DKK', 'ISK'];
/** What a sign can mean; an ISO code means itself. */
const SIGNS: ReadonlyMap<string, readonly string[]> = new Map([
  ['€', ['EUR']],
  ['£', ['GBP']],
  [
    '$',
    (
      'USD CAD AUD NZD SGD HKD TWD MXN ARS CLP COP UYU DOP CUP JMD TTD BBD BSD BZD BMD BND FJD ' +
      'GYD KYD LRD NAD SBD SRD XCD'
    ).split(' '),
  ],
  ['¥', ['JPY', 'CNY']],
  ['kr', KRONOR],
  ['kr.', KRONOR],
  [':-', KRONOR],
]);

/** The currencies a mark of `splitMark` can mean; none for a text that is no mark. */
export function currenciesOf(mark: string): readonly string[] {
  return SIGNS.get(mark) ?? (isCurrency(mark) ? [mark] : []);
}

const MARK_BEFORE = /^([-\u2212+(]?)([A-Z]{3}|kr\.?|[€£$¥])[ \u00a0\u202f]?/;
const MARK_AFTER = /[ \u00a0\u202f]?([A-Z]{3}|kr\.?|[€£$¥]|:-)(\)?)$/;

/**
 * An amount without its currency mark, and the mark: `1 250 kr` is `1 250` and `kr`. A sign or an
 * opening bracket may stand before the mark (`-£5.00` is `-5.00`). `amount` is not read here.
 */
export function splitMark(text: string): { amount: string; mark: string | null } {
  if (text.length <= MAX_LENGTH) {
    const before = MARK_BEFORE.exec(text);
    if (before !== null && currenciesOf(before[2] as string).length > 0) {
      return { amount: before[1] + text.slice(before[0].length), mark: before[2] as string };
    }
    const after = MARK_AFTER.exec(text);
    if (after !== null && currenciesOf(after[1] as string).length > 0) {
      return { amount: text.slice(0, after.index) + after[2], mark: after[1] as string };
    }
  }
  return { amount: text, mark: null };
}

// ---- the currency a header names

/**
 * ISO codes that are words or short forms of English and Swedish too: `Price all`, `Top price`,
 * `Svc amount` say nothing of leks, pa'anga or colones, and nobody can tell from the header alone.
 * Codes that are in daily use as such (`SEK`, `NOK`, `CAD`) or only a name (`RON`) are left out.
 */
const WORD_CODES: ReadonlySet<string> = new Set(
  'ALL BAM BOB COP CUP DOP GEL JOD MAD MOP MUR NIO OMR PEN RUB SOS SVC TOP TRY VED'.split(' '),
);
/** Where `priceEUR` and `EURPrice` go on with another word. */
const HUMPS = /(?<=\p{Ll})(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/gu;
/** What sets a code that is a word apart, `(all)`; a space, a dash or `_` (`price_all`) does not. */
const APART_BEFORE = /\p{Ps}$/u;
const APART_AFTER = /^\p{Pe}/u;
/** Letters joined to a sign, `US$`, and the dollar countries that also stand apart: `US $`, `$ (US)`. */
const JOINED = /(?<![\p{L}\p{M}\p{N}])[A-Z]{1,2}$/u;
const DOLLAR_BEFORE =
  /(?<![\p{L}\p{M}\p{N}])(US|CA|AU|NZ|HK|SG)(?=[ \u00a0\u202f\p{Ps}\p{Pe}]{1,2}$)/u;
const DOLLAR_AFTER =
  /(?<=^[ \u00a0\u202f\p{Ps}\p{Pe}]{0,2})(US|CA|AU|NZ|HK|SG)(?![\p{L}\p{M}\p{N}])/u;

/** The letters that say more of the sign at this place; empty when none do. */
function lettersOf(text: string, index: number, sign: string): string {
  const before = text.slice(Math.max(0, index - 5), index);
  const after = text.slice(index + 1, index + 6);
  const country = () => DOLLAR_BEFORE.exec(before) ?? DOLLAR_AFTER.exec(after);
  return (JOINED.exec(before) ?? (sign === '$' ? country() : null))?.[0] ?? '';
}

// The server has the same reader of a scale (`intake/ai-map-request.ts`), word for word;
// `ai-map-header-scale.test.ts` there holds the two together.

/** What says thousands or millions, joined to a code or `kr` (`kEUR`, `mnkr`) or beside a code or sign. */
const MARKED = /^(?:K|T|MN|MM?)(KR|[A-Z]{3})$/;
const MARKS: ReadonlySet<string> = new Set('K T M MM MN MILJ 000'.split(' '));
/** Letters that say whose dollar it is; a mark before them is a mark before the sign: `kA$`, `M US $`. */
const DOLLAR_LETTERS = /(?:(?:US|CA|AU|NZ|HK|SG|MX|NT) ?|[ACS])(?=\$)/g;
/** The words that say it wherever they stand; `MN` in capitals is Minnesota too. */
const SCALE_WORDS: ReadonlySet<string> = new Set(
  'THOUSAND THOUSANDS MILLION MILLIONS TUSEN TUSENTAL MILJON MILJONER MN MLN MIO 000S'.split(' '),
);
/** A mark and a code that are together a word of English or Swedish: `Mars` is a month. */
const MARKED_WORDS: ReadonlySet<string> = new Set(
  'KALL KERN KRON MALL MARS MILS TALL TARS TERN TRON TSAR'.split(' '),
);
/** `EURm`: a code in capitals and a mark in small letters, which the humps would tear apart. */
const CODE_THEN_MARK = /(?<![\p{Lu}\p{M}\p{N}])([A-Z]{3})(?:k|t|mn|mm?)(?![\p{Ll}\p{M}\p{N}])/gu;
/** What may stand between a mark and its code or sign; a `/` says `per`: `SEK/m`, `Pris/m SEK`. */
const GAP = /^[\s\p{Pd}\p{Pc}\p{Ps}\p{Pe}.,:;'’]*$/u;
const SIGN_BEFORE = /\p{Sc}[\s\p{Pd}\p{Pc}\p{Ps}\p{Pe}.,:;'’]*$/u;
const SIGN_AFTER = /^[\s\p{Pd}\p{Pc}\p{Ps}\p{Pe}.,:;'’]*\p{Sc}/u;
const WORDS = /[\p{L}\p{M}\p{N}]+/gu;

/** Whether the word is a code with a mark before it, and not a word of the language. */
function isMarkedCode(word: string, isCapitals: boolean): boolean {
  const upper = word.toUpperCase();
  const code = MARKED.exec(upper)?.[1];
  if (code === undefined || (code !== 'KR' && !isCurrency(code))) return false;
  // As with a code that is a word, the only capitals of a header set it apart: `Price MARS`.
  return !MARKED_WORDS.has(upper) || (!isCapitals && /[A-Z]{3}$/.test(word));
}

/**
 * Whether a header says that its amounts are in thousands or millions: `kEUR`, `Tkr`, `EUR k`,
 * `M$`, `SEK million`. What follows `per` is a unit (`Price per m EUR`, `Cost per thousand`), and
 * three letters that are a code (`KES`) are only that code.
 */
function saysScale(header: string): boolean {
  const raw = header
    .trim()
    .replace(/[´′]/g, "'") // typed for an apostrophe: `´000`
    .normalize('NFKC')
    .replace(DOLLAR_LETTERS, '');
  for (const { 1: code = '' } of raw.matchAll(CODE_THEN_MARK)) if (isCurrency(code)) return true;
  const text = raw.replace(HUMPS, ' ');
  const isCapitals = !/[^\P{L}\p{Lu}]/u.test(raw);
  const words = [...text.matchAll(WORDS)];
  // `kEUR` is one word as it is written, and `priceMEUR` holds one behind its hump.
  const isMarked = ({ 0: word }: RegExpExecArray) => isMarkedCode(word, isCapitals);
  if (words.some(isMarked) || [...raw.matchAll(WORDS)].some(isMarked)) return true;

  const isMoney = (word: string) => word === 'KR' || isCurrency(word);
  return words.some(({ 0: found, index }, n) => {
    const word = found.toUpperCase();
    if (!MARKS.has(word) && !SCALE_WORDS.has(word)) return false;
    const before = words[n - 1];
    const after = words[n + 1];
    const previous = before?.[0].toUpperCase() ?? '';
    const next = after?.[0].toUpperCase() ?? '';
    const lead = text.slice(before === undefined ? 0 : before.index + before[0].length, index);
    const tail = text.slice(index + found.length, after?.index);
    if (previous === 'PER') return false;
    if (SCALE_WORDS.has(word) && found !== 'MN') return true;
    if (word === '000') {
      if (/^['’‘`]$/.test(tail) && next === 'S') return true;
      if (lead.length === 1 && /\p{N}$/u.test(previous)) return false; // `1 000`, `1'000`
      if (/['’‘`]$/.test(lead)) return true;
    }
    // `Pris/m SEK` is by the metre; no unit is called `k`, so `Revenue/k EUR` says thousands.
    if (word !== 'K' && /\/\s*$/.test(lead)) return false;
    const isNear = GAP.test(lead);
    const isNextNear = GAP.test(tail);
    // `t.o.m.` and `m m` are short forms of Swedish.
    const isShort = (isNear && /^[OM]$/.test(previous)) || (isNextNear && /^[OM]$/.test(next));
    if ((word === 'T' || word === 'M') && isShort) return false;
    return (
      SIGN_BEFORE.test(lead) ||
      SIGN_AFTER.test(tail) ||
      (isNear && isMoney(previous)) ||
      (isNextNear && isMoney(next))
    );
  });
}

/**
 * The currency a header names, as `Price EUR`, `price_eur` or `Amount (USD)` do; `undefined` when it
 * names none, `null` when it names one that nobody can be sure of: two of them, a code that may be a
 * word, or a sign that does not mean `usual`, the workspace's own currency, where it has several
 * meanings. It is `null` too when the amounts are in thousands or millions, for no plan can say a
 * scale. The server has the same reader (`headerCurrency` of `intake/ai-map-request.ts`), for this
 * one is not exported: `ai-map-header-currency.test.ts` there holds the two together.
 */
export function headerCurrency(
  header: string,
  usual: string | undefined,
): string | null | undefined {
  if (saysScale(header)) return null;
  const text = header.trim().normalize('NFC').replace(HUMPS, ' ');
  const isCapitals = !/[^\P{L}\p{Lu}]/u.test(text);
  const codes = new Set<string>();
  /** What each sign can mean; letters beside it say more: `US$` is no Canadian dollar. */
  const signs: { meanings: readonly string[]; letters: string }[] = [];
  for (const { 0: word, index } of text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
    const code = word.normalize('NFKC').toUpperCase();
    if (code === 'KR') signs.push({ meanings: currenciesOf('kr'), letters: '' });
    if (!isCurrency(code)) continue;
    const end = index + word.length;
    const isApart =
      APART_BEFORE.test(text.slice(Math.max(0, index - 1), index)) &&
      APART_AFTER.test(text.slice(end, end + 1));
    const isWord = WORD_CODES.has(code) && !isApart && (isCapitals || word !== code);
    if (isWord) return null;
    codes.add(code);
  }
  for (const { 0: sign, index } of text.matchAll(/\p{Sc}/gu)) {
    const plain = sign.normalize('NFKC');
    signs.push({ meanings: currenciesOf(plain), letters: lettersOf(text, index, plain) });
  }
  if (codes.size > 1) return null;
  const [code] = codes;
  if (signs.length === 0) return code;
  const plain = signs.find(({ meanings }) => meanings.length === 1)?.meanings[0];
  const meant = code ?? plain ?? usual;
  const isMeant = signs.every(
    ({ meanings, letters }) =>
      meant !== undefined && meanings.includes(meant) && meant.startsWith(letters),
  );
  return isMeant ? meant : null;
}
