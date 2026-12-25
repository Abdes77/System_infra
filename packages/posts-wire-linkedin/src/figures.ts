// How often a post was shown, whom it reached and what people did (docs/research/posting-linkedin.md,
// `figures.*`). A figure that LinkedIn does not give is null; 0 stands only where its page says 0. Nothing
// is added up or estimated.
import { type FigureKey, type FigureRow, type PostWire, rulesOf } from '@erp/posts';
import { readAnswer } from './errors.ts';
import { isPostUrn, organizationUrn } from './ids.ts';
import { at, pageOf, wholeOf } from './read.ts';
import { get, list, type Query, value } from './request.ts';

/** The page knows no second page and its samples say `count` 10: an eleventh post could be missing in silence. */
const MOST = 10;

/** The members of `totalShareStatistics`; the page writes one of them in two ways. */
const MEMBERS: Partial<Record<FigureKey, readonly string[]>> = {
  shown: ['impressionCount'],
  reached: ['uniqueImpressionsCount', 'uniqueImpressionsCounts'],
  clicks: ['clickCount'],
  reactions: ['likeCount'],
  comments: ['commentCount'],
  shares: ['shareCount'],
};

const areAskable = (ids: readonly string[]) =>
  ids.length > 0 && ids.length <= MOST && ids.every(isPostUrn);

/** The posts of each kind, each once. LinkedIn takes them under two names. */
function kindsOf(ids: readonly string[]): { shares: string[]; ugcPosts: string[] } {
  const all = [...new Set(ids)];
  const isShare = (id: string) => id.startsWith('urn:li:share:');
  return { shares: all.filter(isShare), ugcPosts: all.filter((id) => !isShare(id)) };
}

function figureIn(row: unknown, figure: FigureKey): number | null {
  const [found] = (MEMBERS[figure] ?? [])
    .map((name) => at(row, 'totalShareStatistics', name))
    .filter((x) => x !== undefined);
  // The page allows it: "when members who liked a sponsored share later unlike it".
  if (figure === 'reactions' && Number.isSafeInteger(found) && (found as number) < 0) return 0;
  return wholeOf(found);
}

/** The rows by the post they name; null when one names none or two, or a post stands there twice. */
function rowsBy(items: readonly unknown[]): Map<string, unknown> | null {
  const rows = new Map<string, unknown>();
  for (const row of items) {
    const [id, ...others] = [at(row, 'share'), at(row, 'ugcPost')].filter(
      (x) => x !== undefined && x !== null,
    );
    // A row without a post holds the figures of the whole page.
    if (!isPostUrn(id) || others.length > 0 || rows.has(id)) return null;
    rows.set(id, row);
  }
  return rows;
}

function figuresIn(json: unknown, ids: readonly string[]): FigureRow[] | null {
  // `count` is 10 where none is named (the page on paging). One that cannot be read says nothing about a
  // full list, so the list counts as full.
  const said = at(json, 'paging', 'count');
  const count = said === undefined ? MOST : (wholeOf(said) ?? 0);
  const page = pageOf(json, 0, count);
  const rows = page && rowsBy(page.items);
  if (page === null || rows === null) return null;
  const { shares, ugcPosts } = kindsOf(ids);
  const isOneKind = shares.length === 0 || ugcPosts.length === 0;
  // "Shares that are not returned in the list of elements can be assumed to have counts of 0 for all
  // statistics": only where the list is whole and holds nothing else. No page shows a request for both
  // kinds, and a row of a post nobody asked for could be the missing one under its other URN.
  // Nor is it whole when LinkedIn counts more rows than it gives (`total`, which other pages of it show).
  const total = at(json, 'paging', 'total');
  const isAll = total === undefined || (wholeOf(total) ?? Infinity) <= page.items.length;
  const isWhole = page.next === null && page.items.length < count && isAll;
  const isOurs = [...rows.keys()].every((id) => ids.includes(id));
  const missing = isOneKind && isWhole && isOurs ? 0 : null;
  const { figures: keys } = rulesOf('linkedin');
  return [...new Set(ids)].flatMap((externalId) =>
    keys.map((figure) => ({
      externalId,
      figure,
      value: rows.has(externalId) ? figureIn(rows.get(externalId), figure) : missing,
    })),
  );
}

/**
 * Of a post's whole life. LinkedIn's window rolls over 12 months and what fell out of it reads as 0, so an
 * older post is not asked for, nor one that was removed; and a post is best asked for with others of its
 * kind alone (`missing` above).
 */
export const figures: NonNullable<PostWire['figures']> = {
  most: MOST,
  request({ externalId }, ids) {
    if (!areAskable(ids)) throw new TypeError(`figures are asked for 1 to ${MOST} posts`);
    const { shares, ugcPosts } = kindsOf(ids);
    const urns = (posts: readonly string[]) => list(posts.map(value));
    const query: Query = {
      q: value('organizationalEntity'),
      organizationalEntity: value(organizationUrn(externalId)),
      ...(shares.length === 0 ? {} : { shares: urns(shares) }),
      ...(ugcPosts.length === 0 ? {} : { ugcPosts: urns(ugcPosts) }),
    };
    return get(['rest', 'organizationalEntityShareStatistics'], query);
  },
  read: (r, ids) =>
    readAnswer(r, 'read', [200], (json) => (areAskable(ids) ? figuresIn(json, ids) : null)),
};
