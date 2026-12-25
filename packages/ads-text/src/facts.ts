// What the checker knows about the business (Q41.309): which places of a line its proven claims and
// own brands allow, where another brand stands, and the figures a line holds.
import figureWords from './data/figures.json' with { type: 'json' };
import smallWords from './data/small-words.json' with { type: 'json' };
import {
  type FoldedLine,
  foldLine,
  IS_LETTER,
  IS_NUMBER,
  IS_SPACE,
  IS_WORD,
  isCapitalAt,
  oneOf,
  type Place,
  placeIn,
  placesInside,
  placesOf,
  wordFinder,
} from './match.ts';
import { disguiseFinder, lettersOf, type ReadLine } from './readings.ts';
import type { TextFacts, TextIssueCode } from './types.ts';

// Lifting

export interface Facts {
  /**
   * Whether a place of the line lies inside one proven claim or one own brand, word for word: "from
   * $49" allows its "$49" and not that of "only $49". The name of the ad is no own brand: it comes from
   * outside and nobody proved it. An entry that is one bare word ("free", "the best") allows no word,
   * and a bare number ("49", "100%") nothing: they say nothing of the business.
   */
  lifted: (line: FoldedLine) => (place: Place, what: 'word' | 'figure' | 'letters') => boolean;
  /** The brands that must not be named, but for those inside an own brand. */
  otherBrands: (line: ReadLine) => Place[];
}

/** An entry that says something: two characters or more, and a letter or digit among them. */
const isUsable = (entry: string): boolean => {
  const { text } = foldLine(entry.trim());
  return /[\p{L}\p{N}]/u.test(text) && [entry.trim(), text].every((one) => [...one].length > 1);
};

const SMALL_WORDS = new Set([...smallWords.words, ...smallWords.counting]);
const FIRST = /(?:#|n[or]\.?|nº|number|número|numero)\s?1(?!\d)/iu;
/** "1st" and "1er" by themselves, not "1st Street". */
const ONLY_FIRST = /^[^\p{L}\p{N}]*1\s?(?:st|er|era|ero|ra|ro|[ªº°])[^\p{L}\p{N}]*$/iu;
/**
 * "best", "the best", "#1": not more than one word that says something, and no figure. "TopTile" is a
 * name of two.
 */
const isBareWord = (entry: string): boolean =>
  !/\p{N}|\p{Ll}\p{Lu}/u.test(entry.replace(FIRST, '')) &&
  (lettersOf(foldLine(entry)).text.match(/\p{L}+/gu) ?? []).filter(
    (word) => word.length > 1 && !SMALL_WORDS.has(word),
  ).length < 2;
/** "49", "100%" and "1st", not "$49" and not "24/7" or "1st Street". */
const isBareNumber = (entry: string): boolean =>
  ONLY_FIRST.test(entry) ||
  /^[^\p{L}\p{N}\p{Sc}]*\p{N}[\p{N}.,]*[^\p{L}\p{N}\p{Sc}]*$/u.test(entry);

/**
 * The other ways a brand is commonly written: "Peinália" as "Peinalia", "Corner-Fit" as "Corner Fit",
 * "Barnaby's" as "Barnabys", "B&T Roofs" as "B and T Roofs", "H&M" as "H & M". Not "A's" or "L'A":
 * they would be the words "as" and "la".
 */
function spellingsOf(entry: string): string[] {
  const { text: written } = foldLine(entry);
  const signs = written.includes('&')
    ? [' and ', ' y ', ' & ', ...(/\s/.test(written) ? [] : [''])]
    : [];
  const others = signs.map((sign) => written.replace(/\s?&\s?/g, sign));
  return [written, ...others.filter((one) => one.length > 2)].flatMap(spellingsOfText);
}
function spellingsOfText(text: string): string[] {
  const accents = [text, text.normalize('NFD').replace(/\p{M}/gu, '')];
  const hyphens = accents.flatMap((one) => [
    one,
    one.replace(/(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/gu, ' '),
  ]);
  return hyphens.flatMap((one) => [one, one.replace(/(?<=\p{L}{3})'(?=s(?![\p{L}\p{N}]))/gu, '')]);
}

/** The least letters of a brand of two words that is found as one: "Fit Pro" as "fitpro". */
const LEAST_GLUED = 5;
type Finder = ReturnType<typeof wordFinder>;

export function factsOf({ proven, brands, otherBrands }: TextFacts): Facts {
  const usable = [proven, brands, otherBrands].map((entries) => entries.filter(isUsable));
  const [claims = [], own = [], others = []] = usable;
  const allowed = [...claims, ...own].filter((entry) => !isBareNumber(entry));
  const [bare, whole] = [true, false].map((is) =>
    wordFinder(
      allowed.filter((entry) => isBareWord(entry) === is),
      'phrase',
    ),
  ) as [Finder, Finder];
  const findOwn = wordFinder(own, 'phrase');
  const spellings = others.flatMap(spellingsOf);
  // "Norvales", "Coca-Colas". A short name in the plural is a common word: "bolts" for "Bolt".
  const plurals = others
    .map((entry) => foldLine(entry.trim()).text)
    .filter((entry) => /(?:[a-z]{4}|[^a-z][a-z]{3})[a-rt-z]$/.test(entry))
    .map((entry) => `${entry}s`);
  const findOther = disguiseFinder(
    [
      { words: spellings, match: 'phrase' },
      { words: plurals, match: 'phrase' },
    ],
    ['', ''],
    LEAST_GLUED,
  );
  return {
    lifted: (line) => {
      // Most lines have nothing to lift.
      let isInside: ((place: Place) => boolean) | undefined;
      let isInBare: ((place: Place) => boolean) | undefined;
      return (place, what) => {
        isInside ??= placesInside(whole(line));
        if (isInside(place)) return true;
        if (what === 'word') return false;
        isInBare ??= placesInside(bare(line));
        return isInBare(place);
      };
    },
    otherBrands: (line) => {
      const found = findOther(line);
      if (found.length === 0) return [];
      const isOwn = placesInside(findOwn(line.folded));
      return found
        .filter(({ list, from }) => list === 0 || isCapitalAt(line.text, from))
        .map(({ from, to }) => ({ from, to }))
        .filter((place) => !isOwn(place));
    },
  };
}

// Figures

export interface Figure extends Place {
  /** The figure with a word behind it that makes another one of it: "$49 off" is not "$49". */
  whole: Place;
  code: Extract<TextIssueCode, 'price_unproven' | 'number_unproven' | 'credit_terms_missing'>;
}

/** In a loop over a long line a constant of this file is quicker than an imported one. */
const [WORD_KIND, NUMBER_KIND, SPACE_KIND] = [IS_WORD, IS_NUMBER, IS_SPACE];

const { currencies, percents, discounts, scales, terms, units, each, credit } = figureWords;
const END = '(?![\\p{L}\\p{N}\\p{M}])';
const CURRENCY = oneOf(currencies);
const PERCENT = `(?:[%‰]|${oneOf(percents)}${END})`;
const TERM = oneOf(terms);

/** The words with a digit: "1,000", "24/7", "5-star", "$49/mo". */
function figureWordsIn({ text, kinds: { at: kinds, all } }: FoldedLine): Place[] {
  const places: Place[] = [];
  if ((all & NUMBER_KIND) === 0) return places;
  for (let from = 0; from < text.length; from++) {
    if (((kinds[from] as number) & WORD_KIND) === 0) continue;
    let word = 0;
    let to = from;
    for (;;) {
      let last = 0;
      for (; to < text.length && ((kinds[to] as number) & WORD_KIND) !== 0; to++) {
        last = kinds[to] as number;
        word |= last;
      }
      // One sign behind a digit goes on with the word: any of them before a digit, two before a letter.
      const sign = to + 1 < text.length && (last & NUMBER_KIND) !== 0 ? text.charCodeAt(to) : 0;
      if (!NUMBER_SIGNS.has(sign)) break;
      const next = sign === 0x2f || sign === 0x2d ? NUMBER_KIND | IS_LETTER : NUMBER_KIND;
      if (((kinds[to + 1] as number) & next) === 0) break;
      to += 1;
    }
    if ((word & NUMBER_KIND) !== 0) places.push({ from, to });
    from = to;
  }
  return places;
}
const NUMBER_SIGNS = new Set([..."./,:⁄'-"].map((sign) => sign.charCodeAt(0)));
/** What belongs to a figure before it: "-20", "US$49", "USD 49", ".5". Read back from the digits. */
const BEFORE = new RegExp(
  `(?<=((?:(?<![\\p{L}\\p{N}-])[-+−±~<>≤≥#])?(?:(?<!\\p{L})\\p{L}{0,3}\\p{Sc}\\s?|(?<!\\p{L})${CURRENCY}\\s)?(?:(?<![\\p{N}.])\\.)?))`,
  'uy',
);
/** What stands right before the digits then. */
const SIGNS_BEFORE = /[-+−±~<>≤≥#.\s\p{Sc}]/u;
/** And after it: "%", "+", " million dollars", " hours", " a month". */
const AFTER = new RegExp(
  `(?:\\s?%|\\s?‰|\\s?\\p{Sc}(?!\\s?\\p{N})|\\+|°)?(?:[\\s-]?${oneOf([
    ...scales,
    ...currencies,
    ...percents,
    ...terms,
    ...units,
  ])}${END}){0,2}(?:(?:\\s?/\\s?|\\s${oneOf(each)}\\s)${oneOf([...terms, ...units])}${END})?`,
  'uy',
);
const MONEY = new RegExp(`\\p{Sc}|(?<!\\p{L})${CURRENCY}(?!\\p{L})`, 'u');
const PERCENTAGE = new RegExp(PERCENT, 'u');
const CREDIT_TERM = new RegExp(`(?<!\\p{L})${TERM}(?!\\p{L})`, 'u');
/** "Save up to 20%", "20% senior discount". */
const DISCOUNT_BEFORE = new RegExp(
  `(?<!\\p{L})${oneOf(discounts.before)}(?:\\s\\p{L}{1,12}){0,3}\\s$`,
  'u',
);
const DISCOUNT_AFTER = new RegExp(`^(?:\\s\\p{L}{1,20})?\\s${oneOf(discounts.after)}${END}`, 'u');
/** No amount of money, no percentage and no term: each of those has a sign or a letter. */
const BARE_FIGURE = /^\p{N}+$/u;
/** The patterns for what stands before a figure end with a space; those for what follows begin so. */
const SPACE = /\s/;
const MAY_TURN = /^[\s-]/;
const TURNED = new RegExp(
  `^\\s?-?${oneOf([...discounts.after, 'down', 'refund', 'credit'])}${END}`,
  'u',
);
/** "Prime + 2", "rate of 9", "24 easy payments", "250 monthly". */
const CREDIT_BEFORE = new RegExp(
  `(?<!\\p{L})${oneOf(credit.before)}(?:\\s[\\p{L}+]{1,12}){0,2}\\s$`,
  'u',
);
const CREDIT_AFTER = new RegExp(`^(?:\\s[\\p{L}-]{1,20}){0,2}\\s${oneOf(credit.after)}${END}`, 'u');
/**
 * Roman numerals: the characters made for them, and capitals that can be nothing else, or stand where
 * a number does. "XL", "CD", "MD" and "MIX" alone are none.
 */
const NUMERAL = '(?=[MDCLXVI])M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})';
const MEASURES = [...terms, ...units];
const MEASURE = `${oneOf([...MEASURES, ...MEASURES.map((word) => word.toUpperCase())])}${END}`;
const ROMAN = new RegExp(
  [
    '\\p{Nl}+',
    `(?<![\\p{L}\\p{N}\\p{M}])(?=[MDCLXVI]{4})${NUMERAL}${END}`,
    `(?<![\\p{L}\\p{N}\\p{M}])(?=[MDCLXVI]{2})${NUMERAL}(?=\\+?[\\s-]${MEASURE})`,
    `(?<=(?<!\\p{L})(?:[Ss]ince|SINCE|[Dd]esde|DESDE)\\s)(?=[MDCLXVI]{2})${NUMERAL}${END}`,
  ].join('|'),
  'gu',
);
const HAS_ROMAN = /[MDCLXVI]{2}|\p{Nl}/u;
/** Letters that look like digits, where only a number can stand: "SO%", "$SO", "lO years". */
const DIGIT_LETTERS = new RegExp(
  [
    '(?<![\\p{L}\\p{N}\\p{M}])[OIlSBZ]{1,4}\\s?[%‰]',
    '\\p{Sc}[OIlSBZ]{1,4}(?![\\p{L}\\p{N}\\p{M}])',
    `(?<![\\p{L}\\p{N}\\p{M}])[IlSBZ]O{1,3}(?=\\+?[\\s-]${MEASURE})`,
  ].join('|'),
  'gu',
);
const HAS_DIGIT_LETTERS = /[OIlSBZ](?:\s?[%‰]|O)|\p{Sc}[OIlSBZ]/u;
const IS_AMOUNT = /[%‰\p{Sc}]/u;
const MINUS = /^[-−]/u;
/** Characters around a figure that say what it is; a bound that keeps the search linear. */
const NEAR = 48;

/**
 * Whether only a space stands between an offset and another number, before it (-1) or behind it (1).
 * Then no word and no sign of the patterns above, none of which has a digit, belongs to the figure.
 */
function isNumberBeyond({ kinds: { at } }: FoldedLine, offset: number, step: 1 | -1): boolean {
  const space = step === 1 ? offset : offset - 1;
  return ((at[space] ?? 0) & SPACE_KIND) !== 0 && ((at[space + step] ?? 0) & NUMBER_KIND) !== 0;
}

/**
 * Every number of a line, with its sign, currency and unit. An amount of money and a percentage off
 * are a price; in an ad for credit a rate, an amount and a term call for the full terms. Only those
 * that `isKept` keeps, and `most` of them: the search ends there.
 */
export function figuresIn(
  { folded: line, text: given }: ReadLine,
  isCredit: boolean,
  isKept: (figure: Figure) => boolean,
  most: number,
): Figure[] {
  const { text } = line;
  const figures: Figure[] = [];
  for (const { from: index, to: wordEnd } of figureWordsIn(line)) {
    if (figures.length === most) return figures;
    BEFORE.lastIndex = index;
    const hasSign = SIGNS_BEFORE.test(text[index - 1] ?? '') && !isNumberBeyond(line, index, -1);
    const sign = hasSign ? (BEFORE.exec(text)?.[1] ?? '') : '';
    const from = index - sign.length;
    AFTER.lastIndex = wordEnd;
    const to = isNumberBeyond(line, wordEnd, 1)
      ? wordEnd
      : wordEnd + (AFTER.exec(text)?.[0].length ?? 0);
    const whole = text.slice(from, to);
    // The patterns ask for a sign or a letter beside the digits, or for a space.
    const isBare = BARE_FIGURE.test(whole);
    const after =
      MAY_TURN.test(text[to] ?? '') && !isNumberBeyond(line, to, 1)
        ? text.slice(to, to + NEAR)
        : '';
    const codeOf = (): Figure['code'] => {
      const isMoney = !isBare && MONEY.test(whole);
      if (isMoney) return isCredit ? 'credit_terms_missing' : 'price_unproven';
      const isPercentage = !isBare && PERCENTAGE.test(whole);
      if (isPercentage && isCredit) return 'credit_terms_missing';
      if (!isPercentage && !isCredit) return 'number_unproven';
      const hasBefore = SPACE.test(text[from - 1] ?? '') && !isNumberBeyond(line, from, -1);
      const before = hasBefore ? text.slice(Math.max(0, from - NEAR), from) : '';
      if (isCredit) {
        const isTerm =
          (!isBare && CREDIT_TERM.test(whole)) ||
          (before !== '' && CREDIT_BEFORE.test(before)) ||
          (after !== '' && CREDIT_AFTER.test(after));
        return isTerm ? 'credit_terms_missing' : 'number_unproven';
      }
      const isDiscount =
        MINUS.test(sign) || DISCOUNT_BEFORE.test(before) || DISCOUNT_AFTER.test(after);
      return isDiscount ? 'price_unproven' : 'number_unproven';
    };
    const turned = after === '' ? 0 : (TURNED.exec(after)?.[0].length ?? 0);
    const place = placeIn(line, from, to);
    const figure: Figure = {
      whole: turned === 0 ? place : placeIn(line, from, to + turned),
      code: codeOf(),
      from: place.from,
      to: place.to,
    };
    if (isKept(figure)) figures.push(figure);
  }
  const romans = (HAS_ROMAN.test(given) ? placesOf(given, ROMAN) : []).map(
    (place): Figure => ({ code: 'number_unproven', ...place, whole: place }),
  );
  const looks = (HAS_DIGIT_LETTERS.test(given) ? placesOf(given, DIGIT_LETTERS) : []).map(
    (place): Figure => ({
      code: IS_AMOUNT.test(given.slice(place.from, place.to))
        ? 'price_unproven'
        : 'number_unproven',
      ...place,
      whole: place,
    }),
  );
  if (romans.length + looks.length === 0) return figures;
  return [...figures, ...[...romans, ...looks].filter(isKept)].slice(0, most);
}
