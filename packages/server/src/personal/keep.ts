// What a user cannot hide in the app of one answer (docs/design/part-47.md, sections 5 and 6): the
// member `keep` of `config.resolved`, and what the part `layout` cuts a layout by. One place, so
// that both, and a change of the layout, judge by the same set.
import { appIds, mustStay } from '@erp/config';
import type { TenantContext } from '../middleware/context.ts';
import { moduleSettingsFor } from '../settings-module/resolver.ts';
import { PERSONAL_KEEP_VISIBLE, PERSONAL_MODULE } from './settings.ts';

/**
 * The ids of the setting `keep_visible` that stand in `ctx.config`, the app this user gets. The
 * others are left out: the workspace's list names things of roles this user does not hold. The
 * registry keeps an id as it was sent; ids of a configuration are in lower case.
 */
async function keptIds(ctx: TenantContext): Promise<string[]> {
  const reader = moduleSettingsFor(ctx);
  const listed = await reader.value<readonly string[]>(PERSONAL_MODULE, PERSONAL_KEEP_VISIBLE);
  if (listed.length === 0) return [];
  const here = appIds(ctx.config);
  return listed.map((id) => id.toLowerCase()).filter((id) => here.has(id));
}

const sets = new WeakMap<TenantContext, Promise<ReadonlySet<string>>>();

/**
 * What must stay in `ctx.config` (`mustStay` of `@erp/config`): what the workspace keeps visible,
 * what holds it, and the fields a form cannot be saved without. Made once for a context object and
 * gone with it, as the settings' reader is (`moduleSettingsFor`): a context is one request's.
 */
export function stayingIds(ctx: TenantContext): Promise<ReadonlySet<string>> {
  let set = sets.get(ctx);
  if (set === undefined) {
    set = keptIds(ctx).then((kept) => mustStay(ctx.config, kept));
    sets.set(ctx, set);
  }
  return set;
}
