// Whether the numbers, prices and claims of a letter stand in the facts it names, and whether the
// letter is in its language. The words stand in `data/claim-words.json`. What cannot be read for
// certain is refused: a letter that is written again costs little, a false claim does not.
import data from '../data/claim-words.json' with { type: 'json' };
import type { FinderLanguage, LetterContext, LetterDraft, LetterProblem } from '../types.ts';
import { LANGUAGES } from './languages.ts';
import { findPhrases, foldText, wordsOf } from './words.ts';

interface Token {
  text: string;
  /** What stands between it and the token before. */
  gap: string;
  /** Only of digits. */
  value: number | null;
}
interface Amount {
  value: number;
  /** Empty, `%` or a currency. */
  unit: string;
  /** The unit stands before the number. */
  prefix: boolean;
  /** The word "one", which is an article too. */
  article: boolean;
  start: number;
  end: number;
}
interface Reading {
  language: FinderLanguage;
  amounts: Amount[];
  claims: Set<string>;
}
/** A number in words so far: 5200 is 5000 and 200; `scale` is the last thousand or million. */
interface Sum {
  total: number;
  rest: number;
  scale: number;
}

/** Stands for a name or a link that was taken out; no phrase or number goes across it. */
const CUT = ' ¦ ';
/** Digits with groups of three, or with decimals but not in a date like 12.03.2024, or plain. */
const NUMBER =
  /(?!0)\d{1,3}(?<group>[ ',.])\d{3}(?:\k<group>\d{3})*(?!\d)(?:(?!\k<group>)[.,]\d+)?|(?<!\d[.,])\d+[.,]\d+(?![.,]?\d)|\d+/
    .source;
/** Written in one piece, and no number or article beside a unit: `m2`, `1st`, `CA$`; not `a 3`. */
const GLUED =
  /(?<!\p{L})(?:(?:b2[bc]|m[23]|co2|a[34])(?![\p{L}\p{N}])|(?:us|cad?|c|a|nz)\$)|(?<![\p{L}\d.,])1(?:st|:[ae]|er|[eè]?re)(?!\p{L})/u
    .source;
/** Digits of other scripts are a number no source holds: their value is NaN. */
const TOKEN = new RegExp(
  `${GLUED}|(?<digits>${NUMBER}|\\p{Nd}+)|[\\p{L}\\p{M}]+|[^\\s'"*_¶-]`,
  'gu',
);
const CROWNS: Partial<Record<FinderLanguage, string>> = { sv: 'SEK', nb: 'NOK' };
/** `5 mkr` and `10 k€`: letters that multiply, but only beside a currency. */
const SHORT_SCALES: Record<string, number> = { k: 1e3, t: 1e3, m: 1e6, mn: 1e6 };
const SCALED_CURRENCY = /(?<!\p{L})(k|t|m|mn)(kr|sek|nok|eur|usd|gbp|cad)(?!\p{L})/gu;
const NOTHING: Sum = { total: 0, rest: 0, scale: Number.POSITIVE_INFINITY };

const perLanguage = <T>(make: (language: FinderLanguage) => T) =>
  Object.fromEntries(LANGUAGES.map((l) => [l, make(l)])) as Record<FinderLanguage, T>;

function digitsValue(digits: string, group: string | undefined): number {
  return Number((group ? digits.replaceAll(group, '') : digits).replace(',', '.'));
}

function tokensOf(folded: string): Token[] {
  const tokens: Token[] = [];
  let end = 0;
  for (const match of folded.matchAll(TOKEN)) {
    const digits = match.groups?.digits;
    const value = digits === undefined ? null : digitsValue(digits, match.groups?.group);
    tokens.push({ text: match[0], gap: folded.slice(end, match.index), value });
    end = match.index + match[0].length;
  }
  return tokens;
}

const phrasesOf = (joined: string) =>
  joined.split('|').map((phrase) => tokensOf(foldText(phrase)).map(({ text }) => text));

const SMALL = perLanguage((l) => new Set(data.small[l].split(' ')));
const NUMBER_WORDS = perLanguage((l) => {
  const rows = data.numbers[l].split('|').map((row) => row.split(' '));
  return new Map(rows.flatMap(([value, ...forms]) => forms.map((f) => [f, Number(value)])));
});
const LONGEST = Math.max(
  ...LANGUAGES.flatMap((l) => [...NUMBER_WORDS[l].keys()].map((word) => word.length)),
);
const ANDS: Partial<Record<FinderLanguage, string>> = data.and;
const JOINERS = new Set(data.joiners.split(' '));
const ENDINGS = new Set(data.endings.split(' '));

const CLAIMS = Object.entries(data.claims).map(
  ([claim, words]) => [`claim ${claim}`, phrasesOf(words)] as const,
);
/**
 * Everything that is looked for in a text, in one search. The claims of all languages are read in
 * each: an English "best" stands in many a letter. `harmless` names a word that means another
 * thing in one language. The lists that allow come first and win among equals.
 */
const LISTS = perLanguage((l): Record<string, string[][]> => {
  const harmless: Partial<Record<FinderLanguage, string>> = data.harmless;
  const euro: Partial<Record<FinderLanguage, string>> = data.euro;
  const EUR = [data.currencies.EUR, euro[l]].filter(Boolean).join('|');
  const units = Object.entries({ '%': data.percent, ...data.currencies, EUR });
  return {
    allow: phrasesOf(`${data.allow}|${harmless[l] ?? ''}`).filter((phrase) => phrase.length > 0),
    ...Object.fromEntries(units.map(([code, words]) => [`unit ${code}`, phrasesOf(words)])),
    ...Object.fromEntries(CLAIMS),
  };
});

/** The words that tell a language, for facts, whose language nobody states. */
const KNOWN = perLanguage((l) => new Set([...SMALL[l], ...NUMBER_WORDS[l].keys()]));
/** The words that make no name. */
const COMMON = new Set([
  ...LANGUAGES.flatMap((l) => [...KNOWN[l]]),
  ...CLAIMS.flatMap(([, words]) => words.flat()),
]);

function guessLanguage(words: readonly string[], fallback: FinderLanguage): FinderLanguage {
  const hits = perLanguage((l) => words.filter((word) => KNOWN[l].has(word)).length);
  return LANGUAGES.reduce((best, l) => (hits[l] > hits[best] ? l : best), fallback);
}

/**
 * The names of the two businesses as they may stand in a text, also without the legal ending. A
 * name of claims, numbers and small words alone ("Number One") is none: it would hide a claim.
 */
function namesOf(ctx: LetterContext): RegExp[] {
  const names = [ctx.prospectName, ctx.senderName].flatMap((name) => {
    const words = name.normalize('NFC').trim().split(/\s+/);
    const short = ENDINGS.has(words.at(-1)?.toLowerCase() ?? '') ? words.slice(0, -1) : [];
    return [words, short].filter((parts) =>
      tokensOf(foldText(parts.join(' '))).some(
        ({ text }) => /\p{L}/u.test(text) && !COMMON.has(text),
      ),
    );
  });
  return names.map((words) => {
    const pattern = words.map((word) => word.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')).join('\\s+');
    return new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, 'gu');
  });
}

/** Without links, names and invisible characters; `¶` keeps numbers of two lines apart. */
function cleaned(raw: string, names: readonly RegExp[]): string {
  let text = raw
    .normalize('NFC')
    .replace(/\p{Cf}/gu, '')
    .replace(/https?:\/\/\S+/giu, CUT)
    // `2½` would fold to `21⁄2`.
    .replace(/(?<=\d)(?=\p{No})/gu, ' ');
  for (const name of names) text = text.replace(name, CUT);
  return foldText(text.replace(/[\p{Cc}\u2028\u2029]+/gu, '¶'))
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/(?<=\d) ?[:,]-(?!\d)/g, ' kr ')
    .replace(SCALED_CURRENCY, '$1 $2')
    .replace(/(?<!\p{L})(milj|mill|mn|mrd|mdr)\./gu, '$1');
}

/** Adds the next word of a number; null: it begins another one. */
function add(sum: Sum, value: number, glued: boolean, french: boolean): Sum | null {
  const { total, rest, scale } = sum;
  const tens = rest % 100;
  const to = (more: number): Sum => ({ total, rest: rest + more, scale });
  if (value >= 1000) {
    return value < scale ? { total: total + (rest || 1) * value, rest: 0, scale: value } : null;
  }
  if (value === 100) return rest < 100 ? to((rest || 1) * 100 - rest) : null;
  // Finnish: `viisitoista` is 15, `viisikymmentä` 50.
  if (value === 0) return tens > 0 && tens < 10 ? to(10) : null;
  if (value === 10 && glued && tens > 1 && tens < 10) return to(tens * 9);
  if (french && value === 20 && tens === 4) return to(76);
  if (tens === 0) return to(value);
  if (value < 10) return tens % 10 === 0 && (french || tens > 10) ? to(value) : null;
  return french && value < 20 && (tens === 60 || tens === 80) ? to(value) : null;
}

function addAll(sum: Sum, values: readonly number[], french: boolean): Sum | null {
  let next: Sum | null = sum;
  for (const [at, value] of values.entries()) next = next && add(next, value, at > 0, french);
  return next;
}

/** `tvåhundrafemtio` to 2, 100, 50; null when a part is no number or it makes more than one. */
function partsOf(word: string, language: FinderLanguage): number[] | null {
  const words = NUMBER_WORDS[language];
  const values: number[] = [];
  let rest = word;
  while (rest !== '') {
    let length = Math.min(rest.length, LONGEST);
    while (length > 0 && !words.has(rest.slice(0, length))) length--;
    const value = words.get(rest.slice(0, length));
    if (value === undefined) return null;
    values.push(value);
    rest = rest.slice(length);
  }
  return addAll(NOTHING, values, language === 'fr') && values;
}

type NumberAt = Pick<Amount, 'value' | 'article' | 'end'>;

/** The number in words that begins at `start`. */
function wordNumber(
  tokens: readonly Token[],
  parts: readonly (number[] | null)[],
  start: number,
  language: FinderLanguage,
): NumberAt | null {
  const french = language === 'fr';
  let sum = NOTHING;
  let end = -1;
  for (let at = start; at < tokens.length; at++) {
    const token = tokens[at] as Token;
    if (at > start && /[^ '-]| -|- /.test(token.gap)) break;
    let values = parts[at];
    if (!values) {
      const next = parts[at + 1]?.[0] ?? 100;
      const tens = sum.rest % 100;
      const joins = french ? tens >= 20 && (next === 1 || next === 11) : tens === 0 && next < 100;
      if (at > start && at === end + 1 && token.text === ANDS[language] && joins) continue;
      break;
    }
    // `tjugo en dag`: there the word is an article.
    const one = values.length === 1 && values[0] === 1;
    if (one && at > start && !french && language !== 'en') values = [];
    const next = values.length > 0 ? addAll(sum, values, french) : null;
    if (!next) break;
    sum = next;
    end = at;
  }
  const value = sum.total + sum.rest;
  return end < 0 ? null : { value, article: value === 1, end };
}

/** Digits and the word or letter that multiplies them: `1,5 miljoner`, `10k`, `5 mkr`. */
function digitNumber(
  tokens: readonly Token[],
  parts: readonly (number[] | null)[],
  start: number,
  value: number,
  isUnit: (at: number) => boolean,
): NumberAt {
  const next = tokens[start + 1];
  const words = parts[start + 1];
  let scale = 1;
  if (next && /^ ?$/.test(next.gap)) {
    if (words?.length === 1 && (words[0] ?? 0) >= 100) scale = words[0] ?? 1;
    else if (isUnit(start + 2)) scale = SHORT_SCALES[next.text] ?? 1;
    else if (next.gap === '' && next.text === 'k') scale = 1000;
    else if (next.gap === '' && isUnit(start - 1)) scale = SHORT_SCALES[next.text] ?? 1;
  }
  const rounded = Math.round(value * scale * 1e6) / 1e6;
  return { value: rounded, article: false, end: scale > 1 ? start + 1 : start };
}

/** Gives the numbers of a range the same unit: `10–20 %`, `100 och 200 kr`, `€100–200`. */
function shareUnits(amounts: Amount[], tokens: readonly Token[]): void {
  const dash = (b: Amount) => tokens[b.start]?.gap.includes('-') ?? false;
  for (let i = amounts.length - 2; i >= 0; i--) {
    const [a, b] = amounts.slice(i, i + 2) as [Amount, Amount];
    const word = b.start === a.end + 2 && JOINERS.has(tokens[a.end + 1]?.text ?? '');
    const range = word || (b.start === a.end + 1 && dash(b));
    if (range && a.unit === '' && !b.prefix) a.unit = b.unit;
  }
  for (const [i, b] of amounts.entries()) {
    const a = amounts[i - 1];
    if (a?.prefix && b.unit === '' && b.start === a.end + 1 && dash(b)) {
      Object.assign(b, { unit: a.unit, prefix: true });
    }
  }
}

/** How far apart two tokens stand: in one piece, on one line, on two lines. */
const distance = (gap: string) => (gap === '' ? 0 : gap.includes('¶') ? 2 : 1);

function read(text: string, fallback: FinderLanguage, guess: boolean): Reading {
  const tokens = tokensOf(text);
  const words = tokens.map((token) => token.text);
  const language = guess ? guessLanguage(words, fallback) : fallback;
  const claims = new Set<string>();
  const covered = new Set<number>();
  const units = new Map<number, { code: string; other: number }>();
  for (const { list, start, length } of findPhrases(words, LISTS[language])) {
    const [kind, name = ''] = list.split(/ (.*)/);
    const end = start + length - 1;
    for (let at = start; at <= end; at++) covered.add(at);
    if (kind === 'claim') claims.add(name);
    if (kind === 'unit') {
      units.set(start, { code: name, other: end });
      units.set(end, { code: name, other: start });
    }
  }
  for (const [at, word] of words.entries()) {
    // A currency sign that is not in the list is its own currency.
    if (/^\p{Sc}$/u.test(word) && !covered.has(at)) units.set(at, { code: word, other: at });
  }
  const parts = words.map((word, at) => (covered.has(at) ? null : partsOf(word, language)));
  const isUnit = (at: number) => units.has(at) && units.get(at)?.code !== '%';
  /** The unit beside `at`, which no other number has taken; each belongs to one number. */
  const take = (at: number, gap: string | undefined) => {
    const unit = gap !== undefined && /^['" *_¶]*-?$/.test(gap) ? units.get(at) : undefined;
    if (!unit) return '';
    units.delete(at);
    units.delete(unit.other);
    return unit.code;
  };
  const amounts: Amount[] = [];
  for (let at = 0; at < tokens.length; at++) {
    const { value, gap } = tokens[at] as Token;
    if (covered.has(at)) continue;
    const found =
      value === null
        ? wordNumber(tokens, parts, at, language)
        : digitNumber(tokens, parts, at, value, isUnit);
    if (!found) continue;
    const before = isUnit(at - 1) ? take(at - 1, gap) : '';
    // `$50 CAD`: the code says which dollar.
    const behind = found.end + 1;
    const wanted = before === '' || (before === '$' && /D$/.test(units.get(behind)?.code ?? ''));
    // `in 2024 €45`: the unit belongs to the number it stands closer to.
    const next = tokens[(units.get(behind)?.other ?? behind) + 1];
    const closer =
      next && next.value !== null && distance(next.gap) < distance(tokens[behind]?.gap ?? '');
    const after = wanted && !closer ? take(behind, tokens[behind]?.gap) : '';
    amounts.push({ ...found, unit: after || before, prefix: before !== '', start: at });
    at = found.end;
  }
  shareUnits(amounts, tokens);
  return { language, amounts, claims };
}

/** `kr` is the crown of the language it stands in; elsewhere it is only equal to `kr`. */
function sameUnit(a: string, inA: FinderLanguage, b: string, inB: FinderLanguage): boolean {
  const crownA = (a === 'kr' && CROWNS[inA]) || a;
  const crownB = (b === 'kr' && CROWNS[inB]) || b;
  return crownA === crownB || (a === b && (crownA === 'kr' || crownB === 'kr'));
}

/** Whether the letter is in another language; words taken over from the quote do not count. */
function otherLanguage(text: string, quote: string, language: FinderLanguage): boolean {
  const three = (words: readonly string[], at: number) => words.slice(at, at + 3).join(' ');
  const quoted = wordsOf(quote);
  const runs = new Set(quoted.slice(2).map((_, at) => three(quoted, at)));
  const all = wordsOf(text);
  const own = all.filter((_, i) => ![i - 2, i - 1, i].some((at) => runs.has(three(all, at))));
  if (own.length < 20) return false;
  const parts = own.flatMap((word) => word.split("'"));
  const hits = (yes: FinderLanguage, no: FinderLanguage) =>
    parts.filter((word) => SMALL[yes].has(word) && !SMALL[no].has(word)).length;
  return LANGUAGES.some((other) => {
    const theirs = hits(other, language);
    const ours = hits(language, other);
    return theirs >= ours + 3 && theirs >= ours * 1.5;
  });
}

/** Any of `price`, `claim_without_fact`, `language`, in this order, each once. */
export function claimProblems(draft: LetterDraft, ctx: LetterContext): LetterProblem[] {
  const names = namesOf(ctx);
  const text = cleaned([draft.subject, ...draft.paragraphs].join(CUT), names);
  const letter = read(text, ctx.language, false);
  const source = (raw: string) => read(cleaned(raw, names), ctx.language, true);

  const known = draft.usedFacts.filter((id) => Object.hasOwn(ctx.facts, id));
  const facts = known.map((id) => source(ctx.facts[id] ?? ''));
  const quoteFits = draft.usedQuote === null || draft.usedQuote === ctx.quote;
  const quote = quoteFits && draft.usedQuote !== null ? [source(draft.usedQuote)] : [];

  const isPrice = ({ unit }: Amount) => unit !== '' && unit !== '%';
  const holds = (sources: readonly Reading[], { value, unit }: Amount) =>
    sources.some((from) =>
      from.amounts.some(
        (a) => a.value === value && sameUnit(unit, letter.language, a.unit, from.language),
      ),
    );
  const amounts = letter.amounts.filter((a) => !a.article || a.unit !== '');
  const missing = [...letter.claims].filter((claim) => !facts.some((f) => f.claims.has(claim)));
  const price = missing.includes('free') || amounts.some((a) => isPrice(a) && !holds(facts, a));
  const claim =
    !quoteFits ||
    known.length < draft.usedFacts.length ||
    missing.some((name) => name !== 'free') ||
    amounts.some((a) => !isPrice(a) && !holds([...facts, ...quote], a));

  const problems: LetterProblem[] = [];
  if (price) problems.push('price');
  if (claim) problems.push('claim_without_fact');
  if (otherLanguage(text, ctx.quote ?? '', ctx.language)) problems.push('language');
  return problems;
}
