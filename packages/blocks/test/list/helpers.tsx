// A page runtime for the list block's tests: records of one type served from memory, with every
// query the block makes recorded.
import type { ResolvedField, ResolvedRecordType, ResolvedView } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { act } from 'react';
import { vi } from 'vitest';
import type {
  BlockRuntime,
  PageScope,
  RecordsQuery,
  RecordsState,
  TotalsQuery,
  TotalsState,
} from '../../src';

export const TYPE = '0190a2c4-0000-7000-8000-000000000001';
export const TITLE = '0190a2c4-0000-7000-8000-000000000011';
export const QTY = '0190a2c4-0000-7000-8000-000000000012';
export const PRICE = '0190a2c4-0000-7000-8000-000000000013';
export const STATUS = '0190a2c4-0000-7000-8000-000000000014';
export const SECRET = '0190a2c4-0000-7000-8000-000000000015';

const field = (id: string, key: string, type: ResolvedField['type'], name: string, order: number) =>
  ({
    id,
    key,
    typeId: TYPE,
    type,
    name: { en: name },
    order,
    readonly: false,
  }) as ResolvedField;

/** The record type `item` as the user sees it: `secret` is hidden from the user. */
export function itemType(canCreate = true): ResolvedRecordType {
  return {
    id: TYPE,
    key: 'x_item',
    name: { en: 'Item' },
    pluralName: { en: 'Items' },
    storage: 'json',
    labelFieldId: TITLE,
    fields: [
      field(TITLE, 'x_title', 'text', 'Title', 10),
      field(QTY, 'x_quantity', 'number', 'Quantity', 20),
      field(PRICE, 'x_price', 'money', 'Price', 30),
      {
        ...field(STATUS, 'x_status', 'choice', 'Status', 40),
        options: [
          { id: 'open', label: { en: 'Open' } },
          { id: 'closed', label: { en: 'Closed' } },
        ],
      },
    ],
    access: {
      read: { allow: true },
      create: canCreate ? { allow: true } : { allow: false },
      update: { allow: true },
      delete: { allow: true },
    },
  } as ResolvedRecordType;
}

export function row(n: number): RecordRow {
  return {
    id: `0190a2c4-0000-7000-8000-${String(n).padStart(12, '0')}`,
    typeId: TYPE,
    ownerId: '0190a2c4-0000-7000-8000-0000000000ff',
    createdAt: '2030-01-01T00:00:00.000Z',
    createdBy: '0190a2c4-0000-7000-8000-0000000000ff',
    updatedAt: '2030-01-01T00:00:00.000Z',
    updatedBy: '0190a2c4-0000-7000-8000-0000000000ff',
    version: 3,
    values: {
      [TITLE]: `Item ${n}`,
      [QTY]: n,
      [PRICE]: { amount: n * 1000, currency: 'EUR' },
      [STATUS]: n % 2 ? 'open' : 'closed',
    },
  } as RecordRow;
}

export interface ListRuntime {
  runtime: BlockRuntime;
  records: RecordsQuery[];
  totals: TotalsQuery[];
  loadMore: ReturnType<typeof vi.fn>;
  /** The state the next render reads. */
  state: { rows: RecordRow[]; hasMore: boolean; status: RecordsState['status'] };
  totalsState: TotalsState;
}

export function listRuntime(
  options: {
    type?: ResolvedRecordType;
    page?: PageScope['scope']['page'];
    /** The views the user is given; absent: a runtime without views. */
    views?: readonly ResolvedView[];
  } = {},
): ListRuntime {
  const unused = (): never => {
    throw new Error('not used by the list block');
  };
  const out: ListRuntime = {
    records: [],
    totals: [],
    loadMore: vi.fn(),
    state: { rows: [1, 2, 3].map(row), hasMore: true, status: 'success' },
    totalsState: {
      status: 'success',
      truncated: false,
      error: null,
      groups: [{ key: null, values: [30, 465, [{ currency: 'EUR', amount: 4650000 }]] }],
    },
    runtime: undefined as unknown as BlockRuntime,
  };
  const scope: PageScope = {
    pageId: '0190a2c4-0000-7000-8000-0000000000aa',
    scope: {
      user: { id: '0190a2c4-0000-7000-8000-0000000000ff' },
      now: '2030-01-01T00:00:00.000Z',
      page: options.page ?? {},
      vars: {},
    },
    recordTypes: [options.type ?? itemType()],
    setVariable: unused,
  };
  out.runtime = {
    features: ['core'],
    useRecords(query: RecordsQuery) {
      out.records.push(query);
      return {
        status: out.state.status,
        rows: out.state.rows,
        error: null,
        hasMore: out.state.hasMore,
        loadMore: out.loadMore as () => void,
        refetch: () => {},
      };
    },
    useTotals(query: TotalsQuery) {
      out.totals.push(query);
      return out.totalsState;
    },
    useLabels: () => ({ status: 'success', labels: {} }),
    useRecord: unused,
    useAction: unused,
    usePageScope: () => scope,
    ...(options.views ? { views: options.views } : {}),
  };
  return out;
}

/** Sets the value of a form control the way a person does, so React sees the change. */
export async function setValue(el: Element | null, value: string): Promise<void> {
  if (!el) throw new Error('setValue: no element');
  const proto =
    el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  });
}

export async function click(el: Element | null | undefined): Promise<void> {
  if (!el) throw new Error('click: no element');
  await act(async () => {
    (el as HTMLElement).click();
  });
}

export async function wait(ms: number): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}
