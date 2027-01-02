// What a timeline shows, without React: the loaded comments, events, versions and related records
// of a record as
// feeds of one entry shape for `mergeTimeline`, the entries that show at first and after "Load
// more", replies under their comment, and the people named in them.
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import type { FieldValue, RecordRow } from '@erp/records/model';
import type { HistoryEntry, TimelineEntry } from '../../hooks.ts';
import { type FeedPage, mergeTimeline } from '../../timeline-merge.ts';
import { nameInRow } from '../form/model.ts';
import { mentionedIn } from './body.ts';
import type { VisibleRelated } from './related.ts';

export type CommentEntry = Extract<TimelineEntry, { k: 'comment' }>;
type EventEntry = Extract<TimelineEntry, { k: 'event' }>;

/** One changed field the user may see; a null value is an empty one. */
export interface FieldChange {
  field: ResolvedField;
  old: FieldValue | null;
  now: FieldValue | null;
  /** The value of then was erased since: `old` and `now` say nothing. */
  erased?: true;
}

/** One entry of any feed: what every kind has (`kind`, `id`, `at`) and the kind's own part. */
export type Entry =
  | { kind: 'comment'; id: string; at: string; comment: CommentEntry }
  | { kind: 'event'; id: string; at: string; event: EventEntry }
  | {
      kind: 'change';
      id: string;
      at: string;
      action: HistoryEntry['action'];
      actor: HistoryEntry['actor'];
      fields: FieldChange[];
    }
  | {
      kind: 'related';
      id: string;
      at: string;
      typeId: string;
      typeName: ResolvedRecordType['name'];
      recordId: string;
      /** Its name from its own values, for as long as `records.labels` has none for it. */
      name?: string;
      /** The title field and its value; absent without a visible field or a value. */
      title?: { field: ResolvedField; value: FieldValue };
      /** The stored date: `at` is its time in the list. */
      date: { type: 'date' | 'dateTime'; value: string };
    };
type CommentOf = Extract<Entry, { kind: 'comment' }>;

/** What one feed has loaded; `name` is what `mergeTimeline` answers in `next`. */
export interface Feed {
  name: string;
  page: FeedPage<Entry>;
}

/** The feeds of this block. */
export const COMMENTS = 'comments';
export const CHANGES = 'changes';

/** The comments and events of `useTimeline`, without the kind the block does not show. */
export function commentFeed(
  loaded: { entries: readonly TimelineEntry[]; hasMore: boolean },
  show: { comments: boolean; events: boolean },
): Feed {
  const entries = loaded.entries.flatMap((e): Entry[] => {
    if (e.k === 'comment') {
      return show.comments ? [{ kind: 'comment', id: e.id, at: e.at, comment: e }] : [];
    }
    return show.events ? [{ kind: 'event', id: e.id, at: e.at, event: e }] : [];
  });
  return { name: COMMENTS, page: { entries, hasMore: loaded.hasMore } };
}

/** The versions of `useRecordHistory`; a field the type does not have (for this user) is left out. */
export function changeFeed(
  loaded: { entries: readonly HistoryEntry[]; hasMore: boolean },
  type: ResolvedRecordType,
): Feed {
  const entries = loaded.entries.map((e): Entry => {
    // In the order of the type's fields, so that two versions read alike.
    const fields = type.fields.flatMap((field): FieldChange[] => {
      const change = Object.hasOwn(e.changes, field.id) ? e.changes[field.id] : undefined;
      if (!change) return [];
      const erased = e.erased?.includes(field.id) ? ({ erased: true } as const) : {};
      return [{ field, old: change[0], now: change[1], ...erased }];
    });
    return {
      kind: 'change',
      id: `version-${e.version}`,
      at: e.at,
      action: e.action,
      actor: e.actor,
      fields,
    };
  });
  return { name: CHANGES, page: { entries, hasMore: loaded.hasMore } };
}

/** When a stored date or date-time is in the list: a day counts from its start in this zone. */
function timeOfDate(type: 'date' | 'dateTime', value: FieldValue | undefined): string | null {
  if (typeof value !== 'string') return null;
  const at = new Date(type === 'date' ? `${value}T00:00:00` : value);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

const isEmpty = (v: FieldValue | undefined) =>
  v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** The loaded records of a related source, in the order of its query; one without a date is left out. */
export function relatedFeed(
  loaded: { rows: readonly RecordRow[]; hasMore: boolean },
  source: VisibleRelated,
): Feed {
  const entries = loaded.rows.flatMap((row): Entry[] => {
    const value = row.values[source.date.field.id];
    const at = timeOfDate(source.date.type, value);
    if (at === null) return [];
    const title = source.title ? row.values[source.title.id] : undefined;
    const name = nameInRow(source.type, row);
    return [
      {
        kind: 'related',
        id: `related-${source.index}-${row.id}`,
        at,
        typeId: source.type.id,
        typeName: source.type.name,
        recordId: row.id,
        ...(name === undefined ? {} : { name }),
        ...(source.title && !isEmpty(title)
          ? { title: { field: source.title, value: title as FieldValue } }
          : {}),
        date: { type: source.date.type, value: value as string },
      },
    ];
  });
  return { name: `related:${source.index}`, page: { entries, hasMore: loaded.hasMore } };
}

/** An entry of the list, with the replies under it when it is a comment. */
export interface Thread {
  entry: Entry;
  /** The shown replies, oldest first. */
  replies: CommentOf[];
}

export interface Arranged {
  threads: Thread[];
  /** True when a loaded entry does not show yet. */
  hidden: boolean;
  /** The one feed to load for more, or null when every feed has ended. */
  next: string | null;
}

/**
 * The newest `limit` threads of the merged feeds. A reply stands under its comment and does not
 * count. While its comment does not show (older than the last entry shown, or not loaded) the
 * reply is an entry of its own, so that the newest activity always shows; it moves under the
 * comment when that one is reached.
 */
export function arrange(feeds: readonly Feed[], limit: number): Arranged {
  const { items, next } = mergeTimeline(feeds);
  let threads: Thread[] = [];
  let used = 0;
  for (const { entry } of items) {
    const parentId = entry.kind === 'comment' ? entry.comment.parentId : null;
    const replies =
      entry.kind === 'comment' && parentId === null
        ? threads.flatMap((t) => (isReplyTo(t, entry.id) ? [t.entry as CommentOf] : []))
        : [];
    if (threads.length + 1 - replies.length > limit) break;
    if (replies.length > 0) threads = threads.filter((t) => !isReplyTo(t, entry.id));
    threads.push({ entry, replies });
    used += 1;
  }
  // Collected newest first; a conversation reads downwards.
  for (const t of threads) t.replies.reverse();
  return { threads, hidden: used < items.length, next };
}

const isReplyTo = (t: Thread, id: string) =>
  t.entry.kind === 'comment' && t.entry.comment.parentId === id;

/**
 * A press on "Load more": how many threads show from now on (`step` more than do), and the one
 * feed to load, when what is loaded does not fill that.
 */
export function showMore(
  feeds: readonly Feed[],
  limit: number,
  step: number,
): { limit: number; load: string | null } {
  const more = arrange(feeds, limit).threads.length + step;
  const { threads, next } = arrange(feeds, more);
  return { limit: more, load: threads.length < more ? next : null };
}

/** The most people one lookup asks for. */
export const PEOPLE_MAX = 100;

/**
 * The ids of the people the threads name, each once, at most `PEOPLE_MAX`: first who made the
 * changes (the entry has no name for them), then authors and mentioned people (theirs has one).
 */
export function peopleIn(threads: readonly Thread[]): string[] {
  const actors: string[] = [];
  const others: string[] = [];
  for (const { entry, replies } of threads) {
    if (entry.kind === 'change') {
      const { userId, staff, system } = entry.actor;
      if (userId && !staff && !system) actors.push(userId);
    }
    for (const e of entry.kind === 'comment' ? [entry, ...replies] : []) {
      if (e.comment.deleted) continue;
      others.push(e.comment.author.id, ...mentionedIn(e.comment.body));
    }
  }
  return [...new Set([...actors, ...others])].filter((id) => id !== '').slice(0, PEOPLE_MAX);
}
