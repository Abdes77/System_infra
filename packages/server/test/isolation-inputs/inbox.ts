// Isolation inputs of the inbox's administrator procedures (TINBS11; docs/design/part-36.md 5 and
// 6): every procedure that takes a channel id swaps in B's test channel, which must answer
// NOT_FOUND and leave B's channel, its secret box and its route unchanged. The world binds each
// tenant's inbox and gives it a test channel (`inboxChannelId`), whose version is read again
// before every call. `remove` comes last, so the calls before it find A's channel.
import { newId } from '@erp/db/id';
import type { ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

const byChannel = (
  extra: (t: TenantIds) => Record<string, unknown> = () => ({}),
): ProcedureEntry => ({
  input: (t) => ({ id: t.inboxChannelId, ...extra(t) }),
  swap: { inboxChannelId: 'inboxChannelId' },
});

export const procedures: ProcedureInputs = {
  'inbox.settings.get': { input: () => undefined, swap: {} },
  // Binds A's inbox again to its published types.
  'inbox.settings.bind': { input: () => undefined, swap: {} },
  'inbox.channels.list': { input: () => undefined, swap: {} },
  // The valid call adds a second test channel of A with a fresh account (its route claimed).
  'inbox.channels.create': {
    input: (t) => ({
      kind: 'test',
      name: `${t.subdomain} added channel`,
      externalId: `${t.subdomain}-added-${newId()}`,
      secrets: { secret: `${t.subdomain}-added-signing-secret` },
    }),
    swap: {},
  },
  'inbox.channels.update': byChannel((t) => ({
    expectedVersion: t.inboxChannelVersion,
    name: `${t.subdomain} renamed channel`,
  })),
  'inbox.channels.test': byChannel(),
  'inbox.test.receive': {
    input: (t) => ({
      channelId: t.inboxChannelId,
      from: `${t.subdomain}-visitor`,
      text: 'Hello from the isolation suite',
    }),
    swap: { inboxChannelId: 'inboxChannelId' },
  },
  'inbox.channels.remove': byChannel((t) => ({ expectedVersion: t.inboxChannelVersion })),
};
