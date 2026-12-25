// The inbox in the data layer (TUI17): the member `inbox` of the runtime, over `inbox.*`. This file
// is in the shell of the app and says which members there are; what they do is `inbox/access.ts`,
// loaded when a block first uses one.
import type { InboxAccess, InboxRefusal } from '@erp/blocks';
import { type AheadInput, offerAhead } from './ahead.ts';
import { ownCache } from './cache.ts';
import { later } from './live/later.ts';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

/** The `inbox` procedures the runtime calls. */
export type InboxApi = NonNullable<RuntimeApi['inbox']>;

export interface InboxAccessInput extends AheadInput {
  /** `me.grants.customize`: it chooses a sentence or a link, the server decides every right. */
  mayCustomize: boolean;
}

const layer = later(() => import('./inbox/access.ts'));
/** The answer of a call that never rejects when its layer could not be loaded: nothing was sent. */
const refused = (error: InboxRefusal) => ({ result: 'refused' as const, error });

offerAhead('inbox', () => layer.load());
offerAhead('inbox.leads', async (input, staleTime) => {
  const { inbox } = input.api;
  if (inbox === undefined) return;
  const cache = ownCache(input.client);
  const { createInboxMembers } = await layer.load();
  if (!cache.mine()) return;
  await createInboxMembers({ ...input, inbox, cache }).readLeads(staleTime);
});

/** The inbox; undefined without the feature `inbox.core` or the client's `inbox`. */
export function createInboxAccess(input: InboxAccessInput): InboxAccess | undefined {
  const { api, features, mayCustomize } = input;
  const inbox = api.inbox;
  if (!features.includes('inbox.core') || inbox === undefined) return undefined;
  const ai = features.includes('inbox.ai.reply');
  const files = features.includes('files.attachments') && api.files !== undefined;
  // Made now, not when the layer is loaded: the client may be another user's by then.
  const cache = ownCache(input.client);
  const { hook, call } = layer(
    (module) => module.createInboxMembers({ ...input, inbox, cache }),
    cache.mine,
  );
  return {
    ai,
    files,
    mayCustomize,
    useLeads: hook('useLeads'),
    useLead: hook('useLead'),
    useTimeline: hook('useTimeline'),
    useConversations: hook('useConversations'),
    useReplyOptions: hook('useReplyOptions'),
    useDraft: hook('useDraft'),
    send: call('send', refused),
    repeat: call('repeat', refused),
    retry: call('retry'),
    markRead: call('markRead'),
    setStatus: call('setStatus'),
    assign: call('assign'),
    assignLead: call('assignLead'),
    ...(ai
      ? {
          takeOver: call('takeOver'),
          release: call('release'),
          approveDraft: call('approveDraft', refused),
          discardDraft: call('discardDraft', refused),
        }
      : {}),
    ...(files ? { useFiles: hook('useFiles'), fileLink: call('fileLink') } : {}),
  };
}
