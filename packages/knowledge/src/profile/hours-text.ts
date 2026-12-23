// The opening hours of the visible text of a page (Swedish and English). Lines are read one by one
// (./hours-line.ts), consecutive lines of days and times make a block, and the blocks must agree:
// a second heading with other hours is another place, and then there is no answer.
import { headingLength, type Parsed, parseLine, type Token, tokenize } from './hours-line.ts';
import { type Reading, type Span, sameSpans, tidySpans, toHours, type Week } from './hours-week.ts';
import { DAY_WORDS, namesHoliday, namesService, WEAK_DAY_WORDS } from './hours-words.ts';

export const MAX_TEXT_CHARS = 200_000;
export const MAX_LINE_CHARS = 2_000;

/** A heading stands at most this many other lines above its hours. */
const HEADING_REACH = 2;
const MAX_LABEL_CHARS = 40;

type Line =
  | { readonly kind: 'heading' }
  /** Another service: its block is not the business's hours. */
  | { readonly kind: 'section' }
  /** A holiday or a date on a line of its own: the times after it are not the week's. */
  | { readonly kind: 'label' }
  /** A line about something else that stands alone: it breaks nothing. */
  | { readonly kind: 'aside' }
  | { readonly kind: 'other'; readonly doubt: boolean }
  /** Says something about hours that is not understood: the text gives nothing. */
  | { readonly kind: 'veto' }
  | { readonly kind: 'hours'; readonly parsed: Parsed; readonly headed: boolean };

const isWord = (token: Token) => /^\p{L}+$/u.test(token.text);
const DIGIT = /\d/;
const SPAN_HINT = /\d{1,2}(?:[:.]\d{2})? {0,3}[-\u2010-\u2015] {0,3}\d{1,2}/;
const TIME_HINT =
  /\d{1,2}[:.]\d{2}|\d {0,3}[ap]\.?m\b|(?:till|until|from|från|kl\.?|klockan) {1,3}\d{1,2}/i;
const DATE_HINT = /\d{1,2}\/\d{1,2}|\b(?:vecka|week|v\.) ?\d/i;
const YEAR_HINT = /\b20\d\d\b/;
const CLOSED_HINT = /stäng|closed/i;
const REST_HINT =
  /(?:övriga|andra|other|remaining) (?:dagar|tider|days|times|hours)|övrig tid|annan tid/i;

function classify(line: string, american: boolean): Line {
  const tokens = tokenize(line);
  const heading = headingLength(tokens);
  let rest = tokens.slice(heading);
  while (rest[0] !== undefined && [':', '-', '|', '.'].includes(rest[0].text)) rest = rest.slice(1);
  if (heading > 0 && rest.length === 0) return { kind: 'heading' };

  const parsed = parseLine(rest, american);
  if (parsed !== null) {
    // Only holidays named: an exception to the week, not a part of it.
    if (parsed.kind === 'entries' && parsed.entries.every((entry) => entry.days.length === 0)) {
      return { kind: 'aside' };
    }
    if (parsed.kind === 'days' && parsed.days.length === 0) return { kind: 'label' };
    return { kind: 'hours', parsed, headed: heading > 0 };
  }

  // "Other days by phone": the days not named are not closed.
  if (REST_HINT.test(line)) return { kind: 'veto' };
  const words = tokens.filter(isWord).map((token) => token.text);
  const service = namesService(words);
  // "Öppettider 2026" is the week of this year; any other year marks a date.
  const holiday =
    namesHoliday(words) || DATE_HINT.test(line) || (heading === 0 && YEAR_HINT.test(line));
  const beginsWithDay = DAY_WORDS.has(rest[0]?.text ?? '');
  const closed = CLOSED_HINT.test(line);
  if (service || holiday) {
    // "Lunchstängt 12-13" is a break in the opening hours, not the hours of a lunch.
    if (words.some((w) => w.startsWith('lunch')) && closed) return { kind: 'veto' };
    if (beginsWithDay) return { kind: 'veto' };
    // "Öppettider 1 juni - 31 aug" heads other hours, whatever digits its date has.
    const titled = heading > 0 || words.some((w) => /tider|hours/.test(w));
    if (holiday && titled && !closed && !TIME_HINT.test(line)) return { kind: 'section' };
    if (DIGIT.test(line) || closed) return { kind: 'aside' };
    if (line.length <= MAX_LABEL_CHARS && !/[.!?]$/.test(line)) {
      return service || words.some((w) => /tider|öppet|hours/.test(w))
        ? { kind: 'section' }
        : { kind: 'label' };
    }
    return { kind: 'other', doubt: false };
  }

  if (heading > 0 && !DIGIT.test(line.replace(YEAR_HINT, '')) && words.length <= 6) {
    return { kind: 'heading' };
  }
  const dayWords = words.filter((w) => DAY_WORDS.has(w));
  if (dayWords.length > 0 && (TIME_HINT.test(line) || SPAN_HINT.test(line) || closed)) {
    return { kind: 'veto' };
  }
  const strongDay = dayWords.some((w) => !WEAK_DAY_WORDS.has(w));
  return { kind: 'other', doubt: strongDay || SPAN_HINT.test(line) };
}

interface Block {
  readonly week: Week;
  /** Under or beside a heading of opening hours. */
  readonly headed: boolean;
  /** Days that wait for their times. */
  pending: readonly number[] | null;
  /** The days of the last times: a further span on its own line is theirs. */
  last: readonly number[] | null;
  /** Lines that do not pair up, as in a table with the days as columns. */
  broken: boolean;
  /** A day with two different times. */
  contradicts: boolean;
  /** At least one day has its times. */
  paired: boolean;
  /** Only "24/7" said it: a badge as much as hours, so it needs a heading. */
  badge: boolean;
}

const newBlock = (headed: boolean): Block => ({
  week: new Map(),
  headed,
  pending: null,
  last: null,
  broken: false,
  contradicts: false,
  paired: false,
  badge: true,
});

function assign(block: Block, days: readonly number[], spans: readonly Span[]): void {
  for (const day of days) {
    const before = block.week.get(day);
    if (before !== undefined && !sameSpans(before, spans)) block.contradicts = true;
    block.week.set(day, spans);
  }
  block.paired = true;
  block.last = days;
}

function add(block: Block, parsed: Parsed): void {
  if (parsed.kind === 'days') {
    if (block.pending !== null) block.broken = true;
    block.pending = parsed.days;
  } else if (parsed.kind === 'entries') {
    if (block.pending !== null) block.broken = true;
    block.pending = null;
    if (!parsed.always) block.badge = false;
    for (const entry of parsed.entries) assign(block, entry.days, entry.spans);
  } else if (block.pending !== null) {
    block.badge = false;
    assign(block, block.pending, parsed.spans);
    block.pending = null;
  } else {
    // A second span of the day above ("8-12", then "13-17"); anything else is out of step.
    const days = block.last;
    const before = days === null ? undefined : block.week.get(days[0] as number);
    const last = before?.at(-1);
    const first = parsed.spans[0];
    const later = last !== undefined && first !== undefined && first.open >= last.close;
    const joined = later ? tidySpans([...(before as readonly Span[]), ...parsed.spans]) : null;
    if (days === null || joined === null) block.broken = true;
    else for (const day of days) block.week.set(day, joined);
  }
}

/** True when every day `part` names has the same times in `whole` (a day not named is closed). */
const agrees = (part: Week, whole: Week) =>
  [...part].every(([day, spans]) => sameSpans(spans, whole.get(day) ?? []));

export function hoursFromText(text: string, lang: string | null): Reading {
  let lines = text.slice(0, MAX_TEXT_CHARS).split('\n');
  // A line the cut went through may read as other times than it holds.
  if (text.length > MAX_TEXT_CHARS) lines = lines.slice(0, -1);
  const american = /^en-(?:us|ca)\b/i.test(lang ?? '');

  const blocks: Block[] = [];
  let block: Block | null = null;
  let headingAge = Number.POSITIVE_INFINITY;
  let skipping: 'section' | 'label' | null = null;
  let doubtBefore = false;
  let vetoed = false;

  const close = () => {
    if (block === null) return;
    if (block.pending !== null) block.broken = true;
    blocks.push(block);
    block = null;
  };

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) continue;
    if (trimmed.length > MAX_LINE_CHARS) {
      close();
      headingAge = Number.POSITIVE_INFINITY;
      continue;
    }
    const line = classify(trimmed, american);
    switch (line.kind) {
      case 'heading':
        close();
        headingAge = 0;
        skipping = null;
        break;
      case 'section':
        close();
        skipping = 'section';
        break;
      case 'label':
        skipping ??= 'label';
        break;
      case 'aside':
        break;
      case 'veto':
        // Inside another service's section it speaks of that service.
        if (skipping !== 'section') vetoed = true;
        break;
      case 'other':
        if (line.doubt && block !== null) vetoed = true;
        doubtBefore = line.doubt && skipping === null;
        headingAge += 1;
        close();
        skipping = null;
        continue;
      case 'hours': {
        if (skipping === 'label') {
          if (line.parsed.kind === 'value') {
            skipping = null;
            break;
          }
          skipping = 'section';
        }
        if (line.headed) {
          close();
          skipping = null;
          headingAge = 0;
        }
        if (skipping !== null) break;
        if (block === null) {
          if (doubtBefore) vetoed = true;
          block = newBlock(headingAge <= HEADING_REACH);
        }
        add(block, line.parsed);
        break;
      }
    }
    doubtBefore = false;
  }
  close();

  const said = blocks.filter((b) => b.paired);
  if (said.some((b) => b.contradicts)) return { kind: 'conflict' };
  if (vetoed || said.some((b) => b.broken)) return { kind: 'none' };
  const counts = (b: Block) => (b.headed ? true : b.week.size >= 5 && !b.badge);
  const whole = said.filter(counts).sort((a, b) => Number(b.headed) - Number(a.headed));
  const main = whole[0];
  if (main === undefined) return { kind: 'none' };
  const differs = whole.some((b) => !agrees(b.week, main.week) || !agrees(main.week, b.week));
  if (differs || said.some((b) => !agrees(b.week, main.week))) return { kind: 'conflict' };
  return { kind: 'hours', value: toHours(main.week), sure: main.headed ? 2 : 1 };
}
