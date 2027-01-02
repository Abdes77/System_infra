// The locks of the shell: which modules that are sold apart (`soldApart`) a member is told about
// although the workspace does not have them, and why (autobuild/steps/TUI01A-DESIGN.md sections 2
// and 3). `me.shell` and `shell.module` both ask `locksOf`, so what is shown locked and what a
// locked module answers cannot differ. Only a module that a public plan contains is offered. The
// reads are the public plans, one setting and the ids of pages: never a record, never a count.
import { loadAccess } from '@erp/config/server';
import { offerInForce, type PublicPlan } from '@erp/db';
import { offerKinds } from '../limits/offer-kinds.ts';
import type { TenantContext } from '../middleware/context.ts';
import { moduleSettingsFor } from '../settings-module/index.ts';
import { publicPlans } from './plans.ts';
import { featuresOf, type ShellEntry } from './registry.ts';
import { maySeeLock } from './rights.ts';
import { type LockedModules, MODULES_LOCKED, SHELL_MODULE } from './settings.ts';

type SoldApart = ShellEntry & Required<Pick<ShellEntry, 'soldApart'>>;

export interface ShellLock {
  entry: SoldApart;
  /** `plan`: the plan lacks the module. `trial`: the plan has it, the offer in force leaves it out. */
  reason: 'plan' | 'trial';
  /** The public plans with the module, by `sort`; for `trial` the plan in force alone. */
  plans: readonly PublicPlan[];
  /** The plan in force, when it is public. */
  inForce: PublicPlan | undefined;
}

/**
 * Why the workspace lacks the module of `entry`; null when nothing is said: no public plan has it,
 * or the plan in force has it and staff switched it off for this workspace. A plan has the module
 * when it contains one of the entry's features. A feature the offer in force leaves out (a trial's, or
 * one without an end; the reason is `trial` for both) is a reason only when the plan in force
 * contains it: otherwise the module would not come with the plan either.
 *
 * What a plan that is not public contains cannot be known here: only `plans_public` tells the client
 * role what a plan holds, and a feature the plan lacks and one staff switched off look the same in
 * `ctx.runtime`. For such a plan the answer is always `plan`, also where the plan has the module
 * (docs/DECISIONS.md, "The shared shell"); its name and price are never in it.
 */
function lockOf(
  ctx: TenantContext,
  entry: SoldApart,
  plans: readonly PublicPlan[],
): ShellLock | null {
  const { planKey, billing } = ctx.runtime;
  const keys = featuresOf(entry);
  const has = (plan: PublicPlan) => keys.some((key) => plan.features.includes(key));
  const inForce = plans.find((plan) => plan.key === planKey);
  if (inForce && has(inForce)) {
    const byTrial =
      offerInForce(billing) &&
      keys.some(
        (key) => inForce.features.includes(key) && billing.trialFeaturesOff?.includes(key) === true,
      );
    return byTrial ? { entry, reason: 'trial', plans: [inForce], inForce } : null;
  }
  const having = plans.filter(has).sort((a, b) => a.sort - b.sort || (a.key < b.key ? -1 : 1));
  return having.length > 0 ? { entry, reason: 'plan', plans: having, inForce } : null;
}

/** A failed read means no locks, logged: a lock is an offer, and never keeps `me.get` from answering. */
async function orNone<T>(ctx: TenantContext, read: () => Promise<T[]>): Promise<T[]> {
  try {
    return await read();
  } catch (error) {
    console.warn('shell.locks.read_failed', {
      tenantId: ctx.tenant.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return [];
  }
}

/**
 * The locks among `entries` this member is told about. The plans are read only when an entry could
 * be locked, the setting `shell.modules.locked` only when one would be.
 */
export async function locksOf(
  ctx: TenantContext,
  entries: readonly ShellEntry[],
): Promise<ShellLock[]> {
  const { stage } = ctx.runtime.billing;
  // A workspace that must pay first is offered nothing more.
  if (stage !== 'ok' && stage !== 'past_due') return [];
  const lacking = entries.filter(
    (entry): entry is SoldApart =>
      entry.soldApart !== undefined &&
      !featuresOf(entry).some((key) => ctx.features.includes(key)) &&
      maySeeLock(ctx, entry.right),
  );
  if (lacking.length === 0) return [];
  return orNone(ctx, async () => {
    const plans = await publicPlans();
    const locks = lacking.flatMap((entry) => lockOf(ctx, entry, plans) ?? []);
    if (locks.length === 0) return [];
    const locked = await moduleSettingsFor(ctx).value<LockedModules>(SHELL_MODULE, MODULES_LOCKED);
    return locked === 'show' ? locks : [];
  });
}

/**
 * `locksOf` with the page each locked module opens (`opens.page`), when the member's roles include
 * it. A page that names a feature of the module itself is not in `ctx.config`, so it is looked up in
 * the same member's published configuration with every feature of the locked modules added; only its
 * id is taken from there.
 */
export async function locksWithPages(
  ctx: TenantContext,
  entries: readonly ShellEntry[],
): Promise<(ShellLock & { pageId?: string })[]> {
  const locks = await locksOf(ctx, entries);
  const pageKeys = locks.flatMap(({ entry }) => ('page' in entry.opens ? [entry.opens.page] : []));
  if (pageKeys.length === 0) return locks;
  return orNone(ctx, async () => {
    const idOf = new Map(ctx.config.pages.map((page) => [page.key, page.id]));
    // `configVersion` 0: a workspace without a configuration has no pages at all.
    if (ctx.configVersion > 0 && pageKeys.some((key) => !idOf.has(key))) {
      const { config } = await loadAccess({
        tenantId: ctx.tenant.id,
        user: { id: ctx.user.id },
        features: [...ctx.features, ...locks.flatMap(({ entry }) => featuresOf(entry))],
        recordTypes: await offerKinds(ctx.tenant.id),
      });
      for (const page of config.pages) if (!idOf.has(page.key)) idOf.set(page.key, page.id);
    }
    return locks.map((lock) => {
      const { opens } = lock.entry;
      const pageId = 'page' in opens ? idOf.get(opens.page) : undefined;
      return { ...lock, ...(pageId === undefined ? {} : { pageId }) };
    });
  });
}
