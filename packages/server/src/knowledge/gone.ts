// Which facts a source still says (Q45.1109; docs/design/part-45.md section 6). A fact keeps the quote
// that proved it, so code can look for it again and no model is asked. Pure: the rows are read and
// written by ./crawl-job.ts.
//
// Each page of a reading names the facts it speaks for (`says` of its row):
// - a page that was read, those whose quote stands on it now;
// - a page that could not be read this time, those it may still say: what it named before, the facts
//   taken from its address, and the facts whose address is no page's (they came through a redirect
//   nobody remembers, so it may have been this one);
// - a page that is gone (404, 410) or leads off the site, none.
// A page the reading did not reach keeps what it named before. At the end a fact nobody speaks for is
// one the source no longer says (`isGone`), unless the pages prove nothing: too few of them could be
// read, or all give the same text (`isWall`).
//
// An archived fact whose quote is on a page again comes back, by the ranking rules a new fact of the
// page is stored by (`storeWebsiteFacts` of ./extract.ts): not beside a better source's fact of the
// same title, nor beside the same text, nor where a person marked the same words internal.
import { comparable, MIN_QUOTE_WORDS, pageKey, quoteIsOnPage } from '@erp/knowledge';
import { pageHash } from './crawl.ts';
import { siteOf } from './site.ts';

/** A fact of a source, as far as this file looks at it. */
export type QuotedFact = {
  id: string;
  quote: string;
  page_url: string | null;
};

/** A page row of a source. `address`: where it was read, after its redirects, when that is known. */
export type SaidPage = {
  url_hash: string;
  state: string;
  says: string[] | null;
  address: string | null;
  /** The hash of its text; null when it was never read, or is to be read by the model again. */
  content_hash: string | null;
};

/** Whether a quote can be found on a page at all: a shorter one is on none, and proves nothing. */
const canBeFound = (quote: string) => quoteIsOnPage(quote, quote);

/** The facts whose quote is on the page, as `quoteIsOnPage` tells it for each of them. */
export function factsOnPage<F extends QuotedFact>(facts: readonly F[], pageText: string): F[] {
  // The page's text is made comparable once, not for each fact: a long one takes milliseconds.
  const text = ` ${comparable(pageText)} `;
  return facts.filter(({ quote }) => canBeFound(quote) && text.includes(` ${comparable(quote)} `));
}

/** Tells the pages the fact was taken from. Its address is hashed once, not for each page. */
function takenFrom(fact: QuotedFact): (page: SaidPage) => boolean {
  if (fact.page_url === null) return () => false;
  const key = pageKey(fact.page_url);
  const hash = key === null ? null : pageHash(key);
  return (page) => fact.page_url === page.address || hash === page.url_hash;
}

/** Whether a page nobody could read now may still say the fact. */
export function maySay(fact: QuotedFact, page: SaidPage, pages: readonly SaidPage[]): boolean {
  const isFrom = takenFrom(fact);
  return page.says?.includes(fact.id) === true || isFrom(page) || !pages.some(isFrom);
}

/** Whether no page of a finished reading speaks for the fact. */
export function isGone(fact: QuotedFact, pages: readonly SaidPage[]): boolean {
  if (!canBeFound(fact.quote)) return false;
  if (pages.some(({ says }) => says?.includes(fact.id) === true)) return false;
  // A page that still waits may say it, as `maySay` tells it.
  const waiting = pages.filter(({ state }) => state === 'queued');
  if (waiting.length === 0) return true;
  const isFrom = takenFrom(fact);
  return !waiting.some(isFrom) && pages.some(isFrom);
}

/**
 * Whether every page that was read gives one and the same text, in which no fact of the source stands:
 * a log-in or "back soon" page that answers 200 on each address. It says nothing about the pages behind
 * it. One page alone may have been written anew.
 */
export function isWall(pages: readonly SaidPage[]): boolean {
  const read = pages.filter(({ state }) => state === 'read' || state === 'unchanged');
  const text = read[0]?.content_hash ?? null;
  return (
    read.length > 1 &&
    text !== null &&
    read.every(({ content_hash, says }) => content_hash === text && says?.length === 0)
  );
}

/**
 * Whether the reading looked for the facts at every page it came to: not when the feature was
 * switched on while it ran.
 */
export const allLookedAt = (pages: readonly SaidPage[]): boolean =>
  pages.every(({ state, says }) => says !== null || state === 'queued');

// ---------- what comes back ----------

/** A fact of the tenant beside which another one may come back or not. */
export type OtherFact = {
  id: string;
  source_id: string | null;
  origin: string;
  category: string;
  title: string;
  content: string;
  audience: string;
  quote: string | null;
  page_url: string | null;
  active: boolean;
};

/** The origins whose public facts stand before those of a source, as in ./extract.ts. */
const BEFORE: Readonly<Record<'website' | 'public', readonly string[]>> = {
  website: ['manual', 'import', 'answer'],
  public: ['manual', 'import', 'answer', 'website'],
};

/** Whether two quotes share a run of words as long as a quote has to be. */
function shareWords(one: string, other: string): boolean {
  const words = comparable(one).split(' ');
  return words.some(
    (_, at) =>
      at + MIN_QUOTE_WORDS <= words.length &&
      quoteIsOnPage(words.slice(at, at + MIN_QUOTE_WORDS).join(' '), other),
  );
}

const siteKey = (url: string | null): string | null =>
  url === null ? null : (siteOf(url)?.hosts[0] ?? null);

/** Whether an archived fact of a source may be active again beside the `others` of the tenant. */
export function mayComeBack(fact: OtherFact, others: readonly OtherFact[]): boolean {
  const title = comparable(fact.title);
  const content = comparable(fact.content);
  const site = siteKey(fact.page_url);
  return !others.some((other) => {
    if (other.id === fact.id) return false;
    if (other.active && comparable(other.content) === content) return true;
    if (other.audience !== 'public') {
      const sameSite =
        other.source_id === fact.source_id || (site !== null && siteKey(other.page_url) === site);
      return sameSite && other.quote !== null && shareWords(fact.quote ?? '', other.quote);
    }
    return (
      other.active &&
      BEFORE[fact.origin === 'public' ? 'public' : 'website'].includes(other.origin) &&
      other.category === fact.category &&
      comparable(other.title) === title
    );
  });
}
