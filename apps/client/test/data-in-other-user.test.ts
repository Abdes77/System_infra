// What the pages of TUI06 (companies, currencies and rates, scheduled imports, connected accounts)
// read into the app's own query client, when `me` names somebody else (as `another-user.test.ts`):
// their keys name no user, so every entry has to go in that tick. The API client is a fake; the
// query client and the queries are the app's.
import { beforeEach, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({ api: {} }));
vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));

const meOf = (user: string) => ({
  user: { id: user },
  tenant: { id: 't1' },
  permissionsVersion: 1,
});

beforeEach(() => vi.resetModules());

it('nothing these pages read for the first is there for the second', async () => {
  const { queryClient } = await import('../src/api.ts');
  const money = await import('../src/views/settings/currencies/queries.ts');
  const imports = await import('../src/views/settings/imports/queries.ts');
  const entities = await import('../src/views/settings/legal-entities/queries.ts');
  const packs = await import('../src/views/settings/legal-entities/pack.ts');
  const entity = { id: 'e1', country: 'SE' };
  const keys: (readonly unknown[])[] = [
    money.listQuery().queryKey,
    money.contextQuery().queryKey,
    money.tableQuery().queryKey,
    money.ratesQuery(money.NO_FILTER).queryKey,
    money.rateOfDayQuery('EUR', 'SEK', '2026-12-01').queryKey,
    entities.entitiesQuery().queryKey,
    packs.packStatusQuery(entity).queryKey,
    packs.packListQuery().queryKey,
    packs.packDefaultsQuery('SE').queryKey,
    imports.schedulesQuery().queryKey,
    imports.connectionsQuery().queryKey,
    imports.namesQuery(['u1']).queryKey,
    // Written in the components: an import's errors, the connector types, an account's state.
    ['importSchedules', 'errors', 'i1'],
    ['connections', 'types'],
    ['connections', 'oauth', 'c1'],
  ];
  queryClient.setQueryData(['me'], meOf('u1'));
  for (const key of keys) queryClient.setQueryData(key, 'read for the first');
  expect(queryClient.getQueryCache().getAll()).toHaveLength(keys.length + 1);
  queryClient.setQueryData(['me'], meOf('u2'));
  const left = queryClient.getQueryCache().getAll();
  expect(left.map((q) => q.queryKey)).toEqual([['me']]);
});
