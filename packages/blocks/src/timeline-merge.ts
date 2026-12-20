// The merge of a timeline's feeds (docs/design/part-07.md 4.5; the `- T07C plan:` lines of
// docs/DECISIONS.md): the loaded pages of named feeds (the comments and activity of
// `comments.list`, the versions of `records.history`, later the feeds of part 10) become one list,
// newest first, that only ever grows at its end as further pages are loaded. No React.

/** What one feed has loaded so far, in its server's order (newest first). */
export interface FeedPage<E extends { at: string }> {
  /** Every entry loaded so far, in the order the server gave them. */
  entries: readonly E[];
  /** True when the server has a further page. */
  hasMore: boolean;
}

/** One shown entry and the feed it came from. */
export interface MergedItem<E> {
  feed: string;
  entry: E;
}

/** An entry's time for the merge; a time that does not parse counts as the oldest. */
function timeOf(at: string): number {
  const ms = Date.parse(at);
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
}

/**
 * Merges the loaded pages of `feeds` (a null page is a feed left out: its feature is off, or the
 * block does not show it). Each feed keeps its own order; the merge repeatedly takes, among the
 * next loaded entry of each feed, the newest by `Date.parse(at)`, and on equal times the one of the
 * feed named earlier. It stops as soon as a feed that has more has no loaded entry left: `next`
 * names that feed (the one to load), or is null when every feed has ended. So nothing shown can
 * later get an entry above it.
 */
export function mergeTimeline<E extends { at: string }>(
  feeds: readonly { name: string; page: FeedPage<E> | null }[],
): { items: MergedItem<E>[]; next: string | null } {
  const live: { name: string; page: FeedPage<E> }[] = [];
  for (const feed of feeds) if (feed.page) live.push({ name: feed.name, page: feed.page });
  const at = live.map(() => 0);
  const items: MergedItem<E>[] = [];
  for (;;) {
    let best = -1;
    let bestTime = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < live.length; i += 1) {
      const { name, page } = live[i] as { name: string; page: FeedPage<E> };
      const pos = at[i] as number;
      if (pos >= page.entries.length) {
        if (page.hasMore) return { items, next: name };
        continue;
      }
      const time = timeOf((page.entries[pos] as E).at);
      if (best < 0 || time > bestTime) {
        best = i;
        bestTime = time;
      }
    }
    if (best < 0) return { items, next: null };
    const { name, page } = live[best] as { name: string; page: FeedPage<E> };
    const pos = at[best] as number;
    items.push({ feed: name, entry: page.entries[pos] as E });
    at[best] = pos + 1;
  }
}
