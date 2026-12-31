// The right of a shell entry (autobuild/steps/TUI01A-DESIGN.md section 2): held or not, from the
// published grants (`ctx.grants`, never a preview's) or the policy the record store uses.
import type { TenantContext } from '../middleware/context.ts';
import type { ShellRight } from './registry.ts';

/** The workspace's billing user, signed in by themselves: as `billingUserOnly` of procedures/billing.ts. */
export function isBillingUser(ctx: TenantContext): boolean {
  return ctx.runtime.billingUserId === ctx.user.id && !ctx.actor.staffId;
}

/** The record type a right names, when the company's app has none of that key. */
function lacksType(ctx: TenantContext, right: ShellRight | undefined): boolean {
  return (
    typeof right === 'object' &&
    'type' in right &&
    !ctx.schema.types.some((type) => type.key === right.type)
  );
}

/** Whether the member holds the right of an entry; nobody holds one on a type the app lacks. */
export function holds(ctx: TenantContext, right: ShellRight | undefined): boolean {
  if (right === undefined) return true;
  if (right === 'billingUser') return isBillingUser(ctx);
  if (typeof right === 'string') return ctx.grants[right] === true;
  if ('type' in right) {
    const type = ctx.schema.types.find((t) => t.key === right.type);
    if (!type) return false;
    const policy = ctx.policy.types[type.id] ?? ctx.policy.all;
    return policy?.[right.action]?.allow === true;
  }
  return right.some((grant) => ctx.grants[grant] === true);
}

/**
 * Whether the member is told that a module of this right is not open: whoever could use it, and
 * the billing user, who can buy it. Of a module whose record type the app does not have yet, the
 * holders of `customize`.
 */
export function maySeeLock(ctx: TenantContext, right: ShellRight | undefined): boolean {
  if (isBillingUser(ctx) || holds(ctx, right)) return true;
  return lacksType(ctx, right) && ctx.grants.customize === true;
}
