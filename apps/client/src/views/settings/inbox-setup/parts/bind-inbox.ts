// `inbox.settings.bind`, called by its path. On oRPC's client `.bind` is JavaScript's own method of
// functions, so `api.inbox.settings.bind()` compiles, calls nothing and succeeds.
import { createORPCClient } from '@orpc/client';
import { type api, link } from '../../../../api';

export const bindInbox: typeof api.inbox.settings.bind = createORPCClient(link, {
  path: ['inbox', 'settings', 'bind'],
});
