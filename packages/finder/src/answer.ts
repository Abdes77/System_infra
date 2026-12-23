// What an answer to a letter means (TLFKS11b): the new text of a message, and the lists' verdict.
import phrases from './data/answer-phrases.json' with { type: 'json' };
import marks from './data/quote-marks.json' with { type: 'json' };
import { LANGUAGES } from './internal/languages.ts';
import { findPhrases, foldText, phraseList, wordsOf } from './internal/words.ts';
import type { AnswerMeaning, FinderLanguage } from './types.ts';

const QUOTED = /^\s*>/;
const ATTRIBUTION = new RegExp(`(?<!\\p{L})(?:${marks.verbs})(?!\\p{L})[^:]{0,120}:$`, 'iu');
/** A time, a date, a year or an address: without one, "he wrote:" is the sender's own line. */
const SIGN = /\d{1,2}[:.h]\d{2}|\d{1,2}[./-]\d{1,2}[./-]\d{2}|\b20\d\d\b|@/;
const DATED = new RegExp(`^(?:(?:${marks.openings})(?![\\p{L}])|\\d{1,2}[./ ])`, 'iu');
const FROM = new RegExp(`^\\*?(?:${marks.from})\\s*:`, 'i');
const HEADER = new RegExp(`^\\*?(?:${marks.headers})\\s*:`, 'i');
const MARK = new RegExp(`^(?:-{2,}\\s*(?:${marks.dashed})\\s*-{2,}|${marks.lines})$`, 'i');

const isAttribution = (line: string) =>
  line.length <= 300 && ATTRIBUTION.test(line) && SIGN.test(line);

/** How many lines from `at` introduce a quote (an attribution may be broken); none: 0. */
function introducing(lines: readonly string[], at: number): number {
  const first = lines[at] ?? '';
  if (MARK.test(first) || isAttribution(first)) return 1;
  if (FROM.test(first)) {
    const next = lines.slice(at + 1, at + 9).filter((line) => line !== '');
    return next.slice(0, 5).filter((line) => HEADER.test(line)).length >= 2 ? 1 : 0;
  }
  if (!(DATED.test(first) || /[<@]/.test(first)) || !(SIGN.test(first) || first.includes('<')))
    return 0;
  if (/[.!?]$/.test(first)) return 0;
  let joined = first;
  for (let count = 2; count <= 3; count += 1) {
    const next = lines[at + count - 1] ?? '';
    // A line that is an attribution of its own, from its start, is not the rest of this one.
    if (next === '' || QUOTED.test(next) || (isAttribution(next) && DATED.test(next))) break;
    joined += ` ${next}`;
    if (isAttribution(joined)) return count;
  }
  return 0;
}

/**
 * The text without what it quotes or forwards. A block with `>` marks loses those lines only;
 * one without marks (Outlook, a forwarded letter) goes to the end of the message.
 */
export function newTextOf(message: string): string {
  const raw = message.normalize('NFC').split(/\r\n?|\n/);
  const lines = raw.map((line) => line.trim());
  const kept: string[] = [];
  let at = 0;
  while (at < lines.length) {
    if (QUOTED.test(lines[at] ?? '')) {
      at += 1;
      continue;
    }
    const count = introducing(lines, at);
    if (count === 0) {
      kept.push(raw[at] ?? '');
      at += 1;
      continue;
    }
    at += count;
    while (at < lines.length && (lines[at] === '' || HEADER.test(lines[at] ?? ''))) at += 1;
    if (!QUOTED.test(lines[at] ?? '')) break;
  }
  return kept
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const MEANINGS = ['stop', 'refusal', 'other'] as const;
const LISTS = LANGUAGES.flatMap((language) =>
  MEANINGS.map((meaning) => ({
    language,
    meaning,
    list: phraseList(phrases[language][meaning]),
  })),
);
const SINGLE_NO = /^(?:no|nej|ei|nei|non)(?:$|\s*[.!,;…])/;

export function answerMeans(text: string, language: FinderLanguage | null): AnswerMeaning {
  const words = wordsOf(text);
  const present = new Set(words);
  // Among phrases of one length the first list wins: the language's own, then stop, refusal, other.
  const lists: Record<string, string[][]> = {};
  for (const own of [true, false]) {
    for (const meaning of MEANINGS) {
      lists[own ? `own ${meaning}` : meaning] = LISTS.filter(
        (entry) => entry.meaning === meaning && (!own || entry.language === language),
      ).flatMap((entry) => entry.list.filter((phrase) => present.has(phrase[0] ?? '')));
    }
  }
  const found = new Set(findPhrases(words, lists).map(({ list }) => list.replace('own ', '')));
  if (found.has('stop')) return 'stop';
  return found.has('refusal') || SINGLE_NO.test(foldText(text)) ? 'refusal' : 'other';
}
