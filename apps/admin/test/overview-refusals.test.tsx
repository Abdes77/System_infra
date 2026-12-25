// The Overview tab of a tenant says in words why an export or a deletion did not happen, from the
// catalog, in every language the catalog has; of a deletion that may have done something it says so.
// The staff API is a fake whose answers have the shape of the real ones: `lifecycle.exportLink` names
// the code of a failed export in `fields`, `tenants.delete` its own in `reason`.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  code: 'CONFLICT' as string | undefined,
  data: {} as Record<string, unknown> | undefined,
}));

vi.mock('@orpc/client', () => {
  const refuse = async () => {
    throw Object.assign(new Error('refused'), { code: fake.code, data: fake.data });
  };
  return {
    createORPCClient: () => ({
      tenants: { export: async () => ({ operationId: 'op1' }), delete: refuse },
      lifecycle: { exportLink: refuse },
    }),
  };
});
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => async () => {},
}));

import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OverviewTab } from '../src/views/tenants/overview';

type Texts = {
  open: string;
  failed: string;
  unsure: string;
  confirm: string;
  refused: Record<string, string>;
};
const catalogs = Object.fromEntries(
  ['en', 'ar-XB'].map((lang) => [
    lang,
    JSON.parse(readFileSync(`packages/i18n/locales/${lang}.json`, 'utf8')) as {
      admin: { export: Texts; delete: Texts };
    },
  ]),
);

const TENANT = {
  id: 't1',
  name: 'Globex',
  subdomain: 'globex',
  status: 'closed',
  planKey: 'pro',
  planName: 'Pro',
  createdAt: '2026-01-02T03:04:05.000Z',
  closedAt: '2026-02-02T03:04:05.000Z',
  hostnames: [],
  billing: { pastDueSince: null, locked: false },
  features: [],
  limits: {},
  members: [],
  config: null,
};

let mounted: { root: Root; host: HTMLElement } | null = null;

afterEach(async () => {
  const { root, host } = mounted ?? {};
  await act(async () => root?.unmount());
  host?.remove();
  mounted = null;
});

const settle = async () => {
  for (let k = 0; k < 5; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

/** Presses the button that shows `text`, wherever it is (a dialog opens outside the page). */
async function press(text: string): Promise<void> {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent === text);
  if (!button) throw new Error(`no button "${text}"`);
  await act(async () => button.click());
  await settle();
}

async function mount(lang: string): Promise<void> {
  const i18n = await initI18n({
    fetcher: async () => ({ ok: true, json: async () => catalogs[lang] }),
  });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  await act(async () => {
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          QueryClientProvider,
          { client: new QueryClient() },
          createElement(OverviewTab, { tenant: TENANT as never, canClose: true }),
        ),
      ),
    );
  });
  await settle();
}

const alertText = () => document.querySelector('[role="alert"]')?.textContent;

async function typeSubdomain(): Promise<void> {
  const input = document.querySelector<HTMLInputElement>('#delete-subdomain');
  if (!input) throw new Error('no subdomain field');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
      input,
      'globex',
    );
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe.each(['en', 'ar-XB'])('the refusals of the Overview tab in %s', (lang) => {
  const texts = () => catalogs[lang]?.admin as { export: Texts; delete: Texts };

  it.each([
    ['the export ended without a storage', { reason: 'export_failed', fields: ['no_store'] }, true],
    ['the link has no storage', { reason: 'no_store' }, true],
    ['the export failed otherwise', { reason: 'export_failed', fields: ['source_failed'] }, false],
  ])('export: %s', async (_name, data, noStore) => {
    fake.code = 'CONFLICT';
    fake.data = data;
    await mount(lang);
    await press(texts().export.open);
    expect(alertText()).toBeTruthy();
    expect(alertText()).toBe(noStore ? texts().export.refused.no_store : texts().export.failed);
  });

  it.each([
    ['CONFLICT', { reason: 'no_store', fields: ['op1'] }, 'no_store'],
    ['CONFLICT', { reason: 'restore_open' }, 'restore_open'],
    ['CONFLICT', { reason: 'operation_open' }, 'operation_open'],
    ['CONFLICT', { reason: 'not_closed', fields: ['op1'] }, 'not_closed'],
    ['VALIDATION', { issues: [{ path: 'tenantId', code: 'not_closed' }] }, 'not_closed'],
    ['CONFLICT', { reason: 'stripe_cancel_failed', fields: ['sub_7'] }, 'stripe_cancel_failed'],
    ['CONFLICT', { reason: 'tenant_gone', fields: ['op1'] }, 'tenant_gone'],
    ['NOT_FOUND', undefined, 'tenant_gone'],
  ])('deletion refused with %s %o: %s', async (code, data, words) => {
    fake.code = code;
    fake.data = data;
    await mount(lang);
    await press(texts().delete.open);
    await typeSubdomain();
    await press(texts().delete.confirm);
    const text = texts().delete.refused[words];
    expect(text).toBeTruthy();
    expect(alertText()).toBe(text?.replace('{{subscription}}', 'sub_7'));
  });

  it.each([
    ['nothing happened: the call was not taken', 'FORBIDDEN', undefined, 'failed'],
    ['it stopped somewhere', 'CONFLICT', { reason: 'cursor_lost', fields: ['op1'] }, 'unsure'],
    ['there was no answer', undefined, undefined, 'unsure'],
  ] as const)('deletion: %s', async (_name, code, data, words) => {
    fake.code = code;
    fake.data = data;
    await mount(lang);
    await press(texts().delete.open);
    await typeSubdomain();
    await press(texts().delete.confirm);
    expect(alertText()).toBeTruthy();
    expect(alertText()).toBe(texts().delete[words]);
  });
});

describe('the confirmation of a deletion', () => {
  // The deletion cancels the subscriptions in its first phase (`lifecycle/delete.ts`, `check`).
  it('says that the Stripe subscriptions are cancelled, not that staff must cancel them', async () => {
    await mount('en');
    await press(catalogs.en?.admin.delete.open as string);
    const text = document.querySelector('[role="dialog"]')?.textContent ?? '';
    expect(text).toContain('Its Stripe subscriptions are cancelled first');
    expect(text).not.toMatch(/nothing is cancelled at stripe/i);
  });
});
