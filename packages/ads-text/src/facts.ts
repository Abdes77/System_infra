// What the checker knows about the business (Q41.309): which places of a line its proven claims and
// own brands allow, where another brand stands, and the figures a line holds.
import figureWords from './data/figures.json' with { type: 'json' };
import smallWords from './data/small-words.json' with { type: 'json' };
import {
  type FoldedLine,
  foldLine,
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

const { currencies, percents, discounts, scales, terms, units, each, credit } = figureWords;
const END = '(?![\\p{L}\\p{N}\\p{M}])';
const CURRENCY = oneOf(currencies);
const PERCENT = `(?:[%‰]|${oneOf(percents)}${END})`;
const TERM = oneOf(terms);

/** All words, so that the search is linear; those with a digit are figures: "1,000", "24/7", "5-star", "$49/mo". */
const WORD =
  /[\p{L}\p{N}\p{M}]+(?:(?:(?<=\p{N})[.,:/⁄'-](?=\p{N})|(?<=\p{N})[/-](?=\p{L}))[\p{L}\p{N}\p{M}]+)*/gu;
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
const NUMBER = /\p{N}/u;
/** Characters around a figure that say what it is; a bound that keeps the search linear. */
const NEAR = 48;

/**
 * Every number of a line, with its sign, currency and unit. An amount of money and a percentage off
 * are a price; in an ad for credit a rate, an amount and a term call for the full terms.
 */
export function figuresIn({ folded: line, text: given }: ReadLine, isCredit: boolean): Figure[] {
  const { text } = line;
  const figures: Figure[] = [];
  for (const { from: index, to: wordEnd } of NUMBER.test(text) ? placesOf(text, WORD) : []) {
    const word = text.slice(index, wordEnd);
    if (!NUMBER.test(word)) continue;
    BEFORE.lastIndex = index;
    const sign = SIGNS_BEFORE.test(text[index - 1] ?? '') ? (BEFORE.exec(text)?.[1] ?? '') : '';
    const from = index - sign.length;
    AFTER.lastIndex = index + word.length;
    const to = AFTER.lastIndex + (AFTER.exec(text)?.[0].length ?? 0);
    const whole = text.slice(from, to);
    const before = text.slice(Math.max(0, from - NEAR), from);
    const after = text.slice(to, to + NEAR);
    const isMoney = MONEY.test(whole);
    const isPercentage = PERCENTAGE.test(whole);
    const isDiscount =
      isPercentage &&
      (MINUS.test(sign) || DISCOUNT_BEFORE.test(before) || DISCOUNT_AFTER.test(after));
    const isCreditTerm =
      isCredit &&
      (isMoney ||
        isPercentage ||
        CREDIT_TERM.test(whole) ||
        CREDIT_BEFORE.test(before) ||
        CREDIT_AFTER.test(after));
    const turned = MAY_TURN.test(after) ? (TURNED.exec(after)?.[0].length ?? 0) : 0;
    figures.push({
      whole: placeIn(line, from, to + turned),
      code: isCreditTerm
        ? 'credit_terms_missing'
        : isMoney || isDiscount
          ? 'price_unproven'
          : 'number_unproven',
      ...placeIn(line, from, to),
    });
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
  return romans.length + looks.length === 0 ? figures : [...figures, ...romans, ...looks];
}
