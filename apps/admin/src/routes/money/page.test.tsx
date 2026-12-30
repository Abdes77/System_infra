// The page "Money" against a fake staff API: what is asked for and offered by permission, the fees,
// the search and the comparison with the platforms' invoices.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FUNDS_CURRENCIES } from '../../../../../packages/server/src/advertising/funds/currencies';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  permissions: [] as string[],
  me: vi.fn(),
  feesList: vi.fn(),
  setPlan: vi.fn(),
  compare: vi.fn(),
  tenants: vi.fn(),
  push: vi.fn(),
}));

vi.mock('../../api', () => ({
  api: {
    advertisingFunds: {
      fees: { list: fake.feesList, setPlan: fake.setPlan },
      funds: { compare: fake.compare },
    },
    tenants: { list: fake.tenants },
  },
  meQuery: () => ({ queryKey: ['me'], queryFn: fake.me }),
  errorCode: (error: { code?: string } | null) => error?.code,
  issuesOf: (error: { data?: { issues?: unknown[] } } | null) => error?.data?.issues ?? [],
  signOut: async () => {},
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    params,
    ...rest
  }: {
    children: ReactNode;
    to: string;
    params?: { tenantId: string };
  }) => (
    <a href={to.replace('$tenantId', params?.tenantId ?? '')} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ history: { push: fake.push } }),
}));

const { MoneyPage } = await import('./page');
const { CHARGEABLE_CURRENCIES, parseAmount, parsePercent, percentText } = await import('./queries');
const { readLines } = await import('./compare');

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

const PLANS = {
  plans: [
    { planKey: 'standard', feeBp: null, setAt: null },
    { planKey: 'free', feeBp: 0, setAt: '2026-12-01T00:00:00.000Z' },
    { planKey: 'pro', feeBp: 1250, setAt: '2026-12-01T00:00:00.000Z' },
  ],
};
const TENANT = '0190a000-0000-7000-8000-000000000001';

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
          <MoneyPage />
        </I18nextProvider>
      </QueryClientProvider>,
    );
  });
  await settle();
}

const one = <T extends Element = HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
};
const button = (text: string, within: ParentNode = document): HTMLButtonElement => {
  const found = [...within.querySelectorAll('button')].find((b) => b.textContent === text);
  if (!found) throw new Error(`no button "${text}"`);
  return found;
};
async function click(element: HTMLElement): Promise<void> {
  await act(async () => element.click());
  await settle();
}
async function type(selector: string, value: string): Promise<void> {
  const element = one<HTMLInputElement | HTMLTextAreaElement>(selector);
  const proto = Object.getPrototypeOf(element) as object;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const confirm = () => one<HTMLButtonElement>('[role="dialog"] [data-slot="confirm"]');
const feeOf = (plan: string) => one(`[data-plan="${plan}"] [data-slot="plan-fee"]`).textContent;
const WRITE = ['advertising.read', 'advertising.money', 'tenants.read'];

beforeEach(() => {
  fake.permissions = WRITE;
  fake.me.mockReset().mockImplementation(async () => ({ permissions: fake.permissions }));
  fake.feesList.mockReset().mockImplementation(async () => structuredClone(PLANS));
  fake.setPlan.mockReset().mockImplementation(async (input) => input);
  fake.compare.mockReset();
  fake.tenants.mockReset().mockResolvedValue({ tenants: [], total: 0, nextCursor: null });
  fake.push.mockReset();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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

describe('money page', () => {
  it('tells a fee that is not set from a fee of 0', async () => {
    await render();
    expect(feeOf('standard')).toBe('not set');
    expect(feeOf('free')).toBe('0 %');
    expect(feeOf('pro')).toBe('12.5 %');
  });

  it('asks before it sets a fee, and sends whole basis points', async () => {
    await render();
    await click(one('[aria-label="Edit the fee of plan standard"]'));
    expect(dialog()?.textContent).toContain('Fee of plan standard');
    expect(confirm().disabled).toBe(true);
    await type('#money-fee', '7,25');
    expect(dialog()?.textContent).toContain(
      'The fee of plan standard changes from not set to 7.25 %.',
    );
    expect(fake.setPlan).not.toHaveBeenCalled();
    fake.feesList.mockClear();
    await click(confirm());
    expect(fake.setPlan.mock.calls).toEqual([[{ planKey: 'standard', feeBp: 725 }]]);
    expect(dialog()).toBeNull();
    expect(fake.feesList).toHaveBeenCalled();
    expect(one('[data-slot="toast"]').textContent).toBe('The fee of plan standard is now 7.25 %.');
  });

  it('says the fee the server answered', async () => {
    fake.setPlan.mockResolvedValue({ planKey: 'standard', feeBp: 700 });
    await render();
    await click(one('[aria-label="Edit the fee of plan standard"]'));
    await type('#money-fee', '7.25');
    await click(confirm());
    expect(one('[data-slot="toast"]').textContent).toBe('The fee of plan standard is now 7 %.');
  });

  it('offers no change for the fee a plan already has, and names a refused plan', async () => {
    await render();
    await click(one('[aria-label="Edit the fee of plan free"]'));
    expect(one<HTMLInputElement>('#money-fee').value).toBe('0');
    expect(confirm().disabled).toBe(true);
    await type('#money-fee', '100.01');
    expect(confirm().disabled).toBe(true);
    await type('#money-fee', '100');
    fake.setPlan.mockRejectedValueOnce({
      code: 'VALIDATION',
      data: { issues: [{ path: 'planKey', code: 'unknown_plan' }] },
    });
    await click(confirm());
    expect(dialog()?.textContent).toContain('This plan does not exist.');
  });

  it('searches workspaces by name and links their money, closed ones too', async () => {
    fake.tenants.mockResolvedValue({
      tenants: [{ id: TENANT, name: 'Acme', subdomain: 'acme', status: 'closed' }],
      total: 1,
      nextCursor: null,
    });
    await render();
    expect(fake.tenants).not.toHaveBeenCalled();
    await type('#money-search', ' ac ');
    await click(button('Search'));
    expect(fake.tenants).toHaveBeenCalledWith({ search: 'ac', limit: 20 });
    expect(one(`a[href="/money/${TENANT}"]`).textContent).toBe('Acme');
    expect(one('[data-slot="money-find"]').textContent).toContain('Closed');
  });

  it('takes a workspace id without tenants.read, and asks for no tenant', async () => {
    fake.permissions = ['advertising.read'];
    await render();
    expect(document.querySelector('#money-search')).toBeNull();
    await type('#money-id', TENANT);
    await click(button('Open'));
    expect(fake.push).toHaveBeenCalledWith(`/money/${TENANT}`);
    expect(fake.tenants).not.toHaveBeenCalled();
  });

  it('sends the pasted lines and shows the difference of each', async () => {
    fake.compare.mockImplementation(async ({ lines }) => ({
      lines: lines.map((line: { tenantId: string; accountId: string; month: string }) => ({
        tenantId: line.tenantId,
        accountId: line.accountId,
        month: line.month,
        ledgerMinor: 12_345,
        diffMinor: 345,
        diffBp: 288,
        ok: false,
      })),
    }));
    await render();
    await type(
      '#money-lines',
      `${TENANT}, act_1, 2026-11, 120.00, eur\n\n${TENANT};act_2;2026-11;5000;JPY`,
    );
    await click(button('Compare'));
    expect(fake.compare.mock.calls).toEqual([
      [
        {
          lines: [
            {
              tenantId: TENANT,
              accountId: 'act_1',
              month: '2026-11',
              invoicedMinor: 12_000,
              currency: 'EUR',
            },
            {
              tenantId: TENANT,
              accountId: 'act_2',
              month: '2026-11',
              invoicedMinor: 5000,
              currency: 'JPY',
            },
          ],
        },
      ],
    ]);
    const first = one('[data-slot="money-differences"] tbody tr').textContent;
    for (const part of ['act_1', '2026-11', '€120.00', '€123.45', '€3.45', '2.88 %', 'Differs']) {
      expect(first).toContain(part);
    }
  });

  it('sends nothing of a paste it cannot read, and names the line the server refuses', async () => {
    await render();
    await click(button('Compare'));
    expect(one('[data-slot="money-compare"]').textContent).toContain('Paste at least one line.');
    await type('#money-lines', `${TENANT},a,2026-11,1.00,EUR\n${TENANT},a,2026-11,1.005,EUR`);
    await click(button('Compare'));
    expect(one('[data-slot="money-compare"]').textContent).toContain('Line 2 cannot be read.');
    await type('#money-lines', Array(501).fill(`${TENANT},a,2026-11,1,EUR`).join('\n'));
    await click(button('Compare'));
    expect(one('[data-slot="money-compare"]').textContent).toContain('At most 500 lines');
    expect(fake.compare).not.toHaveBeenCalled();

    fake.compare.mockRejectedValue({
      code: 'VALIDATION',
      data: { issues: [{ path: 'lines.1.month', code: 'invalid_value' }] },
    });
    await type('#money-lines', `\n${TENANT},a,2026-11,1,EUR\n${TENANT},a,2026-13,1,EUR`);
    await click(button('Compare'));
    expect(one('[data-slot="money-compare"]').textContent).toContain('Line 3 cannot be read.');
  });

  it('shows loading, empty and error of the fees', async () => {
    fake.feesList.mockReturnValue(new Promise(() => {}));
    await render();
    expect(one('[data-slot="money-fees"] [role="status"]').textContent).toBe('Loading…');
    client.clear();
    act(() => root.unmount());
    root = createRoot(host);
    fake.feesList.mockResolvedValue({ plans: [] });
    await render();
    expect(one('[data-slot="money-fees"]').textContent).toContain('There are no plans.');
    client.clear();
    act(() => root.unmount());
    root = createRoot(host);
    fake.feesList.mockRejectedValue(new Error('down'));
    await render();
    expect(one('[data-slot="money-fees"] [role="alert"]').textContent).toBe(
      'The fees could not be loaded.',
    );
  });

  it('reads typed percentages and amounts by their digits', () => {
    expect(['0', '0.01', '0,5', '12.34', '100'].map(parsePercent)).toEqual([0, 1, 50, 1234, 10000]);
    expect(['', '-1', '1.234', '100.01', '1e2', '.5'].map(parsePercent)).toEqual(
      Array(6).fill(null),
    );
    expect([0, 1, 50, 1234, 10000].map(percentText)).toEqual(['0', '0.01', '0.5', '12.34', '100']);
    expect(parseAmount('0.29', 'EUR', 'en')).toBe(29);
    expect(parseAmount('1.001', 'KWD', 'en')).toBe(1001);
    expect(parseAmount('1.5', 'JPY', 'en')).toBeNull();
    // "2,500" is 2500 to an English reader and 2.5 to a Swedish one: refused, never guessed.
    expect(parseAmount('2,500', 'KWD', 'en')).toBeNull();
    expect(parseAmount('2,5', 'EUR', 'sv')).toBe(250);
    expect(parseAmount('-0', 'EUR', 'en')).toBeNull();
    expect(parseAmount('99999999999999999', 'EUR', 'en')).toBeNull();
    expect(readLines('t,a,2026-11,1,euro', 'en')).toEqual({ badLine: 1 });
    expect(readLines('t\ta\t2026-11\t1,5\tEUR', 'en')).toMatchObject({
      lines: [{ invoicedMinor: 150 }],
    });
  });

  it('offers for a first correction exactly the currencies the server charges in', () => {
    expect([...CHARGEABLE_CURRENCIES].sort()).toEqual([...FUNDS_CURRENCIES].sort());
  });
});

describe('money page: permissions', () => {
  it('sends no request and says so without advertising.read', async () => {
    fake.permissions = ['advertising.money', 'tenants.read'];
    await render();
    expect(host.textContent).toContain('Your role may not see advertising money.');
    expect(host.querySelector('button, input, textarea')).toBeNull();
    for (const call of [fake.feesList, fake.tenants, fake.compare, fake.setPlan]) {
      expect(call).not.toHaveBeenCalled();
    }
  });

  it('offers no action without advertising.money', async () => {
    fake.permissions = ['advertising.read', 'tenants.read'];
    await render();
    expect(feeOf('pro')).toBe('12.5 %');
    expect(one('[data-slot="money-fees"]').querySelector('button')).toBeNull();
  });

  it('asks for nothing while the session is not known', async () => {
    fake.me.mockReturnValue(new Promise(() => {}));
    await render();
    expect(one('[role="status"]').textContent).toBe('Loading…');
    expect(fake.feesList).not.toHaveBeenCalled();
  });
});
