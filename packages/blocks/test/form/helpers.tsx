// A page runtime for the form and detail blocks' tests: one record served from memory, with every
// create and update recorded, and a switch that makes the next update fail with `CONFLICT`.
import type { ResolvedRecordType } from '@erp/config';
import type { RecordRow, Values, ValuesPatch } from '@erp/records/model';
import { vi } from 'vitest';
import type { ActionRunner, BlockDataError, BlockRuntime, PageScope } from '../../src';
import { itemType, row, TITLE } from '../list/helpers.tsx';

export {
  click,
  PRICE,
  QTY,
  row,
  SECRET,
  STATUS,
  setValue,
  TITLE,
  TYPE,
  wait,
} from '../list/helpers.tsx';

export const RECORD = row(7).id;

/** The item type as the user sees it, with the title required. */
export function formType(access: { update?: boolean; create?: boolean } = {}): ResolvedRecordType {
  const base = itemType(access.create ?? true);
  return {
    ...base,
    fields: base.fields.map((f) => (f.id === TITLE ? { ...f, required: true } : f)),
    access: { ...base.access, update: { allow: access.update ?? true } },
  } as ResolvedRecordType;
}

export interface FormRuntime {
  runtime: BlockRuntime;
  /** The record ids `useRecord` was asked for. */
  reads: (string | null)[];
  creates: { typeId: string; values: ValuesPatch }[];
  updates: { typeId: string; id: string; expectedVersion: number; values: ValuesPatch }[];
  /** The record as the server has it; a conflict returns it as `current`. */
  server: { row: RecordRow | null; status: 'pending' | 'success' | 'error' };
  /** When set, the next update rejects with `CONFLICT` and this current row. */
  conflict: RecordRow | null;
  refetch: ReturnType<typeof vi.fn>;
}

export function formRuntime(
  options: { type?: ResolvedRecordType; page?: PageScope['scope']['page'] } = {},
): FormRuntime {
  const unused = (): never => {
    throw new Error('not used by the form block');
  };
  const out: FormRuntime = {
    reads: [],
    creates: [],
    updates: [],
    server: { row: row(7), status: 'success' },
    conflict: null,
    refetch: vi.fn(),
    runtime: undefined as unknown as BlockRuntime,
  };
  const scope: PageScope = {
    pageId: '0190a2c4-0000-7000-8000-0000000000aa',
    scope: {
      user: { id: '0190a2c4-0000-7000-8000-0000000000ff' },
      now: '2030-01-01T00:00:00.000Z',
      page: options.page ?? { item: RECORD },
      vars: {},
    },
    recordTypes: [options.type ?? formType()],
    setVariable: unused,
  };
  const actions: ActionRunner = {
    run: unused,
    removeRecord: unused,
    async createRecord(typeId, values) {
      out.creates.push({ typeId, values });
      const kept = Object.entries(values).filter(([, value]) => value !== null);
      return { ...row(99), typeId, values: Object.fromEntries(kept) as Values };
    },
    async updateRecord(typeId, id, expectedVersion, values) {
      out.updates.push({ typeId, id, expectedVersion, values });
      if (out.conflict) {
        const error: BlockDataError = {
          code: 'CONFLICT',
          message: 'conflict',
          current: out.conflict,
        };
        throw Object.assign(new Error('conflict'), error);
      }
      const current = out.server.row as RecordRow;
      const merged: Values = { ...current.values };
      for (const [field, value] of Object.entries(values)) {
        if (value === null) delete merged[field];
        else merged[field] = value;
      }
      return { ...current, version: expectedVersion + 1, values: merged };
    },
  };
  out.runtime = {
    features: ['core'],
    useRecords: unused,
    useTotals: unused,
    useLabels: () => ({ status: 'success', labels: {} }),
    useRecord(_typeId, id) {
      out.reads.push(id);
      return {
        status: id ? out.server.status : 'success',
        row: id ? out.server.row : null,
        error: null,
        refetch: out.refetch as () => void,
      };
    },
    useAction: () => actions,
    usePageScope: () => scope,
  };
  return out;
}
