// A page runtime for the board block's tests: the list runtime plus `useAction` with a recorded
// `updateRecord` that the test can make succeed or fail.
import type { RecordRow } from '@erp/records/model';
import { vi } from 'vitest';
import type { ActionRunner, BlockRuntime } from '../../src';
import { type ListRuntime, listRuntime } from '../list/helpers.tsx';

export * from '../list/helpers.tsx';

export interface BoardRuntime extends ListRuntime {
  updateRecord: ReturnType<typeof vi.fn<ActionRunner['updateRecord']>>;
}

export function boardRuntime(options: Parameters<typeof listRuntime>[0] = {}): BoardRuntime {
  const base = listRuntime(options);
  const updateRecord = vi.fn<ActionRunner['updateRecord']>(
    async (_typeId, id, _version, _values) => ({ id }) as RecordRow,
  );
  const runtime: BlockRuntime = {
    ...base.runtime,
    useAction: () => ({
      run: async () => {},
      createRecord: async () => ({}) as RecordRow,
      updateRecord,
      removeRecord: async () => {},
    }),
  };
  return Object.assign(base, { runtime, updateRecord });
}
