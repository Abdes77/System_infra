// The code of "Attach to record" cannot be loaded (no network, or a newer build): "My files" says so
// and stays as it is, and the next press asks for it anew.
import { readFileSync } from 'node:fs';
import { type BlockRuntime, BlockRuntimeContext } from '@erp/blocks';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Files } from '../../src/outputs/Files';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const loads = vi.hoisted(() => ({ count: 0, client: undefined as unknown }));
vi.mock('../../src/outputs/AttachDialog.tsx', () => {
  loads.count += 1;
  if (loads.count === 1) throw new TypeError('Failed to fetch dynamically imported module');
  return { default: ({ outputId }: { outputId: string }) => <p role="dialog">{outputId}</p> };
});
vi.mock('../../src/api', async () => {
  const { queryOptions } = await import('@tanstack/react-query');
  const file = {
    id: 'o1',
    source: 'print',
    format: 'pdf',
    state: 'done',
    title: 'Sheet',
    createdAt: '2026-03-01T10:00:00.000Z',
    finishedAt: '2026-03-01T10:00:05.000Z',
    expiresAt: '2026-03-08T10:00:00.000Z',
    size: 2_500,
    error: null,
    notices: [],
    attached: false,
  };
  const type = {
    id: 'deal',
    fields: [{ id: 'papers', type: 'attachment', readonly: false }],
    access: { update: { allow: true } },
  };
  const me = { user: { id: 'u1' }, features: ['core', 'print.templates', 'files.attachments'] };
  return {
    get queryClient() {
      return loads.client;
    },
    meQuery: () => queryOptions({ queryKey: ['me'], queryFn: async () => me }),
    configQuery: () =>
      queryOptions({
        queryKey: ['config'],
        queryFn: async () => ({ version: 1, config: { recordTypes: [type] } }),
      }),
    api: { print: { outputList: async () => ({ items: [file], nextCursor: null }) } },
  };
});

it('the list of files stays when the dialog cannot be loaded, and the next press loads it', async () => {
  const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
  const i18n = await initI18n({
    lang: 'en',
    fetcher: async () => ({ ok: true, json: async () => en }),
    loadPath: '/locales/{{lng}}.json',
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  loads.client = client;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <BlockRuntimeContext.Provider value={{ features: [] } as unknown as BlockRuntime}>
            <Files />
          </BlockRuntimeContext.Provider>
        </QueryClientProvider>
      </I18nextProvider>,
    ),
  );
  const until = (selector: string) =>
    vi.waitFor(async () => {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 10));
      });
      expect(document.querySelector(selector)).not.toBeNull();
    });
  const attach = () =>
    host.querySelector<HTMLButtonElement>('button[aria-label="Attach to record: Sheet"]');
  await until('button[aria-label="Attach to record: Sheet"]');

  await act(async () => attach()?.click());
  await vi.waitFor(async () => {
    await act(async () => {});
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(en.common.serviceUnavailable);
  });
  expect(host.querySelector('[data-output="o1"]')).not.toBeNull();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(loads.count).toBe(1);

  await act(async () => attach()?.click());
  await until('[role="dialog"]');
  expect(document.querySelector('[role="dialog"]')?.textContent).toBe('o1');
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('');
  expect(loads.count).toBe(2);
  await act(async () => root.unmount());
  host.remove();
});
