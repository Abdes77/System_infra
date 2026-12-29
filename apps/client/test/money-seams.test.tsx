// The seam between the two money pages and the blocks (autobuild/SPEC.md QU06.4 to QU06.6): the
// real pages beside a real money value and a real money input, inside the real runtime provider,
// against one fake server. A change made on a page shows at the blocks without a reload.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Entity = { id: string; name: string; baseCurrency: string; isDefault: boolean };
type Rate = { rateType: string; base: string; quote: string; day: string; rate: string };

const server = vi.hoisted(() => ({
  me: null as unknown,
  entities: [] as Entity[],
  enabled: [] as string[],
  rates: [] as Rate[],
}));

const ME = {
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: { customize: true },
  features: ['core', 'money.entities', 'money.currencies'],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
};

vi.mock('@orpc/client', () => {
  const base = () => server.entities.find((e) => e.isDefault)?.baseCurrency ?? 'USD';
  const usable = () => [
    ...new Set([...server.entities.map((e) => e.baseCurrency), ...server.enabled]),
  ];
  const full = (e: Entity) => ({
    code: e.id.toUpperCase(),
    legalName: '',
    country: null,
    registrationNumber: '',
    vatNumber: '',
    address: {},
    rateType: 'spot',
    fiscalYearStartMonth: 1,
    timeZone: 'UTC',
    archivedAt: null,
    currencyLockedAt: null,
    version: 1,
    ...e,
  });
  const answer = async (name: string, input: Record<string, unknown>): Promise<unknown> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    switch (name) {
      case 'me.get':
        return server.me;
      case 'money.context':
        return {
          entities: server.entities.map((e) => ({ ...full(e), archived: false })),
          defaultEntityId: server.entities.find((e) => e.isDefault)?.id ?? null,
          baseCurrency: base(),
          currencies: usable(),
        };
      case 'money.rates.table': {
        const others = usable().filter((code) => code !== base());
        const found = others.map(
          (code) =>
            [code, server.rates.find((r) => r.base === code && r.quote === base())] as const,
        );
        return {
          base: base(),
          day: '2026-12-24',
          rateType: 'spot',
          rates: Object.fromEntries(
            found.flatMap(([code, r]) =>
              r ? [[code, { rate: r.rate, day: r.day, source: 'manual', stale: false }]] : [],
            ),
          ),
          missing: found.flatMap(([code, r]) => (r ? [] : [code])),
        };
      }
      case 'money.currencies.list':
        return { enabled: [...server.enabled], usable: usable() };
      case 'money.currencies.set':
        server.enabled = [...(input.codes as string[])];
        return { enabled: [...server.enabled], usable: usable() };
      case 'money.rates.list':
        return {
          rates: server.rates
            .filter((r) => !input.from || (r.base === input.base && r.day === input.from))
            .map((r) => ({ note: '', createdBy: null, updatedAt: '', ...r })),
          nextCursor: null,
        };
      case 'money.rates.set':
        server.rates.push({ rateType: 'spot', ...input } as Rate);
        return { rateType: 'spot', ...input };
      case 'money.rates.remove':
        server.rates = server.rates.filter((r) => r.base !== input.base);
        return input;
      case 'money.entities.list':
        return { entities: server.entities.map(full), limit: 10 };
      case 'money.entities.setDefault':
        for (const e of server.entities) e.isDefault = e.id === input.id;
        return full(server.entities.find((e) => e.isDefault) as Entity);
      default:
        throw new Error(`unexpected ${name}`);
    }
  };
  const at = (path: string[]): unknown =>
    new Proxy(() => {}, {
      apply: (_t, _this, args) => answer(path.join('.'), args[0] ?? {}),
      get: (_t, key) =>
        typeof key === 'string' && key !== 'then' ? at([...path, key]) : undefined,
    });
  return { createORPCClient: () => at([]) };
});

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const FIELD = { id: '44444444-4444-4444-8444-444444444444', key: 'price', type: 'money' } as const;

let host: HTMLElement;
let root: Root;

async function settle(n = 12) {
  for (let i = 0; i < n; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

/** The page of the settings and, beside it, a value of 100 EUR and an empty amount. */
async function mount(page: 'currencies' | 'entities') {
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { createRuntimeQueryClient, RuntimeDataProvider } = await import('@erp/runtime');
  const { FieldInput, FieldValue } = await import('@erp/blocks');
  const { api, meQuery, queryClient } = await import('../src/api');
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false } });
  queryClient.setQueryData(meQuery().queryKey, server.me as never);
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  let view: ReactNode;
  if (page === 'currencies') {
    const { CurrenciesPage } = await import('../src/views/settings/currencies');
    view = <CurrenciesPage />;
  } else {
    const { EntitiesPage } = await import('../src/views/settings/legal-entities');
    view = <EntitiesPage />;
  }
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <RuntimeDataProvider api={api as never} queryClient={createRuntimeQueryClient()}>
          <div data-testid="page">{view}</div>
          <div data-testid="block">
            <FieldValue field={FIELD} value={{ amount: 10000, currency: 'EUR' }} />
            <FieldInput id="amount" field={FIELD} value={null} onChange={() => {}} />
          </div>
        </RuntimeDataProvider>
      </I18nextProvider>,
    ),
  );
  await settle();
}

const block = () => host.querySelector('[data-testid=block]') as HTMLElement;
const converted = () =>
  block().querySelector('[data-slot=money-converted] [aria-hidden=true]')?.textContent ?? null;
const offered = () =>
  [...block().querySelectorAll<HTMLOptionElement>('[data-slot=money-currency] option')].map(
    (o) => o.value,
  );

async function press(label: string, within: ParentNode = document) {
  const found = [...within.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === label,
  );
  if (!found) throw new Error(`no button "${label}"`);
  await act(async () => found.click());
  await settle();
}

async function fill(name: string, value: string) {
  const control = document.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`);
  if (!control) throw new Error(`no control ${name}`);
  const select = control instanceof HTMLSelectElement;
  const proto = select ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(control, value);
    control.dispatchEvent(new Event(select ? 'change' : 'input', { bubbles: true }));
  });
  await settle(2);
}

beforeEach(() => {
  server.me = structuredClone(ME);
  server.entities = [
    { id: 'e1', name: 'Acme AB', baseCurrency: 'SEK', isDefault: true },
    { id: 'e2', name: 'Acme AS', baseCurrency: 'NOK', isDefault: false },
  ];
  server.enabled = ['EUR'];
  server.rates = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
});

describe('a change on a money page reaches the blocks without a reload', () => {
  it('a rate that is added, then removed', async () => {
    await mount('currencies');
    expect(converted()).toBeNull();
    await press('Enter a rate: Euro (EUR)');
    await fill('rate', '11.25');
    await press('Save');
    expect(converted()).toBe('≈ 1,125.00 SEK');
    const row = host.querySelector('[data-slot=hand-rates] [data-row]') as HTMLElement;
    const remove = row.querySelector('button')?.getAttribute('aria-label') as string;
    await press(remove, row);
    await press('Remove', document.querySelector('[data-slot=dialog-content]') as HTMLElement);
    expect(converted()).toBeNull();
  });

  it('a currency that is added to the list, then taken out', async () => {
    await mount('currencies');
    expect(offered()).toEqual(['SEK', 'NOK', 'EUR']);
    await fill('currency', 'GBP');
    await press('Add', host);
    expect(offered()).toEqual(['SEK', 'NOK', 'EUR', 'GBP']);
    await press('Remove: British Pound (GBP)');
    expect(offered()).toEqual(['SEK', 'NOK', 'EUR']);
  });

  it('another default company, whose currency is then the base', async () => {
    server.rates = [
      { rateType: 'spot', base: 'EUR', quote: 'SEK', day: '2026-12-24', rate: '11.25' },
      { rateType: 'spot', base: 'EUR', quote: 'NOK', day: '2026-12-24', rate: '11.80' },
    ];
    await mount('entities');
    expect(converted()).toBe('≈ 1,125.00 SEK');
    await press('Make default: Acme AS');
    expect(converted()).toBe('≈ 1,180.00 NOK');
  });
});
