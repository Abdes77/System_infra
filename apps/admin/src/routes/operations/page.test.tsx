// The Operations page against a fake staff API: no data request without `jobs.read`, and the
// warning about a missing worker follows the time of each answer, also when a refresh brings
// the same data again (workers that stopped and nothing else moving).
import { readFileSync } from 'node:fs';
import type { JobsOverview } from '@erp/api-contract-admin';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  permissions: [] as string[],
  overview: vi.fn(),
  failures: vi.fn(),
}));

vi.mock('../../api', () => ({
  api: { jobs: { overview: fake.overview, failures: fake.failures } },
  meQuery: () => ({
    queryKey: ['me'],
    queryFn: async () => ({ permissions: fake.permissions }),
  }),
  errorCode: () => undefined,
  signOut: async () => {},
}));

const { OperationsPage } = await import('./page');

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

const T0 = Date.parse('2026-12-08T10:00:00.000Z');
const OVERVIEW: JobsOverview = {
  workers: [
    {
      id: 'w1',
      kind: 'worker',
      queues: ['interactive'],
      build: null,
      seenAt: new Date(T0 - 5_000).toISOString(),
    },
  ],
  queues: [{ name: 'interactive', queued: 0, active: 0, oldestQueuedSeconds: 0 }],
  due: { count: 0, oldestSeconds: 0 },
  openFailures: 0,
};

let host: HTMLElement;
let root: Root;
let client: QueryClient;

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

async function render(): Promise<void> {
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <OperationsPage />
        </I18nextProvider>
      </QueryClientProvider>,
    );
  });
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
  fake.overview.mockReset().mockImplementation(async () => structuredClone(OVERVIEW));
  fake.failures.mockReset().mockResolvedValue({ rows: [], nextCursor: null });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  client.clear();
  vi.useRealTimers();
});

describe('the Operations page', () => {
  it('shows "not allowed" and asks for no data without jobs.read', async () => {
    fake.permissions = [];
    await render();
    expect(host.textContent).toContain(i18n.t('admin:operations.notAllowed'));
    expect(fake.overview).not.toHaveBeenCalled();
    expect(fake.failures).not.toHaveBeenCalled();
  });

  it('warns about a missing worker once a refresh with the same data is 30 seconds late', async () => {
    fake.permissions = ['jobs.read'];
    await render();
    expect(host.querySelector('[data-worker-kind="worker"]')).not.toBeNull();
    expect(host.querySelector('[data-slot="no-worker"]')).toBeNull();

    // The worker stopped: the next answer is the same as the last one, 40 seconds later.
    vi.setSystemTime(T0 + 40_000);
    await act(async () => {
      await client.refetchQueries({ queryKey: ['operations', 'overview'] });
    });
    await settle();
    expect(fake.overview).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[data-slot="no-worker"]')?.textContent).toBe(
      i18n.t('admin:operations.noWorker'),
    );
  });

  it('counts pointers that are all due later without an age, and says the age of a due one', async () => {
    fake.permissions = ['jobs.read'];
    fake.overview.mockResolvedValue({ ...OVERVIEW, due: { count: 2, oldestSeconds: 0 } });
    await render();
    const text = () => host.querySelector('p[data-slot="operations-due"]')?.textContent;
    const count = i18n.t('admin:operations.pointersCount', { count: 2 });
    expect(text()).toBe(count);

    fake.overview.mockResolvedValue({ ...OVERVIEW, due: { count: 2, oldestSeconds: 660 } });
    await act(async () => {
      await client.refetchQueries({ queryKey: ['operations', 'overview'] });
    });
    await settle();
    expect(text()?.startsWith(`${count} `)).toBe(true);
    expect(text()).toContain('11');
  });
});
