// The drafts of the AI (TUI17, QU17.15). A colleague or the AI may have been faster, and an answer
// may be lost: then the timeline is read, and the message's own state says what became of it.
import type { InboxDraftResult, InboxMessageItem } from '@erp/blocks';
import { inboxTimelineKey } from '../keys.ts';
import { asked, once, type Refusal } from '../live/attempts.ts';
import type { InboxLayer } from './layer.ts';
import { changePages } from './pages.ts';

type Action = 'send' | 'discard';

/**
 * The draft may not be what the member saw, or not be there at all: a discarded or replaced one
 * loses its record, which the server answers with `NOT_FOUND`.
 */
const mayHaveChanged = ({ code, refusal, noAnswer }: Refusal): boolean =>
  noAnswer || code === 'CONFLICT' || code === 'NOT_FOUND' || refusal === 'inbox_not_draft';

const isDraft = (item: InboxMessageItem): boolean => item.deliveryState?.state === 'draft';

export function createDrafts(layer: InboxLayer) {
  const { client, tenantId, inbox, fieldOf } = layer;
  const keyOf = (leadId: string) => inboxTimelineKey(tenantId, leadId);

  /** The edited text went out: an edit that is still kept after a result did not. */
  const forgetEdit = (leadId: string, messageId: string, text: string | undefined): void => {
    const { [messageId]: edit, ...edits } = layer.draftOf(leadId).edits;
    if (text !== undefined && edit?.trim() === text.trim()) layer.patchDraft(leadId, { edits });
  };

  /** What became of the draft, by the timeline read now; `refused` when that does not tell. */
  const lookUp = async (
    leadId: string,
    messageId: string,
    action: Action,
    error: Refusal,
    text: string | undefined,
  ): Promise<InboxDraftResult> => {
    const seen = layer.loadedOf(leadId)?.find((i) => i.row.id === messageId);
    const isIt = (i: InboxMessageItem): boolean => i.row.id === messageId;
    const { found, read } = await layer.search(
      leadId,
      isIt,
      seen ? Date.parse(layer.order.at(seen)) : 0,
    );
    // A draft that is given up is `skipped` just before its record goes. One that was sent names
    // who approved it, also when the send was skipped later.
    const state = found?.deliveryState?.state;
    const stands =
      found && state && (state !== 'skipped' || typeof fieldOf(found, 'author_user') === 'string')
        ? found
        : undefined;
    await changePages<InboxMessageItem>(client, keyOf(leadId), (items) =>
      items.flatMap((i) => (isIt(i) ? (stands ?? []) : i)),
    );
    if (!stands) {
      if (action === 'discard' && error.noAnswer) return { result: 'discarded' };
      const next = read.some((i) => i.conversationId === seen?.conversationId && isDraft(i));
      return { result: next ? 'replaced' : 'discarded' };
    }
    if (isDraft(stands)) {
      return error.code === 'NOT_FOUND' ? { result: 'refused', error } : { result: 'draft' };
    }
    // Whoever pressed: a text that went out is not to be sent again.
    if (String(fieldOf(stands, 'body') ?? '').trim() === text?.trim()) {
      forgetEdit(leadId, messageId, text);
    }
    return { result: 'sent' };
  };

  /** One press at a time for a draft, whichever button it was. */
  const act = (
    leadId: string,
    messageId: string,
    action: Action,
    text?: string,
  ): Promise<InboxDraftResult> =>
    once<InboxDraftResult>(client, `draft ${messageId}`, async () => {
      try {
        await asked<unknown>(() =>
          action === 'send'
            ? inbox.messages.approveDraft({ messageId, ...(text !== undefined ? { text } : {}) })
            : inbox.messages.discardDraft({ messageId }),
        );
      } catch (failed) {
        const error = failed as Refusal;
        if (!mayHaveChanged(error)) return { result: 'refused', error };
        try {
          return await lookUp(leadId, messageId, action, error, text);
        } catch {
          return { result: 'refused', error };
        }
      }
      if (action === 'send') forgetEdit(leadId, messageId, text);
      await changePages<InboxMessageItem>(client, keyOf(leadId), (items) =>
        items.flatMap((i) => {
          if (i.row.id !== messageId) return i;
          if (action === 'discard' || !i.deliveryState) return [];
          return { ...i, deliveryState: { ...i.deliveryState, state: 'queued' } };
        }),
      );
      // The author, and the text when it was edited.
      void client.invalidateQueries({ queryKey: [...keyOf(leadId), 'newest'] });
      return { result: action === 'send' ? 'sent' : 'discarded' };
    });

  return {
    approveDraft: (leadId: string, messageId: string, text?: string) =>
      act(leadId, messageId, 'send', text),
    discardDraft: (leadId: string, messageId: string) => act(leadId, messageId, 'discard'),
  };
}
