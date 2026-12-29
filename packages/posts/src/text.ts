// A text counted as each network counts, and arranged without ever being cut
// (autobuild/archive/TPO9/steps/TPO9-DEFINITIONS.md, rules 8, 9, 10 and 15; design part 58, 3.3 and "Fitting").
import emojiRegex from 'emoji-regex';
import type { FitParts, FitResult, MediaFacts } from './doc.ts';
import { addressesIn, hashtagsIn } from './finders.ts';
import type { ChannelRules, CountWay, MediaKind, PostForm } from './rules.ts';

/** What X counts for an address, and for one emoji. */
const X_ADDRESS = 23;
const X_EMOJI = 2;
/** Built once: `matchAll` would build this long pattern anew for each part of a text full of addresses. */
const EMOJI = emojiRegex();
/** The code points that count 1 at X (`twitter-text` 3.1.0, configuration 3); every other counts 2. */
const X_LIGHT: readonly (readonly [number, number])[] = [
  [0, 4351],
  [8192, 8205],
  [8208, 8223],
  [8242, 8247],
];

/**
 * Finds a run of 256 marks. It begins only where a run begins, at the start of the text or behind a sign
 * that is no mark: without that it would begin anew at each mark of a shorter run. Exported for its test only.
 */
export const MANY_MARKS = /(?:^|\P{M})\p{M}{256}/u;

/**
 * The text in NFC. A run of marks longer than any language writes is normalized in pieces: the time of
 * `normalize` grows with the square of such a run.
 */
export function composed(text: string): string {
  if (!MANY_MARKS.test(text)) return text.normalize('NFC');
  return text.replace(/\P{M}*\p{M}{0,256}/gu, (part) => part.normalize('NFC'));
}

function codePoints(text: string): number {
  let count = 0;
  for (const _ of text) count += 1;
  return count;
}

/** The weight at X of a part that holds no address. */
function weightOfSigns(part: string): number {
  let weight = 0;
  for (const sign of part) {
    const code = sign.codePointAt(0) as number;
    weight += X_LIGHT.some(([from, to]) => code >= from && code <= to) ? 1 : 2;
  }
  return weight;
}

/** The weight at X of a part between addresses. */
function weightOfWords(part: string): number {
  let weight = 0;
  let at = 0;
  EMOJI.lastIndex = 0;
  for (let match = EMOJI.exec(part); match !== null; match = EMOJI.exec(part)) {
    weight += weightOfSigns(part.slice(at, match.index)) + X_EMOJI;
    at = match.index + match[0].length;
  }
  return weight + weightOfSigns(part.slice(at));
}

function xWeight(text: string): number {
  const whole = composed(text);
  let weight = 0;
  let at = 0;
  for (const { from, to, certain } of addressesIn(whole)) {
    const own = certain ? 0 : weightOfSigns(whole.slice(from, to));
    weight += weightOfWords(whole.slice(at, from)) + Math.max(X_ADDRESS, own);
    at = to;
  }
  return weight + weightOfWords(whole.slice(at));
}

/** The length of `text` as a network counts it. */
export function countText(text: string, how: CountWay): number {
  if (how === 'utf16') return text.length;
  if (how === 'codepoint') return codePoints(text);
  return xWeight(text);
}

/** What a post with these files is made of; null: no network takes such a mix. */
export function formOf(media: readonly { kind: MediaKind }[]): PostForm | null {
  if (media.length === 0) return 'text';
  if (media.every(({ kind }) => kind === 'picture')) {
    return media.length === 1 ? 'picture' : 'pictures';
  }
  return media.length === 1 ? 'video' : null;
}

/** A text reduced to its words, to find a quote in it and to see two posts that say the same. */
export function normalText(text: string): string {
  return composed(text.replace(/[\u200B\u2060\uFEFF\u00AD]/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Whether the text has to say in words that a picture or video is made by AI. */
export function aiLineDue(
  rules: ChannelRules,
  media: readonly MediaFacts[],
  always: boolean,
): boolean {
  if (always && media.some(({ ai }) => ai)) return true;
  if (rules.aiMark.picture !== 'line_if_photographic') return false;
  return media.some(({ kind, ai, photographic }) => kind === 'picture' && ai && photographic);
}

/** What a link does not begin directly after, as in rule 1. */
const BEFORE_LINK = /[A-Za-z0-9@#$_./-]/;
/** What may follow a link that ends: the end of a sentence or bracket, then white space or nothing. */
const AFTER_LINK = /[.,;:!?)\]}"'»”’]{0,4}(?:\s|$)/y;

/** Whether `link` stands in the text as it is written, and not as the beginning of a longer one. */
function writtenIn(text: string, link: string): boolean {
  for (let from = text.indexOf(link); from >= 0; from = text.indexOf(link, from + 1)) {
    AFTER_LINK.lastIndex = from + link.length;
    if (AFTER_LINK.test(text) && (from === 0 || !BEFORE_LINK.test(text[from - 1] as string))) {
      return true;
    }
  }
  return false;
}

/** Whether `link` stands in the text: as that very address, sign for sign (rule 15). */
function linkStands(text: string, link: string): boolean {
  const same = (from: number, to: number, within: string) => within.slice(from, to) === link;
  if (addressesIn(text).some((a) => a.certain && same(a.from, a.to, text))) return true;
  // A link that rule 1 does not read as one whole address is looked for as it is written, so that it
  // is not put in a second time.
  const whole = addressesIn(link).some((a) => a.certain && a.from === 0 && a.to === link.length);
  return !whole && writtenIn(text, link);
}

/** `part` on lines of its own after an empty line. */
function below(text: string, part: string): string {
  const above = text.trimEnd();
  return above === '' ? part : `${above}\n\n${part}`;
}

const tagKey = (tag: string): string => tag.normalize('NFC').toLowerCase();

/** `text` with the hashtags that are not in it yet, as far as the network's number goes. */
function withHashtags(
  text: string,
  wanted: readonly string[],
  most: number | null,
): { text: string; leftOut: boolean } {
  const there = hashtagsIn(text).map(({ from, to }) => tagKey(text.slice(from + 1, to)));
  const known = new Set(there);
  let free = most === null ? Number.POSITIVE_INFINITY : most - there.length;
  const added: string[] = [];
  let leftOut = false;
  for (const given of wanted) {
    const tag = given.startsWith('#') ? given.slice(1) : given;
    if (tag === '' || known.has(tagKey(tag))) continue;
    const [first] = hashtagsIn(`#${tag}`);
    // What is no hashtag by rule 4 would not be found again, and be added once more.
    if (free <= 0 || first?.from !== 0 || first.to !== tag.length + 1) {
      leftOut = true;
      continue;
    }
    known.add(tagKey(tag));
    added.push(`#${tag}`);
    free -= 1;
  }
  return { text: added.length === 0 ? text : below(text, added.join(' ')), leftOut };
}

/**
 * The text, then the link where it belongs in the text, the hashtags and the AI line where one is due.
 * Nothing is ever cut: a part that cannot go in stands in `leftOut`, and a text above the limit in `over`.
 */
export function fitText(text: string, rules: ChannelRules, parts: FitParts): FitResult {
  const leftOut: FitResult['leftOut'][number][] = [];
  let out = text;
  const link = parts.link?.trim() ?? '';
  if (link !== '') {
    const way = rules.link[formOf(parts.media) ?? 'pictures'];
    if (way === 'none') leftOut.push('link');
    else if (way === 'in_text' && !linkStands(out, link)) out = below(out, link);
  }
  const tagged = withHashtags(out, parts.hashtags, rules.text.hashtags);
  out = tagged.text;
  if (tagged.leftOut) leftOut.push('hashtag');
  if (aiLineDue(rules, parts.media, parts.aiLineAlways)) {
    const line = parts.aiLine?.trim() ?? '';
    if (line === '') leftOut.push('ai_line');
    else if (!out.includes(line)) out = below(out, line);
  }
  const length = countText(out, rules.text.count);
  return {
    text: out,
    cut: leftOut.length > 0,
    leftOut,
    length,
    over: Math.max(0, length - rules.text.max),
  };
}
