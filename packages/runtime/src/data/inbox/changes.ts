// The member's other writes in the inbox (TUI17, QU17.12, QU17.15): state and assignee with their
// version, and the hold of the AI. Without an answer only the lead's assignee is sent again: its
// call alone has a `commandId`; for the others what is shown is read again.
import type {
  InboxAiState,
  InboxConversationItem,
  InboxConversationStatus,
  InboxLeadItem,
  InboxReplyOptions,
} from '@erp/blocks';
import type { RecordRow } from '@erp/records/model';
import type { Query } from '@tanstack/react-query';
import { markFresh } from '../cache.ts';
import { RuntimeDataError } from '../errors.ts';
import { inboxLeadKey, inboxPrefix, inboxReplyKey, typeKey } from '../keys.ts';
import { asked, attemptFor, type Refusal, repeated, toRefusal } from '../live/attempts.ts';
import { replaceRow } from '../optimistic.ts';
import type { InboxLayer } from './layer.ts';
import { changePages } from './pages.ts';

export function createChanges(layer: InboxLayer) {
  const { api, ask, client, cache, tenantId, userId, inbox } = layer;

  /** A write of a record at its version: `show` puts the row it leaves on screen, also at a conflict. */
  const change = async <T>(
    typeId: string,
    write: () => Promise<T>,
    rowOf: (answer: T) => RecordRow,
    show: (row: RecordRow, answer?: T) => void,
  ): Promise<T> => {
    try {
      const answer = await write();
      replaceRow(cache, tenantId, rowOf(answer));
      show(rowOf(answer), answer);
      return answer;
    } catch (error) {
      const { current } = error as Refusal;
      if (current) {
        replaceRow(cache, tenantId, current);
        show(current);
      }
      throw error;
    } finally {
      markFresh(client, tenantId, typeId);
      void client.invalidateQueries({ queryKey: typeKey(tenantId, typeId) });
    }
  };

  /** The loaded conversations, of whichever lead. */
  const conversations = {
    queryKey: [...inboxPrefix(tenantId, userId), 'lead'],
    predicate: ({ queryKey }: Query) => queryKey.at(-1) === 'conversations',
  };
  const changeConversation = async (
    { row }: InboxConversationItem,
    write: () => Promise<InboxConversationItem>,
  ): Promise<InboxConversationItem> => {
    try {
      return await change(
        row.typeId,
        () => asked(write),
        (item) => item.row,
        (next, item) =>
          cache.setQueriesData<InboxConversationItem[]>(conversations, (items) =>
            items?.map((i) => (i.row.id === next.id ? (item ?? { ...i, row: next }) : i)),
          ),
      );
    } finally {
      void client.invalidateQueries(conversations);
    }
  };

  /**
   * `pausedUntil` is undefined where the answer does not name the end of a hold that is left. All
   * else is shown at once, also when the read after it fails: nobody is to think that the AI is
   * paused when it was just given back.
   */
  const hold = async (
    id: string,
    call: () => Promise<{ aiState: InboxAiState['aiState']; pausedUntil?: string | null }>,
  ): Promise<InboxAiState> => {
    try {
      const { aiState: state, pausedUntil } = await asked(call);
      if (state !== 'paused' || pausedUntil !== undefined) {
        cache.setQueryData<InboxReplyOptions>(
          [...inboxReplyKey(tenantId, userId), id],
          (options) =>
            options?.ai ? { ...options, ai: { state, pausedUntil: pausedUntil ?? null } } : options,
        );
      }
      return { aiState: state, pausedUntil: pausedUntil ?? null };
    } finally {
      layer.rereadOptions();
    }
  };

  return {
    setStatus: (item: InboxConversationItem, status: InboxConversationStatus) => {
      const { id, version: expectedVersion } = item.row;
      return changeConversation(item, () =>
        inbox.conversations.setStatus({ id, expectedVersion, status }),
      );
    },
    assign: (item: InboxConversationItem, userId: string | null) => {
      const { id, version: expectedVersion } = item.row;
      return changeConversation(item, () =>
        inbox.conversations.assign({ id, expectedVersion, userId }),
      );
    },
    async assignLead(row: RecordRow, person: string | null): Promise<RecordRow> {
      const { id, typeId, version: expectedVersion } = row;
      const assignee = layer.types().lead?.field('assignee');
      if (!assignee) {
        throw toRefusal(new RuntimeDataError('FORBIDDEN', 'The assignee of a lead is hidden'));
      }
      const values = { [assignee]: person };
      const { commandId } = attemptFor(undefined, values);
      const leadKey = inboxLeadKey(tenantId, userId, id);
      try {
        return await change(
          typeId,
          () =>
            repeated(
              () =>
                ask(() => api.records.update({ typeId, id, expectedVersion, values, commandId })),
              cache.mine,
            ),
          (next) => next,
          (next) => {
            cache.setQueryData([...leadKey, 'row'], next);
            for (const key of layer.listKeys()) {
              void changePages<InboxLeadItem>(client, key, (items) =>
                items.some((i) => i.row.id === id)
                  ? items.map((i) => (i.row.id === id ? { ...i, row: next } : i))
                  : items,
              );
            }
          },
        );
      } finally {
        void client.invalidateQueries({ queryKey: [...leadKey, 'row'] });
      }
    },

    takeOver: (_leadId: string, id: string, until?: 'released') =>
      hold(id, () => inbox.conversations.takeOver({ id, ...(until ? { until } : {}) })),
    release: (_leadId: string, id: string) => hold(id, () => inbox.conversations.release({ id })),
  };
}
