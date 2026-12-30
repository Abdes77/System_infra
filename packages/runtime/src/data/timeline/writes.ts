// The writes of a record's timeline (`post`, `edit`, `remove` of `timeline.ts`), each with an
// optimistic change of the cached pages that is taken back when the server refuses. In a chunk of
// their own, loaded when the timeline of a record is first read (`timeline.ts`).
import type { TimelineAccess, TimelineEntry, TimelinePost } from '@erp/blocks';
import { newId } from '@erp/db/id';
import type { QueryKey } from '@tanstack/react-query';
import type { OwnCache } from '../cache.ts';
import { RuntimeDataError, toDataError } from '../errors.ts';
import { timelinePrefix, timelineRecordKey } from '../keys.ts';
import { sendOnce, type TimelineAccessInput, type TimelineData, withRetry } from '../timeline.ts';

/** A refused write as a block sees it; a `VALIDATION` refusal names its first issue's code. */
export function toTimelineError(error: unknown): RuntimeDataError {
  const failure = toDataError(error);
  if (failure.code !== 'VALIDATION' || failure.reason) return failure;
  const issues = (error as { data?: { issues?: unknown } } | null)?.data?.issues;
  const first = Array.isArray(issues) ? (issues[0] as { code?: unknown } | undefined) : undefined;
  const reason = typeof first?.code === 'string' ? first.code : undefined;
  if (!reason) return failure;
  return new RuntimeDataError(failure.code, failure.message, failure.current, {
    ...(failure.fields ? { fields: failure.fields } : {}),
    reason,
  });
}

type Saved = [QueryKey, TimelineData | undefined][];

/** The cached timelines under `prefix` that hold an entry `id`, as they are now. */
function holding(client: OwnCache, prefix: QueryKey, id: string): Saved {
  return client
    .getQueriesData<TimelineData>({ queryKey: prefix })
    .filter(([, data]) => data?.pages.some((p) => p.entries.some((e) => e.id === id)));
}

/** Puts what was saved back, but nothing that left the cache meanwhile (a refusal, a new role). */
function restore(client: OwnCache, saved: Saved): void {
  for (const [key, data] of saved) {
    if (client.getQueryData(key) !== undefined) client.setQueryData(key, data);
  }
}

/** Changes every cached page under `prefix` (or only the timelines `keys`). */
function mapPages(
  client: OwnCache,
  prefix: QueryKey,
  fn: (entries: TimelineEntry[], index: number, all: TimelineEntry[]) => TimelineEntry[],
  keys?: readonly QueryKey[],
): void {
  const change = (data: TimelineData | undefined): TimelineData | undefined => {
    if (!data) return data;
    const all = data.pages.flatMap((p) => p.entries);
    return { ...data, pages: data.pages.map((p, i) => ({ ...p, entries: fn(p.entries, i, all) })) };
  };
  if (keys) for (const key of keys) client.setQueryData<TimelineData>(key, change);
  else client.setQueriesData<TimelineData>({ queryKey: prefix }, change);
}

const replaceEntry = (client: OwnCache, prefix: QueryKey, id: string, entry: TimelineEntry): void =>
  mapPages(client, prefix, (entries) => entries.map((e) => (e.id === id ? entry : e)));

/** Invalidates the timelines `saved` names, or every timeline under `prefix` when none. */
function settle(client: OwnCache, prefix: QueryKey, saved: Saved): void {
  if (saved.length === 0) {
    void client.invalidateQueries({ queryKey: prefix });
    return;
  }
  for (const [key] of saved) void client.invalidateQueries({ queryKey: key, exact: true });
}

export function createTimelineWrites({
  comments,
  client,
  tenantId,
  me,
  retry,
}: TimelineAccessInput): Pick<TimelineAccess, 'post' | 'edit' | 'remove'> {
  return {
    post: async (input: TimelinePost) => {
      const prefix = timelineRecordKey(tenantId, input.typeId, input.recordId);
      await client.cancelQueries({ queryKey: prefix });
      const tempId = newId();
      const commandId = newId();
      const pending: TimelineEntry = {
        k: 'comment',
        id: tempId,
        at: new Date().toISOString(),
        author: { id: me.id, name: me.name },
        body: input.body,
        mentions: [],
        parentId: input.parentId ?? null,
        editedAt: null,
        deleted: false,
        mine: true,
        pending: true,
      };
      mapPages(client, prefix, (entries, index) => (index === 0 ? [pending, ...entries] : entries));
      try {
        const { entry } = await withRetry(retry, () =>
          comments.create({
            typeId: input.typeId,
            recordId: input.recordId,
            body: input.body,
            ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
            commandId,
          }),
        );
        replaceEntry(client, prefix, tempId, entry);
        return entry;
      } catch (error) {
        mapPages(client, prefix, (entries) => entries.filter((e) => e.id !== tempId));
        throw toTimelineError(error);
      } finally {
        void client.invalidateQueries({ queryKey: prefix });
      }
    },

    edit: async (id: string, body: string) => {
      const prefix = timelinePrefix(tenantId);
      const saved = holding(client, prefix, id);
      await Promise.all(saved.map(([key]) => client.cancelQueries({ queryKey: key, exact: true })));
      const before = holding(client, prefix, id);
      const editedAt = new Date().toISOString();
      mapPages(
        client,
        prefix,
        (entries) =>
          entries.map((e) =>
            e.id === id && e.k === 'comment' ? { ...e, body, editedAt, pending: true } : e,
          ),
        before.map(([key]) => key),
      );
      try {
        const { entry } = await sendOnce(retry, () => comments.edit({ id, body }));
        replaceEntry(client, prefix, id, entry);
        return entry;
      } catch (error) {
        restore(client, before);
        throw toTimelineError(error);
      } finally {
        settle(client, prefix, before);
      }
    },

    remove: async (id: string) => {
      const prefix = timelinePrefix(tenantId);
      const saved = holding(client, prefix, id);
      await Promise.all(saved.map(([key]) => client.cancelQueries({ queryKey: key, exact: true })));
      const before = holding(client, prefix, id);
      // A comment with a reply keeps its place, without body or mentions, as the server shows it.
      mapPages(
        client,
        prefix,
        (entries, _index, all) => {
          const replied = all.some((e) => e.k === 'comment' && e.parentId === id);
          if (!replied) return entries.filter((e) => e.id !== id);
          return entries.map((e) =>
            e.id === id && e.k === 'comment'
              ? { ...e, body: '', mentions: [], deleted: true, pending: true }
              : e,
          );
        },
        before.map(([key]) => key),
      );
      try {
        await sendOnce(retry, () => comments.remove({ id }));
      } catch (error) {
        restore(client, before);
        throw toTimelineError(error);
      } finally {
        settle(client, prefix, before);
      }
    },
  };
}
