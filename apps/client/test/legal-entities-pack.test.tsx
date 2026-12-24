// The country pack of each company (`/settings/legal-entities`, TUI06S03) against a fake API: the
// states, the dialog, what a new company takes from its country and what an applied pack fixes. The
// catalog is the real English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  me: null as unknown,
  list: null as unknown,
  /** The pack state of each company, by id. */
  status: {} as Record<string, Record<string, unknown>>,
  /** The company ids whose state cannot be read. */
  unreadable: new Set<string>(),
  defaults: {} as Record<string, unknown>,
  /** A country whose defaults answer waits. */
  slow: {} as Record<string, Promise<void>>,
  /** What `apply` records as installed. */
  parts: {} as Record<string, string>,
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
    if (name === 'money.packs.list') return structuredClone(PACKS);
    if (name === 'money.packs.status') {
      const id = (input as { legalEntityId: string }).legalEntityId;
      if (fake.unreadable.has(id)) throw new Error('boom');
      return structuredClone(fake.status[id]);
    }
    if (name === 'money.packs.defaults') {
      const { country } = input as { country: string };
      await fake.slow[country];
      return structuredClone(fake.defaults[country] ?? defaultsOf(null));
    }
    if (name === 'money.packs.apply') {
      const { legalEntityId } = input as { legalEntityId: string };
      Object.assign(fake.status[legalEntityId] as object, {
        status: 'ready',
        rowVersion: 1,
        applied: { version: '2026-02-01', parts: fake.parts, appliedAt: APPLIED_AT },
      });
      return { legalEntityId, parts: fake.parts };
    }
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
  features: ['core', 'money.entities', 'money.packs'],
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

const APPLIED_AT = '2026-03-10T12:00:00.000Z';
const PACKS = {
  packs: [
    {
      id: 'se',
      name: { en: 'Sweden rules' },
      countries: ['SE'],
      version: '2026-02-01',
      regime: 'eu_vat',
      engine: 'pack',
    },
  ],
};
const defaultsOf = (packId: string | null, over: Record<string, unknown> = {}) => ({
  packId,
  currency: null,
  timeZone: null,
  fiscalYearStartMonth: 1,
  allowedStartMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  locale: null,
  ...over,
});
const statusOf = (status: string, over: Record<string, unknown> = {}) => ({
  legalEntityId: 'e1',
  country: 'SE',
  packId: status === 'no_pack' || status === 'no_country' ? null : 'se',
  status,
  applied: null,
  latestVersion: status === 'no_pack' || status === 'no_country' ? null : '2026-02-01',
  rowVersion: 0,
  ...over,
});
const appliedAs = (version: string, parts: Record<string, string> = {}) => ({
  applied: { version, parts, appliedAt: APPLIED_AT },
  rowVersion: 2,
});

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const text = en.money.entities;
const pack = en.money.pack;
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
  fake.status = { e1: statusOf('not_applied'), e2: statusOf('no_pack') };
  fake.unreadable = new Set();
  fake.slow = {};
  fake.parts = {};
  fake.defaults = {
    SE: defaultsOf('se', {
      currency: 'SEK',
      timeZone: 'Europe/Stockholm',
      fiscalYearStartMonth: 7,
      allowedStartMonths: [1, 7],
    }),
    US: defaultsOf('us', { currency: 'USD', timeZone: 'America/New_York' }),
  };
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
const add = () => click(button(text.add, host));
const state = (code: string) => row(code)?.querySelector('[data-slot="pack-state"]') as HTMLElement;
const value = (name: string) => control<HTMLInputElement>(name).value;
const monthValues = () =>
  [...control<HTMLSelectElement>('fiscalYearStartMonth').options].map((o) => o.value);

describe('the state of each company', () => {
  it('shows applied, with name, version and day', async () => {
    fake.status.e1 = statusOf('ready', appliedAs('2026-02-01'));
    await mount();
    expect(state('ACME').textContent).toContain('Sweden rules');
    expect(state('ACME').textContent).toContain('version 2026-02-01');
    expect(state('ACME').textContent).toContain('Mar 10, 2026');
    expect(state('ACME').textContent).not.toContain('Parts');
    expect(state('ACME').querySelector('button')).toBeNull();
    expect(state('BETA').textContent).toBe(pack.noPack);
  });

  it('offers the update of an outdated one with the expected version of the row', async () => {
    fake.status.e1 = statusOf('outdated', appliedAs('2025-01-01'));
    await mount();
    await click(button('Update to 2026-02-01', state('ACME')));
    expect(dialog()?.textContent).toContain('Update the country rules of Acme AB?');
    await click(button(pack.updateNow, dialog()));
    expect(made('money.packs.apply')).toEqual([{ legalEntityId: 'e1', expectedVersion: 2 }]);
  });

  it('shows not applied with "Apply", and no country as the way to the country', async () => {
    fake.list = { entities: [entity(), second({ country: null })], limit: 5 };
    fake.status.e2 = statusOf('no_country', { country: null });
    await mount();
    expect(state('ACME').textContent).toContain(pack.notApplied);
    expect(button(pack.apply, state('ACME'))).toBeTruthy();
    await click(button(pack.noCountry, state('BETA')));
    expect(document.activeElement).toBe(control('country'));
    await type('country', 'SE');
    fake.status.e2 = statusOf('not_applied');
    await save();
    // The button is gone with the missing country, so the focus is on what happened.
    expect(state('BETA').textContent).toContain(pack.notApplied);
    expect(document.activeElement?.textContent).toBe('Beta Ltd was saved.');
  });

  it('shows archived companies their state without a button', async () => {
    const gone = { archivedAt: '2026-01-01T00:00:00.000Z' };
    fake.list = {
      entities: [entity(gone), second(gone), second({ ...gone, id: 'e3', code: 'C' })],
      limit: 5,
    };
    fake.status = {
      e1: statusOf('not_applied'),
      e2: statusOf('outdated', appliedAs('2025-01-01')),
      e3: statusOf('no_country'),
    };
    await mount();
    await click(host.querySelector<HTMLElement>('[role="switch"]') as HTMLElement);
    expect(state('ACME').textContent).toBe(pack.notApplied);
    expect(state('BETA').textContent).toContain('Update to 2026-02-01');
    expect(state('C').textContent).toBe(pack.noCountry);
    expect(host.querySelector('[data-slot="pack-state"] button')).toBeNull();
  });

  it('fails in its own row only, and "Try again" reads it and keeps the focus there', async () => {
    fake.unreadable.add('e1');
    await mount();
    expect(state('ACME').textContent).toContain(pack.readFailed);
    expect(state('ACME').textContent).not.toContain('boom');
    expect(state('BETA').textContent).toBe(pack.noPack);
    fake.unreadable.clear();
    await click(button(en.common.tryAgain, state('ACME')));
    expect(state('ACME').textContent).toContain(pack.notApplied);
    expect(document.activeElement).toBe(state('ACME'));
  });

  it('keeps the focus on "Try again" when a state that was read before cannot be read', async () => {
    await mount();
    const { queryClient } = await import('../src/api');
    fake.unreadable.add('e1');
    await act(async () =>
      queryClient.invalidateQueries({ queryKey: ['money', 'packs', 'status'] }),
    );
    await settle();
    expect(state('ACME').textContent).toContain(pack.readFailed);
    fake.unreadable.clear();
    let release = () => {};
    fake.held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const retry = button(en.common.tryAgain, state('ACME'));
    await click(retry);
    expect(retry.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(retry);
    fake.held = null;
    await act(async () => release());
    await settle();
    expect(state('ACME').textContent).toContain(pack.notApplied);
    expect(document.activeElement).toBe(state('ACME'));
  });

  it('draws the state in the card on a phone', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as never,
    );
    await mount();
    expect(state('ACME').textContent).toContain(pack.notApplied);
  });

  it('is not there at all without the feature', async () => {
    fake.me = meOf({ features: ['core', 'money.entities'] });
    await mount();
    await edit();
    await type('country', 'US');
    await click(button(en.common.cancel, drawer()));
    await click(button(en.common.leave.leave, dialog()));
    await add();
    await type('country', 'SE');
    await settle();
    expect(value('baseCurrency')).toBe('');
    expect(fake.calls.filter((c) => c.name.startsWith('money.packs'))).toEqual([]);
    expect(host.querySelector('[data-slot="pack-state"]')).toBeNull();
    for (const words of [pack.column, pack.notApplied, pack.noPack, pack.readFailed]) {
      expect(document.body.textContent).not.toContain(words);
    }
  });
});

describe('the dialog', () => {
  it('shows the facts of the answer and claims nothing more', async () => {
    fake.list = { entities: [entity({ baseCurrency: 'EUR' })], limit: 5 };
    await mount();
    const opener = button(pack.apply, state('ACME'));
    await click(opener);
    expect(dialog()?.querySelector('[data-slot="dialog-title"]')?.className).toContain(
      'leading-snug wrap-anywhere',
    );
    const words = dialog()?.textContent ?? '';
    for (const fact of [
      'Sweden rules',
      'Version 2026-02-01',
      'The usual values of Sweden',
      'Swedish Krona (SEK)',
      'Europe/Stockholm',
      'July',
      'EU VAT',
      'stay as they are',
      'cannot change',
    ]) {
      expect(words).toContain(fact);
    }
    for (const claim of ['tax codes', 'accounts', 'installed']) {
      expect(words.toLowerCase()).not.toContain(claim);
    }
    await click(button(en.common.cancel, dialog()));
    expect(document.activeElement).toBe(opener);
    await click(opener);
    await click(button(pack.apply, dialog()));
    expect(made('money.packs.apply')).toEqual([{ legalEntityId: 'e1', expectedVersion: 0 }]);
    expect(mutationKeys()).toEqual(['money']);
    expect(dialog()).toBeNull();
    expect(state('ACME').textContent).toContain('version 2026-02-01');
    expect(state('ACME').textContent).not.toContain('Parts');
    expect(row('ACME')?.textContent).toContain('Euro (EUR)');
    expect(document.activeElement?.textContent).toBe('Sweden rules was applied to Acme AB.');
  });

  it('leaves the drawer closable after it, under keys of their own', async () => {
    const error = vi.spyOn(console, 'error');
    await mount();
    await click(button(pack.apply, state('ACME')));
    await click(button(en.common.cancel, dialog()));
    await edit();
    await click(button(en.common.cancel, drawer()));
    expect(drawer()).toBeNull();
    expect(error).not.toHaveBeenCalled();
  });

  it('lists the parts when the answer has some', async () => {
    fake.parts = { chart: '2026-02-01' };
    await mount();
    await click(button(pack.apply, state('ACME')));
    await click(button(pack.apply, dialog()));
    expect(state('ACME').textContent).toContain('Parts: chart (2026-02-01)');
  });

  it('says that someone else changed it and reads the state again', async () => {
    await mount();
    await click(button(pack.apply, state('ACME')));
    fake.refusals['money.packs.apply'] = conflict('version');
    fake.status.e1 = statusOf('not_applied', { rowVersion: 4 });
    const before = made('money.packs.status').length;
    await click(button(pack.apply, dialog()));
    expect(dialog()?.textContent).toContain(pack.errors.version);
    expect(made('money.packs.status').length).toBeGreaterThan(before);
    await click(button(pack.apply, dialog()));
    expect(made('money.packs.apply').at(-1)).toEqual({ legalEntityId: 'e1', expectedVersion: 4 });
  });

  it.each([
    ['entity_country_missing', 'entity_country_missing'],
    ['no_country_pack', 'no_country_pack'],
    ['invalid_country', 'invalid_country'],
    ['locked', 'locked'],
    ['not_in_pack', 'not_in_pack'],
    ['something_new', 'general'],
  ] as const)('has its own text for %s', async (code, key) => {
    await mount();
    await click(button(pack.apply, state('ACME')));
    fake.refusals['money.packs.apply'] = validation('legalEntityId', code);
    await click(button(pack.apply, dialog()));
    expect(dialog()?.textContent).toContain(pack.errors[key]);
    expect(dialog()?.textContent).not.toContain('server words');
  });

  it('stays open while it is applied, so a refusal is always read', async () => {
    await mount();
    await click(button(pack.apply, state('ACME')));
    let release = () => {};
    fake.held = new Promise<void>((resolve) => {
      release = resolve;
    });
    fake.refusals['money.packs.apply'] = validation('fiscalYearStartMonth', 'not_in_pack');
    await click(button(pack.apply, dialog()));
    const cancel = button(en.common.cancel, dialog());
    expect(cancel.getAttribute('aria-disabled')).toBe('true');
    await click(cancel);
    await click(button(en.common.close, dialog()));
    expect(dialog()).not.toBeNull();
    fake.held = null;
    await act(async () => release());
    await settle();
    expect(dialog()?.textContent).toContain(pack.errors.not_in_pack);
    await click(button(en.common.cancel, dialog()));
    expect(dialog()).toBeNull();
  });

  it('shows the values of the country the state was read for, not of an older list', async () => {
    fake.status.e1 = statusOf('not_applied', { country: 'US', packId: 'us' });
    await mount();
    await click(button(pack.apply, state('ACME')));
    expect(dialog()?.textContent).toContain('The usual values of United States');
    expect(dialog()?.textContent).toContain('US Dollar (USD)');
    expect(made('money.packs.defaults')).toEqual([{ country: 'US' }]);
  });

  it('says it when the country has no rules any more, and reads the companies again', async () => {
    await mount();
    await click(button(pack.apply, state('ACME')));
    // Someone else changed the country while the dialog was open.
    fake.list = { entities: [entity({ country: 'NO' }), second()], limit: 5 };
    fake.status.e1 = statusOf('no_pack', { country: 'NO' });
    fake.refusals['money.packs.apply'] = validation('legalEntityId', 'no_country_pack');
    await click(button(pack.apply, dialog()));
    expect(dialog()?.textContent).toContain(pack.errors.no_country_pack);
    expect(dialog()?.textContent).not.toContain(en.common.loading);
    expect([...(dialog()?.querySelectorAll('button') ?? [])].map((b) => b.textContent)).toEqual([
      en.common.cancel,
      en.common.close,
    ]);
    expect(row('ACME')?.textContent).toContain('Norway');
  });

  it('can be tried again when its facts cannot be read', async () => {
    await mount();
    fake.refusals['money.packs.defaults'] = new Error('boom');
    await click(button(pack.apply, state('ACME')));
    expect(dialog()?.textContent).toContain(pack.readFailed);
    await click(button(en.common.tryAgain, dialog()));
    expect(dialog()?.textContent).toContain('The usual values of Sweden');
  });
});

describe('a new company', () => {
  it('takes the usual values of its country where nothing was typed', async () => {
    await mount();
    await add();
    await type('country', 'SE');
    await settle();
    expect(value('baseCurrency')).toBe('SEK');
    expect(value('timeZone')).toBe('Europe/Stockholm');
    expect(value('fiscalYearStartMonth')).toBe('7');
  });

  it('keeps what was typed', async () => {
    await mount();
    await add();
    await type('baseCurrency', 'EUR');
    await type('fiscalYearStartMonth', '1');
    await type('country', 'SE');
    await settle();
    expect(value('baseCurrency')).toBe('EUR');
    expect(value('fiscalYearStartMonth')).toBe('1');
    expect(value('timeZone')).toBe('Europe/Stockholm');
  });

  it('replaces on a second country only what it had filled, and fills nothing without a pack', async () => {
    await mount();
    await add();
    await type('timeZone', 'Europe/Oslo');
    await type('country', 'SE');
    await settle();
    await type('country', 'US');
    await settle();
    expect(value('baseCurrency')).toBe('USD');
    expect(value('fiscalYearStartMonth')).toBe('1');
    expect(value('timeZone')).toBe('Europe/Oslo');
    await type('country', 'NO');
    await settle();
    expect(value('baseCurrency')).toBe('');
    expect(value('timeZone')).toBe('Europe/Oslo');
  });

  it('drops a late answer for a country no longer chosen', async () => {
    let release = () => {};
    fake.slow.SE = new Promise<void>((resolve) => {
      release = resolve;
    });
    await mount();
    await add();
    await type('country', 'SE');
    await type('country', 'US');
    await settle();
    await act(async () => release());
    await settle();
    expect(value('baseCurrency')).toBe('USD');
    expect(value('timeZone')).toBe('America/New_York');
  });
});

describe('usual values that are not there', () => {
  const failed = () => drawer()?.querySelector<HTMLElement>('[data-slot="usual-failed"]');
  const saveButton = () => button(en.common.save, drawer());
  const boom = () => Object.assign(new Error('server words'), { code: 'INTERNAL' });

  async function named() {
    await mount();
    await add();
    await type('name', 'Nordic');
    await type('code', 'NORD');
  }

  it('does not save while they are read, and says why', async () => {
    let release = () => {};
    fake.slow.SE = new Promise<void>((resolve) => {
      release = resolve;
    });
    await named();
    await type('baseCurrency', 'EUR');
    await type('country', 'SE');
    expect(saveButton().getAttribute('aria-disabled')).toBe('true');
    expect(drawer()?.textContent).toContain(text.usualLoading);
    await save();
    expect(made('money.entities.create')).toEqual([]);
    await act(async () => release());
    await settle();
    expect(saveButton().getAttribute('aria-disabled')).toBeNull();
    expect(drawer()?.textContent).not.toContain(text.usualLoading);
    await save();
    expect(made('money.entities.create')).toEqual([
      expect.objectContaining({
        baseCurrency: 'EUR',
        timeZone: 'Europe/Stockholm',
        fiscalYearStartMonth: 7,
      }),
    ]);
  });

  it('says that they could not be read, stays usable and reads them again', async () => {
    fake.refusals['money.packs.defaults'] = boom();
    await named();
    await type('country', 'SE');
    await settle();
    expect(failed()?.textContent).toContain(text.usualFailed);
    expect(drawer()?.textContent).not.toContain('server words');
    expect(saveButton().getAttribute('aria-disabled')).toBeNull();
    await type('timeZone', 'Europe/Oslo');
    await click(button(en.common.tryAgain, drawer()));
    expect(failed()).toBeNull();
    expect(value('baseCurrency')).toBe('SEK');
    expect(value('fiscalYearStartMonth')).toBe('7');
    expect(value('timeZone')).toBe('Europe/Oslo');
    expect(document.activeElement).toBe(control('country'));
  });

  it('can be saved with values of its own after the failure', async () => {
    fake.refusals['money.packs.defaults'] = boom();
    await named();
    await type('country', 'SE');
    await settle();
    await type('baseCurrency', 'EUR');
    await save();
    expect(made('money.entities.create')).toEqual([
      expect.objectContaining({ country: 'SE', baseCurrency: 'EUR', timeZone: 'UTC' }),
    ]);
  });

  it('drops a late failure of a country no longer chosen', async () => {
    let fail = () => {};
    fake.slow.SE = new Promise<void>((_resolve, reject) => {
      fail = () => reject(boom());
    });
    await named();
    await type('country', 'SE');
    await type('country', 'US');
    await settle();
    await act(async () => fail());
    await settle();
    expect(failed()).toBeNull();
    expect(value('baseCurrency')).toBe('USD');
  });

  it('says it when the allowed months of an applied pack cannot be read', async () => {
    fake.status.e1 = statusOf('ready', appliedAs('2026-02-01'));
    await mount();
    fake.refusals['money.packs.defaults'] = boom();
    await edit();
    await settle();
    expect(failed()?.textContent).toContain(text.monthsFailed);
    expect(monthValues()).toHaveLength(12);
    await click(button(en.common.tryAgain, drawer()));
    expect(failed()).toBeNull();
    expect(monthValues()).toEqual(['1', '7']);
    expect(document.activeElement).toBe(control('fiscalYearStartMonth'));
  });
});

describe('an applied pack in the drawer', () => {
  beforeEach(() => {
    fake.status.e1 = statusOf('ready', appliedAs('2026-02-01'));
  });

  it('shows the country as text with the reason and offers only the allowed months', async () => {
    fake.list = { entities: [entity({ fiscalYearStartMonth: 4 })], limit: 5 };
    await mount();
    await edit();
    const locked = drawer()?.querySelector('[data-slot="locked-country"]');
    expect(drawer()?.querySelector('[name="country"]')).toBeNull();
    expect(locked?.textContent).toContain('Sweden');
    expect(locked?.textContent).toContain('Fixed by the rules applied on Mar 10, 2026');
    // The stored April is outside them and stays.
    expect(monthValues()).toEqual(['1', '4', '7']);
    await type('fiscalYearStartMonth', '7');
    expect(monthValues()).toEqual(['1', '4', '7']);
  });

  it('puts not_in_pack at the month', async () => {
    await mount();
    await edit();
    await type('fiscalYearStartMonth', '7');
    fake.refusals['money.entities.update'] = validation('fiscalYearStartMonth', 'not_in_pack');
    await save();
    expect(errorAt('fiscalYearStartMonth')).toBe(errors.not_in_pack);
  });

  it('puts locked at the country, and sends the country no more', async () => {
    fake.status.e1 = statusOf('not_applied');
    await mount();
    await edit();
    await type('country', 'US');
    // Applied by someone else while the drawer is open.
    fake.status.e1 = statusOf('ready', appliedAs('2026-02-01'));
    fake.refusals['money.entities.update'] = validation('country', 'locked');
    await save();
    const locked = drawer()?.querySelector('[data-slot="locked-country"]');
    expect(locked?.textContent).toContain(errors.locked_country);
    expect(locked?.textContent).toContain('Sweden');
    await save();
    expect(made('money.entities.update')).toHaveLength(1);
    expect(drawer()).toBeNull();
  });
});
