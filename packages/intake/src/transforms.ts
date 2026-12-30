// One text of a cell and one transform of a plan give one value, or one issue code (design part
// 40, 14.3). A text that could be two things is an issue: a wrong amount, day or number written
// without a word costs a person more than a question. Nothing here reads a clock or the time zone
// and locale of the process, and nothing throws for any text. The length is checked before any
// pattern, and no pattern holds a repetition inside a repetition.
import { tzOffset } from '@date-fns/tz';
import { utc } from '@date-fns/utc';
import { currencyDigits, isCurrency, isTimeZone, roundHalfAway } from '@erp/money';
import { isValid } from 'date-fns/isValid';
import { parse } from 'date-fns/parse';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { isDateFormat } from './date-format.ts';
import { normalizeHeader } from './headers.ts';
import { canonicalMonths, currenciesOf, readDecimal, splitMark } from './shapes.ts';
import type { IntakeValue, OptionRef, RowIssue, Transform } from './types.ts';

export interface TransformContext {
  defaultCountry?: string;
  defaultCurrency?: string;
  /** The cell of the column a `money` transform names for the currency. */
  currencyCell?: string | null;
}
/** `null`: the cell gives no value. `text` is what the issue is about, trimmed and not cut. */
export type TransformResult =
  | { value: IntakeValue }
  | { issue: RowIssue['code']; text: string }
  | null;

type OfKind<K extends Transform['kind']> = Extract<Transform, { kind: K }>;

const refuse = (issue: RowIssue['code'], text: string): TransformResult => ({ issue, text });
/** The value, or the issue when there is none. */
const valueOr = (value: IntakeValue | null, issue: RowIssue['code'], text: string) =>
  value === null ? refuse(issue, text) : { value };

// ---- names

/** Words that belong to the last name after them. */
const PARTICLES: ReadonlySet<string> = new Set('von van der den de da di la af du'.split(' '));

function namePart(part: 'first' | 'last', text: string): string {
  const comma = text.indexOf(',');
  if (comma >= 0) {
    return (part === 'last' ? text.slice(0, comma) : text.slice(comma + 1)).trim();
  }
  const words = [...text.matchAll(/\S+/g)];
  if (words.length === 1) return part === 'first' ? text : '';
  let start = words.length - 1;
  while (start > 1 && PARTICLES.has((words[start - 1]?.[0] ?? '').toLowerCase())) start--;
  const at = words[start]?.index ?? 0;
  return part === 'first' ? text.slice(0, at).trim() : text.slice(at);
}

// ---- addresses and telephone numbers

const MAX_EMAIL = 254;

/** The same answers as `normalizeEmailKey` of the inbox: one `@`, and a dot inside what follows. */
function readEmail(text: string): string | null {
  const address = text.toLowerCase();
  if (address.length > MAX_EMAIL || !/^[^\s@]+@[^\s@]+$/.test(address)) return null;
  const domain = address.slice(address.indexOf('@') + 1);
  return domain.lastIndexOf('.', domain.length - 2) > 0 ? address : null;
}

const MAX_URL = 2000;
/** `mailto:` and `https:`, not the host and port of `example.com:8080`. */
const SCHEME = /^[a-z][a-z\d+.-]*:(?!\d)/i;

function readUrl(text: string): string | null {
  if (text.length > MAX_URL || /\s/.test(text)) return null;
  const hasScheme = SCHEME.test(text);
  // Without a scheme the host comes first. A URL skips every slash in front of it, so the path
  // `/about.html` would be the host `about.html`, and `\\server.local\share` a page too.
  if (hasScheme ? !/^https?:\/\//i.test(text) : /^[\\/]/.test(text)) return null;
  const address = hasScheme ? text : `https://${text}`;
  if (address.length > MAX_URL) return null;
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (!/[^.]\.[^.]/.test(url.hostname)) return null;
  // `anna@example.com` is an address for e-mail, not a page of a user `anna`.
  if (!hasScheme && (url.username !== '' || url.password !== '')) return null;
  // A URL reads a bare number as an IP address: `12.5` is 12.0.0.5, `5` is 0.0.0.5.
  if (/^[\d.]+$/.test(url.hostname) && !address.includes(url.hostname)) return null;
  return address;
}

const MAX_PHONE = 40;

/** For a number with a country code, the same answers as `normalizePhoneKey` of the inbox. */
function readPhone(text: string, country: string | undefined): string | null {
  if (text.length > MAX_PHONE) return null;
  const written = text.replace(/^00/, '+');
  const international = written.startsWith('+');
  if (!international && country === undefined) return null;
  const parsed = parsePhoneNumberFromString(
    written,
    international ? undefined : (country as Parameters<typeof parsePhoneNumberFromString>[1]),
  );
  return parsed?.isValid() ? parsed.number : null;
}

// ---- numbers and amounts

function applyNumber(transform: OfKind<'number'>, text: string): TransformResult {
  const plain = readDecimal(text, transform);
  if (plain === null) return refuse('invalid_number', text);
  const value = Number(plain);
  if (Math.abs(value) > Number.MAX_SAFE_INTEGER) return refuse('out_of_range', text);
  return { value: value === 0 ? 0 : value }; // no -0
}

/**
 * The currency of an amount with this mark, or the text that is wrong. What the plan or the
 * currency cell says must be something the mark can mean; a mark never overrules it silently.
 */
function currencyOf(
  { currency }: OfKind<'money'>,
  text: string,
  mark: string | null,
  { currencyCell, defaultCurrency }: TransformContext,
): { code: string } | { wrong: string } {
  const meanings = mark === null ? null : currenciesOf(mark);
  let code: string | undefined;
  const cell = 'fixed' in currency ? '' : (currencyCell ?? '').trim();
  if ('fixed' in currency) {
    code = currency.fixed;
  } else if (cell !== '') {
    const upper = cell.toUpperCase();
    const named = isCurrency(upper) ? [upper] : currenciesOf(cell);
    if (named.length !== 1) return { wrong: cell };
    code = named[0];
  } else {
    code = meanings?.length === 1 ? meanings[0] : defaultCurrency;
  }
  if (code === undefined || !isCurrency(code)) return { wrong: text };
  return meanings === null || meanings.includes(code) ? { code } : { wrong: text };
}

/** `-1234.505` in minor units with this many digits; the half goes away from zero. */
function toMinor(plain: string, digits: number): bigint {
  const [whole = '', fraction = ''] = plain.split('.');
  const scaled = BigInt(whole + fraction);
  const extra = fraction.length - digits;
  return extra > 0 ? roundHalfAway(scaled, 10n ** BigInt(extra)) : scaled * 10n ** BigInt(-extra);
}

function applyMoney(
  transform: OfKind<'money'>,
  text: string,
  context: TransformContext,
): TransformResult {
  const { amount, mark } = splitMark(text);
  const plain = readDecimal(amount, transform);
  if (plain === null) return refuse('invalid_money', text);
  const currency = currencyOf(transform, text, mark, context);
  if ('wrong' in currency) return refuse('unknown_currency', currency.wrong);
  const minor = toMinor(plain, currencyDigits(currency.code));
  if (minor > Number.MAX_SAFE_INTEGER || minor < Number.MIN_SAFE_INTEGER) {
    return refuse('out_of_range', text);
  }
  return { value: { amount: Number(minor), currency: currency.code } };
}

// ---- dates

const MAX_DATE = 64;
const DAY = 86_400_000;
const MINUTE = 60_000;
const MAX_OFFSET = 14 * 60;
/** `yy` is a year from 1950 to 2049. */
const REFERENCE = new Date(Date.UTC(2000, 0, 1));

const OFFSET = /([+-])(\d\d)(?::?(\d\d))?$/;
/** A pattern that quotes the offset (`HH:mm:ss'Z'`); it must not hide what the cell says. */
const QUOTED_OFFSET = /'(?:Z|[+-]\d\d(?::?\d\d)?)'$/;
/** A fraction of a second at the end; only AM or PM may follow it. */
const FRACTION = /[.,](\d+)(?= ?(?:[ap]\.?m\.?)?$)/i;
/** A month as `canonicalMonths` writes it. `date-fns` alone takes `M` for March. */
const MONTH = /(?:^|\P{L})(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?!\p{L})/u;
/** AM or PM. `date-fns` alone takes `9:00 at night` for nine in the morning. */
const HALF_DAY = /(?:^|\P{L})[ap]\.?m(?!\p{L})/iu;

/** What reading a cell needs to know of a pattern. */
interface DateReader {
  pattern: string;
  /** How many digits each row of digits has: `[1, 2]`, or exactly `[n, n]`. */
  digits: (readonly [least: number, most: number])[];
  hasTime: boolean;
  endsWithSeconds: boolean;
  hasMonthName: boolean;
  hasHalfDay: boolean;
}

/** A pattern without its quoted words; of those only the digits count. */
const withoutQuoted = (pattern: string) =>
  pattern.replace(/'(?:''|[^'])*'/g, (quoted) => quoted.replace(/\D+/g, ' '));
const hasTimeOutsideQuotes = (pattern: string) => /[Hhmsa]/.test(withoutQuoted(pattern));

function dateReader(format: string): DateReader | null {
  if (!isDateFormat(format)) return null;
  // `canonicalMonths` takes the dot after a month away.
  const dotless = format.replace(/(M{3,4})\./, '$1');
  const pattern = hasTimeOutsideQuotes(dotless) ? dotless.replace(QUOTED_OFFSET, '') : dotless;
  const bare = withoutQuoted(pattern);
  const rows = bare.replace(/M{3,4}/, ' ').match(/[yMdHhms\d]+/g) ?? [];
  return {
    pattern,
    digits: rows.map((row) =>
      /^([MdHhms])\1?$/.test(row) ? ([1, 2] as const) : ([row.length, row.length] as const),
    ),
    hasTime: hasTimeOutsideQuotes(pattern),
    endsWithSeconds: /s ?a*$/.test(bare),
    hasMonthName: bare.includes('MMM'),
    hasHalfDay: bare.includes('a'),
  };
}

/** A wall time as if it were UTC, and the minutes of the cell's own offset. */
interface WallTime {
  wall: number;
  offset: number | null;
}

function readWallTime(cell: string, reader: DateReader): WallTime | null {
  if (cell.length > MAX_DATE) return null;
  const { digits } = reader;
  const rowsOf = (part: string) => part.match(/\d+/g) ?? [];
  let text = cell;
  let offset: number | null = null;
  let fraction = '';
  if (reader.hasTime) {
    // More rows of digits than the pattern has: so `-2024` of `14:30 05-06-2024` is no offset,
    // and `.05` of `14.30.05` no fraction.
    if (text.endsWith('Z')) {
      offset = 0;
      text = text.slice(0, -1);
    } else if (rowsOf(text).length > digits.length) {
      const own = OFFSET.exec(text);
      if (own !== null) {
        const minutes = Number(own[3] ?? 0);
        const total = Number(own[2]) * 60 + minutes;
        if (minutes > 59 || total > MAX_OFFSET) return null;
        offset = own[1] === '-' ? -total : total;
        text = text.slice(0, own.index);
      }
    }
    if (reader.endsWithSeconds && rowsOf(text).length > digits.length) {
      text = text.replace(FRACTION, (_, found: string) => {
        fraction = found;
        return '';
      });
    }
  }
  // Signs between digits are what keeps them apart: `2024115` has two readings as `yyyyMMdd`,
  // and `5-6-24` is no `yy-MM-dd`.
  const rows = rowsOf(text);
  const fits = digits.every(([least, most], i) => {
    const length = rows[i]?.length ?? 0;
    return length >= least && length <= most;
  });
  if (rows.length !== digits.length || !fits) return null;
  if (reader.hasMonthName) {
    text = canonicalMonths(text);
    if (!MONTH.test(text)) return null;
  }
  if (reader.hasHalfDay && !HALF_DAY.test(text)) return null;
  // `date-fns` reads English month names (`enUS`) when no `locale` is given.
  const read = parse(text, reader.pattern, REFERENCE, { in: utc });
  if (!isValid(read) || read.getUTCFullYear() < 1000 || read.getUTCFullYear() > 9999) return null;
  // Less than a thousandth of a second is cut off.
  return { wall: read.getTime() + Number(fraction.slice(0, 3).padEnd(3, '0')), offset };
}

/** The offset of `zone` at the instant `at`, in minutes; old ones have seconds, as a fraction. */
function zoneOffset(zone: string, at: number): number {
  const date = new Date(at);
  const minutes = tzOffset(zone, date);
  if (minutes <= 0 || minutes >= 60) return minutes;
  // `tzOffset` loses the sign of an offset between -1:00 and 0:00 (Monrovia until 1972).
  const shown = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' });
  return shown.format(date).includes('GMT-') ? -minutes : minutes;
}

/**
 * The instant at which clocks in `zone` show `wall`: the first of two, and for a time the clock
 * skips the one as long after the change as the time is after the last one before it.
 */
function instantOf(wall: number, zone: string): number {
  const before = zoneOffset(zone, wall - DAY);
  const after = zoneOffset(zone, wall + DAY);
  const at = (offset: number) => Math.round(wall - offset * MINUTE);
  if (zoneOffset(zone, at(before)) === before) return at(before);
  return zoneOffset(zone, at(after)) === after ? at(after) : at(before);
}

/** What is prepared once for a transform; its format, zone and map are read as fixed from then on. */
const dateReaders = new WeakMap<OfKind<'date' | 'dateTime'>, DateReader | null>();

function applyDate(transform: OfKind<'date' | 'dateTime'>, text: string): TransformResult {
  let reader = dateReaders.get(transform);
  if (reader === undefined) {
    const zoned = transform.kind === 'date' || isTimeZone(transform.zone);
    reader = zoned ? dateReader(transform.format) : null;
    dateReaders.set(transform, reader);
  }
  const read = reader === null ? null : readWallTime(text, reader);
  if (read === null) return refuse('invalid_date', text);
  const { wall, offset } = read;
  if (transform.kind === 'date') return { value: new Date(wall).toISOString().slice(0, 10) };
  const at = offset === null ? instantOf(wall, transform.zone) : wall - offset * MINUTE;
  const instant = new Date(at).toISOString();
  // An instant outside the years 0000 to 9999 is written in another form.
  return valueOr(/^\d{4}-/.test(instant) ? instant : null, 'invalid_date', text);
}

// ---- yes and no, options

/** The two word lists of a transform as they are compared, prepared once like a `DateReader`. */
const wordSets = new WeakMap<OfKind<'boolean'>, { yes: Set<string>; no: Set<string> }>();

function applyBoolean(transform: OfKind<'boolean'>, text: string): TransformResult {
  let words = wordSets.get(transform);
  if (words === undefined) {
    const setOf = (list: string[]) => new Set(list.map((word) => word.trim().toLowerCase()));
    words = { yes: setOf(transform.trueValues), no: setOf(transform.falseValues) };
    wordSets.set(transform, words);
  }
  const word = text.toLowerCase();
  const yes = words.yes.has(word);
  return yes === words.no.has(word) ? refuse('invalid_boolean', text) : { value: yes };
}

type OptionMap = Record<string, OptionRef>;

/** Two options are the same when this is the same. */
const optionKey = (ref: OptionRef) =>
  'optionId' in ref ? `id ${ref.optionId}` : `new ${ref.newOption}`;

/**
 * The option a map's entry names, as a copy; none when it names none. `planSchema` passes over
 * the value of a key `__proto__`, so that one may be anything at all.
 */
function optionRef(entry: unknown): OptionRef | null {
  if (typeof entry !== 'object' || entry === null) return null;
  const { optionId, newOption } = entry as { optionId?: unknown; newOption?: unknown };
  if (typeof optionId === 'string') return { optionId };
  return typeof newOption === 'string' ? { newOption } : null;
}

/**
 * What two spellings of one option share: the normalized form and the signs that make another value
 * of it. `Won!` is `Won`, but `C#` is not `C`, `A+` not `A`, `>10` not `10` and `-5` not `5`. Empty
 * for a text of signs alone.
 */
function optionForm(text: string): string {
  const form = normalizeHeader(text);
  if (form === '') return '';
  const signs = text
    .normalize('NFKD')
    .trim()
    .replace(/[\u2212\u2013]/g, '-')
    // A minus counts before a number and at the end, not inside `Follow-up` or `2024-05`.
    .match(/[+#%*<>=~\u00b1\u2264\u2265\p{Sc}]|(?<![\p{L}\p{N}])-(?=\p{N})|-$/gu);
  return signs === null ? form : `${form} ${signs.join('')}`;
}

/** The option of each key's form; `null` when keys that share the form mean several. */
const optionIndexes = new WeakMap<OptionMap, Map<string, OptionRef | null>>();

function optionIndex(map: OptionMap): Map<string, OptionRef | null> {
  let index = optionIndexes.get(map);
  if (index === undefined) {
    index = new Map();
    for (const [key, entry] of Object.entries(map)) {
      const form = optionForm(key);
      const ref = optionRef(entry);
      if (form === '' || ref === null) continue;
      const other = index.get(form);
      if (other === undefined) index.set(form, ref);
      else if (other !== null && optionKey(other) !== optionKey(ref)) index.set(form, null);
    }
    optionIndexes.set(map, index);
  }
  return index;
}

/** The option the plan gives `text`: by the exact key, else by the one meaning of its form. */
export function findOption(map: OptionMap, text: string): OptionRef | null {
  const exact = Object.hasOwn(map, text) ? optionRef(map[text]) : null;
  return exact ?? optionIndex(map).get(optionForm(text)) ?? null;
}

const MAX_NEW_OPTION = 200;

type OptionResult = { ref: OptionRef } | { issue: RowIssue['code'] } | null;

function optionOf({ map, other }: OfKind<'choice' | 'multiChoice'>, text: string): OptionResult {
  const ref = findOption(map, text);
  if (ref !== null) return { ref: { ...ref } }; // the plan and its index stay ours
  if (other === 'empty') return null;
  if (other === 'error') return { issue: 'unknown_option' };
  return text.length > MAX_NEW_OPTION ? { issue: 'too_long' } : { ref: { newOption: text } };
}

function applyChoice(transform: OfKind<'choice'>, text: string): TransformResult {
  const found = optionOf(transform, text);
  if (found === null) return null;
  return 'issue' in found ? refuse(found.issue, text) : { value: { option: found.ref } };
}

function applyMultiChoice(transform: OfKind<'multiChoice'>, text: string): TransformResult {
  const { separator } = transform;
  const pieces = separator === '' ? [text] : text.split(separator);
  const options = new Map<string, OptionRef>();
  for (const piece of new Set(pieces.map((part) => part.trim()))) {
    if (piece === '') continue;
    const found = optionOf(transform, piece);
    if (found === null) continue;
    if ('issue' in found) return refuse(found.issue, piece);
    const key = optionKey(found.ref);
    if (!options.has(key)) options.set(key, found.ref);
  }
  return options.size === 0 ? null : { value: { options: [...options.values()] } };
}

// ---- all of them

/** The value `transform` gives a text, or the issue; `null` for a blank text and an unknown kind. */
export function applyTransform(
  transform: Transform,
  source: string,
  context: TransformContext,
): TransformResult {
  const text = source.trim();
  if (text === '') return null;
  switch (transform.kind) {
    case 'text':
      return text.length > (transform.maxLength ?? Number.POSITIVE_INFINITY)
        ? refuse('too_long', text)
        : { value: text };
    case 'name_part': {
      const name = namePart(transform.part, text);
      return name === '' ? null : { value: name };
    }
    case 'email':
      return valueOr(readEmail(text), 'invalid_email', text);
    case 'url':
      return valueOr(readUrl(text), 'invalid_url', text);
    case 'phone': {
      const country = transform.defaultCountry ?? context.defaultCountry;
      return valueOr(readPhone(text, country), 'invalid_phone', text);
    }
    case 'number':
      return applyNumber(transform, text);
    case 'money':
      return applyMoney(transform, text, context);
    case 'date':
    case 'dateTime':
      return applyDate(transform, text);
    case 'boolean':
      return applyBoolean(transform, text);
    case 'choice':
      return applyChoice(transform, text);
    case 'multiChoice':
      return applyMultiChoice(transform, text);
    case 'reference':
      return { value: { reference: { object: transform.object, key: text } } };
    case 'user': {
      const { by } = transform;
      if (by === 'sourceId') return { value: { user: { by, key: text } } };
      const key = readEmail(text);
      return key === null ? refuse('invalid_email', text) : { value: { user: { by, key } } };
    }
    default:
      return null;
  }
}
