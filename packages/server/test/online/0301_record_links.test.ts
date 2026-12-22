// The online step 0301_record_links (step T03S11; docs/design/part-03.md 3.2, 3.3): the records
// that existed before `tenant.record_links` get the link rows of their `reference` and
// `multiReference` values. The tenants here were written through the store, so their link rows
// are known; the rows are then deleted (pre-T03 data) and the step must give back exactly those,
// tenant by tenant, on both storage settings, after a stop, with a save in the middle of a page
// (between the list read and the insert) and when run again.
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  backfillRecordLinks,
  backfillTypesLinks,
} from '../../../../tools/records/backfill-links.ts';
import {
  fieldOf,
  JSON_TYPE,
  links,
  linksOfValues,
  maintenance,
  makePreT03,
  publishedTenant,
  purgeAll,
  SCHEMA,
  type Seeded,
  seed,
  TABLE_TYPE,
} from '../../../../tools/records/test/backfill-support.ts';
import { getTenantDb, platformApi } from '../../../db/src/index.ts';
import { loadSteps } from '../../../db/src/online.ts';
import type { RecordTypeDef } from '../../../records/src/index.ts';

afterAll(purgeAll);

/** Fills one tenant the way the step does, on the sample schema with its `many` fields. */
const fill = (s: Seeded, options: Parameters<typeof backfillTypesLinks>[2] = {}) =>
  backfillTypesLinks(getTenantDb(s.tenantId, 'migrator'), SCHEMA.types, options);

/** Sets a record's `reference` and `many` values through the store. */
async function relink(s: Seeded, type: RecordTypeDef, id: string, ref: string, many: string[]) {
  const row = await s.store.get(type.id, id);
  await s.store.update(type.id, id, {
    expectedVersion: row.version,
    values: { [fieldOf(type, 'reference')]: ref, [fieldOf(type, 'many')]: many } as never,
  });
}
/**
 * The step `id` as `pnpm db:online` loads it (`loadSteps`), from a directory that holds only a link
 * to its file: the step directory itself would load every other step with all its packages too.
 */
async function loadStep(id: string) {
  const dir = mkdtempSync(join(tmpdir(), 'online-step-'));
  try {
    symlinkSync(resolve(__dirname, `../../../db/online/${id}.ts`), join(dir, `${id}.ts`));
    return (await loadSteps(dir)).find((x) => x.id === id);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const linesOf = (all: string[], id: string) => all.filter((l) => l.split(' ')[2] === id);

describe('the online step 0301_record_links', () => {
  it('gives every tenant exactly the link rows of its values, nothing of one in the other', async () => {
    const a = await seed();
    const b = await seed(5, 10);
    const before = { a: await links(a), b: await links(b) };
    expect(before.a.length).toBeGreaterThan(40);
    expect(before.a).toEqual(await linksOfValues(a));
    expect(new Set(before.a.map((l) => l.split(' ')[1]))).toEqual(
      new Set([JSON_TYPE.id, TABLE_TYPE.id]),
    );
    await makePreT03(a);
    await makePreT03(b);
    expect(await links(a)).toEqual([]);

    expect((await fill(a)) + (await fill(b))).toBe(before.a.length + before.b.length);
    expect(await links(a)).toEqual(before.a);
    expect(await links(b)).toEqual(before.b);
    for (const line of await links(b)) expect(line.startsWith(`${b.tenantId} `)).toBe(true);
    // A deleted record gets no link rows.
    expect(await maintenance(a, 'records.links.backfill')).toEqual([
      before.a.filter((l) => l.split(' ')[1] === JSON_TYPE.id).length,
      before.a.filter((l) => l.split(' ')[1] === TABLE_TYPE.id).length,
    ]);

    // A second run changes nothing.
    expect(await fill(a)).toBe(0);
    expect(await links(a)).toEqual(before.a);
    expect(await links(b)).toEqual(before.b);
  });

  it('a run stopped after its first page and started again ends with the rows of one run', async () => {
    const a = await seed();
    const before = await links(a);
    await makePreT03(a);
    let pages = 0;
    const stop = async () => {
      pages++;
      if (pages === 2) throw new Error('interrupted');
    };
    await expect(fill(a, { page: 4, afterList: stop })).rejects.toThrow('interrupted');
    const firstPage = await links(a);
    expect(firstPage.length).toBeGreaterThan(0);
    expect(firstPage.length).toBeLessThan(before.length);
    expect(await maintenance(a, 'records.links.backfill')).toHaveLength(1);

    await fill(a, { page: 4 });
    expect(await links(a)).toEqual(before);
    expect(await fill(a, { page: 3 })).toBe(0);
    expect(await links(a)).toEqual(before);
  });

  it('an update between the list read and the insert leaves exactly the links of the new value', async () => {
    const a = await seed();
    await makePreT03(a);
    const [x, y, z] = a.targets as [string, string, string];
    let changed = '';
    let old: string[] = [];
    await fill(a, {
      page: 5,
      afterList: async (type, ids) => {
        if (changed !== '' || type.id !== TABLE_TYPE.id) return;
        // A listed record that points somewhere: its listed value is the old one.
        for (const id of ids) {
          const row = await a.store.get(type.id, id);
          if (row.values[fieldOf(type, 'reference')]) {
            changed = id;
            break;
          }
        }
        old = linesOf(await linksOfValues(a), changed);
        await relink(a, type, changed, z, [x, y]);
      },
    });
    expect(changed).not.toBe('');
    const mine = linesOf(await links(a), changed);
    const want = [
      [a.tenantId, TABLE_TYPE.id, changed, fieldOf(TABLE_TYPE, 'many'), x].join(' '),
      [a.tenantId, TABLE_TYPE.id, changed, fieldOf(TABLE_TYPE, 'many'), y].join(' '),
      [a.tenantId, TABLE_TYPE.id, changed, fieldOf(TABLE_TYPE, 'reference'), z].join(' '),
    ].sort();
    expect(mine).toEqual(want);
    expect(old).not.toEqual(want);
    expect(await links(a)).toEqual(await linksOfValues(a));
  });

  it('a save made while the step runs keeps its own rows', async () => {
    const a = await seed();
    await makePreT03(a);
    const [x] = a.targets as [string];
    const later = a.pointing[a.pointing.length - 1] as string;
    let saved: string[] = [];
    let calls = 0;
    await fill(a, {
      page: 5,
      afterList: async () => {
        calls++;
        if (calls !== 1) return;
        // A record of a type the step has not reached yet.
        await relink(a, TABLE_TYPE, later, x, [x]);
        saved = linesOf(await links(a), later);
      },
    });
    expect(saved).toHaveLength(2);
    expect(linesOf(await links(a), later)).toEqual(saved);
    expect(await links(a)).toEqual(await linksOfValues(a));
  });

  it('runs as the step file `pnpm db:online` loads, from the published configuration', async () => {
    const p = await publishedTenant();
    const before = await links(p.s);
    expect(before).toHaveLength(15);
    expect(before).toEqual(await linksOfValues(p.s, p.schema));
    await makePreT03(p.s);
    const step = await loadStep('0301_record_links');
    expect(step).toBeDefined();
    await step?.run({
      state: null,
      async saveState() {},
      platform: platformApi('migrator'),
      env: process.env,
      async forEachTenant(fn) {
        await fn(getTenantDb(p.s.tenantId, 'migrator'), p.s.tenantId);
      },
    });
    expect(await links(p.s)).toEqual(before);
    // The whole step from this module too: it counts the rows it put.
    await makePreT03(p.s);
    const count = await backfillRecordLinks({
      state: null,
      async saveState() {},
      platform: platformApi('migrator'),
      env: process.env,
      async forEachTenant(fn) {
        await fn(getTenantDb(p.s.tenantId, 'migrator'), p.s.tenantId);
      },
    });
    expect(count).toBe(15);
    expect(await links(p.s)).toEqual(before);
  });
});
