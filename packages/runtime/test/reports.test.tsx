// `BlockRuntime.reports` (step T10BS06, docs/design/part-10.md 4.3 "Client"): the member exists
// only with the feature `reports.export` and a client that has `reports.export`; `exportPage`
// sends the page id, the variables, the format, the i18n language, the browser's time zone and a
// fresh `commandId`; refusals reach the block as `BlockDataError` with their issues.
import { type BlockRuntime, useBlockRuntime } from '@erp/blocks';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  browserTimeZone,
  createRuntimeQueryClient,
  type RuntimeApi,
  RuntimeDataError,
  RuntimeDataProvider,
} from '../src/index.ts';
import { FakeApiError, fakeApi, flush, meOf } from './data/helpers.tsx';

const i18n = await initI18n({
  lang: 'ar-XB',
  fetcher: async () => ({ ok: true, json: async () => ({}) }),
});

let unmount: (() => Promise<void>) | undefined;
const seen: { runtime?: BlockRuntime } = {};

beforeEach(() => {
  vi.useFakeTimers();
  delete seen.runtime;
});
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup(features: string[], withClient = true) {
  const fake = fakeApi();
  fake.me.mockImplementation(async () => ({ ...meOf(), features }));
  const exportFn = vi.fn(async (_input: Record<string, unknown>) => ({ outputId: 'o1' }));
  const api = (
    withClient ? { ...fake.api, reports: { export: exportFn } } : fake.api
  ) as RuntimeApi;
  return { api, exportFn };
}

async function mount(api: RuntimeApi, node: ReactNode) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <RuntimeDataProvider api={api} queryClient={createRuntimeQueryClient()}>
          {node}
        </RuntimeDataProvider>
      </I18nextProvider>,
    );
  });
  await flush();
  unmount = async () => {
    await act(async () => root.unmount());
    host.remove();
  };
}

function RuntimeProbe() {
  seen.runtime = useBlockRuntime();
  return null;
}

const FEATURES = ['core', 'reports.export'];
const INPUT = {
  pageId: 'sales',
  vars: { from: '2026-01-01', n: 2, flag: false, none: null },
  format: 'pdf' as const,
};

describe('BlockRuntime.reports', () => {
  it('is absent without the feature reports.export', async () => {
    const { api } = setup(['core']);
    await mount(api, <RuntimeProbe />);
    expect(seen.runtime).toBeDefined();
    expect(seen.runtime?.reports).toBeUndefined();
  });

  it('is absent when the client has no reports.export', async () => {
    const { api } = setup(FEATURES, false);
    await mount(api, <RuntimeProbe />);
    expect(seen.runtime?.reports).toBeUndefined();
  });

  it('exists with the feature and the client, independent of print', async () => {
    const { api } = setup(FEATURES);
    await mount(api, <RuntimeProbe />);
    expect(seen.runtime?.reports?.exportPage).toBeTypeOf('function');
    expect(seen.runtime?.print).toBeUndefined();
  });

  it('sends the page, the variables, the format, lang, timeZone and a fresh commandId', async () => {
    const { api, exportFn } = setup(FEATURES);
    await mount(api, <RuntimeProbe />);
    const reports = seen.runtime?.reports;
    await expect(reports?.exportPage(INPUT)).resolves.toEqual({ outputId: 'o1' });
    await reports?.exportPage({ ...INPUT, format: 'xlsx' });
    expect(exportFn).toHaveBeenCalledTimes(2);
    const [first, second] = exportFn.mock.calls.map((c) => c[0]);
    const zone = browserTimeZone();
    expect(first).toEqual({
      ...INPUT,
      lang: 'ar-XB',
      ...(zone ? { timeZone: zone } : {}),
      commandId: expect.any(String),
    });
    expect(second).toMatchObject({ format: 'xlsx', pageId: 'sales', lang: 'ar-XB' });
    expect(first?.commandId).not.toBe(second?.commandId);
  });

  for (const code of ['too_many', 'print_unavailable']) {
    it(`gives a refusal (${code}) as a BlockDataError with its issues`, async () => {
      const { api, exportFn } = setup(FEATURES);
      exportFn.mockRejectedValueOnce(
        new FakeApiError('VALIDATION', { issues: [{ path: 'pageId', code }] }),
      );
      await mount(api, <RuntimeProbe />);
      const error = await seen.runtime?.reports?.exportPage(INPUT).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(RuntimeDataError);
      expect(error).toMatchObject({ code: 'VALIDATION', issues: [{ path: 'pageId', code }] });
    });
  }
});
