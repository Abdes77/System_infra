// The numbers of the websites, in SQL (migration 4568; step TWS12S07b): who may write and read
// `platform.site_measures`, that a wrong row writes nothing of its list, that calls at the same time
// with the same websites in other orders lose nothing and never wait in a circle, and that a count never
// stands at a tenant the site does not belong to.
// The function is called as erp_client; the table is read as erp_migrator, for this file's own tenants.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SiteMeasure, TestTenant } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/index.ts';
import { createTestTenant, withConn } from '../src/testing.ts';

type Row = Record<string, unknown>;
const HOUR = 3_600_000;

const asMigrator = (text: string, params: unknown[] = []): Promise<Row[]> =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const api = platformApi('client');
const refusal = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'ok',
    (e: { code?: string; message?: string }) => `${e.code}:${e.message}`,
  );
const hourOf = (ms: number): string => new Date(Math.floor(ms / HOUR) * HOUR).toISOString();

let a: TestTenant;
let b: TestTenant;
async function siteOf({ tenantId }: TestTenant): Promise<string> {
  const siteId = newId();
  await asMigrator(
    `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status, verified_at)
     values ($1, $2::uuid, $3::uuid, 'custom', 'active', now())`,
    [`m${siteId.replaceAll('-', '')}.example.test`, tenantId, siteId],
  );
  return siteId;
}
const count = (siteId: string, over: Partial<SiteMeasure> = {}): SiteMeasure => ({
  tenantId: a.tenantId,
  siteId,
  hour: hourOf(Date.now()),
  kind: 'requests',
  count: 1,
  ...over,
});
const rowsOf = async (siteId: string): Promise<unknown[]> =>
  (
    await asMigrator(
      `select tenant_id::text as t, hour, kind, count::int as n from platform.site_measures
        where site_id = $1::uuid order by hour, kind`,
      [siteId],
    )
  ).map((r) => [r.t, (r.hour as Date).toISOString(), r.kind, r.n]);

beforeAll(async () => {
  [a, b] = await Promise.all([createTestTenant(), createTestTenant()]);
});
afterAll(async () => {
  const own = [[a.tenantId, b.tenantId]];
  await asMigrator('delete from platform.site_measures where tenant_id = any($1::uuid[])', own);
  await asMigrator('delete from platform.site_domains where tenant_id = any($1::uuid[])', own);
});

describe('platform.site_measures', () => {
  it('erp_client holds no privilege on the table (42501)', async () => {
    for (const text of [
      'select count from platform.site_measures',
      `insert into platform.site_measures (tenant_id, site_id, hour, kind, count)
       values (gen_random_uuid(), gen_random_uuid(), now(), 'requests', 1)`,
      'update platform.site_measures set count = 1 where false',
      'delete from platform.site_measures where false',
      'truncate platform.site_measures',
    ]) {
      const refused = await refusal(withConn('client', 'platform', (c) => c.query(text)));
      expect(refused, text).toMatch(/^42501:/);
    }
  });
});

describe('site_measures_add', () => {
  it('adds by website, hour and kind, one key twice in a list among them', async () => {
    const siteId = await siteOf(a);
    const now = hourOf(Date.now());
    const before = hourOf(Date.now() - HOUR);
    expect(
      await api.site_measures_add([
        count(siteId, { count: 5 }),
        count(siteId, { count: 2 }),
        count(siteId, { kind: 'errors', count: 1 }),
        count(siteId, { hour: before, count: 9 }),
      ]),
    ).toBe(3);
    expect(await api.site_measures_add([count(siteId, { count: 10 })])).toBe(1);
    expect(await rowsOf(siteId)).toEqual([
      [a.tenantId, before, 'requests', 9],
      [a.tenantId, now, 'errors', 1],
      [a.tenantId, now, 'requests', 17],
    ]);
  });

  it('one wrong row, and nothing of its list is written', async () => {
    const siteId = await siteOf(a);
    const wrong: [string, unknown][] = [
      ['a tenant that is no id', { tenantId: 'x' }],
      ['no site', { siteId: undefined }],
      ['another kind', { kind: 'visitors' }],
      ['no kind', { kind: null }],
      ['nothing counted', { count: 0 }],
      ['less than nothing', { count: -1 }],
      ['a part', { count: 1.5 }],
      ['too much', { count: 1_000_000_000 }],
      ['a text', { count: 'many' }],
      ['half an hour', { hour: `${hourOf(Date.now()).slice(0, 14)}30:00.000Z` }],
      ['a day that is none', { hour: '2027-02-31T10:00:00.000Z' }],
      ['an hour still to come', { hour: hourOf(Date.now() + 2 * HOUR) }],
      ['more than a day ago', { hour: hourOf(Date.now() - 26 * HOUR) }],
      ['no time', { hour: 'now' }],
    ];
    for (const [what, over] of wrong) {
      const list = [count(siteId), { ...count(siteId), ...(over as object) }] as SiteMeasure[];
      expect(await refusal(api.site_measures_add(list)), what).toMatch(/INVALID_BATCH/);
    }
    for (const list of [[], Array(501).fill(count(siteId)), { 0: count(siteId) }, 'x', [1], null]) {
      expect(
        await refusal(api.site_measures_add(list as SiteMeasure[])),
        JSON.stringify(list).slice(0, 40),
      ).toMatch(/INVALID_BATCH/);
    }
    expect(await rowsOf(siteId)).toEqual([]);
    // The control: the oldest hour that is taken, and a full list.
    const old = count(siteId, { hour: hourOf(Date.now() - 23 * HOUR) });
    expect(await api.site_measures_add(Array(500).fill(old))).toBe(1);
  });

  it('leaves out a pair of tenant and site without a name, and writes the others', async () => {
    const [mine, hers] = [await siteOf(a), await siteOf(b)];
    const unnamed = newId();
    expect(
      await api.site_measures_add([
        count(hers),
        count(mine, { tenantId: b.tenantId }),
        count(unnamed),
        count(mine, { tenantId: newId() }),
        count(mine),
      ]),
    ).toBe(1);
    expect(await rowsOf(mine)).toHaveLength(1);
    expect([...(await rowsOf(hers)), ...(await rowsOf(unnamed))]).toEqual([]);
  });

  it('20 calls at once with the same websites in other orders lose nothing', async () => {
    const sites = await Promise.all(Array.from({ length: 12 }, () => siteOf(a)));
    const kinds = ['requests', 'errors', 'slow'] as const;
    const list = sites.flatMap((siteId) => kinds.map((kind) => count(siteId, { kind })));
    const turned = (n: number) =>
      n % 2 === 0 ? [...list.slice(n), ...list.slice(0, n)] : [...list].reverse();
    const started = performance.now();
    await Promise.all(Array.from({ length: 20 }, (_, n) => api.site_measures_add(turned(n))));
    // A circle would end after a second at the earliest, and with an error.
    expect(performance.now() - started).toBeLessThan(10_000);
    for (const siteId of sites) {
      expect((await rowsOf(siteId)).map((row) => (row as unknown[])[3])).toEqual([20, 20, 20]);
    }
  });

  it('never waits for the deletion of a tenant: its numbers are left out', async () => {
    const [mine, hers] = [await siteOf(a), await siteOf(b)];
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query('select 1 from platform.tenants where id = $1::uuid for update', [b.tenantId]);
      const added = await api.site_measures_add(
        [count(hers, { tenantId: b.tenantId }), count(mine)],
        2_000,
      );
      expect(added).toBe(1);
      await c.query('rollback');
    });
    expect(await rowsOf(hers)).toEqual([]);
  });
});
