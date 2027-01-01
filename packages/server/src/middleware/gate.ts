// The one place of the checks a procedure's `meta` asks for before it runs, in this order:
// (1) the non-payment stage (`stageRefusal`), (2) the feature key, (3) the access of the member is
// built when the caller gives a way to (`deps.access`), (4) the grant, (5) the quota it grows.
// (1), (2) and (5) apply only with a tenant. The request path (`authorizeProcedure` in `rpc.ts`)
// calls it for every procedure of the client API and for the signed-in routes beside it; code that
// runs procedures inside the server (the assistant) calls it with a context that already carries
// the access. A call with an API key passes the same checks in the order of its own path, with the
// calls of the month between (2) and (3) (`../api-keys/stage.ts`).
//
// What the gate does NOT judge, so its callers must: the address (`meta.scope`: a procedure of
// scope `app` or `public` passes on any context), lazy access (`meta.access`: such a procedure gets
// only what `deps.access` returns), the session, whether the tenant is active (`runtime.status`),
// the rate limits and the cap on database work (a `TenantBusyError` of `deps.access` or of the
// quota is thrown on). The tenant's state is read from `ctx.runtime`; its frozen column `locked`
// is never read.
import type { ProcedureMeta } from '@erp/api-contract';
import { billedBeyondOf } from '../billing/beyond.ts';
import { grantHeld, holdsGrant } from '../context.ts';
import { quotaRefusal } from '../limits/quota.ts';
import { commandRan, liveRecordsOf } from '../limits/record-count.ts';
import type { RequestContext } from './context.ts';
import { stageRefusal } from './stage.ts';

/** Why a procedure is not run: the error code of the answer, and its data when it has any. */
export type GateRefusal = {
  code: 'NOT_FOUND' | 'TENANT_LOCKED' | 'TENANT_READ_ONLY' | 'FORBIDDEN' | 'QUOTA_EXCEEDED';
  data?: unknown;
};

export interface GateDeps {
  /** Whether the user holds a grant; default: the grants of the user's roles. */
  holdsGrant?: ((ctx: RequestContext, grant: string) => Promise<boolean>) | undefined;
  /** Builds the access between feature and grant; absent: `ctx` already carries it. */
  access?: ((ctx: RequestContext) => Promise<RequestContext>) | undefined;
  /**
   * For a call of `records.create` and no other procedure. Asked only once the limit of records
   * refuses: `sent` answers the `commandId` as it was sent, and when that command was carried out
   * the call passes and `passed` gets the id, which the caller must put on the handler's context
   * (`RequestContext.repeats`).
   */
  repeat?: { sent(): Promise<unknown>; passed(commandId: string): void } | undefined;
}

const keysOf = (grant: string | readonly string[]): readonly string[] =>
  typeof grant === 'string' ? [grant] : grant;

/**
 * The grant check of `meta.grant`: the one key, or any key of a list (the first held key
 * passes); an empty list refuses everyone. `ask` is asked once per key.
 */
export async function holdsAnyGrant(
  ctx: RequestContext,
  grant: string | readonly string[],
  ask: (ctx: RequestContext, grant: string) => Promise<boolean>,
): Promise<boolean> {
  for (const key of keysOf(grant)) {
    if (await ask(ctx, key)) return true;
  }
  return false;
}

/** (1) and (2): the stage, then the feature; a tenant whose state is unknown is "not found". */
function stateRefusal(ctx: RequestContext, meta: ProcedureMeta): GateRefusal | null {
  if (!ctx.tenant) return null;
  if (!ctx.runtime) return { code: 'NOT_FOUND' };
  const stage = stageRefusal(meta, ctx.runtime.billing.stage);
  if (stage) return { code: stage };
  if (!ctx.runtime.features.includes(meta.feature)) return { code: 'NOT_FOUND' };
  return null;
}

/** Runs the checks in order; the first that refuses answers. `null`: the procedure may run. */
export async function gateProcedure(
  ctx: RequestContext,
  meta: ProcedureMeta,
  deps: GateDeps = {},
): Promise<GateRefusal | null> {
  const refused = stateRefusal(ctx, meta);
  if (refused) return refused;

  const member = deps.access ? await deps.access(ctx) : ctx;

  if (
    meta.grant !== undefined &&
    !(await holdsAnyGrant(member, meta.grant, deps.holdsGrant ?? holdsGrant))
  ) {
    return { code: 'FORBIDDEN' };
  }

  // A procedure that grows a quota (design part 6, 2.12) is refused while the tenant's measured
  // amount is at or above its limit; in observe mode only `over.<key>` is counted. AI tokens that
  // are billed beyond the allowance are neither (`billing/beyond.ts`).
  if (meta.quota !== undefined && ctx.tenant && ctx.runtime) {
    const tenantId = ctx.tenant.id;
    const { limits, billing } = ctx.runtime;
    const data = await quotaRefusal(
      {
        tenantId,
        limits,
        usage: ctx.usage,
        billedBeyond: () => billedBeyondOf({ tenantId, limits, billing }),
        count: liveRecordsOf(tenantId),
        repeats: async () => {
          const sent = await deps.repeat?.sent();
          if (typeof sent !== 'string' || !(await commandRan(tenantId, sent))) return false;
          deps.repeat?.passed(sent);
          return true;
        },
      },
      meta.quota,
    );
    if (data) return { code: 'QUOTA_EXCEEDED', data };
  }
  return null;
}

/** Stage, feature and grant from `ctx` alone, without the quota (which asks the platform database). */
export function passesGate(ctx: RequestContext, meta: ProcedureMeta): boolean {
  if (stateRefusal(ctx, meta)) return false;
  return meta.grant === undefined || keysOf(meta.grant).some((key) => grantHeld(ctx, key));
}
