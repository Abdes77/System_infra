// Who may move a tenant's money (docs/ARCHITECTURE.md, "Tenant payments (track TWS9)"). The
// request path has checked the feature key and the grant before a handler runs.
import { type Actor, ForbiddenError } from '@erp/db';
import { assertFreshSignIn, SIGNIN_FRESH_SECONDS } from '../auth/index.ts';
import type { TenantContext } from '../middleware/context.ts';

/** Refuses a support session (`ForbiddenError`): staff change nothing about a tenant's payments. */
export function assertNoSupportSession(t: TenantContext): void {
  if (t.actor.staffId) throw new ForbiddenError('a support session changes no payments');
}

/**
 * A member of the tenant who proved who they are within the last 15 minutes: no support session
 * (`ForbiddenError`), no older sign-in and none without a time (`SIGNIN_REQUIRED`, reason `fresh`).
 */
export function assertMoneyActor(t: TenantContext): void {
  assertNoSupportSession(t);
  assertFreshSignIn(
    { authenticatedAt: t.session.authenticatedAt ?? new Date(0) },
    SIGNIN_FRESH_SECONDS,
  );
}

/**
 * What `refundPayment` and `acceptPayment` see of it: a member, in no support session. They get no
 * session, so the sign-in and the grant `customize` are the caller's procedure's to check.
 */
export function assertMember(actor: Actor): void {
  if (actor.userId === null || actor.staffId !== null) {
    throw new ForbiddenError("a member of the tenant decides about a payment's money");
  }
}
