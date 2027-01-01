// The Overview tab of a closed tenant shows the refunds its deletion waits for, on a button and only
// to staff who may see them, and cancels one: with a reason, and after the server said that the
// payment provider could not be asked only with the box that says staff looked there.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  open: [] as unknown[],
  cancels: [] as Record<string, unknown>[],
  refuse: null as { code: string; data: unknown } | null,
}));
vi.mock('@orpc/client', () => ({
  createORPCClient: () => ({
    payments: {
      refunds: {
        open: async () => ({ refunds: fake.open, total: fake.open.length }),
        cancel: async (input: Record<string, unknown>) => {
          fake.cancels.push(input);
          if (fake.refuse && input.withoutProvider !== true) {
            throw Object.assign(new Error(fake.refuse.code), fake.refuse);
          }
          fake.open = [];
          return { outcome: 'cancelled', state: 'failed', code: 'cancelled_by_staff' };
        },
      },
    },
  }),
}));
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => async () => {},
}));

import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OverviewTab } from '../src/views/tenants/overview';

const catalog = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const texts = catalog.admin.refunds;
const TENANT = {
  ...{ id: 't1', name: 'Globex', subdomain: 'globex', status: 'closed', planKey: 'pro' },
  ...{ planName: 'Pro', createdAt: '2026-01-02T03:04:05.000Z', closedAt: null, hostnames: [] },
  ...{ billing: { pastDueSince: null, locked: false }, features: [], limits: {}, members: [] },
  config: null,
};

let mounted: { root: Root; host: HTMLElement } | null = null;
beforeEach(() => {
  fake.open = [
    {
      ...{ id: 'r1', amountMinor: 12_475, currency: 'EUR', code: 'refund_stuck' },
      askedAt: '2026-02-02T03:04:05.000Z',
    },
  ];
  fake.cancels = [];
  fake.refuse = null;
});
afterEach(async () => {
  await act(async () => mounted?.root.unmount());
  mounted?.host.remove();
  mounted = null;
});
const settle = async () => {
  for (let k = 0; k < 5; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};
const buttons = (text: string) =>
  [...document.querySelectorAll('button')].filter((b) => b.textContent === text);
async function press(text: string): Promise<void> {
  // The last one: a dialog opens after the page.
  const button = buttons(text).at(-1);
  if (!button) throw new Error(`no button "${text}"`);
  await act(async () => button.click());
  await settle();
}
async function mount(status: string, canSeeRefunds: boolean): Promise<void> {
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => catalog }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  const tenant = { ...TENANT, status } as never;
  const tab = createElement(OverviewTab, { tenant, canClose: false, canSeeRefunds });
  const client = new QueryClient();
  await act(async () =>
    root.render(
      createElement(I18nextProvider, { i18n }, createElement(QueryClientProvider, { client }, tab)),
    ),
  );
  await settle();
}
async function typeReason(text: string): Promise<void> {
  const input = document.querySelector<HTMLInputElement>('#refund-reason');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input?.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const alertText = () => document.querySelector('[role="alert"]')?.textContent;

describe('the open refunds of a closed tenant', () => {
  it('are offered for a closed tenant to staff with the permission, and to nobody else', async () => {
    for (const [status, may, shown] of [
      ['closed', true, 1],
      ['closed', false, 0],
      ['active', true, 0],
    ] as const) {
      await mount(status, may);
      expect(buttons(texts.show)).toHaveLength(shown);
      await act(async () => mounted?.root.unmount());
    }
  });

  it('have the digits of the platform, whatever those of the browser are, in the list and the question', async () => {
    // As Chromium 159 has it for the dinar of Serbia, which is stored with two digits; and a browser
    // that gives the yen two, which has none.
    class Browser extends Intl.NumberFormat {
      constructor(language?: string, options: Intl.NumberFormatOptions = {}) {
        super(language, {
          ...(options.currency === 'RSD' ? { maximumFractionDigits: 0 } : {}),
          ...(options.currency === 'JPY' ? { maximumFractionDigits: 2 } : {}),
          ...options,
        });
      }
    }
    const spy = vi.spyOn(Intl, 'NumberFormat').mockImplementation(Browser as never);
    try {
      for (const [currency, amountMinor, shown] of [
        ['RSD', 123_456, '1,234.56'],
        ['JPY', 1_234, '1,234'],
      ] as const) {
        const askedAt = '2026-02-02T03:04:05.000Z';
        fake.open = [{ id: 'r1', amountMinor, currency, code: 'refund_stuck', askedAt }];
        await mount('closed', true);
        await press(texts.show);
        const exactly = new RegExp(`(?<![\\d,.])${shown.replace('.', '\\.')}(?![\\d,.]\\d)`);
        expect(document.body.textContent, currency).toMatch(exactly);
        await press(texts.cancelOpen);
        expect(document.querySelector('[role="dialog"]')?.textContent, currency).toMatch(exactly);
        await act(async () => mounted?.root.unmount());
      }
    } finally {
      spy.mockRestore();
    }
  });

  it('are listed on the button, and one is cancelled with a reason', async () => {
    await mount('closed', true);
    expect(document.body.textContent).not.toContain('124.75');
    await press(texts.show);
    expect(document.body.textContent).toContain('124.75');
    expect(document.body.textContent).toContain('refund_stuck');
    await press(texts.cancelOpen);
    expect(buttons(texts.cancelConfirm).at(-1)?.disabled).toBe(true);
    await typeReason('  paid by transfer ');
    await press(texts.cancelConfirm);
    expect(fake.cancels).toEqual([{ tenantId: 't1', refundId: 'r1', reason: 'paid by transfer' }]);
    expect(document.querySelector('[role="status"]')?.textContent).toBe(texts.outcome.cancelled);
    expect(document.body.textContent).toContain(texts.none);
  });

  it('when the provider could not be asked, only with the box', async () => {
    fake.refuse = { code: 'CONFLICT', data: { reason: 'provider_unasked' } };
    await mount('closed', true);
    await press(texts.show);
    await press(texts.cancelOpen);
    expect(document.querySelector('#refund-looked')).toBeNull();
    await typeReason('why');
    await press(texts.cancelConfirm);
    expect(alertText()).toBe(texts.unasked);
    expect(buttons(texts.cancelConfirm).at(-1)?.disabled).toBe(true);
    await act(async () => document.querySelector<HTMLElement>('#refund-looked')?.click());
    await press(texts.cancelConfirm);
    expect(fake.cancels.at(-1)).toMatchObject({ withoutProvider: true });
    expect(document.querySelector('[role="status"]')?.textContent).toBe(texts.outcome.cancelled);
  });

  it('says that the provider made it when only that cannot be recorded any more', async () => {
    fake.refuse = {
      code: 'CONFLICT',
      data: { reason: 'provider_unasked', fields: ['cannot_settle'] },
    };
    await mount('closed', true);
    await press(texts.show);
    await press(texts.cancelOpen);
    await typeReason('why');
    await press(texts.cancelConfirm);
    expect(alertText()).toBe(texts.made);
    expect(document.querySelector('label[for="refund-looked"]')?.textContent).toBe(texts.madeSeen);
  });

  it('says to sign in again after an old sign-in', async () => {
    fake.refuse = { code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } };
    await mount('closed', true);
    await press(texts.show);
    await press(texts.cancelOpen);
    await typeReason('why');
    await press(texts.cancelConfirm);
    expect(alertText()).toBe(texts.signInAgain);
  });
});
