// The inbox in the data layer (TUI17): the member `inbox` of the runtime, over `inbox.*`. This file
// is in the shell of the app and says which members there are; what they do is `inbox/access.ts`,
// loaded when a block first uses one.
import type { InboxAccess, InboxRefusal } from '@erp/blocks';
import type { QueryClient } from '@tanstack/react-query';
import { later } from './live/later.ts';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

/** The `inbox` procedures the runtime calls. */
export type InboxApi = NonNullable<RuntimeApi['inbox']>;

export interface InboxAccessInput {
  api: RuntimeApi;
  client: QueryClient;
  tenantId: string;
  userId: string;
  /** The tenant's feature keys. */
  features: readonly string[];
  /** `me.grants.customize`: it chooses a sentence or a link, the server decides every right. */
  mayCustomize: boolean;
}

const layer = later(() => import('./inbox/access.ts'));
/** The answer of a call that never rejects when its layer could not be loaded: nothing was sent. */
const refused = (error: InboxRefusal) => ({ result: 'refused' as const, error });

/** The inbox; undefined without the feature `inbox.core` or the client's `inbox`. */
export function createInboxAccess(input: InboxAccessInput): InboxAccess | undefined {
  const { api, features, mayCustomize } = input;
  const inbox = api.inbox;
  if (!features.includes('inbox.core') || inbox === undefined) return undefined;
  const ai = features.includes('inbox.ai.reply');
  const files = features.includes('files.attachments') && api.files !== undefined;
  const { hook, call } = layer((module) => module.createInboxMembers({ ...input, inbox }));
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
