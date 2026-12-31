// Ranking the facts a customer's message may need: the words worth searching for, the kinds of
// fact the message asks about, and the scoring that merges the two signals. Pure; the database
// look-up (full-text search over the facts) is the server's, which calls `rankFacts` with its rows.
// Adapted from packages/knowledge/src/knowledge/retriever.ts of the owner's repository
// (THIRD_PARTY.md).
import { KNOWLEDGE_CATEGORIES, type KnowledgeCategory } from './categories.ts';

/** A fact as the ranking sees it. `rank` is the full-text rank of a word match (higher is better). */
export type RankRow = {
  id: string;
  category: string;
  /** Where the fact came from: `manual`, `answer`, `import`, `file`, `website` or `public`. */
  origin: string;
  position: number;
  rank?: number;
};

const categoryRank = (category: string) => {
  const index = (KNOWLEDGE_CATEGORIES as readonly string[]).indexOf(category);
  return index === -1 ? KNOWLEDGE_CATEGORIES.length : index;
};

/**
 * What a company says itself comes before what others write about it: facts read from the
 * business's own website come after all it gave itself (`manual`, `answer`, `import`, `file`,
 * equal among themselves), and facts read from another public page about it (`public`) come last.
 */
const originRank = (origin: string) => (origin === 'public' ? 2 : origin === 'website' ? 1 : 0);

/** Category order, then origin (own, then `website`, then `public`), then position, then id. */
export function byDisplayOrder(a: RankRow, b: RankRow): number {
  return (
    categoryRank(a.category) - categoryRank(b.category) ||
    originRank(a.origin) - originRank(b.origin) ||
    a.position - b.position ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

const STOP_WORDS = new Set(
  (
    'a about after all also am an and any are as at be because been before being but by can could ' +
    'did do does doing don for from get got had has have having he her here hers him his how i if in ' +
    'into is it its just let like me more most my need no not now of off on once only or other our ' +
    'out over own please she should so some such than thank thanks that the their them then there ' +
    'these they this those through to too under until up us very want was we were what when where ' +
    'which while who whom why will with would yes you your yours hi hello hey ok okay'
  ).split(' '),
);

const MAX_QUERY_WORDS = 24;

/** The words of a message worth searching for, without filler. */
export function searchTerms(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((word) => word.length > 2 && !STOP_WORDS.has(word)),
    ),
  ].slice(0, MAX_QUERY_WORDS);
}

const INTENTS: readonly (readonly [KnowledgeCategory, RegExp])[] = [
  [
    'financing',
    /\b(financ\w*|payment plans?|pay (?:monthly|over time|in installments)|monthly payments?|installments?|loans?|credit|afford\w*|interest[- ]free)\b/i,
  ],
  ['warranties', /\b(warrant\w*|guarantee\w*|guaranty|covered if|stand behind)\b/i],
  [
    'licenses',
    /\b(licen[sc]e\w*|insured|insurance certificate|bonded|certified|certification\w*|accredited|permit\w*)\b/i,
  ],
  [
    'reviews',
    /\b(reviews?|ratings?|stars?|testimonials?|references|reputation|recommend\w*|bbb|yelp|google reviews?)\b/i,
  ],
  [
    'brands',
    /\b(brands?|manufacturers?|makes? and models?|which (?:products|materials)|carry|dealer)\b/i,
  ],
  [
    'pricing',
    /(\$|\b(price\w*|pricing|cost\w*|how much|quotes?|estimates?|fees?|charge\w*|rates?|discounts?|coupons?|specials?)\b)/i,
  ],
  [
    'hours',
    /\b(hours|open|closed?|closing|weekends?|saturdays?|sundays?|tonight|today|tomorrow|after[- ]hours|24\/7|holidays?|what time|how late|how early)\b/i,
  ],
  [
    'service_area',
    /\b(service area|areas? (?:do )?you (?:serve|cover)|do you (?:serve|cover|come|go|travel)|come out to|located|location|where are you|near me|zip(?: code)?|county|how far|out of (?:town|state))\b/i,
  ],
  [
    'team',
    /\b(owners?|who (?:owns|runs|will|is coming)|technicians?|crews?|employees|subcontract\w*|family[- ]owned|how long have you|years in business|experience\w*|background checks?)\b/i,
  ],
  [
    'differentiators',
    /\b(why (?:should|choose|you|pick)|what makes you|different from|better than|compared? to|competitors?|set you apart)\b/i,
  ],
  [
    'policies',
    /\b(polic\w+|cancel\w*|reschedul\w*|refunds?|deposits?|payment methods?|credit cards?|checks?|cash|contracts?|terms)\b/i,
  ],
  [
    'services',
    /\b(do you (?:do|offer|handle|install|repair|replace|fix|work on|service)|can you (?:do|install|repair|replace|fix)|services?|what (?:do|kind of work) you)\b/i,
  ],
];

/** The kinds of fact a message asks about, most specific first. */
export function askedCategories(text: string): KnowledgeCategory[] {
  return INTENTS.filter(([, pattern]) => pattern.test(text)).map(([category]) => category);
}
/** Facts of an asked-about category that may join a look-up without a matching word. */
export const PER_INTENT = 6;
/** What "this is the kind of fact the message asks about" is worth, next to a word match of 0 to 1. */
export const INTENT_BONUS = 0.4;

/**
 * The ids of the facts to return, best first, at most `limit`.
 *
 * Score: how well the words match (the best match is 1), plus a bonus when the fact is of a kind
 * the message asks about. The bonus is smaller than a good word match, so that a generic fact of
 * the right kind does not push aside the fact that names the thing asked about; a fact with both
 * signals leads. `intent` facts (of the asked categories, no word matched) join below a good
 * word match, at most `PER_INTENT` of each category. Ties: by origin (own facts, then `website`,
 * then `public`), then the display order.
 */
export function rankFacts(
  matches: readonly RankRow[],
  intent: readonly RankRow[],
  asked: readonly KnowledgeCategory[],
  limit: number,
): string[] {
  const best = Math.max(...matches.map((row) => Number(row.rank ?? 0)), 0);
  const scored = new Map<string, { row: RankRow; score: number }>();
  for (const row of matches) {
    const share = best > 0 ? Number(row.rank ?? 0) / best : 0;
    scored.set(row.id, {
      row,
      score: share + ((asked as readonly string[]).includes(row.category) ? INTENT_BONUS : 0),
    });
  }
  const perCategory = new Map<string, number>();
  for (const row of [...intent].sort(byDisplayOrder)) {
    if (scored.has(row.id)) continue;
    // Only facts of an asked category join this way; any other would score above them all.
    if (!(asked as readonly string[]).includes(row.category)) continue;
    const taken = perCategory.get(row.category) ?? 0;
    if (taken >= PER_INTENT) continue;
    perCategory.set(row.category, taken + 1);
    // Earlier-asked categories and earlier facts first, all below a good word match.
    const order = (asked as readonly string[]).indexOf(row.category) * 0.05 + taken * 0.01;
    scored.set(row.id, { row, score: INTENT_BONUS - order });
  }
  return [...scored.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        originRank(a.row.origin) - originRank(b.row.origin) ||
        byDisplayOrder(a.row, b.row),
    )
    .slice(0, Math.max(0, Math.floor(limit)))
    .map((entry) => entry.row.id);
}
