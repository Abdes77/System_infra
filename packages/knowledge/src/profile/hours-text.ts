// The opening hours of the visible text of a page (Swedish and English). Lines are read one by one
// (./hours-line.ts), consecutive lines of days and times make a block, and the blocks must agree:
// a second heading with other hours is another place, and then there is no answer.
import { headingLength, type Parsed, parseLine, type Token, tokenize } from './hours-line.ts';
import { type Reading, type Span, sameSpans, tidySpans, toHours, type Week } from './hours-week.ts';
import {
  asksToCall,
  DAY_WORDS,
  GROUP_WORDS,
  namesHoliday,
  namesService,
  WEAK_DAY_WORDS,
} from './hours-words.ts';

export const MAX_TEXT_CHARS = 200_000;
export const MAX_LINE_CHARS = 2_000;

/** A heading stands at most this many other lines above its hours. */
const HEADING_REACH = 2;
/** What names another service or a holiday holds over this many other lines until its hours. */
const SKIP_REACH = 2;
const MAX_LABEL_CHARS = 40;

type Line =
  | { readonly kind: 'heading' }
  /** Another service: its block is not the business's hours. */
  | { readonly kind: 'section' }
  /** A holiday or a date on a line of its own: the times after it are not the week's. */
  | { readonly kind: 'label' }
  /** A line about something else that stands alone: it breaks nothing. */
  | {
      readonly kind: 'aside';
      /** It names a phone or another service without its hours: these may follow. */
      readonly service: boolean;
    }
  | { readonly kind: 'other'; readonly doubt: boolean }
  /** Says something about hours that is not understood: the text gives nothing. */
  | { readonly kind: 'veto' }
  | { readonly kind: 'hours'; readonly parsed: Parsed; readonly headed: boolean };

const isWord = (token: Token) => /^\p{L}+$/u.test(token.text);
const DIGIT = /\d/;
/** Two times, also "8am-5pm" and "9 to 5"; not the beginning of a phone number ("08-465 004 00"). */
const SPAN_HINT =
  /(?<!\d)\d{1,2}(?:[:.]\d{2})? {0,3}(?:[ap]\.?m\.?)? {0,3}(?:[-\u2010-\u2015\u2212]|to|till|until) {0,3}\d{1,2}(?! ?\d)/i;
const TIME_HINT =
  /\d{1,2}[:.]\d{2}|\d {0,3}[ap]\.?m\b|(?:till|until|from|från|kl\.?|klockan) {1,3}\d{1,2}/i;
const DATE_HINT = /\d{1,2}\/\d{1,2}|\b(?:vecka|veckorna|weeks?|v\.) ?\d|\b20\d\d-\d\d/i;
const YEAR_HINT = /\b20\d\d\b/;
const CLOSED_HINT = /stäng|closed/i;
const UPDATED_HINT = /uppdatera|updated/i;
const REST_HINT =
  /(?:övriga|andra|other|remaining) (?:dagar|veckodagar|tider|days|times|hours)|övrig tid|annan tid|resten av veckan|rest of the week/i;

const MONTH = String.raw`(?:jan|feb|mar|apr|maj|may|jun|jul|aug|sep|okt|oct|nov|dec)\p{L}{0,8}`;
const TO_DAY = String.raw`(?: ?[-\u2010-\u2015] ?\d{1,2})?`;
const DATES = [
  /(?<!\d)20\d\d-\d{1,2}(?:-\d{1,2})?(?!\d)/gu,
  // "24/7" is no date.
  /(?<!\d)(?!24\/7(?!\d))\d{1,2}\/\d{1,2}(?!\d)/gu,
  new RegExp(
    String.raw`(?<!\d)\d{1,2}(?::?(?:st|nd|rd|th|e|a))?${TO_DAY}\.? (?:of )?${MONTH}`,
    'giu',
  ),
  new RegExp(String.raw`(?<!\p{L})${MONTH}\.? \d{1,2}${TO_DAY}(?![\d:.])`, 'giu'),
  new RegExp(String.raw`(?<!\p{L})(?:vecka|veckorna|weeks?|v\.) ?\d{1,2}${TO_DAY}`, 'giu'),
];

/** The line without its dates: what digits are left may be times. */
function withoutDates(line: string, named: boolean): string {
  let rest = line;
  for (const pattern of DATES) rest = rest.replaceAll(pattern, ' ');
  // A year alone ("© 2026 Butiken") is no date of a season.
  return named || rest !== line ? rest.replace(YEAR_HINT, ' ') : rest;
}

function classify(line: string, twelveHours: boolean, swedish: boolean): Line {
  const tokens = tokenize(line);
  const heading = headingLength(tokens);
  let rest = tokens.slice(heading);
  while (rest[0] !== undefined && [':', '-', '|', '.'].includes(rest[0].text)) rest = rest.slice(1);
  if (heading > 0 && rest.length === 0) return { kind: 'heading' };

  // A closing hour past 12 shows that the line counts to 24.
  const parsed = parseLine(rest, twelveHours && !PAST_NOON.test(line));
  if (parsed !== null) {
    // Only holidays named: an exception to the week, not a part of it.
    if (parsed.kind === 'entries' && parsed.entries.every((entry) => entry.days.length === 0)) {
      return { kind: 'aside', service: false };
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
  const first = rest[0]?.text ?? '';
  // "Fri frakt" is no Friday.
  const beginsWithDay = DAY_WORDS.has(first) && !(swedish && first === 'fri');
  const dayWords = words.filter((w) => DAY_WORDS.has(w) || GROUP_WORDS.has(w));
  const strongDay = dayWords.some((w) => !WEAK_DAY_WORDS.has(w));
  const closed = CLOSED_HINT.test(line);
  if (service || holiday) {
    // "Lunchstängt 12-13" is a break in the opening hours, not the hours of a lunch.
    if (
      words.some((w) => w.startsWith('lunch')) &&
      (closed || words.some((w) => /(?:rast|paus|break)$/.test(w)))
    ) {
      return { kind: 'veto' };
    }
    if (beginsWithDay) return { kind: 'veto' };
    if (UPDATED_HINT.test(line)) return { kind: 'aside', service: false };
    const undated = withoutDates(line, service || namesHoliday(words));
    // "Öppettider 1 juni - 31 aug" heads other hours, whatever digits its date has.
    const titled = heading > 0 || words.some((w) => /tider|hours/.test(w));
    if (holiday && titled && !closed && !TIME_HINT.test(undated)) return { kind: 'section' };
    if (DIGIT.test(undated) || closed) {
      return { kind: 'aside', service: service && !closed && !SPAN_HINT.test(undated) };
    }
    if ((line.length <= MAX_LABEL_CHARS && !/[.!?]$/.test(line)) || line.endsWith(':')) {
      return service || words.some((w) => /tider|öppet|hours/.test(w))
        ? { kind: 'section' }
        : { kind: 'label' };
    }
    return { kind: 'other', doubt: false };
  }

  // "Öppet även lördagar": a day with hours that are not said.
  if (heading > 0 && strongDay) return { kind: 'veto' };
  if (heading > 0 && !DIGIT.test(line.replace(YEAR_HINT, '')) && words.length <= 6) {
    return { kind: 'heading' };
  }
  if (dayWords.length > 0 && (TIME_HINT.test(line) || SPAN_HINT.test(line) || closed)) {
    return { kind: 'veto' };
  }
  const doubt = strongDay || beginsWithDay || SPAN_HINT.test(line);
  if (!doubt && asksToCall(words)) return { kind: 'aside', service: true };
  return { kind: 'other', doubt };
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

const namesNewDay = (week: Week, parsed: Parsed): boolean => {
  if (parsed.kind === 'value') return false;
  if (parsed.kind === 'days') return parsed.days.some((day) => !week.has(day));
  return parsed.entries.some(
    ({ days, spans }) => spans.length > 0 && days.some((day) => !week.has(day)),
  );
};

/** True when every day `part` names has the same times in `whole` (a day not named is closed). */
const agrees = (part: Week, whole: Week) =>
  [...part].every(([day, spans]) => sameSpans(spans, whole.get(day) ?? []));

/** Words that show a page in Swedish, whatever its `lang` says: it counts to 24. */
const SWEDISH = /öppet|öppna|öppettid|måndag|lördag|söndag|vardag|stängt|(?<!\p{L})mån(?!\p{L})/iu;
const PAST_NOON = /[-\u2010-\u2015\u2212] {0,3}(?:1[3-9]|2[0-4])(?!\d)/;
const PAST_NOON_MINUTES = /[-\u2010-\u2015\u2212] {0,3}(?:1[3-9]|2[0-4])[:.]\d{2}(?!\d)/;

export function hoursFromText(text: string, lang: string | null): Reading {
  const kept = text.slice(0, MAX_TEXT_CHARS);
  // The reader of the page cuts at the same length: a text that fills it may go on.
  const cut = text.length >= MAX_TEXT_CHARS;
  let lines = kept.split('\n');
  // A line the cut went through may read as other times than it holds.
  if (cut) lines = lines.slice(0, -1);
  const swedish = /^sv\b/i.test(lang ?? '') || SWEDISH.test(kept);
  // English, or a page that does not say: "7-10" may be the whole day.
  const twelveHours =
    !swedish && /^(?:en\b|$)/i.test(lang?.trim() ?? '') && !PAST_NOON_MINUTES.test(kept);

  const blocks: Block[] = [];
  let block = null as Block | null;
  let headingAge = Number.POSITIVE_INFINITY;
  let skipping = null as 'section' | 'label' | null;
  /** Other lines since the skipping began, and whether hours were skipped in it. */
  let skipAge = 0;
  let skipUsed = false;
  /** Other lines since a phone or a service was named in passing. */
  let serviceAge = Number.POSITIVE_INFINITY;
  let doubtBefore = false;
  let vetoed = false;

  const skip = (kind: 'section' | 'label') => {
    skipping = kind;
    skipAge = 0;
    skipUsed = false;
  };
  /** "Kök", then at once "Öppettider": the heading is the kitchen's. */
  const headsSkipped = () => skipping !== null && !skipUsed && skipAge === 0;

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
    const line = classify(trimmed, twelveHours, swedish);
    switch (line.kind) {
      case 'heading':
        close();
        headingAge = 0;
        if (headsSkipped()) skipping = 'section';
        else skipping = null;
        doubtBefore = false;
        break;
      case 'section':
        close();
        skip('section');
        doubtBefore = false;
        break;
      case 'label':
        if (skipping === null) skip('label');
        break;
      case 'aside':
        if (line.service) serviceAge = 0;
        skipAge += 1;
        break;
      case 'veto':
        // Inside another service's section it speaks of that service.
        if (skipping !== 'section') vetoed = true;
        break;
      case 'other':
        if (line.doubt && block !== null) vetoed = true;
        headingAge += 1;
        serviceAge += 1;
        skipAge += 1;
        // Under a heading a line of hours that was not read is missed further down as well.
        doubtBefore =
          (line.doubt && skipping === null) || (doubtBefore && headingAge <= HEADING_REACH);
        close();
        if (skipUsed || skipAge > SKIP_REACH) skipping = null;
        break;
      case 'hours': {
        if (skipping === 'label') {
          if (line.parsed.kind === 'value') {
            skipping = null;
            // A further span is the holiday's too, not that of the day before it.
            if (block !== null) block.last = null;
            break;
          }
          // Whose Saturday is it, the holiday's or that of the week above?
          if (block !== null && namesNewDay(block.week, line.parsed)) vetoed = true;
          skipping = 'section';
        }
        if (line.headed) {
          close();
          if (!headsSkipped()) skipping = null;
          headingAge = 0;
        }
        // "Ring oss 08-465 004 00", then days and times without a heading: the phone's.
        if (block === null && headingAge > HEADING_REACH && serviceAge <= 1) skip('section');
        if (skipping !== null) {
          skipUsed = true;
          break;
        }
        if (block === null) {
          if (doubtBefore) vetoed = true;
          block = newBlock(headingAge <= HEADING_REACH);
        }
        doubtBefore = false;
        add(block, line.parsed);
        break;
      }
    }
  }
  // Days may stand in the part that was cut off.
  if (cut && block !== null) block.broken = true;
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
  // "Vi har öppet lördagar", without a time, against a week that does not name the day.
  const untimed = blocks.some(
    (b) => b.headed && !b.paired && b.pending?.some((day) => !main.week.has(day)),
  );
  if (untimed) return { kind: 'none' };
  return { kind: 'hours', value: toHours(main.week), sure: main.headed ? 2 : 1 };
}
