// What a person's name, message, e-mail address or telephone number is: the one place of the
// planner that knows it (autobuild/steps/TADA-brief-rules.md, "Persons"; Q41.1405). Pure. The
// sentence that holds one is left out, and in doubt it holds one: a sentence of description less
// costs less than a person's name in a brief or in a request to a model.
import { comparable } from '@erp/knowledge';
import {
  finder,
  type Hit,
  holder,
  LINE_BREAK,
  literal,
  NUMBER_CUES,
  numbersIn,
  read,
  type Sentence,
  sentencesOf,
  type Text,
  type Word,
  type WordList,
} from './sentences.ts';
import phrases from './words/phrases.json' with { type: 'json' };
import places from './words/places.json' with { type: 'json' };

export interface TextRules {
  /** The business's own names and brands; for `services` its city too. They are no person's. */
  names: readonly string[];
}
export interface SentenceRules extends TextRules {
  kind: 'claim' | 'services' | 'service_area';
  /** In a review two capitalised words in a row always are a person. */
  review?: boolean;
}

// Names that may stay are covered with one of two private characters, as long as they are, so that
// every place in the text keeps its number and nothing beside a name reads as next to another word.
const OWN = '\ue000';
const PLACE = '\ue001';
const LINE_BREAKS = new RegExp(LINE_BREAK, 'g');
const SITES = literal(phrases.reviewSites.words, 'gu');
const KNOWN = literal(phrases.knownPlaces.words, 'gu');

function covered(sentence: string, own: RegExp | null): string {
  const cover = (text: string, names: RegExp | null, by: string) =>
    names ? text.replace(names, (name) => by.repeat(name.length)) : text;
  return cover(cover(cover(sentence, own, OWN), SITES, OWN), KNOWN, PLACE);
}

/** Nobody sees it, and it can hide a word: "or" + zero-width space + "der". */
export const holdsInvisible = (text: string) =>
  /[\p{Cf}\p{Default_Ignorable_Code_Point}]/u.test(text.replaceAll(/[\ufe0e\ufe0f]/g, '')) ||
  /\p{Cc}/u.test(text.replaceAll(LINE_BREAKS, ''));

const EMAIL =
  /[@＠]|[([]\s?(?:at|arroba)\s?[)\]]|(?<!\p{L})(?:at|arroba)\s[\p{L}\p{N}-]{2,60}\s(?:dot|punto)\s\p{L}/iu;

const CUES = phrases.numberCues.words.join('|');
const NUMBERED = new RegExp(
  `(?<!\\p{L})(?:${CUES})[\\s.:]{0,3}(?:n[oº]|n[uú]m(?:ber|ero)?)?[\\s.:#]{0,3}$`,
  'iu',
);
/** "Call 5550142", "Call us today at 5550142", "Llámenos al 5550142". */
const CALL =
  /(?<!\p{L})(?:call|text|dial|phone|ph|tel|telephone|mobile|mob|fax|whatsapp|ll[aá]m[ae](?:nos|me)?|m[aá]r(?:que|ca)(?:nos|me)?|tel[eé]fono|cel|celular|m[oó]v|m[oó]vil)(?:\s(?:us|me|now|today|at|on|number|is|al|hoy|ahora|n[uú]mero|es)){0,4}[\s.:]{0,3}$/iu;
/** "800-PLUMBER", "(800) PLUMBER", "1 800 PLUMBER", but not "OVER 800 ROOFS". */
const LETTER_NUMBER =
  /(?<!\p{Nd})(?:(?:1[-. ])?8\p{Nd}{2}[-.]|1[-. ]\(?8\p{Nd}{2}\)?[-. ]|\(8\p{Nd}{2}\)\s?)\p{Lu}[\p{Lu}-]{4}/u;

/** Seven digits or more, set as telephone numbers are; no price, date, postal or licence number. */
function holdsPhone(text: string): boolean {
  if (LETTER_NUMBER.test(text)) return true;
  for (const m of text.matchAll(
    /\p{Nd}+(?:[\s()./*_\u00b7\u2022\u2010-\u2015\u2212-]{1,3}\p{Nd}+)*/gu,
  )) {
    const groups = m[0].match(/\p{Nd}+/gu) ?? [];
    const sizes = groups.map((g) => g.length);
    const digits = sizes.reduce((sum, size) => sum + size, 0);
    if (digits < 7) continue;
    const shape = `,${sizes.join(',')},`;
    const before = text.slice(Math.max(0, m.index - 40), m.index);
    if (shape.includes(',3,3,4,') || /[+＋][\s(]{0,2}$/.test(before) || CALL.test(before))
      return true;
    if (NUMBERED.test(before)) continue;
    if (shape.includes(',3,4,')) return true;
    if (digits < 9 || digits > 15 || /^,(?:5,(?:4,)?)+$/.test(shape)) continue;
    if (groups.every((g) => /^(?:19|20)\p{Nd}{2}$/u.test(g))) continue;
    const between = new Set(m[0].match(/\P{Nd}+/gu));
    // "10-14 16-20 22-24" are hours; "01 23 45 67 89" is a number.
    if (Math.max(...sizes) >= 3 || (between.size === 1 && groups.length >= 4)) return true;
  }
  return false;
}

const QUOTATION = /["“”„‟«»‹›‘‚‛「」『』＂]|(?<![\p{L}\p{N}])'(?=\p{L})/u;
/**
 * The pieces between quotation marks. One of “, „ and « that is never closed holds all behind it;
 * ’ and ' close only where no letter follows, else they are an apostrophe.
 */
const QUOTED =
  /“[^”]*(?:”|$)|„[^“”]*(?:[“”]|$)|«[^»]*(?:»|$)|"[^"]*"|‘(?:[^‘’]|’(?=\p{L}))*’|(?<![\p{L}\p{N}])'(?=\p{L})(?:[^']|(?<=\p{L})'(?=\p{L}))*'/gu;
/** Asks whether a piece of the text is part of a quotation, which may run over several sentences. */
export function quotedIn(text: string): (piece: { from: number; to: number }) => boolean {
  const all = [...text.matchAll(QUOTED)].map((m) => ({ from: m.index, to: m.index + m[0].length }));
  return ({ from, to }) => all.some((quoted) => quoted.from < to && quoted.to > from);
}

const said = holder(phrases.said);
const honorifics = finder(phrases.honorifics);
const firstNames = finder(phrases.firstNames);
const calendar = finder(phrases.calendar);
const placeCues = finder(phrases.placeCues);
const byCues = finder(phrases.byCues);
const contrast = finder(places.contrast);
const offer = holder(phrases.offer);
const joined = (...lists: WordList[]): WordList => ({
  words: lists.flatMap((list) => list.words),
  signs: [],
});
const beginnings = finder(joined(phrases.starters, phrases.placeCues, places.openers));

const setOf = (words: string) => new Set(words.split(' '));
const LINKS = setOf('and or y o');
const SERVE = setOf(
  'serve serves servicing service cover covers covering servimos servir sirviendo atendemos atendiendo cubrimos cubriendo',
);
const TALK = setOf('talk speak write call hable escriba llame pregunte');
const BEHIND = setOf('and or y o but daily only since every too pero desde cada tambien');
const SAINTS = setOf('san santa santo st');

const isName = (word: Word) => word.capital && !/\p{N}/u.test(word.text);
/** Do the words follow one another, with nothing but blanks, hyphens, apostrophes, stops between? */
const inARow = (gap: string) => /^[\s.'’\u2010\u2011-]*$/.test(gap);

function holdsFirstName(text: Text, wanted: (word: Word) => boolean): boolean {
  const { words } = text;
  return firstNames(text).some(({ first }) => {
    const word = words[first];
    return !!word && wanted(word) && !SAINTS.has(words[first - 1]?.text ?? '');
  });
}

interface Run {
  first: number;
  /** The word behind the last. */
  end: number;
}

/** Two or more capitalised words in a row, without those that are never part of a run. */
function runsIn({ raw, words }: Text): Run[] {
  const never = new Set<number>();
  const drop = ({ first, end }: Hit) => {
    for (let at = first; at < end; at += 1) never.add(at);
  };
  const [opening] = beginnings({ raw, words: words.slice(0, 4) });
  if (opening?.first === 0) drop(opening);
  calendar({ raw, words }).forEach(drop);
  words.forEach((word, at) => {
    // "License No." and "License Number" before a number.
    const written = ['no', 'number', 'numero', 'num'].includes(word.text);
    if (written && NUMBER_CUES.has(words[at - 1]?.text ?? '')) never.add(at);
  });
  const runs: Run[] = [];
  for (let first = 0, at = 0; at <= words.length; at += 1) {
    const [word, last] = [words[at], words[at - 1]];
    const part = !!word && isName(word) && !never.has(at);
    if (part && at > first && last && inARow(raw.slice(last.to, word.from))) continue;
    if (at - first >= 2) runs.push({ first, end: at });
    first = part ? at : at + 1;
  }
  return runs;
}

const isBlank = (gap: string) => /^\s*$/.test(gap);

/** Which runs may stay in this sentence. */
function allowance(text: Text, { kind, review }: SentenceRules): (run: Run) => boolean {
  const { raw, words } = text;
  /** What stands between a word and the one before it. */
  const gap = (at: number) => raw.slice(words[at - 1]?.to ?? 0, words[at]?.from ?? raw.length);
  const cues = placeCues(text);
  const by = byCues(text);
  const contrasts = contrast(text);

  /** "in the United States", "en San Antonio", "across all of Round Rock". */
  const afterPlaceCue = ({ first }: Run) => {
    const [a, b] = [words[first - 2]?.text, words[first - 1]?.text];
    const between = b === 'the' ? 1 : a === 'all' && b === 'of' ? 2 : 0;
    const start = words[first]?.from ?? 0;
    return cues.some(
      ({ end, to }) =>
        (end === first || end === first - between) && /^[\s\p{L}]*$/u.test(raw.slice(to, start)),
    );
  };

  /** "Water Heater Repair", but not "Haircuts by Oswaldo Prieto", nor with "By" or "by:". */
  const written = words.every(
    (word) => word.capital || word.to - word.from < 4 || /^\p{N}/u.test(word.text),
  );
  const inHeading = (run: Run) =>
    written && !by.some(({ end }) => end === run.first || (end > run.first && run.end - end >= 2));

  const isList = words.every(
    (word) => isName(word) || /^\p{N}+$/u.test(word.text) || LINKS.has(word.text),
  );
  /** Behind a capitalised word or a known place, then what `sign` allows. */
  const listed = (at: number, sign: RegExp) => {
    const known = gap(at).lastIndexOf(PLACE);
    return (known >= 0 || !!words[at - 1]?.capital) && sign.test(gap(at).slice(known + 1));
  };
  /** Does the run stand as a place does in a text about places? */
  const asPlace = ({ first, end }: Run) => {
    if (isList) return true;
    const before = isBlank(gap(first)) ? (words[first - 1]?.text ?? '') : '';
    if (SERVE.has(before)) return true;
    const opens =
      listed(first, /^\s*[,:;]\s*$/) ||
      (LINKS.has(before) && listed(first - 1, /^\s*[,;]?\s*$/)) ||
      (['to', 'a'].includes(before) && !TALK.has(words[first - 2]?.text ?? '')) ||
      (before !== '' && contrasts.some((hit) => hit.end === first));
    const next = words[end];
    const closes =
      /^\s*[,:;]/.test(gap(end)) ||
      (next ? isBlank(gap(end)) && BEHIND.has(next.text) : !/[\ue000\ue001]/.test(gap(end)));
    return opens && closes;
  };

  if (review) return () => false;
  if (kind === 'service_area') return (run) => afterPlaceCue(run) || asPlace(run);
  const sells = numbersIn(raw).some((n) => n.kind !== 'plain') || offer(text);
  const headed = kind === 'services' || (sells && !/\.\s*$/.test(raw));
  return (run) => afterPlaceCue(run) || (headed && inHeading(run));
}

/** One sentence as it stands, its full stop included. */
function personal(sentence: string, rules: SentenceRules, own: RegExp | null): boolean {
  const raw = covered(sentence, own);
  if (holdsInvisible(raw) || EMAIL.test(raw) || holdsPhone(raw) || QUOTATION.test(raw)) return true;
  const text = read(raw);
  const { words } = text;
  if (said(text) || holdsFirstName(text, isName)) return true;
  const titled = honorifics(text).some(({ to, end }) => {
    const next = words[end];
    return !!next && isName(next) && /^[\s.]*$/.test(raw.slice(to, next.from));
  });
  return titled || !runsIn(text).every(allowance(text, rules));
}

/** Which sentences of the text hold a person's name, message, address or number. */
function personalIn(text: string, rules: SentenceRules): (sentence: Sentence) => boolean {
  const own = literal(rules.names, 'gu');
  const isQuoted = quotedIn(text);
  return ({ from, to }) => isQuoted({ from, to }) || personal(text.slice(from, to), rules, own);
}

/**
 * Does the text hold a person? It is one sentence, a title or a few sentences, given as they stand:
 * with their full stops, because a sentence with one is no heading.
 */
export function isPersonal(text: string, rules: SentenceRules): boolean {
  return sentencesOf(text).some(personalIn(text, rules));
}

/** The text without the sentences that hold a person, else character for character as it was. */
export function withoutPersons(
  text: string,
  rules: TextRules & { kind: 'services' | 'service_area' },
): string {
  const isOut = personalIn(text, rules);
  const all = sentencesOf(text).map((sentence) => ({ ...sentence, out: isOut(sentence) }));
  if (!all.some(({ out }) => out)) return text;
  let kept = '';
  let gap = '';
  let cut = false;
  all.forEach(({ from, to, out }, at) => {
    gap += text.slice(all[at - 1]?.to ?? 0, from);
    if (out) {
      cut = true;
      return;
    }
    // Where a sentence went, its line breaks stay, else one blank.
    const breaks = gap.match(LINE_BREAKS)?.join('');
    kept += (cut ? (breaks ?? ' ') : gap) + text.slice(from, to);
    gap = '';
    cut = false;
  });
  return kept.trim();
}

const peoplePages = new Set(phrases.peoplePages.words.map(comparable));

/** Is the page of a website, by its path, about persons of the business? The home page never is. */
export function isPersonPage(path: string, names: readonly string[]): boolean {
  const own = names.map(comparable).filter(Boolean);
  return path
    .replace(/[?#].*$/s, '')
    .split('/')
    .some((part) => {
      let page = part.replace(/\.[a-z]{2,5}$/i, '');
      try {
        page = decodeURIComponent(page);
      } catch {
        // Not encoded: it is read as it stands.
      }
      page = comparable(page.replaceAll('_', ' '));
      if (peoplePages.has(page)) return true;
      const rest = own.reduce(
        (text, name) => ` ${text} `.replaceAll(` ${name} `, ' , ').trim(),
        page,
      );
      return holdsFirstName(read(rest), () => true);
    });
}
