// The inbox in the data layer (TUI17): the member `inbox` of the runtime, over `inbox.*`.
import type { InboxAccess } from '@erp/blocks';
import type { QueryClient } from '@tanstack/react-query';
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

/** The inbox; undefined without the feature `inbox.core` or the client's `inbox`. */
export function createInboxAccess(input: InboxAccessInput): InboxAccess | undefined {
  const { api, features, mayCustomize } = input;
  if (!features.includes('inbox.core') || api.inbox === undefined) return undefined;
  return {
    ai: features.includes('inbox.ai.reply'),
    files: features.includes('files.attachments') && api.files !== undefined,
    mayCustomize,
  };
}
