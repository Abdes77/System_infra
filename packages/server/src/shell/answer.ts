// `me.shell`: which entries of the shell a member has, and the small numbers at them
// (autobuild/steps/TUI01A-DESIGN.md section 3). The client draws the answer and computes no right.
// It decides only what is shown: every page and procedure behind an entry checks again.
import type { MeShell } from '@erp/api-contract';
import type { TenantContext } from '../middleware/context.ts';
import {
  type KnownCounts,
  registerShellEntries,
  type ShellEntry,
  type ShellRight,
  shellEntries,
} from './registry.ts';

/** The page that lists the settings: its entry is there only while the list is not empty. */
const SETTINGS_ROUTE = '/settings';
/** The highest number at an entry. */
const NUMBER_MAX = 100;

registerShellEntries({
  key: 'settings',
  place: 'menu',
  group: 'admin',
  labelKey: 'shell:settings.menu',
  icon: 'settings',
  opens: { route: SETTINGS_ROUTE },
  feature: 'core',
  order: 100,
});

/**
 * Whether the member holds the right of an entry: from the published grants (`ctx.grants`, never
 * a preview's) or the policy the record store uses.
 */
function holds(ctx: TenantContext, right: ShellRight | undefined): boolean {
  if (right === undefined) return true;
  if (right === 'billingUser') {
    // As `billingUserOnly` of procedures/billing.ts.
    return ctx.runtime.billingUserId === ctx.user.id && !ctx.actor.staffId;
  }
  if (typeof right === 'string') return ctx.grants[right] === true;
  if ('type' in right) {
    const type = ctx.schema.types.find((t) => t.key === right.type);
    if (!type) return false;
    const policy = ctx.policy.types[type.id] ?? ctx.policy.all;
    return policy?.[right.action]?.allow === true;
  }
  return right.some((grant) => ctx.grants[grant] === true);
}

const byOrder = (a: ShellEntry, b: ShellEntry): number =>
  a.order - b.order || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/** The numbers at `entries`, in their order; an entry whose page the member does not have has none. */
async function numbersOf(
  ctx: TenantContext,
  known: KnownCounts,
  entries: readonly ShellEntry[],
): Promise<MeShell['numbers']> {
  const found = await Promise.all(
    entries.map(async ({ key, opens, number }) => {
      if (!number) return [];
      const page = 'page' in opens ? ctx.config.pages.find((p) => p.key === opens.page) : undefined;
      if ('page' in opens && !page) return [];
      try {
        const count = Math.min(NUMBER_MAX, Math.floor(await number.count(ctx, known)));
        // Also false for NaN, which the contract would refuse, and with it the whole answer.
        if (!(count >= 1)) return [];
        return [{ key, ...(page ? { pageId: page.id } : {}), count, textKey: number.textKey }];
      } catch (error) {
        // A number is decoration: a failed count never keeps `me.get` from answering.
        console.warn('shell.number.count_failed', {
          tenantId: ctx.tenant.id,
          key,
          error: error instanceof Error ? error.message : String(error),
        });
        return [];
      }
    }),
  );
  return found.flat();
}

/**
 * What the shell shows this member; undefined while the workspace is shut for non-payment, where
 * nothing but the plan page opens. `known`: the counts the caller has read already.
 */
export async function shellOf(
  ctx: TenantContext,
  known: KnownCounts,
  entries: readonly ShellEntry[] = shellEntries(),
): Promise<MeShell | undefined> {
  if (ctx.runtime.billing.stage === 'shut') return undefined;
  const held = entries
    .filter((entry) => ctx.features.includes(entry.feature) && holds(ctx, entry.right))
    .sort(byOrder);
  const noSettings = !held.some((entry) => entry.place === 'settings');
  const open = held.filter(
    ({ opens }) => !(noSettings && 'route' in opens && opens.route === SETTINGS_ROUTE),
  );
  const at = (place: ShellEntry['place']): MeShell['menu'] =>
    open.flatMap(({ key, labelKey, icon, group, opens, place: own }) =>
      own === place && 'route' in opens
        ? [{ key, labelKey, to: opens.route, ...(icon && { icon }), ...(group && { group }) }]
        : [],
    );
  return {
    user: at('user'),
    settings: at('settings'),
    menu: at('menu'),
    numbers: await numbersOf(ctx, known, open),
    ask: ctx.features.includes('ai.chat'),
  };
}
