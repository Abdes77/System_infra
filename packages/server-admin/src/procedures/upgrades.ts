// `upgrades.*` (docs/contracts/configuration.md §10, R17): staff move tenants to a newer version of
// a template. `plan` shows the change list of each tenant and writes nothing (a patch override the
// template changed is `merged`, with its units); `apply` is `applyUpgrade` with staff's optional
// `choices` per tenant (one tenant at a time, a failing tenant stops nobody); `rollback` undoes
// the newest upgrade of one tenant with the ordinary `rollback` of the tenant store (§7.15), checked
// under the store's lock by `workflowUpgradeIssues` (T08ES18b, F-21: the restored workflows run as
// no more than they did in the upgraded version). All need `upgrades.run`; `apply` and `rollback` are
// audited by the app (target `tenants:<ids>`/`tenant:<id>`).
import {
  ConfigConflictError,
  ConfigFormatError,
  type ConfigIssue,
  type ConfigLayer,
  ID_PATTERN,
  type Pin,
  planUpgrade,
} from '@erp/config';
import { getPublished, listVersions, type PublishCheck, rollback } from '@erp/config/server';
import { type Actor, authDb, getTenantDb, platformApi, ValidationError } from '@erp/db';
import {
  applyUpgrade,
  UPGRADE_TENANTS_MAX,
  upgradeCurrentOf,
  workflowsActiveOfTenant,
  workflowUpgradeIssues,
} from '../config/index.ts';
import { staffProcessRole, staffTenantDb } from '../tenant-access.ts';
import { type AdminContext, impl } from './base.ts';

const actorOf = (context: AdminContext): Actor => ({
  userId: null,
  staffId: context.staff.staffId,
  requestId: context.requestId,
});

type Raise = Record<string, (options?: { data?: unknown }) => Error>;
type Failure = {
  tenantId: string;
  ok: false;
  code: string;
  message: string;
  issues?: ConfigIssue[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KNOWN_CODES = new Set(['VALIDATION', 'CONFLICT', 'CONFIG_FORMAT', 'TENANT_NOT_FOUND']);

/** Raises the contract error for what the stores refused; anything else is left to the app (500). */
function raised(errors: unknown, error: unknown): never {
  const raise = errors as Raise;
  if (error instanceof ConfigConflictError) {
    throw raise.CONFLICT?.({ data: { reason: error.reason } });
  }
  if (error instanceof ValidationError || error instanceof ConfigFormatError) {
    throw raise.VALIDATION?.({ data: { issues: error.issues } });
  }
  if ((error as { code?: unknown } | null)?.code === 'TENANT_NOT_FOUND') throw raise.NOT_FOUND?.();
  throw error;
}

const invalid = (errors: unknown, path: string, code: string): never => {
  throw (errors as Raise).VALIDATION?.({ data: { issues: [{ path, code }] } });
};

/** The failure a tenant's outcome shows: the code when it is one of the known ones, else `ERROR`. */
function failure(tenantId: string, error: unknown): Failure {
  const { code, message, issues } = (error ?? {}) as {
    code?: unknown;
    message?: unknown;
    issues?: unknown;
  };
  const out: Failure = {
    tenantId,
    ok: false,
    code: typeof code === 'string' && KNOWN_CODES.has(code) ? code : 'ERROR',
    message: typeof message === 'string' && message !== '' ? message : String(error),
  };
  if (Array.isArray(issues)) out.issues = issues as ConfigIssue[];
  return out;
}

/** The published template version a pin names, or null (versions never change, so no cache here). */
async function layerOf(pin: Pin): Promise<ConfigLayer | null> {
  if (typeof pin.templateId !== 'string' || !ID_PATTERN.test(pin.templateId)) return null;
  if (!Number.isInteger(pin.version) || pin.version < 1) return null;
  const found = await platformApi().template_version(pin.templateId, pin.version);
  return found ? { templateId: found.templateId, version: found.version, doc: found.doc } : null;
}

/** The checks of the whole call: a list of one to 100 tenants and a published target. */
async function checkCall(
  errors: unknown,
  tenantIds: readonly string[],
  target: Pin,
): Promise<ConfigLayer> {
  if (tenantIds.length === 0 || tenantIds.length > UPGRADE_TENANTS_MAX) {
    invalid(errors, 'tenantIds', 'out_of_range');
  }
  const layer = await layerOf(target);
  if (!layer) invalid(errors, 'target', 'unknown_template_version');
  return layer as ConfigLayer;
}

/**
 * The change list of one tenant, written nowhere. Throws what `applyUpgrade` would fail with. Its
 * items `merged` carry their units (design part 4, 3.4); its draft issues are those of the draft
 * the store will hold after the upgrade (`upgradeCurrentOf` reads the draft as stored).
 */
async function planOne(tenantId: string, target: ConfigLayer, context: AdminContext) {
  const db = await staffTenantDb(context, tenantId, 'upgrade', staffProcessRole());
  const { current, hasDraft } = await upgradeCurrentOf(db, layerOf);
  const plan = planUpgrade(current, target);
  return {
    tenantId,
    ok: true as const,
    from: plan.from,
    to: plan.to,
    items: plan.items,
    issues: plan.issues,
    hasDraft,
    draftIssues: plan.draftIssues,
  };
}

export const upgradesPlan = impl.upgrades.plan.handler(async ({ input, context, errors }) => {
  const target = await checkCall(errors, input.tenantIds, input.target);
  const results = [];
  for (const tenantId of new Set(input.tenantIds)) {
    try {
      if (!UUID.test(tenantId)) throw new Error(`tenant id ${tenantId} is no UUID`);
      results.push(await planOne(tenantId, target, context));
    } catch (error) {
      results.push(failure(tenantId, error));
    }
  }
  return { results };
});

export const upgradesApply = impl.upgrades.apply.handler(async ({ input, context, errors }) => {
  await checkCall(errors, input.tenantIds, input.target);
  try {
    const outcomes = await applyUpgrade(
      input.tenantIds,
      input.target,
      actorOf(context),
      input.choices,
      (tenantId) => staffTenantDb(context, tenantId, 'upgrade', staffProcessRole()),
    );
    return {
      results: outcomes.map((o) =>
        o.ok
          ? {
              tenantId: o.tenantId,
              ok: true as const,
              version: o.version,
              from: o.plan.from,
              to: o.plan.to,
              items: o.plan.items,
            }
          : (o as Failure),
      ),
    };
  } catch (error) {
    return raised(errors, error);
  }
});

export const upgradesRollback = impl.upgrades.rollback.handler(
  async ({ input, context, errors }) => {
    if (!UUID.test(input.tenantId)) invalid(errors, 'tenantId', 'invalid_id');
    try {
      const db = await staffTenantDb(context, input.tenantId, 'upgrade', staffProcessRole());
      const versions = await listVersions(db);
      const newest = versions[0];
      if (!newest) throw new ConfigConflictError('not_provisioned');
      // Only the newest upgrade is undone, and only while nothing was written after it: a later
      // publish or rollback would be lost with it.
      if (newest.source !== 'upgrade') {
        throw (errors as Raise).CONFLICT?.({ data: { reason: 'not_upgraded' } });
      }
      const check = upgradeRollbackCheck(await workflowsActiveOfTenant(input.tenantId));
      const info = await rollback(
        db,
        actorOf(context),
        { toVersion: newest.version - 1, note: 'Rollback of the template upgrade' },
        check,
      );
      return { tenantId: input.tenantId, version: info.version, pins: info.pins };
    } catch (error) {
      return raised(errors, error);
    }
  },
);

/**
 * The check `upgrades.rollback` gives the store (§7.15, T08ES18b): `workflowUpgradeIssues` on the
 * published stack and the target version's, read under the store's lock; any issue refuses the
 * rollback with `ValidationError`, and nothing is written.
 */
function upgradeRollbackCheck(activeLimit: number): PublishCheck {
  return async ({ before, after }) => {
    const issues = workflowUpgradeIssues({ before, after, activeLimit });
    if (issues.length > 0) throw new ValidationError(issues);
  };
}

type CandidateRow = { id: string; name: string; subdomain: string };

/** Active tenants that run an older version of the template than `version`, oldest pin first. */
export const upgradesCandidates = impl.upgrades.candidates.handler(async ({ input, errors }) => {
  if (!ID_PATTERN.test(input.templateId)) invalid(errors, 'templateId', 'invalid_id');
  const rows = await authDb('admin').query<CandidateRow>(
    `select id::text as id, name, subdomain from platform.tenants
      where status = 'active' order by name, id`,
  );
  const found: { id: string; name: string; subdomain: string; version: number }[] = [];
  const BATCH = 8;
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    const published = await Promise.all(
      // A tenant without a configuration pins nothing.
      batch.map((t) => getPublished(getTenantDb(t.id, 'admin')).catch(() => null)),
    );
    batch.forEach((tenant, n) => {
      const pin = published[n]?.pins.find((p) => p.templateId === input.templateId);
      if (pin && pin.version < input.version) found.push({ ...tenant, version: pin.version });
    });
  }
  return { tenants: found };
});
