// The settings page of the customer portal (`/settings/portal`, TUI23S12) against a fake API: each
// state of its two parts, who is refused, the address, the save with its bounds, the question before
// switching off, whom a save signs out, the version conflict, the text of each refusal, and the list
// of customers with its search, filter and next page. The catalog is the real English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Input = Record<string, unknown> | undefined;
const fake = vi.hoisted(() => ({
  me: null as unknown,
  config: null as unknown,
  settings: null as unknown,
  /** What the list answers; may wait, or throw. */
  list: null as unknown as (input: Record<string, unknown>) => unknown,
  /** What the next call of a procedure fails with, by name; taken once. */
  refusals: {} as Record<string, unknown>,
  calls: [] as { name: string; input: unknown }[],
  /** A call that waits for it before it answers, by name. */
  held: {} as Record<string, Promise<void>>,
  pushed: [] as string[],
}));

type Stored = { settings: Record<string, unknown>; version: number; portalUrl: string };

function fakeApi(): unknown {
  const answer = async (name: string, input: Input): Promise<unknown> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    fake.calls.push({ name, input });
    if (name === 'me.get') return structuredClone(fake.me);
    if (name === 'config.resolved') return structuredClone(fake.config);
    if (fake.held[name]) await fake.held[name];
    const refusal = fake.refusals[name];
    if (refusal) {
      delete fake.refusals[name];
      throw refusal;
    }
    if (name === 'portalUsers.list') return structuredClone(await fake.list(input ?? {}));
    const stored = fake.settings as Stored;
    if (name === 'portalSettings.set') {
      const { version, ...settings } = input as { version: number };
      if (version !== stored.version) throw conflict();
      stored.settings = settings;
      stored.version += 1;
      return { version: stored.version };
    }
    if (name === 'portalSettings.get') return structuredClone(stored);
    throw new Error(`not expected: ${name}`);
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
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useRouter: () => ({ history: { push: (to: string) => fake.pushed.push(to) } }),
}));

const URL_OF = 'https://acme.portal.test/';
const storedOf = (over: Record<string, unknown> = {}, more: Partial<Stored> = {}): Stored => ({
  settings: {
    enabled: true,
    title: { en: 'Service', sv: 'Tjänst' },
    sessionHours: 12,
    rememberDays: 30,
    ...over,
  },
  version: 4,
  portalUrl: URL_OF,
  ...more,
});

const personOf = (key: string, over: Record<string, unknown> = {}) => ({
  id: `id-${key}`,
  email: `${key}@customer.test`,
  name: `Name ${key}`,
  status: 'active',
  record: { typeId: 'company', id: 'r1', label: 'Blue Boats' },
  roleIds: ['r-client'],
  invitedAt: '2026-12-01T10:00:00.000Z',
  activatedAt: '2026-12-02T10:00:00.000Z',
  lastSignInAt: '2026-12-20T10:00:00.000Z',
  version: 1,
  ...over,
});
const pageOf = (users: unknown[], nextCursor: string | null = null) => ({ users, nextCursor });
const many = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => personOf(`p${String(from + i).padStart(3, '0')}`));

const meOf = (over: Record<string, unknown> = {}) =>
  withShell({
    user: { id: 'u1', email: 'a@b.c', name: 'A' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: { manageMembers: true } as Record<string, boolean>,
    features: ['core', 'portal'],
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
    ...over,
  });

const refused = (code: string, data?: unknown) =>
  Object.assign(new Error('server words'), { code, data });
const validation = (path: string, code: string) =>
  refused('VALIDATION', { issues: [{ path, code, message: 'server words' }] });
const conflict = () => refused('CONFLICT', { reason: 'version' });

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const { values: text, people: peopleText } = en.portalSettings;

let host: HTMLElement;
let root: Root;

async function settle(n = 6) {
  for (let i = 0; i < n; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}
/** Waits longer than the pause of typing. */
async function pause(ms = 340) {
  await act(async () => new Promise((r) => setTimeout(r, ms)));
  await settle();
}
/** Holds the next answers of a procedure; the function lets them go. */
function hold(name: string): () => Promise<void> {
  let release = () => {};
  fake.held[name] = new Promise<void>((r) => {
    release = r;
  });
  return async () => {
    delete fake.held[name];
    await act(async () => release());
    await settle();
  };
}

async function mount() {
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const { PortalPage } = await import('../src/views/settings/portal');
  const { queryClient, meQuery, configQuery } = await import('../src/api');
  queryClient.clear();
  queryClient.setQueryData(meQuery().queryKey, fake.me as never);
  queryClient.setQueryData(configQuery().queryKey, fake.config as never);
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  // As the shell does for the texts of the entries.
  await i18n.loadNamespaces('portalSettings');
  await act(async () =>
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          QueryClientProvider,
          { client: new QueryClient() },
          createElement(PortalPage),
        ),
      ),
    ),
  );
  await settle();
}

beforeEach(() => {
  fake.me = meOf();
  fake.config = {
    version: 1,
    config: {
      recordTypes: [],
      navigation: [],
      pages: [],
      heldRoleIds: [],
      grants: {},
      roles: [
        { id: 'r-client', key: 'client', name: { en: 'Client' }, audience: 'portal' },
        { id: 'r-member', key: 'sales', name: { en: 'Sales' } },
      ],
    },
  };
  fake.settings = storedOf();
  fake.list = () => pageOf([personOf('anna'), personOf('bert')]);
  fake.refusals = {};
  fake.calls = [];
  fake.held = {};
  fake.pushed = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const made = (name: string) => fake.calls.filter((c) => c.name === name).map((c) => c.input);
const form = () => host.querySelector<HTMLElement>('[data-slot="portal-values"]');
const list = () => host.querySelector<HTMLElement>('[data-slot="portal-people"]') as HTMLElement;
const dialog = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
const person = (key: string) =>
  host.querySelector<HTMLElement>(`[data-person="${key}@customer.test"]`);
const shown = () =>
  [...host.querySelectorAll('[data-person]')].map((e) =>
    e.getAttribute('data-person')?.replace('@customer.test', ''),
  );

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
/** The control a label names. */
function labelled<T extends HTMLElement = HTMLInputElement>(label: string): T {
  const found = [...host.querySelectorAll('label')].find((l) => l.textContent === label);
  const control = found && document.getElementById(found.htmlFor);
  if (!control) throw new Error(`no control "${label}"`);
  return control as T;
}
async function type(label: string, value: string) {
  const input = labelled<HTMLInputElement | HTMLSelectElement>(label);
  const proto = input instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set;
  await act(async () => {
    set?.call(input, value);
    input.dispatchEvent(
      new Event(proto === HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  });
}
const save = () => click(button(en.common.save, form()));
/** Every text a control is described by. */
const described = (label: string) =>
  (labelled(label).getAttribute('aria-describedby')?.split(' ') ?? [])
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ');
const filled = (key: string, values: Record<string, unknown>) =>
  Object.entries(values).reduce((s, [k, v]) => s.replaceAll(`{{${k}}}`, String(v)), key);
const alerts = () =>
  [...(form()?.querySelectorAll('[data-slot="alert"]') ?? [])].map((a) => a.textContent).join(' ');

describe('who opens the page', () => {
  it.each([
    ['a member without manageMembers', meOf({ grants: { customize: true } })],
    ['a company without the feature', meOf({ features: ['core', 'portal.links'] })],
  ])('answers %s with not found and no call', async (_name, me) => {
    fake.me = me;
    await mount();
    expect(host.textContent).toContain('Page not found');
    const { loadData } = await import('../src/views/settings/portal');
    const { queryClient } = await import('../src/api');
    await loadData(me as never, queryClient);
    expect(fake.calls).toEqual([]);
  });

  it('names its entry, whose locked form leads elsewhere', async () => {
    const screen = await import('../src/screens/settings.portal');
    expect(screen.entry).toBe('portal');
    expect(Object.keys(screen).sort()).toEqual(['Pending', 'default', 'entry', 'loadData']);
  });

  it('links to the other pages of the portal only when they are open for this person', async () => {
    const other = (key: string, to: string) => ({ key, labelKey: 'shell:x', to });
    const links = other('portal-links', '/settings/portal/links');
    const domain = other('portal-domain', '/settings/portal/domain');
    const features = ['core', 'portal', 'portal.links', 'portal.domains'];
    /** The entries of the two pages are those given, whatever the server would answer. */
    const withEntries = (me: ReturnType<typeof meOf>, ...entries: (typeof links)[]) => {
      const others = me.shell.settings.filter(({ key }) => ![links.key, domain.key].includes(key));
      return { ...me, shell: { ...me.shell, settings: [...others, ...entries] } };
    };
    const hrefs = () => [...host.querySelectorAll('nav a')].map((a) => a.getAttribute('href'));

    // The server answers neither entry: no way to a page that is not there.
    fake.me = withEntries(meOf({ features }));
    await mount();
    expect(host.querySelector('nav')).toBeNull();

    fake.me = withEntries(meOf({ features }), links, domain);
    await mount();
    expect(hrefs()).toEqual(['/settings/portal/links']);

    fake.me = withEntries(
      meOf({ features, grants: { manageMembers: true, customize: true } }),
      links,
      domain,
    );
    await mount();
    expect(hrefs()).toEqual(['/settings/portal/links', '/settings/portal/domain']);
    await click(host.querySelector('nav a') as HTMLElement);
    expect(fake.pushed).toEqual(['/settings/portal/links']);
  });
});

describe('the values', () => {
  it('shows loading, then an error with "Try again" that loads, beside the list', async () => {
    const release = hold('portalSettings.get');
    fake.refusals['portalSettings.get'] = new Error('boom');
    await mount();
    expect(host.querySelector('[data-state="loading"]')).not.toBeNull();
    expect(shown()).toEqual(['anna', 'bert']);
    await release();
    expect(host.textContent).toContain(text.loadFailed);
    expect(host.textContent).not.toContain('boom');
    expect(form()).toBeNull();
    await click(button('Try again', host));
    expect(labelled(text.title).value).toBe('Service');
  });

  it('opens without a connection and says in each part that it could not be loaded', async () => {
    const { onlineManager } = await import('@tanstack/react-query');
    const { loadData } = await import('../src/views/settings/portal');
    const { queryClient } = await import('../src/api');
    fake.refusals = {
      'portalSettings.get': new Error('offline'),
      'portalUsers.list': new Error('offline'),
    };
    queryClient.clear();
    onlineManager.setOnline(false);
    try {
      const opened = loadData(fake.me as never, queryClient).then(() => 'opened');
      const late = new Promise((r) => setTimeout(() => r('held back'), 500));
      expect(await Promise.race([opened, late])).toBe('opened');
      fake.refusals = {
        'portalSettings.get': new Error('offline'),
        'portalUsers.list': new Error('offline'),
      };
      await mount();
      expect(host.textContent).toContain(text.loadFailed);
      expect(list().textContent).toContain(peopleText.errors.general);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('shows what is stored', async () => {
    await mount();
    expect(labelled(text.enabled).getAttribute('aria-checked')).toBe('true');
    expect(labelled(text.title).value).toBe('Service');
    expect(labelled(text.title).placeholder).toBe('Acme');
    expect(labelled(text.hours).value).toBe('12');
    expect(labelled(text.remember).getAttribute('aria-checked')).toBe('true');
    expect(labelled(text.days).value).toBe('30');
  });

  it('shows the address left to right, opens it, and copies it with a word', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    await mount();
    const address = labelled(text.address);
    expect(address.value).toBe(URL_OF);
    expect(address.dir).toBe('ltr');
    expect(address.readOnly).toBe(true);
    const open = [...host.querySelectorAll('a')].find((a) => a.textContent === text.open);
    expect(open?.getAttribute('href')).toBe(URL_OF);
    await click(button('Copy', form()));
    expect(writeText).toHaveBeenCalledWith(URL_OF);
    expect(form()?.textContent).toContain(en.email.copy.done);
  });

  it('says that the address can be marked when it cannot be copied', async () => {
    const writeText = vi.fn(async () => {
      throw new Error('not allowed');
    });
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    await mount();
    await click(button('Copy', form()));
    expect(form()?.textContent).toContain(en.email.copy.failed);
    // Reached by keyboard, all of it is marked at once.
    const address = labelled(text.address);
    await act(async () => address.focus());
    expect([address.selectionStart, address.selectionEnd]).toEqual([0, URL_OF.length]);
  });

  it('says so when there is no address, and does not offer to open a portal that is off', async () => {
    fake.settings = storedOf({}, { portalUrl: '' });
    await mount();
    expect(form()?.querySelector('[data-slot="no-address"]')?.textContent).toBe(text.noAddress);
    expect(() => button('Copy', form())).toThrow();
    expect(form()?.querySelector('a')).toBeNull();

    fake.settings = storedOf({ enabled: false });
    await mount();
    expect(labelled(text.address).value).toBe(URL_OF);
    expect(form()?.querySelector('a')).toBeNull();
    expect(form()?.textContent).toContain(text.closed);
  });

  it('switches the portal on from nothing stored, with version 0 and the defaults', async () => {
    fake.settings = {
      settings: { enabled: false, title: null, sessionHours: 12, rememberDays: 30 },
      version: 0,
      portalUrl: URL_OF,
    };
    await mount();
    await click(labelled(text.enabled));
    await save();
    expect(dialog()).toBeNull();
    expect(made('portalSettings.set')).toEqual([
      { enabled: true, title: null, sessionHours: 12, rememberDays: 30, version: 0 },
    ]);
    expect(form()?.textContent).toContain(text.saved);
    expect(form()?.querySelector('a')?.getAttribute('href')).toBe(URL_OF);
    // The next save goes on from the version that was answered.
    await type(text.hours, '24');
    expect(form()?.textContent).not.toContain(text.saved);
    await save();
    expect(made('portalSettings.set')[1]).toMatchObject({ sessionHours: 24, version: 1 });
  });

  it('sends nothing for an untouched form', async () => {
    await mount();
    await save();
    await type(text.title, ' Service ');
    await save();
    expect(made('portalSettings.set')).toEqual([]);
    expect(form()?.textContent).toContain(text.nothing);
  });

  it('keeps the title in other languages, and takes an empty one as the name of the company', async () => {
    await mount();
    await type(text.title, ' Help desk ');
    await save();
    await type(text.title, '  ');
    await save();
    expect(made('portalSettings.set').map((i) => (i as { title: unknown }).title)).toEqual([
      { en: 'Help desk', sv: 'Tjänst' },
      null,
    ]);
  });

  it('leaves the title untouched when something else is saved', async () => {
    await mount();
    await type(text.hours, '13');
    await click(labelled(text.remember));
    await save();
    expect(made('portalSettings.set')).toEqual([
      {
        enabled: true,
        title: { en: 'Service', sv: 'Tjänst' },
        sessionHours: 13,
        rememberDays: null,
        version: 4,
      },
    ]);
  });

  it.each([
    ['hours', text.hours, ['0', '721', '', '1.5', '-1', '1e2', 'abc'], ['1', '720']],
    ['days', text.days, ['0', '91', '', '2,5'], ['1', '90']],
    ['title', text.title, ['x'.repeat(101)], ['x', 'x'.repeat(100)]],
  ])('refuses %s out of bounds at its field, and takes the bounds', async (key, label, bad, ok) => {
    await mount();
    for (const value of bad) {
      await type(label, value);
      await save();
      expect(described(label), value).toContain(text.errors[key]);
      expect(labelled(label).getAttribute('aria-invalid'), value).toBe('true');
      expect(document.activeElement, value).toBe(labelled(label));
    }
    expect(made('portalSettings.set')).toEqual([]);
    for (const value of ok) {
      await type(label, value);
      expect(labelled(label).getAttribute('aria-invalid')).toBeNull();
      await save();
    }
    expect(made('portalSettings.set')).toHaveLength(ok.length);
  });

  it('does not look at the days while "Stay signed in" is off', async () => {
    await mount();
    await type(text.days, '999');
    await click(labelled(text.remember));
    expect(() => labelled(text.days)).toThrow();
    await save();
    expect(made('portalSettings.set')).toMatchObject([{ rememberDays: null }]);
  });

  it('says whom shorter hours and days sign out, and nobody for longer ones', async () => {
    await mount();
    const ends = () =>
      [...host.querySelectorAll('[data-signs-out]')].map((e) => [
        e.getAttribute('data-signs-out'),
        e.textContent,
      ]);
    await type(text.hours, '24');
    await type(text.days, '60');
    expect(ends()).toEqual([]);
    await type(text.hours, '8');
    await type(text.days, '1');
    expect(ends()).toEqual([
      ['hours', filled(text.signsOut.hours_other, { count: 8 })],
      ['days', filled(text.signsOut.days_one, { count: 1 })],
    ]);
    expect(described(text.hours)).toContain('more than 8 hours ago');
    await click(labelled(text.remember));
    expect(ends()).toEqual([
      ['hours', filled(text.signsOut.hoursAll_other, { count: 8 })],
      ['remember', filled(text.signsOut.remember_other, { count: 8 })],
    ]);
    await click(labelled(text.enabled));
    expect(ends()).toEqual([['enabled', text.signsOut.all]]);
  });

  it('says nobody is signed out of a portal that is off', async () => {
    fake.settings = storedOf({ enabled: false });
    await mount();
    await type(text.hours, '1');
    expect(host.querySelector('[data-signs-out]')).toBeNull();
  });

  it('asks before switching off; called off, nothing is sent and the form stays', async () => {
    await mount();
    await type(text.title, 'New');
    await click(labelled(text.enabled));
    await save();
    expect(dialog()?.textContent).toContain(text.offTitle);
    expect(dialog()?.textContent).toContain(text.offText);
    await click(button('Cancel', dialog()));
    expect(dialog()).toBeNull();
    expect(made('portalSettings.set')).toEqual([]);
    expect(labelled(text.title).value).toBe('New');
    expect(document.activeElement).toBe(button(en.common.save, form()));
    // By keyboard: Escape calls it off as well.
    await save();
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    await settle();
    expect(dialog()).toBeNull();
    expect(made('portalSettings.set')).toEqual([]);

    await save();
    await click(button(text.offConfirm, dialog()));
    expect(made('portalSettings.set')).toMatchObject([{ enabled: false, title: { en: 'New' } }]);
    expect(form()?.textContent).toContain(text.closed);
  });

  it('is one form, which Enter in a field sends, and sends once while it is saving', async () => {
    await mount();
    await type(text.hours, '20');
    expect(button(en.common.save, form()).type).toBe('submit');
    expect(labelled<HTMLInputElement>(text.hours).form).toBe(form());
    const release = hold('portalSettings.set');
    await act(async () => (form() as HTMLFormElement).requestSubmit());
    await settle();
    expect(button(en.common.save, form()).getAttribute('aria-disabled')).toBe('true');
    await save();
    // What is typed while it is saving is kept.
    await type(text.title, 'Later');
    await release();
    expect(made('portalSettings.set')).toHaveLength(1);
    expect(labelled(text.title).value).toBe('Later');
    await save();
    expect(made('portalSettings.set')[1]).toMatchObject({
      title: { en: 'Later' },
      sessionHours: 20,
      version: 5,
    });
  });

  it('reads the stored values at a conflict, keeps what was typed and marks what differs', async () => {
    await mount();
    await type(text.title, 'Mine');
    await type(text.hours, '20');
    // Somebody else saved: another title, other days, and the hours as they were.
    fake.settings = storedOf({ title: { en: 'Theirs' }, rememberDays: 7 }, { version: 9 });
    await save();
    expect(alerts()).toBe(text.changed);
    expect(labelled(text.title).value).toBe('Mine');
    expect(labelled(text.hours).value).toBe('20');
    // Not touched here: the newer value stands, unmarked.
    expect(labelled(text.days).value).toBe('7');
    const marks = [...host.querySelectorAll('[data-stored]')].map((e) => e.textContent);
    expect(marks).toEqual(['Stored now: Theirs', 'Stored now: 12']);
    expect(described(text.title)).toContain('Stored now: Theirs');
    await save();
    expect(made('portalSettings.set')[1]).toEqual({
      enabled: true,
      title: { en: 'Mine' },
      sessionHours: 20,
      rememberDays: 7,
      version: 9,
    });
    expect(alerts()).toBe('');
    expect(host.querySelector('[data-stored]')).toBeNull();
  });

  it('marks the switches at a conflict, and keeps days that were typed in sight', async () => {
    await mount();
    await type(text.days, '10');
    await click(labelled(text.enabled));
    fake.settings = storedOf({ rememberDays: null }, { version: 5 });
    await save();
    await click(button(text.offConfirm, dialog()));
    expect(labelled(text.days).value).toBe('10');
    const marks = [...host.querySelectorAll('[data-stored]')].map((e) => [
      e.getAttribute('data-stored'),
      e.textContent,
    ]);
    expect(marks).toEqual([
      ['enabled', 'Stored now: on'],
      ['remember', 'Stored now: off'],
    ]);
  });

  it('says so when the stored values cannot be read at a conflict; the next save tries again', async () => {
    await mount();
    await type(text.title, 'Mine');
    fake.settings = storedOf({ sessionHours: 5 }, { version: 9 });
    fake.refusals['portalSettings.get'] = new Error('boom');
    await save();
    expect(alerts()).toBe(text.errors.unread);
    expect(labelled(text.title).value).toBe('Mine');
    await save();
    expect(alerts()).toBe(text.changed);
    expect(labelled(text.hours).value).toBe('5');
  });

  it('takes a save whose answer was lost as saved when it is pressed again', async () => {
    await mount();
    await type(text.hours, '20');
    fake.refusals['portalSettings.set'] = new Error('no answer');
    await save();
    expect(alerts()).toBe(text.errors.general);
    // It was stored after all.
    fake.settings = storedOf({ sessionHours: 20 }, { version: 5 });
    await save();
    expect(alerts()).toBe('');
    expect(form()?.textContent).toContain(text.saved);
  });

  it.each([
    ['title', 'required', text.errors.title_required],
    ['title', 'too_long', text.errors.title_too_long],
  ])('shows the refusal %s/%s at its field', async (path, code, words) => {
    await mount();
    await type(text.title, 'Mine');
    fake.refusals['portalSettings.set'] = validation(path, code);
    await save();
    expect(described(text.title)).toContain(words);
    expect(labelled(text.title).value).toBe('Mine');
    expect(host.textContent).not.toContain('server words');
  });

  it.each([
    ['FORBIDDEN', text.errors.forbidden],
    ['NOT_FOUND', text.errors.not_found],
    ['TENANT_READ_ONLY', en.billing.readOnly.refused],
    ['RATE_LIMITED', text.errors.busy],
    ['TENANT_BUSY', text.errors.busy],
    ['BAD_REQUEST', text.errors.general],
    ['TENANT_MOVING', text.errors.general],
    ['INTERNAL_SERVER_ERROR', text.errors.general],
  ])('says the refusal %s in our words and keeps what was typed', async (code, words) => {
    await mount();
    await type(text.title, 'Mine');
    fake.refusals['portalSettings.set'] = refused(code);
    await save();
    expect(alerts()).toBe(words);
    expect(labelled(text.title).value).toBe('Mine');
    await type(text.title, 'Mine 2');
    expect(alerts()).toBe('');
  });

  it('sends and keeps nothing once somebody else is signed in', async () => {
    const { endOwnWork } = await import('@erp/runtime');
    const { queryClient } = await import('../src/api');
    await mount();
    await type(text.hours, '20');
    fake.settings = storedOf({}, { version: 9 });
    const release = hold('portalSettings.set');
    await save();
    const reads = made('portalSettings.get').length;
    endOwnWork();
    await release();
    // The conflict is not followed by a read in the next person's name.
    expect(made('portalSettings.get')).toHaveLength(reads);
    expect((queryClient.getQueryData(['portal-settings']) as Stored | undefined)?.version).not.toBe(
      9,
    );
    await save();
    expect(made('portalSettings.set')).toHaveLength(1);
  });
});

describe('the customers who may sign in', () => {
  const status = () => list().querySelector('[role="status"]')?.textContent;

  it('shows each with record, roles, state and last sign-in', async () => {
    fake.list = () =>
      pageOf([
        personOf('anna'),
        personOf('bert', {
          status: 'invited',
          record: { typeId: 'company', id: 'r2', label: null },
          roleIds: ['r-client', 'r-gone', 'r-gone-too'],
          lastSignInAt: null,
        }),
        personOf('cleo', { status: 'disabled', record: null, roleIds: [] }),
        // A role for members gives a customer nothing.
        personOf('dora', { roleIds: ['r-member'], record: { typeId: 'x', id: 'y', label: '' } }),
      ]);
    await mount();
    const cells = (key: string) => [...(person(key)?.children ?? [])].map((c) => c.textContent);
    const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date('2026-12-20T10:00:00.000Z'),
    );
    expect(cells('anna')).toEqual([
      'Name annaanna@customer.test',
      'Blue Boats',
      'Client',
      peopleText.status.active,
      date,
      // The button of the row's actions.
      peopleText.columns.actions,
    ]);
    expect(cells('bert').slice(1, 5)).toEqual([
      'A record you cannot see',
      'Client, A role that no longer exists',
      peopleText.status.invited,
      peopleText.never,
    ]);
    expect(cells('cleo').slice(1, 4)).toEqual([
      peopleText.noRecord,
      peopleText.noRole,
      peopleText.status.disabled,
    ]);
    expect(cells('dora').slice(1, 3)).toEqual([
      peopleText.recordUnnamed,
      'A role that no longer exists',
    ]);
    expect(status()).toBe('4 customers');
    expect(made('portalUsers.list')).toEqual([{ limit: 50 }]);
    expect(host.textContent?.toLowerCase()).not.toContain('portal user');
  });

  it('shows loading, then an error with "Try again" that loads', async () => {
    const release = hold('portalUsers.list');
    fake.refusals['portalUsers.list'] = new Error('boom');
    await mount();
    expect(list().querySelector('[data-state="loading"]')).not.toBeNull();
    await release();
    expect(list().textContent).toContain(peopleText.errors.general);
    expect(list().textContent).not.toContain('boom');
    // The values beside it stand.
    expect(form()).not.toBeNull();
    await click(button('Try again', list()));
    expect(shown()).toEqual(['anna', 'bert']);
  });

  it.each([
    ['FORBIDDEN', peopleText.errors.forbidden],
    ['NOT_FOUND', peopleText.errors.not_found],
  ])('says the refusal %s of the list', async (code, words) => {
    fake.refusals['portalUsers.list'] = refused(code);
    await mount();
    expect(list().textContent).toContain(words);
  });

  it('tells nobody at all from nobody found', async () => {
    fake.list = () => pageOf([]);
    await mount();
    expect(list().textContent).toContain(peopleText.empty);
    await type(peopleText.state, 'disabled');
    await settle();
    expect(list().textContent).toContain(peopleText.nobodyFound);
    expect(made('portalUsers.list')[1]).toEqual({ limit: 50, status: 'disabled' });
  });

  it('asks once after a pause of typing, trimmed, and keeps the rows until the answer', async () => {
    await mount();
    fake.list = () => pageOf([personOf('anna')]);
    await type(peopleText.search, 'a');
    await pause(100);
    await type(peopleText.search, 'an ');
    await pause(100);
    expect(made('portalUsers.list')).toHaveLength(1);
    const release = hold('portalUsers.list');
    await pause();
    expect(made('portalUsers.list').slice(1)).toEqual([{ limit: 50, search: 'an' }]);
    expect(shown()).toEqual(['anna', 'bert']);
    expect(status()).toBe(peopleText.searching);
    await release();
    expect(shown()).toEqual(['anna']);
    expect(status()).toBe('1 customer');
    // The state is asked together with the search.
    await type(peopleText.state, 'active');
    await settle();
    expect(made('portalUsers.list').at(-1)).toEqual({
      limit: 50,
      search: 'an',
      status: 'active',
    });
  });

  it('never lets the answer of an older question replace that of a newer one', async () => {
    await mount();
    let answerOld = () => {};
    const old = new Promise<void>((r) => {
      answerOld = r;
    });
    fake.list = async ({ search }) => {
      if (search === 'old') await old;
      return pageOf([personOf(search === 'old' ? 'old' : 'new')]);
    };
    await type(peopleText.search, 'old');
    await pause();
    await type(peopleText.search, 'new');
    await pause();
    expect(shown()).toEqual(['new']);
    await act(async () => answerOld());
    await settle();
    expect(shown()).toEqual(['new']);
    expect(made('portalUsers.list')).toHaveLength(3);
  });

  it('loads the next 50 by the cursor and gives the focus to the first new row', async () => {
    fake.list = ({ cursor }) =>
      cursor === undefined ? pageOf(many(0, 50), 'id-p049') : pageOf(many(50, 3));
    await mount();
    expect(status()).toBe('The first 50 customers');
    await click(button(peopleText.more, list()));
    expect(made('portalUsers.list')[1]).toEqual({ limit: 50, cursor: 'id-p049' });
    expect(shown()).toHaveLength(53);
    expect(status()).toBe('53 customers');
    expect(() => button(peopleText.more, list())).toThrow();
    expect(document.activeElement).toBe(person('p050'));
  });

  it('keeps the rows when the next page fails, and tries again', async () => {
    fake.list = ({ cursor }) =>
      cursor === undefined ? pageOf(many(0, 50), 'id-p049') : pageOf(many(50, 1));
    await mount();
    fake.refusals['portalUsers.list'] = new Error('boom');
    await click(button(peopleText.more, list()));
    expect(shown()).toHaveLength(50);
    expect(list().textContent).toContain(peopleText.errors.more);
    await click(button(peopleText.more, list()));
    expect(shown()).toHaveLength(51);
    expect(list().textContent).not.toContain(peopleText.errors.more);
  });

  it('reads the list anew when the person it ended at is gone', async () => {
    fake.list = () => pageOf(many(0, 50), 'id-p049');
    await mount();
    fake.list = ({ cursor }) => {
      if (cursor === 'id-p049') throw validation('cursor', 'invalid_cursor');
      return cursor === undefined ? pageOf(many(0, 49), 'id-p048') : pageOf(many(50, 2));
    };
    await click(button(peopleText.more, list()));
    expect(made('portalUsers.list').map((i) => (i as { cursor?: string }).cursor)).toEqual([
      undefined,
      'id-p049',
      undefined,
      'id-p048',
    ]);
    expect(shown()).toHaveLength(51);
    expect(list().textContent).not.toContain(peopleText.errors.more);
  });

  it('draws cards on a phone, with the same words', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as never,
    );
    await mount();
    expect(host.querySelector('table')).toBeNull();
    const card = person('anna');
    expect(card?.tagName).toBe('LI');
    for (const words of ['Name anna', 'Blue Boats', 'Client', peopleText.status.active]) {
      expect(card?.textContent).toContain(words);
    }
  });

  it('has a place for the button "Invite" and for the actions of a row, on both widths', async () => {
    const { I18nextProvider, initI18n } = await import('@erp/i18n');
    const { People } = await import('../src/views/settings/portal/People');
    const { queryClient, configQuery } = await import('../src/api');
    const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
    await i18n.loadNamespaces('portalSettings');
    for (const phone of [false, true]) {
      vi.spyOn(window, 'matchMedia').mockImplementation(
        () => ({ matches: phone, addEventListener() {}, removeEventListener() {} }) as never,
      );
      queryClient.clear();
      queryClient.setQueryData(configQuery().queryKey, fake.config as never);
      await act(async () =>
        root.render(
          createElement(
            I18nextProvider,
            { i18n, key: String(phone) },
            createElement(People, {
              invite: createElement('button', { type: 'button' }, 'Invite'),
              actions: (user) => createElement('button', { type: 'button' }, `Do ${user.name}`),
            }),
          ),
        ),
      );
      await settle();
      expect(button('Invite', list())).toBeDefined();
      expect(person('anna')?.lastElementChild?.textContent).toBe('Do Name anna');
      expect(host.querySelector('table') === null).toBe(phone);
    }
  });
});
