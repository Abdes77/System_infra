// The staff tasks `upgrades.plan`, `upgrades.rollback` and `rollouts.rollback` (track T12H): what the procedures of
// `../../procedures/upgrades.ts` and `rollbackRollout` have done in one tenant each, by the reach of its database.
// `upgrades.apply` is none: its tenants are the targets of a one-off rollout (`../../fleet/rollouts/one-off.ts`),
// which the passes take beside the tasks; they are told here how.
//
// An input names its tenant itself, `plan` and `rollouts.rollback` as the one of the list their procedure takes.
// A tenant that is gone is `CONFLICT` `tenant_gone`, which the request turns into that tenant's entry.
import { ConfigConflictError, ConfigFormatError, type Pin } from '@erp/config';
import { type Actor, authDb, ValidationError } from '@erp/db';
import {
  failed,
  KNOWN_CODES,
  layerOf,
  planTenantUpgrade,
  rollbackUpgrade,
  withNotices,
} from '../../config/upgrade.ts';
import type { RoleConditionNotice } from '../../config/upgrade-check.ts';
import { type RollbackInput, rollbackTarget, TENANT_GONE } from '../../fleet/rollouts/control.ts';
import { runOneOffs } from '../../fleet/rollouts/tick.ts';
import { conflict } from '../access-log.ts';
import { upgradesBy } from '../asked.ts';
import { contractErrors as errors } from '../errors.ts';
import { registerStaffTaskKind, type StaffTaskContext, type StaffTaskKind } from '../kinds.ts';
import { knownTenant, loggedTenant } from './tenant.ts';

upgradesBy(runOneOffs);

/** What the three share: the permission of their procedures, and the row in the tenant's log. */
const UPGRADE = {
  permission: 'upgrades.run',
  access: 'upgrade',
} as const satisfies Partial<StaffTaskKind>;

const actorOf = ({ staffId, requestId }: StaffTaskContext): Actor => ({
  userId: null,
  staffId,
  requestId,
});

/** The one tenant of a list; anything but one is nobody's task. */
async function onlyTenant({ tenantIds }: { tenantIds: string[] }): Promise<string> {
  const [tenantId, ...more] = tenantIds;
  if (tenantId === undefined || more.length > 0) throw errors.NOT_FOUND();
  const known = await authDb('admin').query(
    'select 1 as one from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  if (known.length === 0) throw conflict(TENANT_GONE);
  return tenantId;
}

/** What `upgrades.plan` asks about one tenant. */
export interface PlanInput {
  tenantIds: string[];
  target: Pin;
}

/**
 * The change list of one tenant, written nowhere. Its items `merged` carry their units (design part 4, 3.4); its
 * draft issues are those of the draft the store will hold after the upgrade (`upgradeCurrentOf` reads the draft
 * as stored). Planned by `planTenantUpgrade`, the read half `applyUpgrade` and rollout planning share.
 */
async function planOne(tenantId: string, target: Pin) {
  const layer = await layerOf(target);
  if (!layer) throw errors.NOT_FOUND();
  const { plan, hasDraft, fieldIssues, notices } = await planTenantUpgrade(tenantId, layer);
  return {
    tenantId,
    ok: true as const,
    from: plan.from,
    to: plan.to,
    items: plan.items,
    issues: [...plan.issues, ...fieldIssues],
    hasDraft,
    draftIssues: plan.draftIssues,
    ...withNotices(notices),
  };
}

registerStaffTaskKind<PlanInput, unknown>({
  name: 'upgrades.plan',
  ...UPGRADE,
  mode: 'read',
  tenantOf: onlyTenant,
  async run({ target }, context) {
    const tenantId = loggedTenant(context);
    try {
      return { output: await planOne(tenantId, target) };
    } catch (error) {
      // What `applyUpgrade` would fail with is an answer. The rest is the runner's to report, and its words
      // stand in no row.
      const failure = failed(tenantId, error);
      if (!KNOWN_CODES.has(failure.code)) throw error;
      return { output: failure };
    }
  },
});

/** The contract error for what the store refused; anything else is the runner's to report. */
function refusalOf(error: unknown): unknown {
  if (error instanceof ConfigConflictError) return conflict(error.reason);
  if (error instanceof ValidationError || error instanceof ConfigFormatError) {
    return errors.VALIDATION({ data: { issues: error.issues } });
  }
  return (error as { code?: unknown } | null)?.code === 'TENANT_NOT_FOUND'
    ? errors.NOT_FOUND()
    : error;
}

registerStaffTaskKind<
  { tenantId: string },
  { tenantId: string; version: number; pins: Pin[]; notices?: RoleConditionNotice[] }
>({
  name: 'upgrades.rollback',
  ...UPGRADE,
  mode: 'write',
  tenantOf: knownTenant,
  async run(_input, context) {
    const tenantId = loggedTenant(context);
    try {
      const { version, pins, notices = [] } = await rollbackUpgrade(tenantId, actorOf(context));
      return { output: { tenantId, version, pins, ...withNotices(notices) } };
    } catch (error) {
      throw refusalOf(error);
    }
  },
});

registerStaffTaskKind<RollbackInput, { notices?: RoleConditionNotice[] }>({
  name: 'rollouts.rollback',
  ...UPGRADE,
  mode: 'write',
  tenantOf: onlyTenant,
  run: async ({ rolloutId }, context) => ({
    output: await rollbackTarget(rolloutId, loggedTenant(context), actorOf(context)),
  }),
});
