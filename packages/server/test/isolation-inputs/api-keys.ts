// Isolation inputs of `apiKeys.*` (T09AS09): B's key in place of A's, which is `NOT_FOUND` in A and
// leaves B's row as it is, and B's role in place of A's as the role of a new key, which is no role
// of A's configuration. The valid calls run in this order: `create` makes another key, `rename`
// and `usage` find the world's key as it was seeded (version 1), and `revoke` comes last.
import { newId } from '@erp/db/id';
import type { ProcedureInputs } from './types.ts';

const swap = { apiKeyId: 'apiKeyId' } as const;

export const procedures: ProcedureInputs = {
  'apiKeys.list': { input: () => undefined, swap: {} },
  'apiKeys.create': {
    input: (t) => ({ id: newId(), name: `Key ${t.subdomain}`, roleId: t.roleId }),
    swap: { roleId: 'roleId' },
  },
  'apiKeys.rename': {
    input: (t) => ({ id: t.apiKeyId, name: 'Renamed key', expectedVersion: 1 }),
    swap,
  },
  'apiKeys.usage': { input: (t) => ({ id: t.apiKeyId, days: 30 }), swap },
  'apiKeys.revoke': { input: (t) => ({ id: t.apiKeyId }), swap },
};
