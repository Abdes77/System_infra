// `views.roles.*`: the roles as `config.resolved` gives them to the same person (../config.ts).
import { rolesAll } from '@erp/module-registry';
import type { TenantContext } from '../../middleware/context.ts';
import { listView } from '../../module-views/index.ts';
import { textIn } from '../../workflows/render.ts';
import { localeOf } from '../approvals.ts';
import { impl } from '../base.ts';

/**
 * The roles in the order of the configuration, by key, each with its name in the caller's language,
 * else in English, else its first one, as the app shows it. In a preview too they are those of
 * the published configuration, as `config.resolved` gives them (configuration.md §8.3).
 */
export async function namedRoles(t: TenantContext) {
  const lang = await localeOf(t);
  return t.config.roles.map(({ id, key, name, audience }) => ({
    id,
    key,
    name: textIn(name, lang),
    portal: audience === 'portal',
  }));
}

export const roles = {
  all: impl.views.roles.all.handler(
    listView(
      rolesAll,
      async (ctx) =>
        (await namedRoles(ctx)).map(({ id, name, key, portal }) => ({
          id,
          values: { name, key, portal },
        })),
      { order: ({ values }) => [{ value: String(values.key), dir: 'asc' }] },
    ),
  ),
};
