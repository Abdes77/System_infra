// The legal-entities page (`/settings/legal-entities`, TUI06S02a) against a fake API: each state of the page,
// who is refused, adding, editing with only what changed, the version conflict, the text of each
// refusal at its field, the row actions and the focus after a drawer or dialog closes. The catalog
// is the real English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  me: null as unknown,
  list: null as unknown,
  /** What the next call of a procedure fails with, by name; taken once. */
  refusals: {} as Record<string, unknown>,
  /** Calls made, with their input. */
  calls: [] as { name: string; input: unknown }[],
  held: null as Promise<void> | null,
  /** Run when a procedure is called, before it answers. */
  onCall: null as ((name: string) => void) | null,
}));

function fakeApi(): unknown {
  const answer = async (name: string, input: unknown): Promise<unknown> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    fake.calls.push({ name, input });
    fake.onCall?.(name);
    if (name === 'me.get') return structuredClone(fake.me);
    if (fake.held) await fake.held;
    const refusal = fake.refusals[name];
    if (refusal) {
      delete fake.refusals[name];
      throw refusal;
    }
    if (name === 'money.entities.list') return structuredClone(fake.list);
    const { entities } = fake.list as { entities: Entity[] };
    const data = input as Partial<Entity> & { patch?: Partial<Entity>; archived?: boolean };
    if (name === 'money.entities.create') {
      const added = entity({ ...data, id: 'new', isDefault: entities.length === 0 });
      entities.push(added);
      return added;
    }
    const found = entities.find((e) => e.id === data.id) as Entity;
    if (name === 'money.entities.update') Object.assign(found, data.patch);
    if (name === 'money.entities.setArchived')
      found.archivedAt = data.archived ? '2026-01-01T00:00:00.000Z' : null;
    if (name === 'money.entities.setDefault')
      for (const e of entities) e.isDefault = e.id === data.id;
    found.version += 1;
    return structuredClone(found);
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

type Entity = Record<string, unknown> & {
  id: string;
  code: string;
  name: string;
  version: number;
  isDefault: boolean;
  archivedAt: string | null;
};

const entity = (over: Record<string, unknown> = {}): Entity => ({
  id: 'e1',
  code: 'ACME',
  name: 'Acme AB',
  legalName: '',
  country: 'SE',
  registrationNumber: '',
  vatNumber: '',
  address: {},
  baseCurrency: 'SEK',
  rateType: 'spot',
  fiscalYearStartMonth: 1,
  timeZone: 'UTC',
  isDefault: true,
  archivedAt: null,
  currencyLockedAt: null,
  version: 3,
  ...over,
});
const second = (over: Record<string, unknown> = {}) =>
  entity({ id: 'e2', code: 'BETA', name: 'Beta Ltd', country: 'GB', isDefault: false, ...over });

const meOf = (over: Record<string, unknown> = {}) => ({
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: { customize: true },
  features: ['core', 'money.entities'],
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
const conflict = (reason: string) =>
  Object.assign(new Error('server words'), { code: 'CONFLICT', data: { reason } });

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const text = en.money.entities;
const errors = text.errors as Record<string, string>;

/** The key of every mutation that ran on the client the page takes from its context. */
let mutationKeys: () => unknown[];
let host: HTMLElement;
let root: Root;

async function settle(n = 6) {
  for (let i = 0; i < n; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

async function mount() {
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const { EntitiesPage } = await import('../src/views/settings/legal-entities');
  const { queryClient, meQuery } = await import('../src/api');
  queryClient.clear();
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
        createElement(QueryClientProvider, { client }, createElement(EntitiesPage)),
      ),
    ),
  );
  await settle();
}

beforeEach(() => {
  fake.me = meOf();
  fake.list = { entities: [entity(), second()], limit: 5 };
  fake.refusals = {};
  fake.calls = [];
  fake.held = null;
  fake.onCall = null;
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

const drawer = () => document.querySelector<HTMLElement>('[data-slot="sheet-content"]');
const dialog = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
const row = (code: string) => host.querySelector<HTMLElement>(`[data-entity="${code}"]`);
const made = (name: string) => fake.calls.filter((c) => c.name === name).map((c) => c.input);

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

const control = <T extends HTMLElement = HTMLInputElement>(name: string) => {
  const found = drawer()?.querySelector<T>(`[name="${name}"]`);
  if (!found) throw new Error(`no field ${name}`);
  return found;
};

async function type(name: string, value: string) {
  const input = control<HTMLInputElement | HTMLSelectElement>(name);
  const proto = input instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set;
  await act(async () => {
    set?.call(input, value);
    input.dispatchEvent(
      new Event(proto === HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  });
}

const save = () => click(button(en.common.save, drawer()));

/** The text of the refusal described by a field. */
const errorAt = (name: string) => {
  const ids = control(name).getAttribute('aria-describedby')?.split(' ') ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent).join(' ');
};

const edit = (code = 'ACME') => click(button(text.edit, row(code)));

describe('the states of the page', () => {
  it('shows the companies with their country, currency and badges', async () => {
    await mount();
    expect(row('ACME')?.textContent).toContain('Acme AB');
    expect(row('ACME')?.textContent).toContain('Sweden');
    expect(row('ACME')?.textContent).toContain('Swedish Krona (SEK)');
    expect(row('ACME')?.textContent).toContain(text.default);
    expect(row('BETA')?.textContent).not.toContain(text.default);
  });

  it('shows loading, then an error with "Try again" that loads', async () => {
    let release = () => {};
    fake.held = new Promise<void>((r) => {
      release = r;
    });
    fake.refusals['money.entities.list'] = new Error('boom');
    await mount();
    expect(host.querySelector('[data-state="loading"]')).not.toBeNull();
    await act(async () => release());
    await settle();
    expect(host.textContent).toContain(text.loadFailed);
    expect(host.textContent).not.toContain('boom');
    await click(button('Try again', host));
    expect(row('ACME')).not.toBeNull();
  });

  it('shows one sentence and "Add your company" without a company, and keeps the focus', async () => {
    fake.list = { entities: [], limit: 5 };
    await mount();
    expect(host.textContent).toContain(text.empty);
    const add = button(text.addFirst, host);
    await click(add);
    await type('name', 'First');
    await type('code', 'ONE');
    await type('baseCurrency', 'EUR');
    await save();
    expect(row('ONE')).not.toBeNull();
    expect(document.activeElement?.textContent).toBe(text.add);
  });

  it.each([
    ['a member without customize', meOf({ grants: { customize: false } })],
    ['a workspace without the feature', meOf({ features: ['core'] })],
  ])('answers %s with not found and no data call', async (_name, me) => {
    fake.me = me;
    await mount();
    expect(host.textContent).toContain('Page not found');
    expect(made('money.entities.list')).toEqual([]);
    const { loadData } = await import('../src/views/settings/legal-entities');
    const { queryClient } = await import('../src/api');
    await loadData(me as never, queryClient);
    expect(made('money.entities.list')).toEqual([]);
  });

  it('shows archived companies last, and only with the switch', async () => {
    fake.list = {
      entities: [second({ archivedAt: '2026-01-01T00:00:00.000Z' }), entity()],
      limit: 5,
    };
    await mount();
    expect(row('BETA')).toBeNull();
    await click(host.querySelector<HTMLElement>('[role="switch"]') as HTMLElement);
    const codes = [...host.querySelectorAll('[data-entity]')].map((e) =>
      e.getAttribute('data-entity'),
    );
    expect(codes).toEqual(['ACME', 'BETA']);
    expect(row('BETA')?.textContent).toContain(text.archived);
    await click(button(text.restore, row('BETA')));
    expect(made('money.entities.setArchived')).toEqual([{ id: 'e2', archived: false }]);
    expect(document.activeElement?.textContent).toContain('Beta Ltd was restored.');
  });

  it('draws cards on a phone', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as never,
    );
    await mount();
    expect(host.querySelector('table')).toBeNull();
    expect(row('ACME')?.tagName).toBe('LI');
    expect(row('ACME')?.textContent).toContain('Sweden');
    expect(row('ACME')?.textContent).toContain(text.default);
  });
});

describe('adding and editing', () => {
  it('adds a company with its members', async () => {
    await mount();
    await click(button(text.add, host));
    await type('name', 'Gamma');
    await type('code', 'GAM');
    await type('city', 'Oslo');
    await type('country', 'NO');
    await type('baseCurrency', 'NOK');
    await type('fiscalYearStartMonth', '4');
    await type('timeZone', 'Europe/Oslo');
    await save();
    // The runtime refreshes its amounts after a mutation named so (`watchMoneyChanges`).
    expect(mutationKeys()).toEqual(['money']);
    expect(made('money.entities.create')).toEqual([
      {
        code: 'GAM',
        name: 'Gamma',
        baseCurrency: 'NOK',
        legalName: '',
        country: 'NO',
        registrationNumber: '',
        vatNumber: '',
        address: { city: 'Oslo' },
        fiscalYearStartMonth: 4,
        timeZone: 'Europe/Oslo',
      },
    ]);
    expect(drawer()).toBeNull();
    expect(row('GAM')).not.toBeNull();
    expect(host.textContent).toContain('Gamma was added.');
  });

  it('asks for name, code and currency before it calls', async () => {
    await mount();
    await click(button(text.add, host));
    await save();
    expect(errorAt('name')).toBe(errors.required);
    expect(errorAt('code')).toBe(errors.required);
    expect(errorAt('baseCurrency')).toBe(errors.required);
    expect(made('money.entities.create')).toEqual([]);
  });

  it("names countries, currencies and months in the reader's language", async () => {
    await mount();
    await click(button(text.add, host));
    expect(control('country').textContent).toContain('Sweden');
    expect(control('baseCurrency').textContent).toContain('Swedish Krona');
    expect(control('fiscalYearStartMonth').textContent).toContain('January');
  });

  it('sends only the change and the expectedVersion, and gives the focus back', async () => {
    await mount();
    const opener = button(text.edit, row('ACME'));
    await click(opener);
    await type('legalName', 'Acme Aktiebolag');
    await type('line1', 'Street 1');
    await save();
    expect(made('money.entities.update')).toEqual([
      {
        id: 'e1',
        expectedVersion: 3,
        patch: { legalName: 'Acme Aktiebolag', address: { line1: 'Street 1' } },
      },
    ]);
    expect(drawer()).toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toBe(`${text.edit}: Acme AB`);
  });

  it('closes without a call when nothing changed, and gives the focus back', async () => {
    await mount();
    await edit();
    await save();
    expect(made('money.entities.update')).toEqual([]);
    expect(drawer()).toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toBe(`${text.edit}: Acme AB`);
  });

  it('shows a locked currency as text with the reason and never sends it', async () => {
    fake.list = {
      entities: [entity({ currencyLockedAt: '2026-01-01T00:00:00.000Z' })],
      limit: 5,
    };
    await mount();
    await edit();
    expect(drawer()?.querySelector('[name="baseCurrency"]')).toBeNull();
    expect(drawer()?.textContent).toContain(text.currencyLocked);
    expect(drawer()?.textContent).toContain('Swedish Krona');
  });

  it('keeps what was typed at a version conflict, shows the stored value and sends the new version', async () => {
    await mount();
    await edit();
    await type('name', 'Mine');
    fake.refusals['money.entities.update'] = conflict('version');
    fake.onCall = (name) => {
      if (name !== 'money.entities.update') return;
      fake.onCall = null;
      const first = (fake.list as { entities: Entity[] }).entities[0] as Entity;
      Object.assign(first, { name: 'Theirs', legalName: 'Theirs AB', version: 4 });
    };
    await save();
    expect(drawer()?.textContent).toContain(text.changed);
    expect(control('name').value).toBe('Mine');
    // What was not typed takes the newer value, so saving does not undo it.
    expect(control('legalName').value).toBe('Theirs AB');
    expect(drawer()?.querySelector('[data-stored="name"]')?.textContent).toBe('Now saved: Theirs');
    expect(drawer()?.querySelector('[data-stored="legalName"]')).toBeNull();
    await save();
    expect(made('money.entities.update').at(-1)).toEqual({
      id: 'e1',
      expectedVersion: 4,
      patch: { name: 'Mine' },
    });
    expect(drawer()).toBeNull();
  });

  it('takes the newer value of a field that was typed in and put back as it was', async () => {
    await mount();
    await edit();
    await type('name', 'Mine');
    await type('legalName', 'x');
    await type('legalName', '');
    fake.refusals['money.entities.update'] = conflict('version');
    fake.onCall = (name) => {
      if (name !== 'money.entities.update') return;
      fake.onCall = null;
      const first = (fake.list as { entities: Entity[] }).entities[0] as Entity;
      Object.assign(first, { legalName: 'Theirs AB', version: 4 });
    };
    await save();
    expect(control('legalName').value).toBe('Theirs AB');
    await save();
    expect(made('money.entities.update').at(-1)).toEqual({
      id: 'e1',
      expectedVersion: 4,
      patch: { name: 'Mine' },
    });
  });
});

describe('the text of each refusal', () => {
  it.each([
    ['code', conflict('code_taken'), 'code', 'code_taken'],
    ['code', validation('code', 'invalid_code'), 'code', 'invalid_code'],
    ['name', validation('name', 'too_long'), 'name', 'too_long'],
    ['legalName', validation('legalName', 'invalid_value'), 'legalName', 'invalid_value'],
    ['country', validation('country', 'invalid_country'), 'country', 'invalid_country'],
    ['country', validation('country', 'locked'), 'country', 'locked_country'],
    ['vatNumber', validation('vatNumber', 'invalid_vat_number'), 'vatNumber', 'invalid_vat_number'],
    [
      'baseCurrency',
      validation('baseCurrency', 'unknown_currency'),
      'baseCurrency',
      'unknown_currency',
    ],
    ['baseCurrency', validation('baseCurrency', 'locked'), 'baseCurrency', 'locked_baseCurrency'],
    ['timeZone', validation('timeZone', 'invalid_time_zone'), 'timeZone', 'invalid_time_zone'],
    [
      'month',
      validation('fiscalYearStartMonth', 'not_in_pack'),
      'fiscalYearStartMonth',
      'not_in_pack',
    ],
    ['address', validation('address.city', 'too_long'), 'city', 'too_long'],
  ])('stands at its field: %s %#', async (_label, error, name, key) => {
    await mount();
    await edit();
    await type('registrationNumber', '123');
    fake.refusals['money.entities.update'] = error;
    await save();
    expect(errorAt(name)).toBe(errors[key]);
    expect(control(name).getAttribute('aria-invalid')).toBe('true');
    expect(control('registrationNumber').value).toBe('123');
    expect(document.body.textContent).not.toContain('server words');
  });

  it.each([
    ['too_many', validation('entities', 'too_many'), 'You can have 5 companies.'],
    ['rate type', validation('rateType', 'invalid_rate_type'), errors.general],
    ['unknown code', validation('name', 'brand_new'), errors.general],
    ['not a refusal', new Error('server words'), errors.general],
  ])('stands above the footer: %s', async (_label, error, expected) => {
    await mount();
    await click(button(text.add, host));
    await type('name', 'Gamma');
    await type('code', 'GAM');
    await type('baseCurrency', 'NOK');
    fake.refusals['money.entities.create'] = error;
    await save();
    const alerts = [...(drawer()?.querySelectorAll('[role="alert"]') ?? [])];
    expect(alerts.map((a) => a.textContent)).toContain(expected);
    expect(control('name').value).toBe('Gamma');
  });
});

describe('the row actions', () => {
  it('makes a company the default at once and says so', async () => {
    await mount();
    await click(button(text.makeDefault, row('BETA')));
    expect(made('money.entities.setDefault')).toEqual([{ id: 'e2' }]);
    expect(mutationKeys()).toEqual(['money']);
    expect(row('BETA')?.textContent).toContain(text.default);
    expect(document.activeElement?.textContent).toBe('Beta Ltd is now the default company.');
  });

  it('asks before archiving; cancel gives the focus back', async () => {
    await mount();
    const opener = button(text.archive, row('BETA'));
    await click(opener);
    expect(dialog()?.textContent).toContain(text.archiveText);
    // A long name wraps with room between the lines.
    expect(dialog()?.querySelector('[data-slot="dialog-title"]')?.className).toContain(
      'leading-snug wrap-anywhere',
    );
    expect(made('money.entities.setArchived')).toEqual([]);
    await click(button(en.common.cancel, dialog()));
    expect(document.activeElement).toBe(opener);
    await click(opener);
    await click(button(text.archive, dialog()));
    expect(made('money.entities.setArchived')).toEqual([{ id: 'e2', archived: true }]);
    expect(row('BETA')).toBeNull();
    expect(document.activeElement?.textContent).toBe('Beta Ltd was archived.');
  });

  it('ignores every button of the rows while a change is under way', async () => {
    await mount();
    let release = () => {};
    fake.held = new Promise<void>((r) => {
      release = r;
    });
    await click(button(text.makeDefault, row('BETA')));
    for (const name of [text.edit, text.archive]) {
      const waiting = button(name, row('ACME'));
      expect(waiting.getAttribute('aria-disabled')).toBe('true');
      await click(waiting);
    }
    expect(drawer()).toBeNull();
    expect(dialog()).toBeNull();
    fake.held = null;
    await act(async () => release());
    await settle();
    await edit();
    expect(drawer()).not.toBeNull();
  });

  it('does not turn the pressed "Archive" into "Restore" while archived ones show', async () => {
    fake.list = {
      entities: [
        entity(),
        second(),
        entity({
          id: 'e3',
          code: 'OLD',
          isDefault: false,
          archivedAt: '2026-01-01T00:00:00.000Z',
        }),
      ],
      limit: 5,
    };
    await mount();
    await click(host.querySelector<HTMLElement>('[role="switch"]') as HTMLElement);
    const opener = button(text.archive, row('BETA'));
    await click(opener);
    await click(button(text.archive, dialog()));
    expect(button(text.restore, row('BETA'))).not.toBe(opener);
    expect(opener.isConnected).toBe(false);
    expect(document.activeElement?.textContent).toBe('Beta Ltd was archived.');
  });

  it.each([
    ['is_default', 'id', errors.is_default],
    ['archived', 'id', errors.archived],
    ['too_many', 'entities', 'You can have 5 companies.'],
    ['brand_new', 'id', errors.general],
  ])('says why it was refused: %s', async (code, path, expected) => {
    await mount();
    fake.refusals['money.entities.setDefault'] = validation(path, code);
    await click(button(text.makeDefault, row('BETA')));
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(expected);
    expect(document.body.textContent).not.toContain('server words');
  });
});
