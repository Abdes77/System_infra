// The online step 0300_record_versions (step T03S11; docs/design/part-03.md 3.2, 3.3): the records
// that existed before `tenant.record_versions` get their history from the audit log. The tenants
// here were written through the store, so their history rows are known; their history is then
// deleted (pre-T03 data) and the step must give back exactly those rows, tenant by tenant, after
// a stop anywhere, without touching a row a save wrote while it ran, and change nothing when run
// again.
import { newId } from '@erp/db/id';
import { afterAll, describe, expect, it } from 'vitest';
import { backfillRecordVersions, cursorOf } from '../../../../tools/records/backfill-versions.ts';
import {
  fieldOf,
  maintenance,
  makePreT03,
  purgeAll,
  runner,
  type Seeded,
  seed,
  TABLE_TYPE,
  versions,
} from '../../../../tools/records/test/backfill-support.ts';
import { loadSteps } from '../../../db/src/online.ts';

afterAll(purgeAll);

const sorted = (lines: string[]) => [...lines].sort();
const firstOf = (a: Seeded, b: Seeded): [Seeded, Seeded] =>
  a.tenantId < b.tenantId ? [a, b] : [b, a];

describe('the online step 0300_record_versions', () => {
  it('gives every tenant exactly the history its audit log holds, nothing of one in the other', async () => {
    const a = await seed();
    const b = await seed(5, 10);
    const before = { a: await versions(a), b: await versions(b) };
    expect(before.a.length).toBeGreaterThan(30);
    expect(before.a.some((l) => l.includes(' delete '))).toBe(true);
    expect(before.a.some((l) => l.includes(' update '))).toBe(true);
    await makePreT03(a);
    await makePreT03(b);
    expect(await versions(a)).toEqual([]);

    const { make } = runner([a.tenantId, b.tenantId]);
    const written = await backfillRecordVersions(make());
    expect(written).toBe(before.a.length + before.b.length);
    expect(await versions(a)).toEqual(before.a);
    expect(await versions(b)).toEqual(before.b);
    for (const line of await versions(a)) expect(line.startsWith(`${a.tenantId} `)).toBe(true);
    for (const line of await versions(b)) expect(line.startsWith(`${b.tenantId} `)).toBe(true);
    // One maintenance change per page (here one), not a `record.*` action.
    expect(await maintenance(a, 'records.versions.backfill')).toEqual([before.a.length]);

    // A second run changes nothing.
    expect(await backfillRecordVersions(runner([a.tenantId, b.tenantId]).make())).toBe(0);
    expect(await versions(a)).toEqual(before.a);
    expect(await versions(b)).toEqual(before.b);
  });

  it('a run stopped after its first page and started again ends with the rows of one run', async () => {
    const a = await seed();
    const b = await seed(5, 10);
    const before = { a: await versions(a), b: await versions(b) };
    await makePreT03(a);
    await makePreT03(b);
    const [one, two] = firstOf(a, b);

    const { kept, make } = runner([a.tenantId, b.tenantId]);
    await expect(backfillRecordVersions(make({ stopAfterSaves: 1 }), { page: 5 })).rejects.toThrow(
      'interrupted',
    );
    expect(cursorOf(kept.state)?.tenantId).toBe(one.tenantId);
    expect(await versions(one)).toHaveLength(5);
    expect(await versions(two)).toEqual([]);

    await backfillRecordVersions(make(), { page: 5 });
    expect(await versions(a)).toEqual(before.a);
    expect(await versions(b)).toEqual(before.b);
    expect(kept.cursor).toBe('');

    // Run again with the state the run left, and from nothing: nothing changes.
    expect(await backfillRecordVersions(make(), { page: 5 })).toBe(0);
    expect(await backfillRecordVersions(runner([a.tenantId, b.tenantId]).make(), { page: 7 })).toBe(
      0,
    );
    expect(await versions(a)).toEqual(before.a);
    expect(await versions(b)).toEqual(before.b);
  });

  it('a stop after a page committed and before its id was saved reads that page again, without a change', async () => {
    const a = await seed(5, 12);
    const before = await versions(a);
    await makePreT03(a);
    const { kept, make } = runner([a.tenantId]);
    // The second page is committed; the run stops before its last audit id is saved.
    await expect(backfillRecordVersions(make({ stopBeforeSave: 2 }), { page: 6 })).rejects.toThrow(
      'interrupted',
    );
    expect(await versions(a)).toHaveLength(12);
    const savedAfterFirst = cursorOf(kept.state);
    expect(savedAfterFirst?.tenantId).toBe(a.tenantId);
    expect(await backfillRecordVersions(make(), { page: 6 })).toBe(before.length - 12);
    expect(await versions(a)).toEqual(before);
  });

  it('a save made while the step runs keeps its own row', async () => {
    const a = await seed();
    const before = await versions(a);
    await makePreT03(a);
    const { make } = runner([a.tenantId]);
    const commandId = newId();
    const id = a.pointing[a.pointing.length - 1] as string;
    let saved: string[] = [];
    await backfillRecordVersions(
      make({
        onSave: async (count) => {
          if (count !== 1) return;
          const row = await a.store.get(TABLE_TYPE.id, id);
          await a.store.update(TABLE_TYPE.id, id, {
            expectedVersion: row.version,
            values: { [fieldOf(TABLE_TYPE, 'text')]: 'saved during the step' } as never,
            commandId,
          });
          saved = (await versions(a)).filter((l) => l.includes(commandId));
        },
      }),
      { page: 5 },
    );
    expect(saved).toHaveLength(1);
    const after = await versions(a);
    expect(after.filter((l) => l.includes(commandId))).toEqual(saved);
    expect(sorted(after)).toEqual(sorted([...before, ...saved]));
  });

  it('runs as the step file `pnpm db:online` loads, with the tenant handle of the runner', async () => {
    const a = await seed(4, 6);
    const before = await versions(a);
    await makePreT03(a);
    const step = (await loadSteps()).find((x) => x.id === '0300_record_versions');
    expect(step).toBeDefined();
    await step?.run(runner([a.tenantId]).make());
    expect(await versions(a)).toEqual(before);
  });
});

describe('the saved state of step 0300', () => {
  it('is read only when it names a tenant and an audit id', () => {
    const t = newId();
    const x = newId();
    expect(cursorOf({ tenantId: t, afterAuditId: x })).toEqual({ tenantId: t, afterAuditId: x });
    expect(cursorOf({ tenantId: t, afterAuditId: null })).toEqual({
      tenantId: t,
      afterAuditId: null,
    });
    expect(cursorOf(null)).toBeNull();
    expect(cursorOf({ pass: 2 })).toBeNull();
    expect(cursorOf({ tenantId: 'x', afterAuditId: x })).toBeNull();
    expect(cursorOf({ tenantId: t, afterAuditId: 'no' })).toBeNull();
    expect(cursorOf([t, x])).toBeNull();
  });
});
