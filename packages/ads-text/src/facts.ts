// What the checker knows about the business (Q41.309): which places of a line its proven claims and
// own brands allow, where another brand stands, and the figures a line holds.
import figureWords from './data/figures.json' with { type: 'json' };
import {
  type FoldedLine,
  foldLine,
  oneOf,
  type Place,
  placeIn,
  placesInside,
  wordFinder,
} from './match.ts';
import type { TextFacts, TextIssueCode } from './types.ts';

// Lifting

export interface Facts {
  /**
   * Whether a place of the line lies inside one proven claim or one own brand, word for word: "from
   * $49" allows its "$49" and not that of "only $49". The name of the ad is no own brand: it comes from
   * outside and nobody proved it.
   */
  lifted: (line: FoldedLine) => (place: Place) => boolean;
  /** The brands that must not be named, but for those inside an own brand. */
  otherBrands: (line: FoldedLine) => Place[];
}

/** An entry that says something: two characters or more, and a letter or digit among them. */
const isUsable = (entry: string): boolean => {
  const { text } = foldLine(entry.trim());
  return /[\p{L}\p{N}]/u.test(text) && [entry.trim(), text].every((one) => [...one].length > 1);
};

/**
 * The other ways a brand is commonly written: "Peinália" as "Peinalia", "Corner-Fit" as "Corner Fit"
 * and "Barnaby's" as "Barnabys". Not "A's" or "L'A": they would be the words "as" and "la".
 */
function spellingsOf(entry: string): string[] {
  const { text } = foldLine(entry);
  const accents = [text, text.normalize('NFD').replace(/\p{M}/gu, '')];
  const hyphens = accents.flatMap((one) => [
    one,
    one.replace(/(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/gu, ' '),
  ]);
  return hyphens.flatMap((one) => [one, one.replace(/(?<=\p{L}{3})'(?=s(?![\p{L}\p{N}]))/gu, '')]);
}

export function factsOf({ proven, brands, otherBrands }: TextFacts): Facts {
  const usable = [proven, brands, otherBrands].map((entries) => entries.filter(isUsable));
  const [claims = [], own = [], others = []] = usable;
  const findAllowed = wordFinder([...claims, ...own], 'phrase');
  const findOwn = wordFinder(own, 'phrase');
  const findOther = wordFinder(others.flatMap(spellingsOf), 'phrase');
  return {
    lifted: (line) => placesInside(findAllowed(line)),
    otherBrands: (line) => {
      const isOwn = placesInside(findOwn(line));
      return findOther(line).filter((place) => !isOwn(place));
    },
  };
}

// Figures

export interface Figure extends Place {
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
/** What belongs to a figure before it: "-20", "US$49", "USD 49", ".5". */
const BEFORE = new RegExp(
  `(?:(?<![\\p{L}\\p{N}-])[-+−±~<>≤≥#])?(?:(?<!\\p{L})\\p{L}{0,3}\\p{Sc}\\s?|(?<!\\p{L})${CURRENCY}\\s)?(?:(?<![\\p{N}.])\\.)?$`,
  'u',
);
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
/** "Prime + 2", "rate of 9", "24 easy payments", "250 monthly". */
const CREDIT_BEFORE = new RegExp(
  `(?<!\\p{L})${oneOf(credit.before)}(?:\\s[\\p{L}+]{1,12}){0,2}\\s$`,
  'u',
);
const CREDIT_AFTER = new RegExp(`^(?:\\s[\\p{L}-]{1,20}){0,2}\\s${oneOf(credit.after)}${END}`, 'u');
/** Characters around a figure that say what it is; a bound that keeps the search linear. */
const NEAR = 48;

/**
 * Every number of a line, with its sign, currency and unit. An amount of money and a percentage off
 * are a price; in an ad for credit a rate, an amount and a term call for the full terms.
 */
export function figuresIn(line: FoldedLine, isCredit: boolean): Figure[] {
  const { text } = line;
  const figures: Figure[] = [];
  for (const { 0: word, index } of text.matchAll(WORD)) {
    if (!/\p{N}/u.test(word)) continue;
    const sign = BEFORE.exec(text.slice(Math.max(0, index - 16), index))?.[0] ?? '';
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
      (/^[-−]/u.test(sign) || DISCOUNT_BEFORE.test(before) || DISCOUNT_AFTER.test(after));
    const isCreditTerm =
      isMoney ||
      isPercentage ||
      CREDIT_TERM.test(whole) ||
      CREDIT_BEFORE.test(before) ||
      CREDIT_AFTER.test(after);
    figures.push({
      code:
        isCredit && isCreditTerm
          ? 'credit_terms_missing'
          : isMoney || isDiscount
            ? 'price_unproven'
            : 'number_unproven',
      ...placeIn(line, from, to),
    });
  }
  return figures;
}
