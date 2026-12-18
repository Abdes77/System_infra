// A page runtime for the calendar block's tests: two record types (`item` with dates, a
// colour and a label field; `meeting` with a date-time), records served from memory page by page,
// every query recorded, `updateRecord` and `refetch` recorded (the test can make a move fail), and
// the browser's time zone set by the test.
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import type { RecordRow, Values } from '@erp/records/model';
import { useState } from 'react';
import { vi } from 'vitest';
import type { ActionRunner, BlockRuntime, PageScope, RecordsQuery, RecordsState } from '../../src';

export const ITEM = '0190a2c4-0000-7000-8000-0000000000a1';
export const MEETING = '0190a2c4-0000-7000-8000-0000000000a2';
export const TITLE = '0190a2c4-0000-7000-8000-000000000a11';
export const DUE = '0190a2c4-0000-7000-8000-000000000a12';
export const DUE_END = '0190a2c4-0000-7000-8000-000000000a13';
export const STATUS = '0190a2c4-0000-7000-8000-000000000a14';
export const NOTE = '0190a2c4-0000-7000-8000-000000000a15';
export const AT = '0190a2c4-0000-7000-8000-000000000a21';
export const AT_END = '0190a2c4-0000-7000-8000-000000000a22';
export const SUBJECT = '0190a2c4-0000-7000-8000-000000000a23';
const OWNER = '0190a2c4-0000-7000-8000-0000000000ff';

const field = (
  typeId: string,
  id: string,
  key: string,
  type: ResolvedField['type'],
  name: string,
  order: number,
  extra: Partial<ResolvedField> = {},
) =>
  ({
    id,
    key,
    typeId,
    type,
    name: { en: name },
    order,
    readonly: false,
    ...extra,
  }) as ResolvedField;

const access = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
} as const;

/** `item` as the user sees it; `hidden` field ids are left out, as resolveConfig does. */
export function itemType(hidden: readonly string[] = []): ResolvedRecordType {
  return {
    id: ITEM,
    key: 'x_item',
    name: { en: 'Item' },
    pluralName: { en: 'Items' },
    storage: 'json',
    labelFieldId: TITLE,
    fields: [
      field(ITEM, TITLE, 'x_title', 'text', 'Title', 10),
      field(ITEM, DUE, 'x_due', 'date', 'Due', 20),
      field(ITEM, DUE_END, 'x_due_end', 'date', 'Due end', 30),
      field(ITEM, STATUS, 'x_status', 'choice', 'Status', 40, {
        options: [
          { id: 'open', label: { en: 'Open' } },
          { id: 'closed', label: { en: 'Closed' } },
        ],
      }),
      field(ITEM, NOTE, 'x_note', 'text', 'Note', 50),
    ].filter((f) => !hidden.includes(f.id)),
    access,
  } as ResolvedRecordType;
}

/** `meeting`: a date-time start and end, no label field. */
export function meetingType(hidden: readonly string[] = []): ResolvedRecordType {
  return {
    id: MEETING,
    key: 'x_meeting',
    name: { en: 'Meeting' },
    pluralName: { en: 'Meetings' },
    storage: 'json',
    fields: [
      field(MEETING, AT, 'x_at', 'dateTime', 'At', 10),
      field(MEETING, AT_END, 'x_at_end', 'dateTime', 'Until', 20),
      field(MEETING, SUBJECT, 'x_subject', 'text', 'Subject', 30),
    ].filter((f) => !hidden.includes(f.id)),
    access,
  } as ResolvedRecordType;
}

let serial = 0;
/** A record of `typeId` with these values; ids are unique within a test file. */
export function record(typeId: string, values: Values): RecordRow {
  serial += 1;
  return {
    id: `0190a2c4-0000-7000-8000-${String(serial).padStart(12, '0')}`,
    typeId,
    ownerId: OWNER,
    createdAt: '2030-01-01T00:00:00.000Z',
    createdBy: OWNER,
    updatedAt: '2030-01-01T00:00:00.000Z',
    updatedBy: OWNER,
    version: 2,
    values,
  } as RecordRow;
}

export interface CalendarRuntime {
  runtime: BlockRuntime;
  /** Every query `useRecords` received, in order. */
  queries: RecordsQuery[];
  /** Called with the type id on every `loadMore`. */
  loadMore: ReturnType<typeof vi.fn<(typeId: string) => void>>;
  /** The rows of each type; a page is `limit` rows. */
  rows: Map<string, RecordRow[]>;
  /** Types whose query always has a further page (one more row each). */
  endless: Set<string>;
  status: RecordsState['status'];
  /** Every move saved; resolves with the record unless the test makes it reject. */
  updateRecord: ReturnType<typeof vi.fn<ActionRunner['updateRecord']>>;
  /** Called with the type id on every `refetch`. */
  refetch: ReturnType<typeof vi.fn<(typeId: string) => void>>;
}

export function calendarRuntime(
  options: {
    types?: ResolvedRecordType[];
    now?: string;
    page?: PageScope['scope']['page'];
    rows?: RecordRow[];
  } = {},
): CalendarRuntime {
  const unused = (): never => {
    throw new Error('not used by the calendar block');
  };
  const out: CalendarRuntime = {
    runtime: undefined as unknown as BlockRuntime,
    queries: [],
    loadMore: vi.fn<(typeId: string) => void>(),
    rows: new Map(),
    endless: new Set(),
    status: 'success',
    updateRecord: vi.fn<ActionRunner['updateRecord']>(
      async (typeId, id, version) => ({ id, typeId, version: version + 1 }) as RecordRow,
    ),
    refetch: vi.fn<(typeId: string) => void>(),
  };
  const action: ActionRunner = {
    run: unused,
    createRecord: unused,
    updateRecord: (...args) => out.updateRecord(...args),
    removeRecord: unused,
  };
  for (const r of options.rows ?? []) {
    out.rows.set(r.typeId, [...(out.rows.get(r.typeId) ?? []), r]);
  }
  const scope: PageScope = {
    pageId: '0190a2c4-0000-7000-8000-0000000000aa',
    scope: {
      user: { id: OWNER },
      now: options.now ?? '2030-02-10T12:00:00.000Z',
      page: options.page ?? {},
      vars: {},
    },
    recordTypes: options.types ?? [itemType(), meetingType()],
    setVariable: unused,
  };
  out.runtime = {
    features: ['core', 'calendar.view'],
    useRecords(query: RecordsQuery) {
      out.queries.push(query);
      const key = JSON.stringify(query);
      const [paging, setPaging] = useState({ key, pages: 1 });
      const pages = paging.key === key ? paging.pages : 1;
      const all = out.rows.get(query.typeId) ?? [];
      const limit = query.limit ?? 50;
      const endless = out.endless.has(query.typeId);
      const rows = endless ? all.slice(0, pages) : all.slice(0, pages * limit);
      return {
        status: out.status,
        rows,
        error: null,
        hasMore: endless || rows.length < all.length,
        loadMore: () => {
          out.loadMore(query.typeId);
          setPaging({ key, pages: pages + 1 });
        },
        refetch: () => out.refetch(query.typeId),
      };
    },
    useRecord: unused,
    useTotals: unused,
    useLabels: () => ({ status: 'success', labels: {} }),
    useAction: () => action,
    usePageScope: () => scope,
  };
  return out;
}

/** Makes `Intl.DateTimeFormat().resolvedOptions().timeZone` (the browser's zone) `zone`. */
export function setZone(zone: string): void {
  const real = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (
    this: Intl.DateTimeFormat,
  ) {
    return { ...real.call(this), timeZone: zone };
  });
}

export { click, setValue, wait } from '../list/helpers.tsx';
