// The K3 harness reads the data set into memory as the migrator before its first app-role call
// (T02AS20a): a cold first read of the 2,000,000-row heap inside a client transaction can pass
// the 5 s tenant transaction limit. It measures only in the split layout with a ready record
// index (T02BS18, the owner's rule of 9 December 2026): otherwise it refuses with a reason that
// starts `not measured:`, before it warms or calls the store. The database, the store and the
// marker are stand-ins here; the test records the order of the checks, the warm-up and the store
// calls.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import type { IndexReadiness, PerfState } from '../model.ts';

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

const calls: string[] = [];
class Stop extends Error {}

const READY: IndexReadiness = {
  layout: 'split',
  fields: 3,
  readyFields: 3,
  entries: 6_000_000,
  needed: 6_000_000,
  tables: ['tenant_part.records_v2_p07', 'tenant_part.record_index_v2_p07'],
};
let readiness: IndexReadiness = READY;

const state = (): PerfState => ({
  bigTenantId: newId(),
  smallTenantIds: [],
  typeId: newId(),
  fields: {
    status: newId(),
    category: newId(),
    amount: newId(),
    price: newId(),
    day: newId(),
    moment: newId(),
    title: newId(),
    assignee: newId(),
  },
  statusOptions: ['status_1', 'status_2'],
  categoryOptions: ['category_1'],
  unusedCategory: 'category_archived',
  userIds: [newId()],
  bigRecords: 2_000_000,
  smallTenants: 0,
  perSmallTenant: 0,
  seededAt: new Date().toISOString(),
});

vi.mock(import('../model.ts'), async (original) => ({
  ...(await original()),
  usePerfEnv: () => {},
  readMarker: async () => state(),
  indexReadiness: async () => {
    calls.push('readiness');
    return readiness;
  },
  warmDataSet: async (tables: readonly string[]) => {
    calls.push('warm as migrator');
    calls.push(`warm ${tables.join(',')}`);
    return { heapPages: 1, pagesRead: 1, ms: 1 };
  },
}));

vi.mock(import('../../../packages/db/src/index.ts'), async (original) => ({
  ...(await original()),
  getTenantDb: ((tenantId: string, role: string) => {
    calls.push(`getTenantDb ${role}`);
    return { tenantId } as never;
  }) as never,
}));

vi.mock(import('../../../packages/records/src/index.ts'), async (original) => ({
  ...(await original()),
  createRecordStore: (() => {
    const call = (name: string) => async () => {
      calls.push(`store.${name}`);
      throw new Stop('stop after the first store call');
    };
    return { list: call('list'), totals: call('totals') } as never;
  }) as never,
}));

describe('K3 harness', () => {
  beforeEach(() => {
    calls.length = 0;
    readiness = READY;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('warms the data set as the migrator before its first app-role store call', async () => {
    const { main } = await import('../k3-run.ts');
    await expect(main()).rejects.toBeInstanceOf(Stop);
    const firstStoreCall = calls.findIndex((c) => c.startsWith('store.'));
    expect(firstStoreCall).toBeGreaterThan(0);
    expect(calls.slice(0, firstStoreCall)).toContain('warm as migrator');
    expect(calls.indexOf('warm as migrator')).toBeLessThan(firstStoreCall);
    expect(calls.filter((c) => c === 'warm as migrator')).toHaveLength(1);
  });

  it("warms the big tenant's parts of the split tables", async () => {
    const { main } = await import('../k3-run.ts');
    await expect(main()).rejects.toBeInstanceOf(Stop);
    expect(calls).toContain(`warm ${READY.tables.join(',')}`);
    expect(calls.indexOf('readiness')).toBeLessThan(calls.indexOf('warm as migrator'));
  });

  it('refuses with "not measured:" when RECORD_INDEX=off, before it reads, warms or lists', async () => {
    vi.stubEnv('RECORD_INDEX', 'off');
    const { main, NotMeasured } = await import('../k3-run.ts');
    const error = await main().then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(NotMeasured);
    expect((error as Error).message).toMatch(/^not measured: RECORD_INDEX=off/);
    expect(calls).toEqual([]);
  });

  it('refuses when an indexed field has no ready state row', async () => {
    readiness = { ...READY, readyFields: 2 };
    const { main, NotMeasured } = await import('../k3-run.ts');
    const error = await main().then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(NotMeasured);
    expect((error as Error).message).toBe(
      'not measured: 1 of the 3 indexed fields have no ready state row',
    );
    expect(calls.some((c) => c.startsWith('warm') || c.startsWith('store.'))).toBe(false);
  });

  it('refuses when the big tenant is not split, or the split index is short', async () => {
    const { main, NotMeasured } = await import('../k3-run.ts');
    for (const [r, words] of [
      [{ ...READY, layout: 'legacy' }, 'not measured: the big tenant is legacy, not split'],
      [{ ...READY, layout: 'copying' }, 'not measured: the big tenant is copying, not split'],
      [
        { ...READY, entries: 5_999_999 },
        'not measured: the split index holds 5999999 entries, fewer than 6000000 (records × indexed fields)',
      ],
    ] as const) {
      calls.length = 0;
      readiness = r;
      const error = await main().then(
        () => null,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(NotMeasured);
      expect((error as Error).message).toBe(words);
      expect(calls).toEqual(['readiness']);
    }
  });
});

describe('notMeasuredReason', () => {
  it('is null only with the index on, the tenant split and every field ready and full', async () => {
    const { notMeasuredReason } = await import('../k3-run.ts');
    expect(notMeasuredReason(false, READY)).toBeNull();
    expect(notMeasuredReason(true, READY)).toMatch(/^RECORD_INDEX=off/);
    expect(notMeasuredReason(false, { ...READY, readyFields: 0 })).toMatch(/no ready state row/);
    expect(notMeasuredReason(false, { ...READY, entries: 0 })).toMatch(/fewer than/);
    expect(notMeasuredReason(false, { ...READY, layout: 'none' })).toMatch(/not split/);
  });
});
