// Isolation inputs of `integrations.rules.*` (K1 case 1 of docs/design/part-08.md section 5;
// autobuild/SPEC.md Q37.77): `create` swaps in B's hubspot connection, which must be refused
// (`connection_missing`) and leave B unchanged; `update` and `remove` swap in B's rule, which must
// answer NOT_FOUND and leave B's row unchanged. `prepare` makes sure A's own rule exists (a valid
// `remove` may have deleted it; a repeat answers 409, which is fine); the world reads its version
// again before every call.
import { newId } from '@erp/db/id';
import type { ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

/** A valid `integrations.rules.create` input of the tenant: its records to HubSpot contacts. */
const ruleInput = (t: TenantIds, id: string) => ({
  id,
  name: `${t.subdomain} rule`,
  connectionId: t.integrationConnectionId,
  object: 'contacts',
  typeId: t.sharedTypeId,
  events: ['created', 'updated'],
  roleId: t.integrationRoleId,
  mapping: [{ source: t.nameFieldId, target: 'firstname' }],
});

const ensureRule: ProcedureEntry['prepare'] = async (call, t) => {
  await call('integrations.rules.create', ruleInput(t, t.integrationRuleId));
};

const byRule = (extra: (t: TenantIds) => Record<string, unknown> = () => ({})): ProcedureEntry => ({
  input: (t) => ({ id: t.integrationRuleId, version: t.integrationRuleVersion, ...extra(t) }),
  swap: { integrationRuleId: 'integrationRuleId' },
  prepare: ensureRule,
});

export const procedures: ProcedureInputs = {
  'integrations.rules.list': { input: () => undefined, swap: {} },
  // The valid call adds a second rule of the tenant with a fresh id.
  'integrations.rules.create': {
    input: (t) => ruleInput(t, newId()),
    swap: { integrationConnectionId: 'integrationConnectionId' },
  },
  'integrations.rules.update': byRule((t) => ({ name: `${t.subdomain} renamed rule` })),
  'integrations.rules.remove': byRule(),
};
