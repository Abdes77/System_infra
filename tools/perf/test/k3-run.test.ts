// The K3 harness reads the data set into memory as the migrator before its first app-role call
// (T02AS20a): a cold first read of the 2,000,000-row heap inside a client transaction can pass
// the 5 s tenant transaction limit. The database, the store and the marker are stand-ins here;
// the test records the order of the warm-up and the store calls.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import type { PerfState } from '../model.ts';

const calls: string[] = [];
class Stop extends Error {}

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
  warmDataSet: async () => {
    calls.push('warm as migrator');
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
});
