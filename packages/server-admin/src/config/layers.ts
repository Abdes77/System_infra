// The staff door of installing layers (docs/design/part-48.md D5 and 4.2, Q48.807): `installLayers` of
// `@erp/server` in the name of a staff member, and with it single features switched on for the company,
// which only staff may do. It gives no role and writes no version itself.
//
// The rights are asked here, since no other code knows them: a caller hands in the context the gate
// made. An override goes through the procedure `overrides.setFeature`, so it has the same checks and the
// same audit row, with the reason and the command beside its input. That row is also what makes it
// happen once per command: it is looked for under the lock of the company's row, in the transaction of
// the override. So a command that is sent again after a stop gives what is missing, and does not switch
// on again what staff have switched off since.
import { ForbiddenError, type SqlRunner, ValidationError } from '@erp/db';
import { type InstallAnswer, type InstallInput, installLayers } from '@erp/server';
import { call, ORPCError } from '@orpc/server';
import { type StaffAuditScope, staffAuditScope } from '../audit.ts';
import type { AdminContext } from '../procedures/base.ts';
import { cleanReason, overridesSetFeature, reasonIssues } from '../procedures/overrides.ts';
import { staffProcessRole, staffTenantDb } from '../tenant-access.ts';

/** A feature to switch on for the company, and why. */
export interface StaffOverride {
  feature: string;
  reason: string;
}

export interface StaffInstallInput extends Omit<InstallInput, 'tenantId' | 'by' | 'upgrade'> {
  tenantId: string;
  overrides?: readonly StaffOverride[];
}

export interface StaffInstallAnswer extends InstallAnswer {
  /** Each override asked for: given by this command, now or before, or why not. */
  overrides: { feature: string; given: boolean; code?: string }[];
}

const SET_FEATURE = 'overrides.setFeature';
/** Keys of the marketplace between companies, which a company switches on itself. */
const BY_CONSENT = 'market.';

function requireRights({ permissions }: AdminContext, overriding: boolean): void {
  const needed = ['tenants.write', 'config.edit', ...(overriding ? ['plans.write'] : [])];
  if (!needed.every((permission) => permissions.includes(permission))) throw new ForbiddenError();
}

/** Throws every issue of the overrides at once, before anything is written. */
function checkOverrides(overrides: readonly StaffOverride[]): void {
  const issues = overrides.flatMap(({ feature, reason }, i) =>
    [
      ...(feature.startsWith(BY_CONSENT) ? [{ path: 'feature', code: 'by_consent' }] : []),
      ...reasonIssues(reason),
    ].map(({ path, code }) => ({ path: `overrides[${i}].${path}`, code })),
  );
  if (issues.length > 0) throw new ValidationError(issues);
}

/** The command gave this override already: the change of this call is taken back. */
class GivenBefore extends Error {}

/** The audit of one override: its own row, in its transaction, and at most one per command. */
function auditOf(
  context: AdminContext,
  input: { tenantId: string; key: string; enabled: true },
  detail: { commandId: string; reason: string },
): StaffAuditScope {
  const { staffId } = context.staff;
  const scope = staffAuditScope({
    ...{ staffId, requestId: context.requestId, procedure: SET_FEATURE, input },
  });
  const record = async (tx?: SqlRunner): Promise<void> => {
    if (!tx) throw new Error('an override is written with its audit row in one transaction');
    const [before] = await tx.query(
      `select 1 from platform.staff_audit
        where action = $1 and target = $2 and detail->>'commandId' = $3
          and detail->'input'->>'key' = $4 limit 1`,
      [SET_FEATURE, `tenant:${input.tenantId}`, detail.commandId, input.key],
    );
    if (before) throw new GivenBefore();
    await scope.record(tx, { detail });
  };
  return { ...scope, record };
}

/** The code of what the procedure refused; null: something failed, and the command is sent again. */
function refusedWith(error: unknown): string | null {
  if (!(error instanceof ORPCError) || !error.defined) return null;
  const { issues } = (error.data ?? {}) as { issues?: { code: string }[] };
  return issues?.[0]?.code ?? error.code;
}

async function giveOverride(
  context: AdminContext,
  { tenantId, commandId }: StaffInstallInput,
  { feature, reason }: StaffOverride,
): Promise<StaffInstallAnswer['overrides'][number]> {
  const input = { tenantId, key: feature, enabled: true } as const;
  const audit = auditOf(context, input, { commandId, reason: cleanReason(reason) });
  try {
    await call(overridesSetFeature, input, { context: { ...context, audit } });
  } catch (error) {
    if (error instanceof GivenBefore) return { feature, given: true };
    const code = refusedWith(error);
    if (code === null) throw error;
    return { feature, given: false, code };
  }
  return { feature, given: true };
}

/**
 * Installs layers in a company in the name of the staff member of `context`, and then switches on the
 * features of `overrides`, each once per command. The same command can be sent again, as with
 * `installLayers`, whose refusals pass as they are; nothing is switched on then.
 *
 * Refused before anything is written: `ForbiddenError` without `tenants.write` and `config.edit`, and
 * with overrides without `plans.write`, the right of the procedure that gives them; `ValidationError`
 * for a key of the marketplace (`by_consent`) and for an override without a reason. An override that is
 * refused after the version is live takes nothing back: the answer names it.
 */
export async function staffInstallLayers(
  context: AdminContext,
  input: StaffInstallInput,
): Promise<StaffInstallAnswer> {
  const { overrides = [], ...install } = input;
  requireRights(context, overrides.length > 0);
  checkOverrides(overrides);
  // The company's own log names the staff member before anything of it is read.
  await staffTenantDb(context, input.tenantId, 'config_write', staffProcessRole());
  const answer = await installLayers({ ...install, by: { staff: context.staff.staffId } });
  const given: StaffInstallAnswer['overrides'] = [];
  for (const override of overrides) given.push(await giveOverride(context, input, override));
  return { ...answer, overrides: given };
}
