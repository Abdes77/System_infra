// `me.shell`: which entries of the shell a member has, and the small numbers at them
// (autobuild/steps/TUI01A-DESIGN.md section 3). The client draws the answer and computes no right.
// It decides only what is shown: every page and procedure behind an entry checks again.
import type { MeShell } from '@erp/api-contract';
import type { TenantContext } from '../middleware/context.ts';
import { locksWithPages } from './locks.ts';
import {
  featuresOf,
  type KnownCounts,
  registerShellEntries,
  type ShellEntry,
  shellEntries,
} from './registry.ts';
import { holds } from './rights.ts';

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
 * nothing but the plan page opens. `known`: the counts the caller has read already. `told`: the
 * features as the browser is told them (`buildMe`), without what staff stopped for everyone; they
 * decide which entries are open. The locks read `ctx.features`, which stay whole: what staff stopped
 * must never look like something to buy.
 */
export async function shellOf(
  ctx: TenantContext,
  known: KnownCounts,
  entries: readonly ShellEntry[] = shellEntries(),
  told: readonly string[] = ctx.features,
): Promise<MeShell | undefined> {
  if (ctx.runtime.billing.stage === 'shut') return undefined;
  const held = entries
    .filter(
      (entry) =>
        featuresOf(entry).some((key) => told.includes(key)) &&
        (entry.needs === undefined || told.includes(entry.needs)) &&
        holds(ctx, entry.right),
    )
    .sort(byOrder);
  const locks = new Map(
    (await locksWithPages(ctx, entries)).map((lock) => [lock.entry.key, lock] as const),
  );
  const locked = [...locks.values()].map(({ entry }) => entry);
  const noSettings = ![...held, ...locked].some((entry) => entry.place === 'settings');
  const open = held.filter(
    ({ opens }) => !(noSettings && 'route' in opens && opens.route === SETTINGS_ROUTE),
  );
  const shown = [...open, ...locked].sort(byOrder);
  const at = (place: ShellEntry['place']): MeShell['menu'] =>
    shown.flatMap(({ key, labelKey, icon, group, opens, place: own }) => {
      if (own !== place) return [];
      const lock = locks.get(key);
      const look = { key, labelKey, ...(icon && { icon }), ...(group && { group }) };
      if (lock) {
        const { reason, pageId } = lock;
        return [{ ...look, to: `/module/${key}`, locked: reason, ...(pageId && { pageId }) }];
      }
      return 'route' in opens ? [{ ...look, to: opens.route }] : [];
    });
  return {
    user: at('user'),
    settings: at('settings'),
    menu: at('menu'),
    numbers: await numbersOf(ctx, known, open),
    ask: told.includes('ai.chat'),
  };
}
