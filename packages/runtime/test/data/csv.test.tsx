// CSV in and out through the data layer: the answer of the API reaches the block whole, with the
// optional `asOf` of an export and `notices` of an import, and `jobs` is not offered where the
// API has no procedures for it.
import { type CsvTransfer, useCsv } from '@erp/blocks';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { RuntimeApi } from '../../src/index.ts';
import { fakeApi, type Mounted, meOf, mountRuntime } from './helpers.tsx';

let mounted: Mounted | undefined;
beforeEach(() => vi.useFakeTimers());
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

it('hands asOf and notices of the answers on', async () => {
  const exported = { csv: 'a\n1', rows: 1, truncated: false, asOf: '2026-12-23T08:00:00.000Z' };
  const imported = {
    dryRun: true,
    rows: 1,
    created: 1,
    updated: 0,
    failed: 0,
    errors: [],
    notices: [{ field: 'total', code: 'computed' }],
  };
  const fake = fakeApi();
  fake.me.mockResolvedValue({ ...meOf(), features: ['core', 'records.csv'] });
  const api = {
    ...fake.api,
    records: {
      ...fake.api.records,
      exportCsv: async () => exported,
      importCsv: async () => imported,
    },
  } as unknown as RuntimeApi;
  let csv: CsvTransfer | null = null;
  function Probe() {
    csv = useCsv();
    return null;
  }
  mounted = await mountRuntime(api, <Probe />);
  const transfer = csv as CsvTransfer | null;
  if (!transfer) throw new Error('the runtime offers no CSV');
  expect(await transfer.exportCsv({ typeId: 'task' })).toEqual(exported);
  expect(
    await transfer.importCsv({ typeId: 'task', mode: 'create', dryRun: true, csv: 'a\n1' }),
  ).toEqual(imported);
  expect(transfer.jobs).toBeUndefined();
});
