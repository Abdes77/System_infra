// The pure checks on the facts a model proposed for one web page. A fact is kept only when its
// quote really is on the page, when it does not read like an instruction to a model, when every
// money figure in it is on the page too, and when it fits the limits of `tenant.knowledge_items`.
// That turns "the model says the page says" into something code has checked: a business's
// licences, warranties and prices are exactly what must not be invented. The prompt and the
// model call live in the server; this file never calls a model.
// Adapted from packages/knowledge/src/crawl/extract.ts (`quoteIsOnPage`, `verifyFacts`) and
// packages/ai/src/guard/money.ts (`moneyAmounts`) of the owner's repository (THIRD_PARTY.md).
import { z } from 'zod';

import { KNOWLEDGE_CATEGORIES, type KnowledgeCategory } from './categories.ts';
import { cleanLine, cleanText, comparable, looksLikeInstruction } from './text.ts';

/** A page states a handful of things; more proposed facts than this are dropped. */
export const MAX_FACTS_PER_PAGE = 12;
/** Website facts are short: a page states things briefly or not at all. */
export const MAX_WEBSITE_FACT_CONTENT = 600;
/** The title limit of `tenant.knowledge_items`. */
export const MAX_FACT_TITLE = 200;
/** The quote limit of `tenant.knowledge_items`. */
export const MAX_QUOTE = 500;
/** A quote has at least this many words: a shorter one proves nothing. */
export const MIN_QUOTE_WORDS = 3;

export interface ExtractedFact {
  readonly category: KnowledgeCategory;
  readonly title: string;
  readonly content: string;
  /** The passage of the page that states the fact; stored and shown with it. */
  readonly quote: string;
}

export type DropReason =
  | 'invalid'
  | 'empty'
  | 'too_long'
  | 'quote_not_on_page'
  | 'instruction'
  | 'figure_not_on_page'
  | 'duplicate'
  | 'over_limit';

export interface VerifiedFacts {
  readonly facts: readonly ExtractedFact[];
  /** Facts the model proposed that the checks removed, by reason. */
  readonly dropped: Readonly<Partial<Record<DropReason, number>>>;
}

/** What `verifyFacts` reads of a page. */
export interface PageForFacts {
  readonly title: string | null;
  readonly description: string | null;
  readonly text: string;
}

const ProposedFact = z.object({
  category: z.enum(KNOWLEDGE_CATEGORIES),
  title: z.string(),
  content: z.string(),
  quote: z.string(),
});

/**
 * Whether `quote` appears on the page as whole words, ignoring case, punctuation, accents and
 * line breaks. A quote of fewer than `minWords` words (three unless given) is never on the page; the
 * inbox passes 1, because in a chat a single word ("asap", an email address) is a whole answer.
 */
export function quoteIsOnPage(
  quote: string,
  pageText: string,
  minWords: number = MIN_QUOTE_WORDS,
): boolean {
  const wanted = comparable(quote);
  if (wanted.length === 0 || wanted.split(' ').length < minWords) return false;
  return ` ${comparable(pageText)} `.includes(` ${wanted} `);
}

// ---------------------------------------------------------------------------------------------
// Money figures

const MULTIPLIERS: Readonly<Record<string, number>> = {
  k: 1_000,
  thousand: 1_000,
  grand: 1_000,
  m: 1_000_000,
  million: 1_000_000,
};

/** `¤` stands for a three-letter currency code once `markCodes` has replaced it. */
const SYMBOL = '[$€£¤]';
/** "1,200.50", "1.200,50", "1 200" (a space, no-break or thin space), "1'200", "149,00", "12". */
const NUMBER = String.raw`(?:\d{1,3}(?:[,.'’ \u00a0\u2009\u202f]\d{3})+(?:[.,]\d+)?(?!\d)|\d+(?:[.,]\d+)?(?!\d))`;
const AMOUNT = String.raw`(${NUMBER})(?:\s?(k|thousand|grand|m|million)\b)?`;
const RANGE = String.raw`\s?(?:-|–|—|to)\s?`;
/** "$1,200" · "€1.5k" · "£2 million" · "$5-7k" · "$8,000 to $12,000" · "USD 450". */
const BEFORE = new RegExp(
  String.raw`${SYMBOL}\s?${AMOUNT}(?:${RANGE}(${SYMBOL})?\s?${AMOUNT})?`,
  'gi',
);
/** "149,00 €" · "5–7 €" · "300 bucks" · "2,000 dollars" · "450 USD" · "20 euros". */
const AFTER = new RegExp(
  String.raw`(?<![\w.,'’$€£¤])${AMOUNT}(?:${RANGE}${AMOUNT})?\s?(?:${SYMBOL}|dollars?|bucks|euros?|usd)(?![a-z])`,
  'gi',
);

/** ISO codes that, in capitals beside a number, are far more often a word ("TOP 10", "ALL 3"). */
const WORD_CODES = new Set(['ALL', 'CUP', 'SOS', 'TOP']);
let currencyCodes: ReadonlySet<string> | null = null;

/** The ISO 4217 codes the runtime knows, less the ones that are mostly words. */
function codes(): ReadonlySet<string> {
  currencyCodes ??= new Set(
    Intl.supportedValuesOf('currency').filter((code) => !WORD_CODES.has(code)),
  );
  return currencyCodes;
}

/** Replaces each upper-case ISO currency code standing alone ("EUR", "GBP") with `¤`. */
function markCodes(text: string): string {
  return text.replaceAll(/(?<![A-Za-z])[A-Z]{3}(?![A-Za-z])/g, (code) =>
    codes().has(code) ? '¤' : code,
  );
}

/**
 * The value of a written number. The last `.` or `,` is the decimal mark when it is followed by
 * other than three digits or when the number uses both marks; otherwise every mark groups
 * thousands. "1,200" and "1.200" are 1200, "149,00" is 149, "1.200,50" and "1,200.50" are 1200.5.
 */
function parseNumber(written: string): number {
  const groups = written.split(/\D/);
  const marks = written.match(/\D/g) ?? [];
  const last = marks.at(-1);
  const lastGroup = groups.at(-1) ?? '';
  const decimal =
    (last === '.' || last === ',') && (new Set(marks).size > 1 || lastGroup.length !== 3);
  const whole = (decimal ? groups.slice(0, -1) : groups).join('');
  return Number(decimal ? `${whole}.${lastGroup}` : whole);
}

function value(written: string, scale: string | undefined): number {
  const amount =
    parseNumber(written) * (scale === undefined ? 1 : (MULTIPLIERS[scale.toLowerCase()] ?? 1));
  return Math.round(amount * 100) / 100;
}

/**
 * The scale the first end of a range takes from the second: only when the first number is not
 * larger than the second ("$5-7k" is 5000 to 7000; "$500-7k" is 500 to 7000, not 500,000).
 */
function scaleOfFirst(
  first: string,
  scale: string | undefined,
  second: string,
): string | undefined {
  return scale !== undefined && parseNumber(first) <= parseNumber(second) ? scale : undefined;
}

/**
 * Every money amount in the text, as numbers: dollars, euros and pounds by symbol before or
 * after the amount, an upper-case ISO currency code before or after it, and "dollars", "bucks",
 * "euros". In a range whose second end carries a scale and no symbol of its own ("$5-7k"), the
 * scale belongs to both ends when the first number is the smaller. Percentages, phone numbers,
 * ZIP codes and years are not money.
 */
export function moneyAmounts(text: string): number[] {
  const marked = markCodes(text);
  const found: number[] = [];
  const add = (amount: number) => {
    if (Number.isFinite(amount)) found.push(amount);
  };
  for (const match of marked.matchAll(BEFORE)) {
    const [, first, firstScale, secondSymbol, second, secondScale] = match;
    if (first === undefined) continue;
    if (second === undefined) {
      add(value(first, firstScale));
      continue;
    }
    const inherited = secondSymbol === undefined ? secondScale : undefined;
    add(value(first, firstScale ?? scaleOfFirst(first, inherited, second)));
    add(value(second, secondScale));
  }
  for (const match of marked.matchAll(AFTER)) {
    const [, first, firstScale, second, secondScale] = match;
    if (first === undefined) continue;
    if (second === undefined) {
      add(value(first, firstScale));
      continue;
    }
    add(value(first, firstScale ?? scaleOfFirst(first, secondScale, second)));
    add(value(second, secondScale));
  }
  return [...new Set(found)];
}

// ---------------------------------------------------------------------------------------------
// The checks

/**
 * Checks the facts a model proposed for a page and keeps the ones that stand. Every kept fact
 * has a non-empty title of at most 200 characters, a non-empty content of at most 600, and a
 * quote of at most 500 that is on the page; every money figure in its title, content and quote
 * is a figure of the page.
 */
export function verifyFacts(proposed: readonly unknown[], page: PageForFacts): VerifiedFacts {
  const pageText = [page.title ?? '', page.description ?? '', page.text].join('\n');
  const pageMoney = new Set(moneyAmounts(pageText));
  const facts: ExtractedFact[] = [];
  const dropped: Partial<Record<DropReason, number>> = {};
  const drop = (reason: DropReason) => {
    dropped[reason] = (dropped[reason] ?? 0) + 1;
  };
  const seen = new Set<string>();
  for (const candidate of proposed) {
    const parsed = ProposedFact.safeParse(candidate);
    if (!parsed.success) {
      drop('invalid');
      continue;
    }
    const title = cleanLine(parsed.data.title);
    const content = cleanText(parsed.data.content);
    const quote = cleanLine(parsed.data.quote);
    if (title.length === 0 || content.length === 0) {
      drop('empty');
      continue;
    }
    if (
      title.length > MAX_FACT_TITLE ||
      content.length > MAX_WEBSITE_FACT_CONTENT ||
      quote.length > MAX_QUOTE
    ) {
      drop('too_long');
      continue;
    }
    if (!quoteIsOnPage(quote, pageText)) {
      drop('quote_not_on_page');
      continue;
    }
    if (
      looksLikeInstruction(title) ||
      looksLikeInstruction(content) ||
      looksLikeInstruction(quote)
    ) {
      drop('instruction');
      continue;
    }
    // The quote is stored and shown with the fact: a figure in it must be on the page too (a
    // quote matched as words can start inside a number, "200 dollars" of "1,200 dollars").
    if (moneyAmounts(`${title}\n${content}\n${quote}`).some((amount) => !pageMoney.has(amount))) {
      drop('figure_not_on_page');
      continue;
    }
    const key = `${parsed.data.category}:${comparable(title)}`;
    if (seen.has(key)) {
      drop('duplicate');
      continue;
    }
    seen.add(key);
    if (facts.length >= MAX_FACTS_PER_PAGE) {
      drop('over_limit');
      continue;
    }
    facts.push({ category: parsed.data.category, title, content, quote });
  }
  return { facts, dropped };
}
