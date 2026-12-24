// A page runtime for the document block's tests: previews answered by the test, records to search,
// and the files of the print button's helper.
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import { buildDocument } from '@erp/print/html';
import { act, useSyncExternalStore } from 'react';
import { vi } from 'vitest';
import { headerFooter } from '../../../print/test/fixtures/samples.ts';
import type { BlockDataError, PageScope, PreviewDoc, PrintRuntime, RecordsState } from '../../src';
import { INVOICE, printRuntime, TYPE } from '../print-button/helpers.tsx';

export const NODE_ID = '0190a2c4-0000-7000-8000-0000000000d1';
export const LABEL = '0190a2c4-0000-7000-8000-0000000000e1';
export const node = (more: Partial<BlockNode> = {}): BlockNode =>
  ({
    id: NODE_ID,
    type: 'print.document',
    v: 1,
    settings: { typeId: TYPE },
    ...more,
  }) as BlockNode;

const built = buildDocument(headerFooter);
/** What `print.preview` answers. */
export const doc = (more: Partial<PreviewDoc> = {}): PreviewDoc => ({
  ...built,
  title: 'Invoice',
  notices: [],
  strictProblems: [],
  ...more,
});

type Preview = ReturnType<PrintRuntime['usePreview']>;
export const PENDING: Preview = { status: 'pending', doc: null, error: null };
export const answered = (more: Partial<PreviewDoc> = {}): Preview => ({
  status: 'success',
  doc: doc(more),
  error: null,
});
export const failed = (error: BlockDataError, kept: PreviewDoc | null = null): Preview => ({
  status: 'error',
  doc: kept,
  error,
});

export interface Row {
  id: string;
  label?: string;
}

export function documentRuntime(
  options: {
    preview?: Preview;
    page?: PageScope['scope']['page'];
    printing?: boolean;
    rows?: Row[];
    records?: Partial<RecordsState>;
    labelField?: boolean;
    building?: true;
  } = {},
) {
  const rt = printRuntime({
    ...(options.page ? { page: options.page } : {}),
    ...(options.printing === false ? { printing: false } : {}),
  });
  const listeners = new Set<() => void>();
  let current = options.preview ?? answered();
  const usePreview = vi.fn<PrintRuntime['usePreview']>(() =>
    useSyncExternalStore(
      (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      () => current,
    ),
  );
  if (rt.runtime.print) rt.runtime.print.usePreview = usePreview;

  const rows = options.rows ?? [];
  const refetch = vi.fn();
  const useRecords = vi.fn(
    (): RecordsState =>
      ({
        status: 'success',
        rows: rows.map(({ id }) => ({ id, version: 1, values: {} })),
        error: null,
        hasMore: false,
        loadMore: () => {},
        refetch,
        ...options.records,
      }) as unknown as RecordsState,
  );
  rt.runtime.useRecords = useRecords;
  rt.runtime.useLabels = (_typeId, ids) => ({
    status: 'success',
    labels: Object.fromEntries(
      rows.filter((r) => r.label && ids.includes(r.id)).map((r) => [r.id, r.label as string]),
    ),
  });
  const scope = rt.runtime.usePageScope();
  const recordTypes = [
    {
      id: TYPE,
      key: 'x_item',
      name: { en: 'Item' },
      fields: [],
      ...(options.labelField === false ? {} : { labelFieldId: LABEL }),
    },
  ] as unknown as ResolvedRecordType[];
  rt.runtime.usePageScope = () => ({ ...scope, pageId: INVOICE, recordTypes });
  if (options.building) rt.runtime.building = true;

  /** What the server answers next. */
  const answer = async (next: Preview) => {
    await act(async () => {
      current = next;
      for (const listener of [...listeners]) listener();
    });
  };
  /** What the next question gets, without telling the screen that stands. */
  const prepare = (next: Preview) => {
    current = next;
  };
  return { ...rt, usePreview, useRecords, refetch, recordTypes, answerPreview: answer, prepare };
}
