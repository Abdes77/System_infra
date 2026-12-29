// A page runtime for the print button's tests: templates set by the test, files that are asked
// for, answered and followed, and a store so a changed file is drawn as a poll would.
import type { BlockNode } from '@erp/config';
import { act, useSyncExternalStore } from 'react';
import { vi } from 'vitest';
import type {
  BlockDataError,
  BlockRuntime,
  LoadStatus,
  PageScope,
  PrintOutputInfo,
  PrintRuntime,
} from '../../src';

export const NODE_ID = '0190a2c4-0000-7000-8000-0000000000c1';
export const TYPE = '0190a2c4-0000-7000-8000-000000000001';
export const RECORD = '0190a2c4-0000-7000-8000-000000000002';
export const INVOICE = '0190a2c4-0000-7000-8000-000000000011';
export const QUOTE = '0190a2c4-0000-7000-8000-000000000012';
export const SLIP = '0190a2c4-0000-7000-8000-000000000013';
export const TEMPLATES = [
  { pageId: INVOICE, title: 'Invoice' },
  { pageId: QUOTE, title: 'Quote' },
  { pageId: SLIP, title: 'Delivery slip' },
];

export const settings = { typeId: TYPE, recordId: { var: 'page.id' } };
export const node = (s: Record<string, unknown> = settings): BlockNode =>
  ({ id: NODE_ID, type: 'print.button', v: 1, settings: s }) as BlockNode;

export const file = (id: string, more: Partial<PrintOutputInfo> = {}): PrintOutputInfo => ({
  id,
  source: 'print',
  format: 'pdf',
  state: 'queued',
  title: 'Invoice',
  createdAt: '2030-01-01T00:00:00.000Z',
  finishedAt: null,
  expiresAt: '2030-02-01T00:00:00.000Z',
  size: null,
  error: null,
  notices: [],
  attached: false,
  ...more,
});

export const refusal = (code: string, issue?: string): BlockDataError => ({
  code,
  message: 'server words that never show',
  ...(issue ? { issues: [{ path: 'pageId', code: issue }] } : {}),
});

interface Followed {
  status: LoadStatus;
  output: PrintOutputInfo | null;
  error: BlockDataError | null;
}
const NOTHING: Followed = { status: 'success', output: null, error: null };
const WAITING: Followed = { status: 'pending', output: null, error: null };

export function printRuntime(
  options: {
    templates?: { pageId: string; title: string }[];
    status?: LoadStatus;
    page?: PageScope['scope']['page'];
    printing?: boolean;
  } = {},
) {
  const files = new Map<string, Followed>();
  const listeners = new Set<() => void>();
  const offerListeners = new Set<() => void>();
  let made = 0;
  const render = vi.fn<PrintRuntime['render']>(async () => ({ outputId: `o${++made}` }));
  const download = vi.fn<PrintRuntime['download']>(async () => {});
  /** The file the screen asks about now, null when it asks about none. */
  const asked: { current: string | null } = { current: null };
  const useOutput: PrintRuntime['useOutput'] = (outputId) => {
    const found = useSyncExternalStore(
      (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      () => (outputId === null ? NOTHING : (files.get(outputId) ?? WAITING)),
    );
    asked.current = outputId;
    return found;
  };
  let offer: ReturnType<PrintRuntime['useTemplates']> = {
    status: options.status ?? 'success',
    templates: options.templates ?? [TEMPLATES[0] as (typeof TEMPLATES)[number]],
  };
  const useTemplates = vi.fn<PrintRuntime['useTemplates']>(() =>
    useSyncExternalStore(
      (listener) => {
        offerListeners.add(listener);
        return () => offerListeners.delete(listener);
      },
      () => offer,
    ),
  );
  /** What the next poll of the templates answers. */
  const offerNow = async (next: Partial<typeof offer>) => {
    await act(async () => {
      offer = { ...offer, ...next };
      for (const listener of [...offerListeners]) listener();
    });
  };
  const unused = (): never => {
    throw new Error('not used by the print button');
  };
  const scope: PageScope = {
    pageId: '0190a2c4-0000-7000-8000-0000000000aa',
    scope: {
      user: { id: '0190a2c4-0000-7000-8000-0000000000ff' },
      now: '2030-01-01T00:00:00.000Z',
      page: options.page ?? { id: RECORD },
      vars: {},
    },
    recordTypes: [],
    setVariable: unused,
  };
  const print: PrintRuntime = { useTemplates, usePreview: unused, render, useOutput, download };
  const runtime: BlockRuntime = {
    features: ['core', 'print.templates'],
    useRecords: unused,
    useRecord: unused,
    useTotals: unused,
    useLabels: unused,
    useAction: unused,
    usePageScope: () => scope,
    ...(options.printing === false ? {} : { print }),
  };
  /** What the next poll answers; `queryError` is a failed question, `error` a failed file. */
  const answer = async (
    id: string,
    next: Partial<PrintOutputInfo> & { status?: LoadStatus; queryError?: BlockDataError } = {},
  ) => {
    const { status, queryError, ...output } = next;
    await act(async () => {
      files.set(id, {
        status: status ?? 'success',
        error: queryError ?? null,
        output: file(id, output),
      });
      for (const listener of [...listeners]) listener();
    });
  };
  return { runtime, render, download, useTemplates, offerNow, answer, asked, listeners };
}
