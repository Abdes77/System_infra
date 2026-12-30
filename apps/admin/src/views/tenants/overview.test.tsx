// The deletion dialog of the overview tab: what it says for each refusal, the two of advertising
// money that is not settled included.
import { readFileSync } from 'node:fs';
import type { TenantDetail } from '@erp/api-contract-admin';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({ remove: vi.fn() }));

vi.mock('../../api', () => ({
  api: { tenants: { delete: fake.remove } },
  errorCode: (error: { code?: string } | null) => error?.code,
  issuesOf: (error: { data?: { issues?: unknown[] } } | null) => error?.data?.issues ?? [],
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    params,
  }: {
    children: ReactNode;
    to: string;
    params: { tenantId: string };
  }) => <a href={to.replace('$tenantId', params.tenantId)}>{children}</a>,
  useNavigate: () => async () => {},
}));

const { OverviewTab } = await import('./overview');

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

const tenant = {
  id: 't1',
  name: 'Acme',
  subdomain: 'acme',
  status: 'closed',
  hostnames: [],
  billing: { locked: false, pastDueSince: null },
  config: null,
  planKey: 'pro',
  planName: 'Pro',
  createdAt: '2026-12-01T00:00:00.000Z',
  closedAt: '2026-12-02T00:00:00.000Z',
} as unknown as TenantDetail;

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

beforeEach(() => {
  fake.remove.mockReset();
  client = new QueryClient();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  client.clear();
  document.body.innerHTML = '';
});

/** Opens the dialog, confirms, and answers the alert that the refusal shows. */
async function refused(error: unknown): Promise<HTMLElement> {
  fake.remove.mockRejectedValue(error);
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <OverviewTab tenant={tenant} canClose />
        </I18nextProvider>
      </QueryClientProvider>,
    );
  });
  const press = async (within: ParentNode, text: string) => {
    const found = [...within.querySelectorAll('button')].find((b) => b.textContent === text);
    await act(async () => found?.click());
    await settle();
  };
  await press(host, 'Delete');
  const input = document.querySelector<HTMLInputElement>('#delete-subdomain') as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'acme');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await press(document.querySelector('[role="dialog"]') as HTMLElement, 'Delete tenant');
  expect(fake.remove).toHaveBeenCalledWith({ tenantId: 't1', confirmSubdomain: 'acme' });
  return document.querySelector('[role="dialog"] [role="alert"]') as HTMLElement;
}

const conflict = (reason: string) => ({ code: 'CONFLICT', data: { reason } });

describe('the deletion dialog', () => {
  it('says that the advertising money is not settled yet and until when to wait', async () => {
    const alert = await refused(conflict('advertising_not_settled'));
    expect(alert.textContent).toBe(
      'The advertising money is not settled yet. Collecting has been ended, and nothing else was changed. The deletion stands: it asks again every hour and goes on by itself, at the latest after 35 days.',
    );
    expect(alert.querySelector('a')).toBeNull();
  });

  it('says that money is on its way back or failed, with a link to the money page', async () => {
    const alert = await refused(conflict('advertising_refund_open'));
    expect(alert.textContent).toContain('on its way back, or a refund failed');
    expect(alert.querySelector('a')?.getAttribute('href')).toBe('/money/t1');
  });

  it('keeps its texts for a wrong subdomain and for another refusal', async () => {
    const mismatch = await refused({
      code: 'VALIDATION',
      data: { issues: [{ path: 'confirmSubdomain', code: 'subdomain_mismatch' }] },
    });
    expect(mismatch.textContent).toBe('The subdomain does not match.');
  });

  it('never says that nothing was deleted for a conflict it has no text for', async () => {
    const alert = await refused(conflict('something_new'));
    expect(alert.textContent).toBe(
      'It is not certain what was deleted. Close this and look at the state of the tenant.',
    );
  });

  it.each([
    ['no_store', 'the storage that keeps its audit log is not set up'],
    ['posted_unreadable', 'did not say whether it has posted financial documents'],
    ['restore_open', 'its data is being restored'],
  ])('keeps the text for %s', async (reason, text) => {
    expect((await refused(conflict(reason))).textContent).toContain(text);
  });
});
