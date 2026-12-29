// The currencies page (`/settings/currencies`, TUI06S04) against a fake API: each state of each
// section, who is refused, the list's add, move and remove, today's rates, the rates entered by
// hand with their filters and pages, and the text of each refusal. The catalog is the English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  me: null as unknown,
  enabled: [] as string[],
  context: null as unknown,
  table: null as unknown,
  rates: [] as Record<string, unknown>[],
  /** The size of a page of rates. */
  pageSize: 2,
  /** What the next call of a procedure fails with, by name; taken once. */
  refusals: {} as Record<string, unknown>,
  /** Procedures that always fail. */
  broken: new Set<string>(),
  calls: [] as { name: string; input: unknown }[],
  held: {} as Record<string, Promise<void>>,
}));

function fakeApi(): unknown {
  const answer = async (name: string, input: unknown): Promise<unknown> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    fake.calls.push({ name, input });
    if (name === 'me.get') return structuredClone(fake.me);
    await fake.held[name];
    if (fake.broken.has(name)) throw Object.assign(new Error('server words'), { code: 'INTERNAL' });
    const refusal = fake.refusals[name];
    if (refusal) {
      delete fake.refusals[name];
      throw refusal;
    }
    const data = (input ?? {}) as Record<string, string> & { codes?: string[] };
    switch (name) {
      case 'money.currencies.list':
        return { enabled: [...fake.enabled], usable: [...fake.enabled] };
      case 'money.currencies.set':
        fake.enabled = [...(data.codes ?? [])];
        return { enabled: [...fake.enabled], usable: [...fake.enabled] };
      case 'money.context':
        return structuredClone(fake.context);
      case 'money.rates.table':
        return structuredClone(fake.table);
      case 'money.rates.list': {
        const all = fake.rates.filter(
          (r) =>
            (!data.base || r.base === data.base) &&
            (!data.quote || r.quote === data.quote) &&
            (!data.from || String(r.day) >= data.from) &&
            (!data.to || String(r.day) <= data.to),
        );
        const from = data.cursor ? Number(data.cursor) : 0;
        const next = from + fake.pageSize;
        return structuredClone({
          rates: all.slice(from, next),
          nextCursor: next < all.length ? String(next) : null,
        });
      }
      case 'money.rates.set': {
        // One rate per pair and day; a note that is not sent stays, as the server does it.
        const isIts = (r: Record<string, unknown>) =>
          r.base === data.base && r.quote === data.quote && r.day === data.day;
        const added = stored({
          note: fake.rates.find(isIts)?.note ?? '',
          ...data,
          updatedAt: `written ${fake.calls.length}`,
        });
        fake.rates = fake.rates.filter((r) => !isIts(r));
        fake.rates.unshift(added);
        // A currency with a rate is missing no more.
        const table = fake.table as { rates: Record<string, unknown>; missing: string[] };
        if (table.missing.includes(String(data.base))) {
          table.missing = table.missing.filter((code) => code !== data.base);
          table.rates[String(data.base)] = {
            rate: data.rate,
            day: data.day,
            source: 'manual',
            stale: false,
          };
        }
        return added;
      }
      case 'money.rates.remove':
        fake.rates = fake.rates.filter((r) => !(r.base === data.base && r.day === data.day));
        return data;
      default:
        throw new Error(`unexpected ${name}`);
    }
  };
  const at = (path: string[]): unknown =>
    new Proxy(() => {}, {
      apply: (_t, _this, args) => answer(path.join('.'), args[0]),
      get: (_t, key) =>
        typeof key === 'string' && key !== 'then' ? at([...path, key]) : undefined,
    });
  return at([]);
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));

const stored = (over: Record<string, unknown> = {}) => ({
  rateType: 'spot',
  base: 'EUR',
  quote: 'SEK',
  day: '2026-12-01',
  rate: '11.25',
  note: '',
  createdBy: null,
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...over,
});

const entity = (baseCurrency: string, archived = false) => ({
  id: baseCurrency,
  code: baseCurrency,
  name: 'Acme',
  baseCurrency,
  timeZone: 'UTC',
  fiscalYearStartMonth: 1,
  isDefault: baseCurrency === 'SEK',
  archived,
});

const meOf = (over: Record<string, unknown> = {}) => ({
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
  ...over,
});

const validation = (path: string, code: string) =>
  Object.assign(new Error('server words'), {
    code: 'VALIDATION',
    data: { issues: [{ path, code, message: 'server words' }] },
  });

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const cur = en.money.currencies;
const text = en.money.rates;

let mutationKeys: () => unknown[];
let host: HTMLElement;
let root: Root;

async function settle(n = 8) {
  for (let i = 0; i < n; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

async function mount() {
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const { CurrenciesPage } = await import('../src/views/settings/currencies');
  const { queryClient, meQuery } = await import('../src/api');
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false } });
  const client = new QueryClient();
  mutationKeys = () =>
    client
      .getMutationCache()
      .getAll()
      .map((m) => m.options.mutationKey?.[0]);
  queryClient.setQueryData(meQuery().queryKey, fake.me as never);
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  await act(async () =>
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(QueryClientProvider, { client }, createElement(CurrenciesPage)),
      ),
    ),
  );
  await settle();
}

beforeEach(() => {
  fake.me = meOf();
  fake.enabled = ['EUR', 'USD', 'GBP'];
  fake.context = {
    entities: [entity('SEK'), entity('NOK'), entity('CHF', true)],
    defaultEntityId: 'SEK',
    baseCurrency: 'SEK',
    currencies: ['SEK', 'NOK', 'EUR', 'USD', 'GBP'],
  };
  fake.table = {
    base: 'SEK',
    day: '2026-12-20',
    rateType: 'spot',
    rates: {
      EUR: { rate: '11.25', day: '2026-12-19', source: 'manual', stale: false },
      USD: { rate: '10.5', day: '2026-11-01', source: 'ecb', stale: true },
    },
    missing: ['GBP'],
  };
  fake.rates = [
    stored({ day: '2026-12-03' }),
    stored({ day: '2026-12-02', base: 'USD', note: 'from the bank' }),
    stored({ day: '2026-12-01', base: 'GBP' }),
  ];
  fake.pageSize = 2;
  fake.refusals = {};
  fake.broken = new Set();
  fake.calls = [];
  fake.held = {};
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const section = (name: 'used-currencies' | 'today-rates' | 'hand-rates') => {
  const found = host.querySelector<HTMLElement>(`[data-slot="${name}"]`);
  if (!found) throw new Error(`no section ${name}`);
  return found;
};
const stateOf = (name: Parameters<typeof section>[0]) =>
  section(name).querySelector('[data-slot="page-state"]')?.getAttribute('data-state');
const drawer = () => document.querySelector<HTMLElement>('[data-slot="sheet-content"]');
const dialog = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
const made = (name: string) => fake.calls.filter((c) => c.name === name).map((c) => c.input);
const order = () =>
  [...section('used-currencies').querySelectorAll<HTMLElement>('[data-currency]')].map(
    (r) => r.dataset.currency,
  );
const currencyRow = (code: string) =>
  section('used-currencies').querySelector<HTMLElement>(`[data-currency="${code}"]`);
const action = (code: string, name: string) => {
  const found = currencyRow(code)?.querySelector<HTMLElement>(`[data-action="${name}"]`);
  if (!found) throw new Error(`no ${name} of ${code}`);
  return found;
};

function button(name: string, within: ParentNode | null = document): HTMLButtonElement {
  const found = [...(within?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}

async function click(element: HTMLElement) {
  element.focus();
  await act(async () => element.click());
  await settle();
}

async function type(input: Element | null | undefined, value: string) {
  if (!input) throw new Error('no control');
  const proto = input instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set;
  await act(async () => {
    set?.call(input, value);
    input.dispatchEvent(
      new Event(proto === HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  });
  await settle();
}

const control = (name: string) => drawer()?.querySelector(`[name="${name}"]`);
const errorAt = (name: string) => {
  const ids = control(name)?.getAttribute('aria-describedby')?.split(' ') ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent).join(' ');
};
const filter = (side: 'base' | 'quote') =>
  section('hand-rates').querySelector(`[name="filter-${side}"]`);
const save = () => click(button(en.common.save, drawer()));

async function fill(base: string, quote: string, day: string, value: string) {
  await type(control('base'), base);
  await type(control('quote'), quote);
  await type(control('day'), day);
  await type(control('rate'), value);
}

describe('who may open the page', () => {
  it.each([
    ['without the feature', { features: ['core', 'money.entities'] }],
    ['without the grant', { grants: { customize: false } }],
  ])('is the not-found page %s, with no data call', async (_name, over) => {
    fake.me = meOf(over);
    await mount();
    expect(host.textContent).toContain('Page not found');
    expect(fake.calls.filter((c) => c.name.startsWith('money.'))).toEqual([]);
  });

  it('loads nothing in loadData either', async () => {
    const { loadData } = await import('../src/views/settings/currencies');
    const { queryClient } = await import('../src/api');
    await loadData(meOf({ grants: { customize: false } }) as never, queryClient);
    expect(fake.calls).toEqual([]);
  });

  it('works without money.entities, saying what the rates are kept against', async () => {
    fake.me = meOf({ features: ['core', 'money.currencies'] });
    fake.context = { entities: [], defaultEntityId: null, baseCurrency: 'USD', currencies: [] };
    await mount();
    expect(host.querySelector('[data-slot="base-line"]')?.textContent).toBe(
      'Rates are kept against USD',
    );
    expect(made('money.entities.list')).toEqual([]);
    expect(stateOf('used-currencies')).toBe('ready');
  });

  it('does not say it when there is a default company', async () => {
    await mount();
    expect(host.querySelector('[data-slot="base-line"]')).toBeNull();
  });
});

describe('each section has its own states', () => {
  it.each([
    ['money.currencies.list', 'used-currencies', cur.loadFailed],
    ['money.context', 'used-currencies', cur.loadFailed],
    ['money.rates.table', 'today-rates', text.todayFailed],
    ['money.rates.list', 'hand-rates', text.listFailed],
  ] as const)('%s failing leaves the other sections', async (call, name, message) => {
    fake.broken.add(call);
    await mount();
    expect(stateOf(name)).toBe('error');
    expect(section(name).textContent).toContain(message);
    expect(host.textContent).not.toContain('server words');
    for (const other of ['used-currencies', 'today-rates', 'hand-rates'] as const) {
      if (other !== name) expect(stateOf(other), other).toBe('ready');
    }
    fake.broken.clear();
    await click(button(en.common.tryAgain, section(name)));
    expect(stateOf(name)).toBe('ready');
  });

  it('shows loading while each list is read', async () => {
    const never = new Promise<void>(() => {});
    fake.held = {
      'money.currencies.list': never,
      'money.rates.table': never,
      'money.rates.list': never,
    };
    await mount();
    for (const name of ['used-currencies', 'today-rates', 'hand-rates'] as const) {
      expect(stateOf(name), name).toBe('loading');
    }
  });

  it('says when there is nothing', async () => {
    fake.enabled = [];
    fake.context = { entities: [], defaultEntityId: null, baseCurrency: 'USD', currencies: [] };
    fake.table = { base: 'USD', day: '2026-12-20', rateType: 'spot', rates: {}, missing: [] };
    fake.rates = [];
    await mount();
    expect(section('used-currencies').textContent).toContain(cur.empty);
    expect(stateOf('today-rates')).toBe('empty');
    expect(section('today-rates').textContent).toContain(text.todayEmpty);
    expect(section('hand-rates').textContent).toContain(text.handEmpty);
    await type(filter('base'), 'EUR');
    expect(section('hand-rates').textContent).toContain(text.noMatch);
  });
});

describe('the currencies in use', () => {
  it('lists the bases as always usable, without a remove, and the list in its order', async () => {
    fake.enabled = ['EUR', 'NOK'];
    await mount();
    // SEK is a base outside the list; NOK is in it; the archived company's CHF is neither.
    expect(order()).toEqual(['SEK', 'EUR', 'NOK']);
    expect(currencyRow('SEK')?.querySelectorAll('button')).toHaveLength(0);
    expect(currencyRow('SEK')?.textContent).toContain(cur.alwaysUsable);
    expect(currencyRow('NOK')?.textContent).toContain(cur.alwaysUsable);
    expect(currencyRow('NOK')?.querySelector('[data-action="remove"]')).toBeNull();
    expect(action('EUR', 'remove').getAttribute('aria-label')).toBe('Remove: Euro (EUR)');
    expect(action('EUR', 'up').getAttribute('aria-disabled')).toBe('true');
    expect(action('NOK', 'down').getAttribute('aria-disabled')).toBe('true');
  });

  it('adds, moves and removes by sending the whole list in order, as money changes', async () => {
    await mount();
    await type(section('used-currencies').querySelector('[name="currency"]'), 'JPY');
    await click(button(cur.add, section('used-currencies')));
    await click(action('GBP', 'up'));
    await click(action('EUR', 'down'));
    await click(action('USD', 'remove'));
    expect(made('money.currencies.set')).toEqual([
      { codes: ['EUR', 'USD', 'GBP', 'JPY'] },
      { codes: ['EUR', 'GBP', 'USD', 'JPY'] },
      { codes: ['GBP', 'EUR', 'USD', 'JPY'] },
      { codes: ['GBP', 'EUR', 'JPY'] },
    ]);
    expect(order().slice(-3)).toEqual(['GBP', 'EUR', 'JPY']);
    expect(mutationKeys()).toEqual(['money', 'money', 'money', 'money']);
    // The page's lists are read again after the change.
    expect(made('money.rates.table').length).toBeGreaterThan(1);
  });

  it('puts two quick moves on the newest list, one call at a time', async () => {
    await mount();
    let release = () => {};
    fake.held['money.currencies.set'] = new Promise<void>((resolve) => {
      release = resolve;
    });
    await click(action('GBP', 'up'));
    await click(action('GBP', 'up'));
    // Both are drawn, only the first is under way.
    expect(order().slice(-3)).toEqual(['GBP', 'EUR', 'USD']);
    expect(made('money.currencies.set')).toHaveLength(1);
    await act(async () => release());
    await settle();
    expect(made('money.currencies.set')).toEqual([
      { codes: ['EUR', 'GBP', 'USD'] },
      { codes: ['GBP', 'EUR', 'USD'] },
    ]);
    expect(fake.enabled).toEqual(['GBP', 'EUR', 'USD']);
    expect(order().slice(-3)).toEqual(['GBP', 'EUR', 'USD']);
  });

  it('keeps what another person added meanwhile', async () => {
    await mount();
    fake.enabled.push('DKK');
    await click(action('USD', 'remove'));
    expect(made('money.currencies.set')).toEqual([{ codes: ['EUR', 'GBP', 'DKK'] }]);
    expect(order()).toContain('DKK');
  });

  it("keeps the focus on the moved row's button, the other one at an end", async () => {
    await mount();
    await click(action('GBP', 'up'));
    expect(document.activeElement).toBe(action('GBP', 'up'));
    await click(action('GBP', 'up'));
    expect(document.activeElement).toBe(action('GBP', 'down'));
    await click(action('GBP', 'remove'));
    expect(document.activeElement).toBe(action('EUR', 'remove'));
  });

  it.each([
    ['too_many', 'codes', cur.errors.too_many],
    ['unknown_currency', 'codes.0', cur.errors.unknown_currency],
    ['duplicate', 'codes.1', cur.errors.duplicate],
    ['something_new', 'codes', text.errors.general],
  ])('says %s in our words and shows the stored list again', async (code, path, message) => {
    await mount();
    fake.refusals['money.currencies.set'] = validation(path, code);
    await click(action('GBP', 'up'));
    expect(section('used-currencies').textContent).toContain(message);
    expect(host.textContent).not.toContain('server words');
    expect(order().slice(-3)).toEqual(['EUR', 'USD', 'GBP']);
  });
});

describe('a change of the list that fails', () => {
  it('is not left drawn when the list cannot be read again either', async () => {
    await mount();
    fake.broken.add('money.currencies.list');
    await click(action('GBP', 'up'));
    expect(section('used-currencies').textContent).toContain(text.errors.general);
    expect(made('money.currencies.set')).toEqual([]);
    expect(order().slice(-3)).toEqual(['EUR', 'USD', 'GBP']);
  });
});

// `me` names somebody else (they signed in in another tab) while a call of the first is under way.
describe('a change of the first person once somebody else is signed in', () => {
  /** Holds the next calls of `name`; the returned function lets them go. */
  function hold(name: string) {
    let release = () => {};
    fake.held[name] = new Promise<void>((resolve) => {
      release = resolve;
    });
    return () => act(async () => release());
  }
  async function secondSignsIn() {
    const { queryClient } = await import('../src/api');
    fake.me = meOf({ user: { id: 'u2', email: 'b@b.c', name: 'B' } });
    await act(async () => {
      queryClient.setQueryData(['me'], structuredClone(fake.me) as never);
    });
    return queryClient;
  }

  it('is not sent when the list it starts from was still being read', async () => {
    await mount();
    const release = hold('money.currencies.list');
    await click(action('GBP', 'up'));
    // A second change waits for the first.
    await click(action('GBP', 'up'));
    await secondSignsIn();
    await release();
    await settle();
    expect(made('money.currencies.set')).toEqual([]);
    expect(fake.enabled).toEqual(['EUR', 'USD', 'GBP']);
  });

  it('puts its late answer nowhere', async () => {
    await mount();
    const release = hold('money.currencies.set');
    await click(action('GBP', 'up'));
    expect(made('money.currencies.set')).toHaveLength(1);
    // The second gets no answer of their own: what stands in the cache would be the first's.
    fake.broken.add('money.currencies.list');
    const queryClient = await secondSignsIn();
    await release();
    await settle();
    expect(fake.enabled).toEqual(['EUR', 'GBP', 'USD']);
    expect(queryClient.getQueryData(['money-settings', 'currencies'])).toBeUndefined();
  });

  it('is not sent when the rate it would replace was still being read', async () => {
    await mount();
    await click(button(text.add, section('hand-rates')));
    await fill('EUR', 'SEK', '2026-12-20', '11.30');
    const release = hold('money.rates.list');
    const read = made('money.rates.list').length;
    await save();
    expect(made('money.rates.list').length).toBe(read + 1);
    await secondSignsIn();
    await release();
    await settle();
    expect(made('money.rates.set')).toEqual([]);
  });
});

describe("today's rates", () => {
  const row = (code: string) =>
    section('today-rates').querySelector<HTMLElement>(`[data-row="${code}"]`);

  it('shows the rate, day, source, an old badge when stale and the missing ones', async () => {
    await mount();
    expect(row('EUR')?.textContent).toContain('1 EUR = 11.25 SEK');
    expect(row('EUR')?.textContent).toContain('Dec 19, 2026');
    expect(row('EUR')?.textContent).toContain(text.byHand);
    expect(row('EUR')?.textContent).not.toContain(text.old);
    expect(row('USD')?.textContent).toContain(text.ecb);
    expect(row('USD')?.textContent).toContain(text.old);
    expect(row('GBP')?.textContent).toContain(text.none);
  });

  it('opens the form with a missing currency and moves the focus to the result', async () => {
    await mount();
    await click(button(text.enter, row('GBP')));
    expect((control('base') as HTMLSelectElement).value).toBe('GBP');
    expect((control('quote') as HTMLSelectElement).value).toBe('SEK');
    await type(control('rate'), '13,4');
    await save();
    expect(made('money.rates.set')).toEqual([
      { base: 'GBP', quote: 'SEK', day: expect.any(String), rate: '13.4' },
    ]);
    expect(drawer()).toBeNull();
    expect(document.activeElement?.textContent).toBe('The rate from GBP to SEK was saved.');
  });
});

describe('the rates entered by hand', () => {
  const rows = () => [...section('hand-rates').querySelectorAll('[data-row]')];

  it('loads more with nextCursor, keeping the rows shown', async () => {
    await mount();
    expect(rows()).toHaveLength(2);
    await click(button(text.more, section('hand-rates')));
    expect(rows()).toHaveLength(3);
    expect(made('money.rates.list').at(-1)).toEqual({ cursor: '2' });
    expect(section('hand-rates').textContent).not.toContain(text.more);
  });

  it('keeps the rows when a next page fails, and starts again on a refused cursor', async () => {
    await mount();
    fake.refusals['money.rates.list'] = Object.assign(new Error('x'), { code: 'INTERNAL' });
    await click(button(text.more, section('hand-rates')));
    expect(rows()).toHaveLength(2);
    expect(section('hand-rates').textContent).toContain(text.moreFailed);
    fake.refusals['money.rates.list'] = validation('cursor', 'invalid_cursor');
    await click(button(text.more, section('hand-rates')));
    expect(section('hand-rates').textContent).toContain(text.errors.invalid_cursor);
    expect(made('money.rates.list').at(-1)).toEqual({});
    expect(rows()).toHaveLength(2);
  });

  it('sends both filters to the server and starts a changed one without a cursor', async () => {
    await mount();
    await click(button(text.more, section('hand-rates')));
    await type(filter('base'), 'USD');
    expect(made('money.rates.list').at(-1)).toEqual({ base: 'USD' });
    await type(filter('quote'), 'SEK');
    expect(made('money.rates.list').at(-1)).toEqual({ base: 'USD', quote: 'SEK' });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]?.textContent).toContain('from the bank');
  });

  it('adds a rate, showing how it reads, and reads the lists again', async () => {
    await mount();
    const add = button(text.add, section('hand-rates'));
    await click(add);
    await fill('EUR', 'SEK', '2026-12-20', '11,30');
    expect(drawer()?.querySelector('[data-slot="rate-reads"]')?.textContent).toBe(
      '1 EUR = 11.30 SEK',
    );
    await type(control('note'), 'our bank');
    await save();
    expect(made('money.rates.set')).toEqual([
      { base: 'EUR', quote: 'SEK', day: '2026-12-20', rate: '11.30', note: 'our bank' },
    ]);
    expect(mutationKeys()).toEqual(['money']);
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(add);
    expect(rows()[0]?.textContent).toContain('1 EUR = 11.30 SEK');
    expect(made('money.rates.table').length).toBeGreaterThan(1);
  });

  describe('for a day that has a rate already', () => {
    const exists = () => drawer()?.querySelector('[data-slot="rate-exists"]')?.textContent;
    const noteField = () => control('note') as HTMLInputElement;
    /** The pair and day of the rate with the note "from the bank". */
    const again = () => fill('USD', 'SEK', '2026-12-02', '10.75');
    const START = '1 USD = 11.25 SEK';

    it('says which one and that saving replaces it, and keeps its note', async () => {
      await mount();
      await click(button(text.add, section('hand-rates')));
      await fill('USD', 'SEK', '2026-12-05', '10.75');
      expect(exists()).toBe('');
      await type(control('day'), '2026-12-02');
      expect(exists()).toBe(`There is already a rate for this day: ${START}. Saving replaces it.`);
      expect(noteField().value).toBe('from the bank');
      await save();
      expect(made('money.rates.set')).toEqual([
        { base: 'USD', quote: 'SEK', day: '2026-12-02', rate: '10.75', note: 'from the bank' },
      ]);
      expect(drawer()).toBeNull();
    });

    it('follows the day while the note is untouched, and never replaces a typed one', async () => {
      await mount();
      await click(button(text.add, section('hand-rates')));
      await again();
      expect(noteField().value).toBe('from the bank');
      await type(control('day'), '2026-12-05');
      expect(noteField().value).toBe('');
      await type(noteField(), 'mine');
      await type(control('day'), '2026-12-02');
      expect(noteField().value).toBe('mine');
      await save();
      expect(made('money.rates.set').at(-1)).toMatchObject({ day: '2026-12-02', note: 'mine' });
    });

    it('clears the note that the person emptied', async () => {
      await mount();
      await click(button(text.add, section('hand-rates')));
      await again();
      await type(noteField(), '');
      expect(noteField().value).toBe('');
      await save();
      expect(made('money.rates.set').at(-1)).toMatchObject({ day: '2026-12-02', note: '' });
    });

    it('sends no note for a new rate without one, also when one was typed and taken out', async () => {
      await mount();
      await click(button(text.add, section('hand-rates')));
      await fill('USD', 'SEK', '2026-12-05', '10.75');
      await type(noteField(), 'x');
      await type(noteField(), '');
      await save();
      expect(made('money.rates.set')).toEqual([
        { base: 'USD', quote: 'SEK', day: '2026-12-05', rate: '10.75' },
      ]);
    });

    it('does not replace a rate that it has not shown: it shows it and asks for a second save', async () => {
      await mount();
      await click(button(text.add, section('hand-rates')));
      await fill('USD', 'SEK', '2026-12-05', '10.75');
      // Someone else enters it meanwhile.
      fake.rates.unshift(stored({ base: 'USD', day: '2026-12-05', rate: '9.5', note: 'theirs' }));
      await save();
      expect(made('money.rates.set')).toEqual([]);
      expect(drawer()?.textContent).toContain(text.notShown);
      expect(exists()).toContain('1 USD = 9.5 SEK');
      await save();
      expect(made('money.rates.set')).toEqual([
        { base: 'USD', quote: 'SEK', day: '2026-12-05', rate: '10.75', note: 'theirs' },
      ]);
    });

    it('shows the note of another rate after one was emptied, so that it is not erased unseen', async () => {
      await mount();
      await click(button(text.add, section('hand-rates')));
      await fill('USD', 'SEK', '2026-12-05', '10.75');
      await type(noteField(), 'x');
      await type(noteField(), '');
      await type(control('day'), '2026-12-02');
      expect(noteField().value).toBe('from the bank');
      await save();
      expect(made('money.rates.set').at(-1)).toMatchObject({ note: 'from the bank' });
    });

    it('shows the note of a rate that appeared meanwhile, also after one was emptied', async () => {
      await mount();
      await click(button(text.add, section('hand-rates')));
      await fill('USD', 'SEK', '2026-12-05', '10.75');
      await type(noteField(), 'x');
      await type(noteField(), '');
      fake.rates.unshift(stored({ base: 'USD', day: '2026-12-05', rate: '9.5', note: 'theirs' }));
      await save();
      expect(noteField().value).toBe('theirs');
      await save();
      expect(made('money.rates.set')).toEqual([
        { base: 'USD', quote: 'SEK', day: '2026-12-05', rate: '10.75', note: 'theirs' },
      ]);
    });

    it('writes nothing when it cannot read whether there is one', async () => {
      await mount();
      await click(button(text.add, section('hand-rates')));
      await again();
      fake.broken.add('money.rates.list');
      await save();
      expect(made('money.rates.set')).toEqual([]);
      expect(drawer()?.textContent).toContain(text.errors.general);
      fake.broken.clear();
      await save();
      expect(made('money.rates.set').at(-1)).toMatchObject({ note: 'from the bank' });
    });

    it('asks nothing for a pair or day that can have none; the server refuses those', async () => {
      await mount();
      await click(button(text.add, section('hand-rates')));
      const before = made('money.rates.list').length;
      await fill('SEK', 'SEK', '2026-12-02', '1.5');
      await fill('USD', 'SEK', '0202-12-02', '1.5');
      await save();
      expect(made('money.rates.list').slice(before)).not.toContainEqual(
        expect.objectContaining({ from: '0202-12-02' }),
      );
      expect(made('money.rates.list').slice(before)).not.toContainEqual(
        expect.objectContaining({ base: 'SEK' }),
      );
      expect(made('money.rates.set')).toHaveLength(1);
    });
  });

  it('asks about an ambiguous rate and refuses letters without a call', async () => {
    await mount();
    await click(button(text.add, section('hand-rates')));
    await fill('EUR', 'SEK', '2026-12-20', '1,234');
    await save();
    expect(errorAt('rate')).toContain(text.errors.ambiguous);
    await type(control('rate'), '');
    await save();
    expect(errorAt('rate')).toContain(text.errors.invalid_rate);
    // Looking at the field again does not take the refusal away.
    await act(async () => {
      (control('rate') as HTMLElement).focus();
      (control('note') as HTMLElement).focus();
    });
    expect(errorAt('rate')).toContain(text.errors.invalid_rate);
    await type(control('rate'), 'abc');
    await save();
    expect(errorAt('rate')).toContain(text.errors.invalid_rate);
    expect(made('money.rates.set')).toEqual([]);
  });

  it.each([
    ['base', 'unknown_currency'],
    ['quote', 'unknown_currency'],
    ['quote', 'same_currency'],
    ['day', 'invalid_day'],
    ['rate', 'invalid_rate'],
    ['note', 'too_long'],
    ['note', 'invalid_value'],
  ] as const)('says %s %s at its field and keeps what was typed', async (path, code) => {
    await mount();
    await click(button(text.add, section('hand-rates')));
    await fill('EUR', 'SEK', '2026-12-20', '11.5');
    fake.refusals['money.rates.set'] = validation(path, code);
    await save();
    expect(errorAt(path)).toContain(text.errors[code]);
    expect((control('rate') as HTMLInputElement).value).toBe('11.5');
    expect(drawer()?.textContent).not.toContain('server words');
  });

  it.each([
    ['invalid_value', validation('limit', 'invalid_value'), text.errors.invalid_value],
    ['another code', validation('rateType', 'invalid_rate_type'), text.errors.general],
    ['no code', new Error('server words'), text.errors.general],
  ])('says %s above the buttons', async (_name, failure, message) => {
    await mount();
    await click(button(text.add, section('hand-rates')));
    await fill('EUR', 'SEK', '2026-12-20', '11.5');
    fake.refusals['money.rates.set'] = failure;
    await save();
    expect(drawer()?.textContent).toContain(message);
    expect(drawer()?.textContent).not.toContain('server words');
  });

  it('asks before removing, keeps the question open on a refusal, then removes', async () => {
    await mount();
    await click(button(text.remove, rows()[0] as HTMLElement));
    expect(dialog()?.textContent).toContain('1 EUR = 11.25 SEK');
    expect(made('money.rates.remove')).toEqual([]);
    fake.refusals['money.rates.remove'] = Object.assign(new Error('server words'), {
      code: 'NOT_FOUND',
    });
    await click(button(text.remove, dialog()));
    expect(dialog()?.textContent).toContain(text.errors.general);
    expect(dialog()?.textContent).not.toContain('server words');
    await click(button(text.remove, dialog()));
    expect(made('money.rates.remove').at(-1)).toEqual({
      rateType: 'spot',
      base: 'EUR',
      quote: 'SEK',
      day: '2026-12-03',
    });
    expect(dialog()).toBeNull();
    expect(rows()[0]?.textContent).toContain('1 USD = 11.25 SEK');
    expect(document.activeElement?.textContent).toBe('The rate from EUR to SEK was removed.');
  });

  it('keeps the question open while it is removed, so a refusal is always read', async () => {
    await mount();
    await click(button(text.remove, rows()[0] as HTMLElement));
    let release = () => {};
    fake.held['money.rates.remove'] = new Promise<void>((resolve) => {
      release = resolve;
    });
    fake.refusals['money.rates.remove'] = Object.assign(new Error('x'), { code: 'INTERNAL' });
    await click(button(text.remove, dialog()));
    const cancel = button(en.common.cancel, dialog());
    expect(cancel.getAttribute('aria-disabled')).toBe('true');
    await click(cancel);
    expect(dialog()).not.toBeNull();
    await act(async () => release());
    await settle();
    expect(dialog()?.textContent).toContain(text.errors.general);
    await click(button(en.common.cancel, dialog()));
    expect(dialog()).toBeNull();
  });

  it('puts the focus at the list when the row went while the question was open', async () => {
    await mount();
    await click(button(text.remove, rows()[0] as HTMLElement));
    fake.rates.shift();
    fake.refusals['money.rates.remove'] = Object.assign(new Error('x'), { code: 'NOT_FOUND' });
    await click(button(text.remove, dialog()));
    await click(button(en.common.cancel, dialog()));
    expect(dialog()).toBeNull();
    expect(section('hand-rates').contains(document.activeElement)).toBe(true);
  });

  it('gives the focus back to the opener when the question is cancelled', async () => {
    await mount();
    const opener = button(text.remove, rows()[0] as HTMLElement);
    await click(opener);
    await click(button(en.common.cancel, dialog()));
    expect(document.activeElement).toBe(opener);
  });
});
