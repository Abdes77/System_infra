// The page of the portal's own addresses (`/settings/portal/domain`, TUI23S14) against a fake API,
// beside the page of the workspace's own domain, which is the same component: each refusal, the two
// meanings of `NOT_FOUND` while own addresses are not set up on the platform, a name in each state,
// removing with its question, and who is refused. The catalog is the real English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement, type FunctionComponent } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Name = {
  hostname: string;
  status: 'pending' | 'active';
  verifiedAt: string | null;
  failingSince: string | null;
  expiresAt: string | null;
  record: { type: string; name: string; value: string } | null;
};
const fake = vi.hoisted(() => ({
  me: null as unknown,
  names: [] as unknown[],
  /** What each call of a procedure fails with, by its name without the router's. */
  refusals: {} as Record<string, unknown>,
  /** What `verify` makes of a name. */
  verified: true,
  portalUrl: 'https://acme.portal.test',
  calls: [] as { name: string; input: unknown }[],
  pushed: [] as string[],
}));

function fakeApi(): unknown {
  const answer = async (path: string[], input: { hostname: string }): Promise<unknown> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    const name = path.join('.');
    fake.calls.push({ name, input });
    if (name === 'me.get') return structuredClone(fake.me);
    const names = fake.names as Name[];
    const last = path.at(-1) ?? '';
    const refusal = fake.refusals[name === 'portalSettings.get' ? name : last];
    if (refusal) throw refusal;
    if (name === 'portalSettings.get') {
      return {
        settings: { enabled: true, title: null, sessionHours: 12, rememberDays: null },
        version: 1,
        portalUrl: fake.portalUrl,
      };
    }
    const found = names.find((n) => n.hostname === input?.hostname);
    if (last === 'list') return { domains: structuredClone(names) };
    if (last === 'request') {
      const made = nameOf(input.hostname);
      names.push(made);
      return structuredClone(made);
    }
    if (last === 'verify' && found) {
      if (fake.verified) Object.assign(found, { status: 'active', expiresAt: null, record: null });
      return structuredClone(found);
    }
    if (last === 'remove') {
      fake.names = names.filter((n) => n !== found);
      return { hostname: input.hostname };
    }
    throw new Error(`not expected: ${name}`);
  };
  const at = (path: string[]): unknown =>
    new Proxy(() => {}, {
      apply: (_t, _this, args) => answer(path, args[0]),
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

const nameOf = (hostname: string, over: Partial<Name> = {}): Name => ({
  hostname,
  status: 'pending',
  verifiedAt: null,
  failingSince: null,
  expiresAt: '2027-01-10T09:00:00.000Z',
  record: { type: 'CNAME', name: hostname, value: 'cname.host.test' },
  ...over,
});
const activeName = (hostname: string, over: Partial<Name> = {}) =>
  nameOf(hostname, { status: 'active', expiresAt: null, record: null, ...over });

const meOf = (over: Record<string, unknown> = {}) =>
  withShell({
    user: { id: 'u1', email: 'a@b.c', name: 'A' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: { customize: true, manageMembers: true } as Record<string, boolean>,
    features: ['core', 'portal', 'portal.domains', 'domains.custom'],
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
    ...over,
  });

const refused = (code: string, data?: unknown) =>
  Object.assign(new Error('server words'), { code, data });
const validation = (code: string) =>
  refused('VALIDATION', { issues: [{ path: 'hostname', code, message: 'server words' }] });

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const words = en.portalSettings.domain;
const when = (iso: string) =>
  new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

let host: HTMLElement;
let root: Root;

async function settle(n = 8) {
  for (let i = 0; i < n; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

/** Loads the data as the route does, then draws the page. */
async function mount(which: 'portal' | 'workspace' = 'portal') {
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const portal = await import('../src/views/settings/portal-domain');
  const workspace = await import('../src/views/settings/domain');
  const { queryClient, meQuery } = await import('../src/api');
  queryClient.clear();
  queryClient.setQueryData(meQuery().queryKey, fake.me as never);
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  await i18n.loadNamespaces(['portalSettings', 'shell']);
  const { loadData } = which === 'portal' ? portal : workspace;
  const Page: FunctionComponent =
    which === 'portal' ? portal.PortalDomainPage : workspace.DomainPage;
  await loadData(fake.me as never, queryClient);
  await act(async () =>
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Page)),
      ),
    ),
  );
  await settle();
}

beforeEach(() => {
  fake.me = meOf();
  fake.names = [];
  fake.refusals = {};
  fake.verified = true;
  fake.portalUrl = 'https://acme.portal.test';
  fake.calls = [];
  fake.pushed = [];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
});

const made = (name: string) => fake.calls.filter((c) => c.name === name).map((c) => c.input);
const dialog = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
const row = (hostname: string) =>
  host.querySelector<HTMLElement>(`[data-domain="${hostname}"]`) as HTMLElement;
const listed = () =>
  [...host.querySelectorAll('[data-domain]')].map((r) => r.getAttribute('data-domain'));
const alerts = () => [...host.querySelectorAll('[role=alert]')].map((a) => a.textContent);

function button(name: string, within: ParentNode | null = host): HTMLButtonElement {
  const found = [...(within?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}
async function click(element: HTMLElement) {
  await act(async () => element.click());
  await settle();
}
async function add(hostname: string, press = words.add) {
  const input = host.querySelector('#domain-hostname') as HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    set?.call(input, hostname);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click(button(press));
}

describe('a name', () => {
  it('is asked for and stands there with its record and the day it ends', async () => {
    await mount();
    expect(host.textContent).toContain(words.none);
    await add(' portal.shop.test ');
    expect(made('portalDomains.request')).toEqual([{ hostname: 'portal.shop.test' }]);
    expect(host.querySelector('p[role=status]')?.textContent).toBe(
      'portal.shop.test was added. Create the DNS record, then verify.',
    );
    expect(row('portal.shop.test').textContent).toContain(words.pending);
    expect(row('portal.shop.test').textContent).toContain(when('2027-01-10T09:00:00.000Z'));
    const record = host.querySelector('[data-record-for="portal.shop.test"]') as HTMLElement;
    const cells = ['record-type', 'record-name', 'record-value'].map(
      (slot) => record.querySelector(`[data-slot="${slot}"]`)?.textContent,
    );
    expect(cells).toEqual(['CNAME', 'portal.shop.test', 'cname.host.test']);
    // The field is empty for the next one.
    expect((host.querySelector('#domain-hostname') as HTMLInputElement).value).toBe('');
  });

  it('whose record could not be asked for says so', async () => {
    fake.names = [nameOf('portal.shop.test', { record: null })];
    await mount();
    expect(host.querySelector('[data-record-for]')?.textContent).toContain(words.noRecord);
  });

  it('that fails says since when, and when it is taken away', async () => {
    fake.names = [
      activeName('portal.shop.test', { failingSince: '2026-12-29T10:00:00.000Z' }),
      activeName('help.shop.test'),
    ];
    await mount();
    const warnings = host.querySelectorAll('[data-failing-for]');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.textContent).toContain(words.failingTitle);
    expect(warnings[0]?.textContent).toContain(`since ${when('2026-12-29T10:00:00.000Z')}`);
    expect(warnings[0]?.textContent).toContain(`on ${when('2026-12-31T10:00:00.000Z')}`);
  });

  it('is active once its record is found, and says when it is not there yet', async () => {
    fake.names = [nameOf('portal.shop.test')];
    fake.verified = false;
    await mount();
    await click(button(words.verify));
    expect(host.querySelector('p[role=status]')?.textContent).toBe(words.notYet);
    expect(row('portal.shop.test').textContent).toContain(words.pending);
    fake.verified = true;
    await click(button(words.verify));
    expect(host.querySelector('p[role=status]')?.textContent).toBe(
      'portal.shop.test is verified and now answers for the portal.',
    );
    expect(row('portal.shop.test').textContent).toContain(words.active);
    expect(host.querySelector('[data-record-for]')).toBeNull();
  });

  it('is removed after a question that says who is signed out', async () => {
    fake.names = [activeName('portal.shop.test')];
    await mount();
    await click(button(words.remove));
    expect(dialog()?.textContent).toContain('Remove portal.shop.test?');
    expect(dialog()?.textContent).toContain(
      'Everybody who is signed in at this address is signed out.',
    );
    await click(button(words.cancel, dialog()));
    expect(dialog()).toBeNull();
    expect(made('portalDomains.remove')).toEqual([]);
    await click(button(words.remove));
    await click(button(words.remove, dialog()));
    expect(made('portalDomains.remove')).toEqual([{ hostname: 'portal.shop.test' }]);
    expect(listed()).toEqual([]);
    expect(host.textContent).toContain('portal.shop.test was removed.');
  });
});

describe('the focus', () => {
  const said = () => host.querySelector('[data-slot="domain-said"]');

  it('goes back to the button when the question is left', async () => {
    fake.names = [activeName('portal.shop.test')];
    await mount();
    const remove = button(words.remove);
    remove.focus();
    await click(remove);
    expect(dialog()?.contains(document.activeElement)).toBe(true);
    await click(button(words.cancel, dialog()));
    expect(document.activeElement).toBe(remove);
  });

  it('goes to what is said when the name went with its button', async () => {
    fake.names = [activeName('portal.shop.test')];
    await mount();
    const remove = button(words.remove);
    remove.focus();
    await click(remove);
    await click(button(words.remove, dialog()));
    expect(listed()).toEqual([]);
    expect(said()?.textContent).toBe(
      'portal.shop.test was removed. Now delete its DNS record at your DNS provider.',
    );
    expect(document.activeElement).toBe(said());
  });

  // The test's browser leaves the focus on a disabled button, as a real one does until it draws.
  it.each([
    ['an answer', {}, words.notYet],
    ['a refusal', { verify: refused('FORBIDDEN') }, words.errors.forbidden],
  ])(
    'goes to %s that comes before the browser took it from the disabled button',
    async (_, refusals, text) => {
      fake.names = [nameOf('portal.shop.test')];
      fake.verified = false;
      fake.refusals = refusals;
      await mount();
      const verify = button(words.verify);
      verify.focus();
      await click(verify);
      expect(said()?.textContent).toBe(text);
      expect(document.activeElement).toBe(said());
    },
  );

  it('stays with who went on to something else', async () => {
    fake.names = [nameOf('portal.shop.test')];
    fake.verified = false;
    await mount();
    const input = host.querySelector('#domain-hostname') as HTMLInputElement;
    input.focus();
    await click(button(words.verify));
    expect(said()?.textContent).toBe(words.notYet);
    expect(document.activeElement).toBe(input);
  });
});

describe('a refusal', () => {
  it.each([
    ['invalid', validation('invalid')],
    ['reserved', validation('reserved')],
    ['tooMany', validation('too_many')],
    ['generic', validation('something_new')],
    ['taken', refused('CONFLICT', { reason: 'hostname_taken' })],
    ['generic', refused('CONFLICT', { reason: 'another' })],
    ['forbidden', refused('FORBIDDEN')],
    ['generic', refused('INTERNAL_SERVER_ERROR')],
    ['generic', new Error('no connection')],
  ])('of a request says "%s"', async (text, refusal) => {
    fake.refusals.request = refusal;
    await mount();
    await add('portal.shop.test');
    expect(alerts()).toEqual([words.errors[text]]);
    expect(host.textContent).not.toContain('server words');
    // What was typed is still there.
    expect((host.querySelector('#domain-hostname') as HTMLInputElement).value).toBe(
      'portal.shop.test',
    );
  });

  it.each(['portal', 'workspace'] as const)(
    'because another workspace held the name says which record to create, on the %s page',
    async (which) => {
      const record = {
        type: 'TXT',
        name: '_workspace-proof.portal.shop.test',
        value: 'workspace-proof=0123456789abcdef',
      };
      fake.refusals.request = refused('CONFLICT', { reason: 'hostname_proof', record });
      await mount(which);
      const texts = which === 'portal' ? words : en.shell.domain;
      await add('portal.shop.test', texts.add);
      expect(alerts()).toEqual([texts.errors.proof]);
      const cells = [
        ...host.querySelectorAll('[data-slot="domain-said"] [data-slot="dns-record"] td'),
      ];
      expect(cells.map((c) => c.textContent)).toEqual([record.type, record.name, record.value]);
      // What was typed is still there, to ask again once the record stands.
      expect((host.querySelector('#domain-hostname') as HTMLInputElement).value).toBe(
        'portal.shop.test',
      );
    },
  );

  it.each(['portal', 'workspace'] as const)(
    'because nothing can be changed at the moment says that, on the %s page',
    async (which) => {
      // Not "Try again", which would never help (TUI23S19).
      fake.refusals.request = refused('TENANT_READ_ONLY');
      await mount(which);
      await add('portal.shop.test', which === 'portal' ? words.add : en.shell.domain.add);
      expect(alerts()).toEqual([en.billing.readOnly.refused]);
      expect((host.querySelector('#domain-hostname') as HTMLInputElement).value).toBe(
        'portal.shop.test',
      );
    },
  );

  it('while own addresses are not set up leaves the names listed and removable', async () => {
    fake.names = [nameOf('old.shop.test'), activeName('older.shop.test')];
    fake.refusals = { request: refused('NOT_FOUND'), verify: refused('NOT_FOUND') };
    await mount();
    await add('new.shop.test');
    expect(alerts()).toEqual(['Own addresses for portals are not set up on this platform yet.']);
    expect(listed()).toEqual(['old.shop.test', 'older.shop.test']);

    const reads = made('portalDomains.list').length;
    await click(button(words.verify, row('old.shop.test')));
    expect(alerts()).toEqual([
      'This name is not there any more, or own addresses are not set up on this platform yet.',
    ]);
    // The answer cannot be told apart, so the list is read anew.
    expect(made('portalDomains.list')).toHaveLength(reads + 1);
    expect(listed()).toEqual(['old.shop.test', 'older.shop.test']);

    await click(button(words.remove, row('old.shop.test')));
    await click(button(words.remove, dialog()));
    expect(alerts()).toEqual([]);
    expect(listed()).toEqual(['older.shop.test']);
  });

  it('of verify for a name that is gone takes it from the list', async () => {
    fake.names = [nameOf('old.shop.test')];
    await mount();
    fake.names = [];
    fake.refusals.verify = refused('NOT_FOUND');
    await click(button(words.verify));
    expect(alerts()).toEqual([words.errors.goneOrNotSetUp]);
    expect(listed()).toEqual([]);
  });

  it('of the removal says that the name is not there any more', async () => {
    fake.names = [activeName('old.shop.test')];
    fake.refusals.remove = refused('NOT_FOUND');
    await mount();
    await click(button(words.remove));
    await click(button(words.remove, dialog()));
    expect(alerts()).toEqual([words.errors.notFound]);
  });

  it('of the list offers to try again', async () => {
    fake.refusals.list = new Error('no connection');
    fake.names = [activeName('portal.shop.test')];
    await mount();
    expect(alerts()).toEqual([words.loadFailed]);
    fake.refusals = {};
    await click(button(en.common.tryAgain));
    expect(listed()).toEqual(['portal.shop.test']);
    expect(alerts()).toEqual([]);
  });
});

describe('the portal around it', () => {
  const back = () => host.querySelector<HTMLAnchorElement>('a[href="/settings/portal"]');
  const standard = () => host.querySelector('[data-slot="standard-address"]')?.textContent;

  it('shows the standard address and leads back, for who may open the settings', async () => {
    await mount();
    expect(standard()).toBe(`${words.standard} https://acme.portal.test`);
    await click(back() as HTMLElement);
    expect(fake.pushed).toEqual(['/settings/portal']);
  });

  it.each([
    ['without manageMembers', { grants: { customize: true } }],
    ['without the feature portal', { features: ['core', 'portal.domains'] }],
  ])('asks for neither %s', async (_name, over) => {
    fake.me = meOf(over);
    await mount();
    expect(made('portalSettings.get')).toEqual([]);
    expect(standard()).toBeUndefined();
    expect(back()).toBeNull();
    expect(host.querySelector('h1')?.textContent).toBe(words.title);
  });

  it('says that the standard address could not be loaded, and keeps the rest', async () => {
    fake.refusals['portalSettings.get'] = new Error('no connection');
    fake.names = [activeName('portal.shop.test')];
    await mount();
    expect(host.textContent).toContain(words.standardFailed);
    expect(listed()).toEqual(['portal.shop.test']);
  });
});

describe('who is refused', () => {
  it.each([
    ['without customize', { grants: { manageMembers: true } }],
    ['without the feature portal.domains', { features: ['core', 'portal', 'domains.custom'] }],
  ])('%s: the not-found page, and nothing is asked', async (_name, over) => {
    fake.me = meOf(over);
    await mount();
    expect(host.querySelector('h1')?.textContent).toBe('Page not found');
    expect(fake.calls).toEqual([]);
  });
});

describe('the two pages', () => {
  it('are one component: the same parts for both, each with its own data and words', async () => {
    fake.names = [
      nameOf('one.shop.test'),
      activeName('two.shop.test', { failingSince: '2026-12-29T10:00:00.000Z' }),
    ];
    const { domainPage } = await import('../src/views/settings/domain-page');
    expect(domainPage).toBeTypeOf('function');
    /** The parts the page is made of, but for those only the portal's page adds around them. */
    const parts = () =>
      [...host.querySelectorAll<HTMLElement>('[data-slot], [data-domain], [data-record-for], h2')]
        .map((e) => e.dataset.slot ?? e.dataset.domain ?? e.dataset.recordFor ?? e.tagName)
        .filter((slot) => slot !== 'page-state' && slot !== 'standard-address');
    await mount('workspace');
    const workspace = parts();
    expect(host.querySelector('h1')?.textContent).toBe(en.shell.domain.title);
    expect(new Set(fake.calls.map((c) => c.name))).toEqual(new Set(['domains.list']));
    await act(async () => root.unmount());
    root = createRoot(host);
    fake.calls = [];
    await mount('portal');
    expect(parts()).toEqual(workspace);
    expect(workspace).toContain('domain-status');
    expect(workspace).toContain('dns-record');
    expect(host.querySelector('h1')?.textContent).toBe(words.title);
    expect(made('domains.list')).toEqual([]);
  });

  it('has a text for every key the workspace page has', () => {
    const { loading, about, ...shared } = en.shell.domain;
    expect([loading, about]).not.toContain(undefined);
    expect(Object.keys(words)).toEqual(expect.arrayContaining(Object.keys(shared)));
    expect(Object.keys(words.errors)).toEqual(expect.arrayContaining(Object.keys(shared.errors)));
  });

  it("the workspace's page keeps its own words for a name that is gone", async () => {
    fake.names = [nameOf('old.shop.test')];
    fake.refusals.verify = refused('NOT_FOUND');
    await mount('workspace');
    await click(button(en.shell.domain.verify));
    expect(alerts()).toEqual([en.shell.domain.errors.notFound]);
  });
});
