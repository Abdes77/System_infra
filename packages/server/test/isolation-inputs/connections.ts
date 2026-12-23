// Isolation inputs of `connections.*` (K1 case 1 of docs/design/part-08.md section 5): every
// procedure that takes a connection id swaps in B's connection, which must answer NOT_FOUND and
// leave B's row unchanged. `prepare` makes sure A's own connection exists (a valid `remove` may
// have deleted it; a repeat answers 409, which is fine). `remove` comes last, so the calls before
// it find A's connection as the world seeded it (version 1 until the valid `update`).
import { newId } from '@erp/db/id';
import type { ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

/** Makes A's own connection when it is gone; `data-sources.ts` prepares with it too. */
export const ensureConnection: ProcedureEntry['prepare'] = async (call, t) => {
  await call('connections.create', {
    id: t.connectionId,
    key: `x_${t.subdomain}`,
    name: `${t.subdomain} connection`,
    connector: 'http',
    settings: { baseUrl: `https://api.${t.subdomain}.example.test/v1`, auth: 'bearer' },
    secrets: { token: `${t.subdomain}-token` },
  });
};

const byId = (extra: (t: TenantIds) => Record<string, unknown> = () => ({})): ProcedureEntry => ({
  input: (t) => ({ id: t.connectionId, ...extra(t) }),
  swap: { connectionId: 'connectionId' },
  prepare: ensureConnection,
});

export const procedures: ProcedureInputs = {
  'connections.types': { input: () => undefined, swap: {} },
  'connections.list': { input: () => undefined, swap: {} },
  // The valid call adds a second connection of the tenant with a fresh id and key.
  'connections.create': {
    input: (t) => {
      const suffix = newId().replaceAll('-', '').slice(-8);
      return {
        id: newId(),
        key: `x_added_${suffix}`,
        name: `${t.subdomain} added connection`,
        connector: 'http',
        settings: { baseUrl: `https://api.${t.subdomain}.example.test/v2`, auth: 'bearer' },
        secrets: { token: `${t.subdomain}-added-token` },
      };
    },
    swap: {},
  },
  'connections.update': byId((t) => ({ expectedVersion: 1, name: `${t.subdomain} renamed` })),
  'connections.test': byId(),
  'connections.calls': byId(() => ({ limit: 5 })),
  'connections.remove': byId(),
};
