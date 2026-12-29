// Nothing about the read condition shows (step TPERFS02b, rule 5): with the unit field hidden
// from the caller and serving as the candidate source, no page, notice (`INDEX_SUGGESTED`),
// refusal (`FILTER_NOT_INDEXED`, `FILTER_INDEX_FILLING`) or error names it; the guard and
// `suggestIndex` work from the filter and the sort only. On both storage settings.
import type { TestTenant } from '@erp/db';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AccessRule,
  type ListQuery,
  QueryLimitError,
  type RecordStore,
  resetGuardLimits,
  setGuardLimits,
} from '../../src/index.ts';
import {
  indexPlanCounts,
  resetIndexPlanCounts,
  resetIndexPlanLimits,
  setIndexPlanLimits,
} from '../../src/store/index-plan.ts';
import { systemPolicy } from '../../src/system.ts';
import {
  asMigrator,
  expr,
  fieldId,
  inIds,
  readPolicy,
  STORAGES,
  scopeSchema,
  setReady,
  storeOf,
  typeIn,
  unitIn,
} from './fixture.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

vi.stubEnv('RECORD_INDEX', '');

afterEach(() => {
  resetIndexPlanLimits();
  resetIndexPlanCounts();
  resetGuardLimits();
});

/** What a caller is shown of an error: its own properties and its message, not the stack. */
const shown = (e: unknown): string =>
  e instanceof Error
    ? JSON.stringify({ ...e, name: e.name, message: e.message })
    : JSON.stringify(e);

describe.each(STORAGES)('a hidden unit field as the candidate source on %s storage', (storage) => {
  const schema = scopeSchema();
  const type = typeIn(schema, storage);
  const UNIT = fieldId(type, 'unit');
  const TEXT = fieldId(type, 'text');
  const NUMBER = fieldId(type, 'number');
  let tenant: TestTenant;
  let reader: RecordStore;
  let unit: string;

  beforeAll(async () => {
    tenant = await createTestTenant();
    unit = await unitIn(tenant);
    const other = await unitIn(tenant);
    const writer = storeOf(tenant, schema, systemPolicy());
    for (let i = 0; i < 24; i++) {
      await writer.create(type.id, {
        values: { [TEXT]: `t${i % 4}`, [NUMBER]: i, [UNIT]: i % 3 === 0 ? other : unit },
      });
    }
    await setReady(tenant, type, [UNIT, NUMBER], true);
    // The guard reads the live count `records.counts` keeps.
    await asMigrator(
      tenant,
      `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
       values ($1::uuid, $2::uuid, 24, now())
       on conflict (tenant_id, type_id) do update set live_count = 24, counted_at = now()`,
      [tenant.tenantId, type.id],
    );
    const read: AccessRule = { allow: true, when: expr(inIds(UNIT, [unit])) };
    reader = storeOf(tenant, schema, readPolicy(type, read, [UNIT]));
  }, 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  const byText: ListQuery = {
    typeId: type.id,
    filter: { v: 1, root: { op: 'eq', left: { field: TEXT }, right: { value: 't1' } } },
    limit: 3,
  };

  it('no page names it, through the lookup or the scan', async () => {
    resetIndexPlanCounts();
    const looked = await reader.list({ typeId: type.id, limit: 50 });
    expect(indexPlanCounts().lookup).toBe(1);
    expect(looked.rows).toHaveLength(16);
    expect(JSON.stringify(looked)).not.toContain(UNIT);
    // Too many entries for a lookup: the scan, with the same rows the caller may see.
    setIndexPlanLimits({ lookupMax: 5 });
    const scanned = await reader.list({ typeId: type.id, limit: 50 });
    expect(indexPlanCounts().scan).toBe(1);
    expect(scanned).toEqual(looked);
  });

  it('a guarded scan suggests the filter field only, never the read condition field', async () => {
    setGuardLimits({ slowFrom: 1, refuseFrom: 1_000_000 });
    setIndexPlanLimits({ lookupMax: 5 });
    resetIndexPlanCounts();
    const page = await reader.list(byText);
    expect(indexPlanCounts().scan).toBe(1);
    expect(page.notice).toEqual({ code: 'INDEX_SUGGESTED', fields: [TEXT] });
    expect(JSON.stringify(page)).not.toContain(UNIT);
    // Through the scope's lookup there is no scan, so no notice; the field is named nowhere.
    resetIndexPlanLimits();
    const looked = await reader.list(byText);
    expect(looked.notice).toBeUndefined();
    expect(JSON.stringify(looked)).not.toContain(UNIT);
    expect(looked.rows.map((r) => r.id)).toEqual(page.rows.map((r) => r.id));
  });

  it('a refusal names the filter field, filling or not indexed, never the read condition field', async () => {
    setGuardLimits({ slowFrom: 1, refuseFrom: 1 });
    setIndexPlanLimits({ lookupMax: 5 });
    const notIndexed = await reader.list(byText).catch((e: unknown) => e);
    expect(notIndexed).toBeInstanceOf(QueryLimitError);
    expect((notIndexed as QueryLimitError).code).toBe('FILTER_NOT_INDEXED');
    expect((notIndexed as QueryLimitError).field).toBe(TEXT);
    expect(shown(notIndexed)).not.toContain(UNIT);
    // A flagged filter field that is not ready: still filling. The unit field is ready meanwhile.
    await setReady(tenant, type, [NUMBER], false);
    try {
      const filling = await reader
        .list({
          typeId: type.id,
          filter: { v: 1, root: { op: 'gte', left: { field: NUMBER }, right: { value: 2 } } },
        })
        .catch((e: unknown) => e);
      expect((filling as QueryLimitError).code).toBe('FILTER_INDEX_FILLING');
      expect((filling as QueryLimitError).field).toBe(NUMBER);
      expect(shown(filling)).not.toContain(UNIT);
    } finally {
      await setReady(tenant, type, [NUMBER], true);
    }
  });

  it('a filter or a sort naming it is refused as a field the type does not have', async () => {
    const unknown = '0190a5e0-0000-7000-8000-00000000dead';
    const named = (field: string) =>
      reader
        .list({
          typeId: type.id,
          filter: { v: 1, root: { op: 'eq', left: { field }, right: { value: unit } } },
        })
        .catch((e: unknown) => e);
    const sorted = (field: string) =>
      reader.list({ typeId: type.id, sort: [{ field, dir: 'asc' }] }).catch((e: unknown) => e);
    expect(shown(await named(UNIT)).replaceAll(UNIT, unknown)).toBe(shown(await named(unknown)));
    expect(shown(await sorted(UNIT)).replaceAll(UNIT, unknown)).toBe(shown(await sorted(unknown)));
  });
});
