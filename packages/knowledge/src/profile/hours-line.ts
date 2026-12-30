// One line of a page's text as the text reader of opening hours sees it. The line is cut into
// words, numbers and signs (one linear pattern), and a small parser reads "days then times" from
// them. A line it cannot read to its end is no entry: no part of a line is ever guessed.

import { ALL_DAY, closingMinute, type Span, tidySpans } from './hours-week.ts';
import {
  ALL_DAY_PHRASES,
  APPOINTMENT_PHRASES,
  CLOSED_PHRASES,
  DAY_GROUPS,
  DAY_WORDS,
  FILLERS,
  HEADINGS,
  REST_BY_APPOINTMENT,
} from './hours-words.ts';

export interface Token {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

export interface Entry {
  readonly days: readonly number[];
  readonly spans: readonly Span[];
}

export type Parsed =
  | { readonly kind: 'entries'; readonly entries: readonly Entry[]; readonly always: boolean }
  | { readonly kind: 'days'; readonly days: readonly number[] }
  | { readonly kind: 'value'; readonly spans: readonly Span[] };

const TOKEN = /\p{L}+|\d+|[^\s\p{L}\d]/gu;

/** The line in lower case, every kind of dash as `-`, cut into tokens. */
export function tokenize(line: string): Token[] {
  const plain = line
    .normalize('NFC')
    .toLowerCase()
    .replaceAll(/[\u2010-\u2015\u2212]/g, '-');
  return Array.from(plain.matchAll(TOKEN), (match) => ({
    text: match[0],
    start: match.index,
    end: match.index + match[0].length,
  }));
}

/** A phrase of the word lists as the tokens it is made of. */
const phrase = (text: string) => tokenize(text).map((token) => token.text);
const byLength = (list: readonly string[]) => list.map(phrase).sort((a, b) => b.length - a.length);

const GROUPS = DAY_GROUPS.map(([text, days]) => [phrase(text), days] as const).sort(
  (a, b) => b[0].length - a[0].length,
);
const CLOSED = byLength(CLOSED_PHRASES);
const APPOINTMENT = byLength(APPOINTMENT_PHRASES);
const REST = byLength(REST_BY_APPOINTMENT);
const ALWAYS = byLength(ALL_DAY_PHRASES);
const HEADING = byLength(HEADINGS);
const AROUND_THE_CLOCK = phrase('24/7');

/** The end of the phrase that begins at `at`, or -1. */
function match(tokens: readonly Token[], at: number, words: readonly string[]): number {
  for (let index = 0; index < words.length; index += 1) {
    if (tokens[at + index]?.text !== words[index]) return -1;
  }
  return at + words.length;
}

function matchAny(tokens: readonly Token[], at: number, list: readonly (readonly string[])[]) {
  for (const words of list) {
    const end = match(tokens, at, words);
    if (end >= 0) return end;
  }
  return -1;
}

/** The number of tokens of the heading the line begins with, 0 without one. */
export function headingLength(tokens: readonly Token[]): number {
  const end = matchAny(tokens, 0, HEADING);
  return Math.max(end, 0);
}

const word = (tokens: readonly Token[], at: number) => tokens[at]?.text ?? '';

interface Time {
  readonly minutes: number;
  /** "am", "pm", noon or midnight: the time cannot be read two ways. */
  readonly marked: boolean;
  /** Written with two digits for the hour. */
  readonly padded: boolean;
  /** Written with a zero before the hour, as only a 24 hour clock is. */
  readonly zero: boolean;
  /** An hour from 1 to 6 written bare: it may well mean the afternoon. */
  readonly bare: boolean;
  readonly midnight: boolean;
  readonly next: number;
}

/** `am` or `pm` at `at`, also written `a.m.`. */
function meridiem(tokens: readonly Token[], at: number): { pm: boolean; next: number } | null {
  const first = word(tokens, at);
  if (first === 'am' || first === 'pm') return { pm: first === 'pm', next: at + 1 };
  if (
    (first === 'a' || first === 'p') &&
    word(tokens, at + 1) === '.' &&
    word(tokens, at + 2) === 'm'
  ) {
    return { pm: first === 'p', next: word(tokens, at + 3) === '.' ? at + 4 : at + 3 };
  }
  return null;
}

function time(tokens: readonly Token[], at: number): Time | null {
  const first = word(tokens, at);
  const named = (minutes: number, next: number): Time => ({
    minutes,
    marked: true,
    padded: true,
    zero: false,
    bare: false,
    midnight: minutes === 0,
    next,
  });
  if (first === 'noon') return named(12 * 60, at + 1);
  if (first === 'midnight' || first === 'midnatt') return named(0, at + 1);
  if (!/^\d{1,2}$/.test(first)) return null;
  let hour = Number(first);
  let minute = 0;
  let next = at + 1;
  const separator = tokens[next];
  const digits = tokens[next + 1];
  if (
    separator !== undefined &&
    digits !== undefined &&
    (separator.text === ':' || separator.text === '.') &&
    /^\d{2}$/.test(digits.text) &&
    separator.start === tokens[at]?.end &&
    digits.start === separator.end
  ) {
    minute = Number(digits.text);
    next += 2;
  }
  if (hour > 24 || minute > 59 || (hour === 24 && minute > 0)) return null;
  if (word(tokens, next) === 'noon') return hour === 12 ? named(12 * 60 + minute, next + 1) : null;
  if (word(tokens, next) === 'midnight') return hour === 12 ? named(0, next + 1) : null;
  const half = meridiem(tokens, next);
  if (half !== null) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (half.pm ? 12 : 0);
    const minutes = hour * 60 + minute;
    return {
      minutes,
      marked: true,
      padded: true,
      zero: false,
      bare: false,
      midnight: minutes === 0,
      next: half.next,
    };
  }
  return {
    minutes: hour * 60 + minute,
    marked: false,
    padded: first.length === 2,
    zero: first.length === 2 && first.startsWith('0'),
    bare: first.length === 1 && hour >= 1 && hour <= 6,
    midnight: false,
    next,
  };
}

const UNTIL = new Set(['-', 'to', 'till', 'until']);

/**
 * `open - close` at `at`. On a page that may count to twelve (`twelve`) a bare span that closes at
 * 12 or earlier is not read: "7-10" and "11:00-12:00" may both end in the evening.
 */
function span(
  tokens: readonly Token[],
  at: number,
  twelve: boolean,
): { span: Span; next: number } | null {
  const open = time(tokens, at);
  if (open === null || !UNTIL.has(word(tokens, open.next))) return null;
  const close = time(tokens, open.next + 1);
  if (close === null) return null;
  // One side with "pm" and one without reads two ways.
  if (open.marked !== close.marked) return null;
  if (!open.marked) {
    if (open.bare && close.minutes <= 12 * 60) return null;
    if (twelve && close.minutes <= 12 * 60 && !open.zero) return null;
  }
  if (open.minutes >= 24 * 60) return null;
  const end = close.midnight
    ? closingMinute(open.minutes, 24 * 60, true)
    : closingMinute(open.minutes, close.minutes, close.padded);
  if (end === null || end <= open.minutes) return null;
  return { span: { open: open.minutes, close: end }, next: close.next };
}

const SPAN_JOINERS = new Set([',', '&', '/', 'och', 'and', '+']);

interface Value {
  readonly spans: readonly Span[];
  readonly next: number;
}

function value(tokens: readonly Token[], at: number, twelve: boolean): Value | null {
  const closed = matchAny(tokens, at, CLOSED);
  if (closed >= 0) return { spans: [], next: closed };
  const appointment = matchAny(tokens, at, APPOINTMENT);
  if (appointment >= 0) return { spans: [], next: appointment };
  const always = matchAny(tokens, at, ALWAYS);
  if (always >= 0) return { spans: ALL_DAY, next: always };

  const spans: Span[] = [];
  let next = at;
  for (;;) {
    let from = next;
    if (spans.length > 0 && SPAN_JOINERS.has(word(tokens, from))) from += 1;
    while (FILLERS.has(word(tokens, from))) from += 1;
    const found = span(tokens, from, twelve);
    if (found === null) break;
    spans.push(found.span);
    next = found.next;
    // More than a day can hold: refused below, no need to read on.
    if (spans.length > 3) break;
  }
  if (spans.length === 0) return null;
  const tidy = tidySpans(spans);
  return tidy === null ? null : { spans: tidy, next };
}

const RANGE = new Set(['-', 'to', 'till', 'through', 'thru', 'tom']);
const LIST = new Set([',', '&', '/', 'och', 'and', '+']);

interface Days {
  readonly days: readonly number[];
  readonly next: number;
}

/** One day, a range of days (it may run over the end of the week) or a word for several days. */
function dayItem(tokens: readonly Token[], at: number): Days | null {
  for (const [words, days] of GROUPS) {
    const end = match(tokens, at, words);
    if (end >= 0) return { days, next: end };
  }
  const first = DAY_WORDS.get(word(tokens, at));
  if (first === undefined) return null;
  let next = at + 1;
  if (word(tokens, next) === '.') next += 1;
  let mark = next;
  // "t.o.m." between two days.
  if (
    word(tokens, mark) === 't' &&
    word(tokens, mark + 2) === 'o' &&
    word(tokens, mark + 4) === 'm'
  ) {
    mark += word(tokens, mark + 5) === '.' ? 6 : 5;
  } else if (RANGE.has(word(tokens, mark))) {
    mark += 1;
  } else {
    return { days: [first], next };
  }
  const last = DAY_WORDS.get(word(tokens, mark));
  if (last === undefined) return { days: [first], next };
  if (last === first) return null;
  const days = [first];
  for (let day = first; day !== last; ) {
    day = (day + 1) % 7;
    days.push(day);
  }
  mark += 1;
  if (word(tokens, mark) === '.') mark += 1;
  return { days, next: mark };
}

/** "mån, ons & fre"; "lör- och söndagar". */
function dayList(tokens: readonly Token[], at: number): Days | null {
  const first = dayItem(tokens, at);
  if (first === null) return null;
  const days = [...first.days];
  let next = first.next;
  // At most seven days and the holidays: a longer list is no opening hours.
  for (let count = 0; count < 8; count += 1) {
    let from = next;
    if (word(tokens, from) === '-' && LIST.has(word(tokens, from + 1))) from += 1;
    if (!LIST.has(word(tokens, from))) break;
    from += 1;
    if (LIST.has(word(tokens, from))) from += 1;
    const item = dayItem(tokens, from);
    if (item === null) break;
    days.push(...item.days);
    next = item.next;
  }
  return { days: [...new Set(days)], next };
}

const ENTRY_JOINERS = new Set([',', ';', '|', '.', '·', '•', '/', '&', 'och', 'and']);

function skipFillers(tokens: readonly Token[], at: number): number {
  let next = at;
  while (FILLERS.has(word(tokens, next)) || [':', '|'].includes(word(tokens, next))) next += 1;
  return next;
}

/** Punctuation and "other times by appointment" after the last entry. */
function skipTail(tokens: readonly Token[], at: number): number {
  let next = at;
  for (;;) {
    if (ENTRY_JOINERS.has(word(tokens, next)) || word(tokens, next) === '!') next += 1;
    else {
      const rest = matchAny(tokens, next, REST);
      if (rest < 0) return next;
      next = rest;
    }
  }
}

/** The whole line as entries, as days only or as times only; null when any part is not read. */
export function parseLine(tokens: readonly Token[], twelve: boolean): Parsed | null {
  const end = tokens.length;
  let at = skipFillers(tokens, 0);

  const clockEnd = match(tokens, at, AROUND_THE_CLOCK);
  if (clockEnd >= 0 && skipTail(tokens, clockEnd) === end) {
    return {
      kind: 'entries',
      entries: [{ days: [0, 1, 2, 3, 4, 5, 6], spans: ALL_DAY }],
      always: true,
    };
  }

  if (dayItem(tokens, at) === null) {
    const times = value(tokens, at, twelve);
    if (times === null) return null;
    const from = skipFillers(tokens, times.next);
    const days = dayList(tokens, from);
    if (days !== null && skipTail(tokens, days.next) === end) {
      return { kind: 'entries', entries: [{ days: days.days, spans: times.spans }], always: false };
    }
    return skipTail(tokens, times.next) === end ? { kind: 'value', spans: times.spans } : null;
  }

  const entries: Entry[] = [];
  for (;;) {
    const days = dayList(tokens, at);
    if (days === null) return null;
    const from = skipFillers(tokens, days.next);
    const times = value(tokens, from, twelve);
    if (times === null) {
      return entries.length === 0 && skipTail(tokens, from) === end
        ? { kind: 'days', days: days.days }
        : null;
    }
    entries.push({ days: days.days, spans: times.spans });
    at = skipTail(tokens, times.next);
    if (at === end) return { kind: 'entries', entries, always: false };
  }
}
