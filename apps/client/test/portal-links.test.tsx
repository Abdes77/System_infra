// The public links (`/settings/portal/links`, TUI23S14) against a fake API: the list in every state,
// revoking, and the drawer that makes a link with every refusal, the choices that follow the record,
// the bounds of the end over a change to summer time, and the address that exists once. The records
// are those of a fake block runtime. The catalog is the real English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type BlockRuntime, BlockRuntimeContext } from '@erp/blocks';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PORTAL_LINK_FAULTS } from '../../../packages/api-contract/src/contract/portal-links.ts';
import {
  boundsAt,
  endAllowed,
  firstEnd,
  instantOf,
  toInput,
} from '../src/views/settings/portal-links/link-form.ts';
import { withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Row = Record<string, unknown> & { id: string; state: string };
type Input = Record<string, unknown> | undefined;
const TOKEN = 'tok3n-that-opens-the-record';
const URL_ONCE = `https://acme.portal.test/l#${TOKEN}`;
const fake = vi.hoisted(() => ({
  me: null as unknown,
  config: null as unknown,
  links: [] as unknown[],
  /** What `options` answers, by record. */
  options: {} as Record<string, unknown>,
  people: [] as { id: string; name: string }[],
  /** What a procedure fails with, by name, until it is taken away. */
  refusals: {} as Record<string, unknown>,
  /** A call that waits for it before it answers: by name, or by name and record. */
  held: {} as Record<string, Promise<void>>,
  calls: [] as { name: string; input: unknown }[],
  pushed: [] as string[],
  /** What the block runtime answers for the names of records, instead of `NAMES`. */
  labels: null as null | { status: string; labels: Record<string, string> },
}));

function fakeApi(): unknown {
  const answer = async (name: string, input: Input): Promise<unknown> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    fake.calls.push({ name, input });
    if (name === 'me.get') return structuredClone(fake.me);
    if (name === 'config.resolved') return structuredClone(fake.config);
    await (fake.held[`${name} ${input?.recordId}`] ?? fake.held[name]);
    if (fake.refusals[name]) throw fake.refusals[name];
    const links = fake.links as Row[];
    if (name === 'people.list') {
      const ids = input?.ids as string[];
      return { people: fake.people.filter((p) => ids.includes(p.id)) };
    }
    if (name === 'portalLinks.list') {
      const limit = Number(input?.limit);
      const all = input?.includeEnded
        ? links
        : links.filter((l) => l.state === 'active' || l.state === 'suspended');
      const from = input?.cursor ? all.findIndex((l) => l.id === input.cursor) + 1 : 0;
      const page = all.slice(from, from + limit);
      const more = all.length > from + limit;
      return { links: structuredClone(page), nextCursor: more ? page.at(-1)?.id : null };
    }
    if (name === 'portalLinks.options') {
      return structuredClone(fake.options[String(input?.recordId)]);
    }
    if (name === 'portalLinks.create') {
      const link = linkOf('made', { ...input, label: 'Red Rafts' });
      links.unshift(link);
      return { link, url: URL_ONCE, shownTypeIds: [], leftOutTypeIds: [] };
    }
    if (name === 'portalLinks.revoke') {
      const link = links.find((l) => l.id === input?.id) as Row;
      Object.assign(link, {
        state: 'revoked',
        suspendedBy: null,
        revokedAt: '2026-12-30T12:00:00.000Z',
      });
      return structuredClone(link);
    }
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

function linkOf(id: string, over: Record<string, unknown> = {}): Row {
  return {
    id,
    typeId: 'company',
    recordId: 'r1',
    label: 'Blue Boats',
    roleId: 'r-client',
    roleName: { en: 'Client' },
    pageId: 'p-home',
    pageTitle: { en: 'Your company' },
    paramName: 'id',
    note: null,
    expiresAt: '2027-01-05T10:00:00.000Z',
    revokedAt: null,
    createdBy: 'u1',
    createdAt: '2026-12-29T10:00:00.000Z',
    state: 'active',
    suspendedBy: null,
    ...over,
  };
}

const HOME = { id: 'p-home', title: { en: 'Your company' }, paramNames: ['id'], home: true };
const FILES = { id: 'p-files', title: { en: 'Files' }, paramNames: ['id', 'other'], home: false };
const CLIENT = {
  id: 'r-client',
  name: { en: 'Client' },
  shownTypeIds: ['contact', 'unseen'],
  leftOutTypeIds: ['ticket'],
  pages: [FILES, HOME],
};
const BOARD = {
  id: 'r-board',
  name: { en: 'Board member' },
  shownTypeIds: [],
  leftOutTypeIds: [],
  pages: [FILES],
};
const optionsOf = (over: Record<string, unknown> = {}) => ({
  roles: [CLIENT],
  unusable: [],
  minHours: 1,
  maxDays: 90,
  portalOn: true,
  ...over,
});

const NAMES: Record<string, string> = { r1: 'Blue Boats', r2: 'Red Rafts', c1: 'Pat' };
const RECORDS: Record<string, string[]> = { company: ['r1', 'r2'], contact: ['c1'] };
const runtime = {
  useRecords: ({ typeId }: { typeId: string }) => ({
    status: 'success',
    rows: (RECORDS[typeId] ?? []).map((id) => ({ id, typeId })),
    error: null,
    hasMore: false,
    loadMore() {},
    refetch() {},
  }),
  useLabels: (_type: string, ids: readonly string[]) =>
    fake.labels ?? {
      status: 'success',
      labels: Object.fromEntries(ids.filter((i) => NAMES[i]).map((i) => [i, NAMES[i] as string])),
    },
} as unknown as BlockRuntime;

const typeOf = (id: string, name: string, plural: string, named = true, read = true) => ({
  id,
  key: id,
  name: { en: name },
  pluralName: { en: plural },
  ...(named ? { labelFieldId: `${id}-name` } : {}),
  fields: [],
  access: { read: { allow: read } },
});
const CONFIG = {
  version: 1,
  config: {
    recordTypes: [
      typeOf('ticket', 'Ticket', 'Tickets'),
      typeOf('company', 'Company', 'Companies'),
      typeOf('contact', 'Contact', 'Contacts'),
      typeOf('line', 'Line', 'Lines', false),
      typeOf('secret', 'Secret', 'Secrets', true, false),
    ],
    navigation: [],
    pages: [],
    heldRoleIds: [],
    grants: {},
    roles: [],
  },
};

const meOf = (over: Record<string, unknown> = {}) =>
  withShell({
    user: { id: 'u1', email: 'a@b.c', name: 'A' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: {} as Record<string, boolean>,
    features: ['core', 'portal', 'portal.links'],
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
    ...over,
  });
const MANAGER = { grants: { manageMembers: true } };

const refused = (code: string, data?: unknown) =>
  Object.assign(new Error('server words'), { code, data });
const validation = (path: string, code: string) =>
  refused('VALIDATION', { issues: [{ path, code, message: 'server words' }] });

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const words = en.portalSettings.links;
const people = en.portalSettings.people;
const when = (iso: string) =>
  new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

let host: HTMLElement;
let root: Root;

async function settle(n = 8) {
  for (let i = 0; i < n; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}
/** Holds the answers of a procedure, or of it for one record; the function lets them go. */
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

/** Loads the data as the route does, then draws the page. */
async function mount() {
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const { loadData, PortalLinksPage } = await import('../src/views/settings/portal-links');
  const { queryClient, meQuery, configQuery } = await import('../src/api');
  queryClient.clear();
  queryClient.setQueryData(meQuery().queryKey, fake.me as never);
  queryClient.setQueryData(configQuery().queryKey, fake.config as never);
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  await i18n.loadNamespaces(['portalSettings', 'records', 'billing']);
  await loadData(fake.me as never, queryClient);
  await act(async () =>
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(
          QueryClientProvider,
          { client: new QueryClient() },
          createElement(
            BlockRuntimeContext.Provider,
            { value: runtime },
            createElement(PortalLinksPage),
          ),
        ),
      ),
    ),
  );
  await settle();
}

beforeEach(() => {
  fake.me = meOf();
  fake.config = CONFIG;
  fake.links = [];
  fake.options = { r1: optionsOf(), r2: optionsOf(), c1: optionsOf() };
  fake.people = [{ id: 'u1', name: 'Ada' }];
  fake.refusals = {};
  fake.held = {};
  fake.calls = [];
  fake.pushed = [];
  fake.labels = null;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const made = (name: string) => fake.calls.filter((c) => c.name === name).map((c) => c.input);
const row = (id: string) => host.querySelector<HTMLElement>(`[data-link="${id}"]`);
const listed = () =>
  [...host.querySelectorAll('[data-link]')].map((r) => r.getAttribute('data-link'));
const cells = (id: string) => [...(row(id)?.children ?? [])].map((c) => c.textContent);
const heads = () => [...host.querySelectorAll('thead th')].map((h) => h.textContent);
const sheet = () => document.querySelector<HTMLElement>('[data-slot="sheet-content"]');
const dialog = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
const said = () => host.querySelector<HTMLElement>('[data-slot="portal-said"]')?.textContent;
const slot = (name: string) => sheet()?.querySelector<HTMLElement>(`[data-slot="${name}"]`);

const buttons = (name: string, within: ParentNode | null = document) =>
  [...(within?.querySelectorAll('button') ?? [])].filter((b) => b.textContent === name);
function button(name: string, within: ParentNode | null = document): HTMLButtonElement {
  const [found] = buttons(name, within);
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}
async function click(element: HTMLElement) {
  element.focus();
  await act(async () => element.click());
  await settle();
}
function labelled<T extends HTMLElement = HTMLInputElement>(label: string): T | null {
  const found = [...(sheet()?.querySelectorAll('label') ?? [])].find(
    (l) => l.textContent === label,
  );
  return (found && (document.getElementById(found.htmlFor) as T | null)) ?? null;
}
const control = <T extends HTMLElement = HTMLInputElement>(label: string): T => {
  const found = labelled<T>(label);
  if (!found) throw new Error(`no control "${label}"`);
  return found;
};
async function type(label: string, value: string) {
  const input = control<HTMLInputElement | HTMLSelectElement>(label);
  const select = input instanceof HTMLSelectElement;
  const proto = select ? HTMLSelectElement : HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(proto.prototype, 'value')?.set;
  await act(async () => {
    set?.call(input, value);
    input.dispatchEvent(new Event(select ? 'change' : 'input', { bubbles: true }));
  });
  await settle();
}
const choices = (label: string) =>
  [...control<HTMLSelectElement>(label).options].map((o) => o.textContent);
/** Chooses a record in the search box. */
async function pick(name: string) {
  await act(async () => control(words.form.record).focus());
  const option = [...(sheet()?.querySelectorAll<HTMLElement>('[role=option]') ?? [])].find(
    (o) => o.textContent === name,
  );
  await click(option as HTMLElement);
}
/** The text of the error of a field. */
const under = (field: string) =>
  sheet()?.querySelector(`[data-field="${field}"] [role=alert]`)?.textContent;
const save = () => click(button(words.form.save, sheet()));
/** Opens the drawer and chooses a company. */
async function choose(name = 'Red Rafts') {
  await click(button(words.new, host));
  await type(people.form.type, 'company');
  await pick(name);
}

describe('the list', () => {
  it('has the record, role, page, note, end and state of each link, newest first', async () => {
    fake.links = [linkOf('new', { note: 'For the audit' }), linkOf('old', { recordId: 'r2' })];
    await mount();
    expect(made('portalLinks.list')).toEqual([{ limit: 50 }]);
    expect(listed()).toEqual(['new', 'old']);
    expect(heads()).toEqual(['Record', 'Role', 'Page', 'End', 'State', 'Actions']);
    expect(cells('new')).toEqual([
      'Blue BoatsCompanyFor the audit',
      'Client',
      'Your company',
      when('2027-01-05T10:00:00.000Z'),
      words.state.active,
      words.revoke.button,
    ]);
    expect(host.textContent).toContain(words.helpOwn);
  });

  it('names what the member cannot see or is gone', async () => {
    fake.links = [
      linkOf('a', { label: null, roleName: null, pageTitle: null, typeId: 'gone' }),
      linkOf('b', { label: '' }),
    ];
    await mount();
    expect(cells('a').slice(0, 3)).toEqual([people.recordHidden, people.roleGone, words.pageGone]);
    expect(cells('b')[0]).toBe(`${people.recordUnnamed}Company`);
  });

  it.each(Object.keys(words.suspended))(
    'says of a link suspended by %s that it does not open now, and what brings it back',
    async (suspendedBy) => {
      fake.links = [linkOf('s', { state: 'suspended', suspendedBy })];
      await mount();
      const state = row('s')?.querySelector('[data-slot="link-state"]');
      expect(state?.textContent).toBe(`${words.state.suspended}${words.suspended[suspendedBy]}`);
      expect(words.suspended[suspendedBy]).toContain('The link opens again when');
      expect(state?.textContent).not.toContain(words.state.expired);
    },
  );

  it('has a sentence for every reason the server can give', () => {
    expect(Object.keys(words.suspended).sort()).toEqual(
      [...PORTAL_LINK_FAULTS, 'portal_off', 'record_gone'].sort(),
    );
    expect(Object.keys(words.faults).sort()).toEqual([...PORTAL_LINK_FAULTS].sort());
  });

  it('shows ended and revoked ones when asked, with words for each', async () => {
    fake.links = [
      linkOf('open'),
      linkOf('ended', { state: 'expired', expiresAt: '2026-12-01T10:00:00.000Z' }),
      linkOf('shut', { state: 'revoked', revokedAt: '2026-12-20T10:00:00.000Z' }),
    ];
    await mount();
    expect(listed()).toEqual(['open']);
    await click(host.querySelector('[role=checkbox]') as HTMLElement);
    expect(made('portalLinks.list').at(-1)).toEqual({ limit: 50, includeEnded: true });
    expect(listed()).toEqual(['open', 'ended', 'shut']);
    const states = ['ended', 'shut'].map(
      (id) => row(id)?.querySelector('[data-slot="link-state"]')?.textContent,
    );
    expect(states).toEqual([
      words.state.expired,
      `${words.state.revoked}Revoked ${when('2026-12-20T10:00:00.000Z')}`,
    ]);
    // Everything but a revoked one can be revoked.
    expect(buttons(words.revoke.button, row('ended'))).toHaveLength(1);
    expect(buttons(words.revoke.button, row('shut'))).toHaveLength(0);
  });

  it('loads 50 at a time', async () => {
    fake.links = Array.from({ length: 60 }, (_, i) => linkOf(`l${i}`));
    await mount();
    expect(listed()).toHaveLength(50);
    expect(host.textContent).toContain('The newest 50 links');
    await click(button(people.more, host));
    expect(made('portalLinks.list').at(-1)).toEqual({ limit: 50, cursor: 'l49' });
    expect(listed()).toHaveLength(60);
    expect(host.textContent).toContain('60 links');
    // The button is gone: the focus goes on with the first new row.
    expect(document.activeElement).toBe(row('l50'));
  });

  it('keeps the first ones when more could not be loaded', async () => {
    fake.links = Array.from({ length: 60 }, (_, i) => linkOf(`l${i}`));
    await mount();
    fake.refusals['portalLinks.list'] = new Error('no connection');
    await click(button(people.more, host));
    expect(listed()).toHaveLength(50);
    expect(host.querySelector('[role=alert]')?.textContent).toBe(words.moreFailed);
  });

  it('says that there is none, with and without the ended ones', async () => {
    await mount();
    expect(host.textContent).toContain(words.noneOpen);
    await click(host.querySelector('[role=checkbox]') as HTMLElement);
    expect(host.textContent).toContain(words.empty);
  });

  it('says that the portal is not switched on for the company', async () => {
    fake.refusals['portalLinks.list'] = refused('NOT_FOUND');
    await mount();
    expect(host.textContent).toContain(words.notThere);
    expect(buttons(words.new, host)).toEqual([]);
  });

  it('offers to try again when it could not be loaded', async () => {
    fake.refusals['portalLinks.list'] = new Error('no connection');
    fake.links = [linkOf('a')];
    await mount();
    expect(host.querySelector('[role=alert]')?.textContent).toBe(words.loadFailed);
    fake.refusals = {};
    await click(button(en.common.tryAgain, host));
    expect(listed()).toEqual(['a']);
  });

  it('is a list of cards on a phone, with the same words', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as never,
    );
    fake.me = meOf(MANAGER);
    fake.links = [linkOf('a', { note: 'For the audit' })];
    await mount();
    expect(host.querySelector('table')).toBeNull();
    for (const text of ['Blue Boats', 'For the audit', 'Client', 'Your company', 'Ada', 'Open']) {
      expect(row('a')?.textContent).toContain(text);
    }
    expect(buttons(words.revoke.button, row('a'))).toHaveLength(1);
  });

  it('is not there without the feature, and nothing is asked', async () => {
    fake.me = meOf({ features: ['core', 'portal'] });
    await mount();
    expect(host.querySelector('h1')?.textContent).toBe('Page not found');
    expect(fake.calls).toEqual([]);
  });
});

describe('who made a link', () => {
  it('is said to a holder of manageMembers alone', async () => {
    fake.links = [linkOf('a'), linkOf('b', { createdBy: 'u9' }), linkOf('c', { createdBy: 'u5' })];
    fake.people.push({ id: 'u5', name: '' });
    await mount();
    expect(heads()).not.toContain(words.columns.maker);
    expect(made('people.list')).toEqual([]);
    expect(host.querySelector('a[href="/settings/portal"]')).toBeNull();
    await act(async () => root.unmount());
    root = createRoot(host);
    fake.me = meOf(MANAGER);
    await mount();
    expect(heads()).toContain(words.columns.maker);
    expect(made('people.list')).toEqual([{ ids: ['u1', 'u5', 'u9'] }]);
    expect(listed().map((id) => cells(id ?? '')[3])).toEqual([
      'Ada',
      words.formerMember,
      words.makerUnnamed,
    ]);
    expect(host.textContent).toContain(words.helpAll);
    expect(host.querySelector('a[href="/settings/portal"]')).not.toBeNull();
  });

  it('is never called a former member while the names are read or could not be', async () => {
    fake.me = meOf(MANAGER);
    fake.links = [linkOf('a')];
    const release = hold('people.list');
    await mount();
    expect(cells('a')[3]).toBe('…');
    fake.refusals['people.list'] = new Error('no connection');
    await release();
    expect(cells('a')[3]).toBe(words.makerUnread);
  });
});

describe('revoking', () => {
  const ask = (id: string) => click(button(words.revoke.button, row(id)));
  const confirm = () => click(button(words.revoke.button, dialog()));

  it.each([
    ['open', {}],
    ['suspended', { state: 'suspended', suspendedBy: 'portal_off' }],
    ['ended', { state: 'expired' }],
  ])('an %s link asks, names the record and says that it is for good', async (_name, over) => {
    fake.links = [linkOf('a', over), linkOf('b')];
    await mount();
    await click(host.querySelector('[role=checkbox]') as HTMLElement);
    await ask('a');
    expect(dialog()?.textContent).toContain('Revoke the link to Blue Boats?');
    expect(dialog()?.textContent).toContain('This cannot be undone.');
    await click(button(en.common.cancel, dialog()));
    expect(made('portalLinks.revoke')).toEqual([]);
    await ask('a');
    await confirm();
    expect(made('portalLinks.revoke')).toEqual([{ id: 'a' }]);
    expect(said()).toBe('The link to Blue Boats was revoked.');
    expect(row('a')?.textContent).toContain(words.state.revoked);
    expect(buttons(words.revoke.button, row('a'))).toHaveLength(0);
  });

  it('gives every link a button of its own name, and says in the question which one it is', async () => {
    const soon = '2027-01-02T10:00:00.000Z';
    fake.links = [
      linkOf('noted', { note: 'For Pat' }),
      linkOf('soon', { expiresAt: soon }),
      linkOf('first'),
      linkOf('second'),
      linkOf('other', { recordId: 'r2', label: 'Red Rafts' }),
      linkOf('nameless', { label: '' }),
      linkOf('hidden', { label: null }),
      // It has no button, so it makes nothing of the others ambiguous.
      linkOf('ended', { recordId: 'r2', label: 'Red Rafts', state: 'revoked', revokedAt: soon }),
    ];
    await mount();
    await click(host.querySelector('[role=checkbox]') as HTMLElement);
    const names = Object.fromEntries(
      listed().map((id) => [
        id,
        row(id as string)
          ?.querySelector('button')
          ?.getAttribute('aria-label'),
      ]),
    );
    const end = `ends ${when('2027-01-05T10:00:00.000Z')}`;
    expect(names).toEqual({
      noted: `Revoke the link to Blue Boats, For Pat, ${end}`,
      soon: `Revoke the link to Blue Boats, ends ${when(soon)}`,
      first: `Revoke the link to Blue Boats, ${end}, number 1`,
      second: `Revoke the link to Blue Boats, ${end}, number 2`,
      other: 'Revoke the link to Red Rafts',
      nameless: `Revoke the link to ${people.recordUnnamed}`,
      hidden: `Revoke the link to ${people.recordHidden}`,
      ended: undefined,
    });
    const which = () => dialog()?.querySelector('[data-slot="which-link"]')?.textContent;
    await ask('second');
    expect(which()).toBe(`${end}, number 2`);
    await click(button(en.common.cancel, dialog()));
    await ask('other');
    expect(which()).toBeUndefined();
  });

  it('takes the row from the list of the open ones', async () => {
    fake.links = [linkOf('a'), linkOf('b')];
    await mount();
    await ask('a');
    await confirm();
    expect(listed()).toEqual(['b']);
    // The row is gone with its button: the line that says so has the focus.
    expect(document.activeElement?.getAttribute('data-slot')).toBe('portal-said');
  });

  it('does not leave the link as open when the list cannot be read again', async () => {
    fake.links = [linkOf('a')];
    await mount();
    await ask('a');
    fake.refusals['portalLinks.list'] = new Error('no connection');
    await confirm();
    expect(row('a')?.textContent).toContain(words.state.revoked);
    expect(host.textContent).toContain(words.stale);
  });

  it.each([
    ['gone', refused('NOT_FOUND')],
    ['busy', refused('RATE_LIMITED')],
    ['general', new Error('no connection')],
  ])('says "%s" when it was refused', async (text, refusal) => {
    fake.links = [linkOf('a')];
    fake.refusals['portalLinks.revoke'] = refusal;
    await mount();
    await ask('a');
    await confirm();
    expect(said()).toBe(words.revoke[text]);
    expect(row('a')?.textContent).toContain(words.state.active);
  });
});

describe('the choices of a new link', () => {
  it('offers the types with a name that the member reads, and needs a record', async () => {
    await mount();
    await click(button(words.new, host));
    expect(choices(people.form.type)).toEqual([words.form.choose, 'Company', 'Contact', 'Ticket']);
    expect(sheet()?.textContent).toContain(words.form.needRecord);
    await save();
    expect(made('portalLinks.create')).toEqual([]);
    expect(made('portalLinks.options')).toEqual([]);
  });

  it('chooses the only role and its home page, and sends them with the end and the note', async () => {
    await mount();
    await choose();
    expect(made('portalLinks.options')).toEqual([{ typeId: 'company', recordId: 'r2' }]);
    expect(control<HTMLSelectElement>(words.form.role).value).toBe('r-client');
    expect(choices(words.form.role)).toEqual(['Client']);
    expect(control<HTMLSelectElement>(words.form.page).value).toBe('p-home');
    // Its page has one parameter, so there is nothing to choose.
    expect(labelled(words.form.param)).toBeNull();
    await type(words.form.note, '  For the audit ');
    expect(sheet()?.textContent).toContain('13 of 200 characters');
    const end = control(words.form.end).value;
    await save();
    expect(made('portalLinks.create')).toEqual([
      {
        typeId: 'company',
        recordId: 'r2',
        roleId: 'r-client',
        pageId: 'p-home',
        expiresAt: new Date(end).toISOString(),
        note: 'For the audit',
      },
    ]);
    const ahead = new Date(end).getTime() - Date.now();
    expect(Math.round(ahead / 86_400_000)).toBe(7);
  });

  it('asks for the role and the page where nothing can be chosen by itself', async () => {
    fake.options.r2 = optionsOf({
      roles: [CLIENT, { ...BOARD, pages: [FILES, { ...FILES, id: 'p-more' }] }],
    });
    await mount();
    await choose();
    await save();
    expect(under('role')).toBe(words.form.errors.role_missing);
    expect(document.activeElement).toBe(control(words.form.role));
    await type(words.form.role, 'r-board');
    expect(under('role')).toBeUndefined();
    await save();
    expect(under('page')).toBe(words.form.errors.page_missing);
    expect(made('portalLinks.create')).toEqual([]);
  });

  it('offers the parameter only when there is more than one', async () => {
    await mount();
    await choose();
    await type(words.form.page, 'p-files');
    expect(choices(words.form.param)).toEqual([words.form.paramAuto, 'id', 'other']);
    await type(words.form.param, 'other');
    await save();
    expect(made('portalLinks.create')).toEqual([
      expect.objectContaining({ pageId: 'p-files', paramName: 'other' }),
    ]);
  });

  it('says what anybody with the address sees, and what the role would show besides', async () => {
    await mount();
    await choose();
    const sees = slot('link-sees')?.textContent;
    expect(sees).toContain(
      `Anybody with the address sees: Red Rafts (Company), and records of these types: Contacts and ${people.form.hiddenType}.`,
    );
    expect(sees).toContain('Not shown, although the role allows it: Tickets.');
  });

  it.each([
    ['has none', { status: 'success', labels: { r2: '' } }, people.recordUnnamed],
    ['could not be read', { status: 'error', labels: {} }, words.form.chosenRecord],
    ['is still read', { status: 'pending', labels: {} }, '…'],
  ])('says of a record whose name %s no more than is known', async (_name, labels, name) => {
    await mount();
    await choose();
    fake.labels = labels;
    // Another draw of the drawer reads the names again.
    await type(words.form.note, 'x');
    expect(slot('link-sees')?.textContent).toContain(
      `Anybody with the address sees: ${name} (Company),`,
    );
  });

  it('drops a slow answer for the record that was chosen before', async () => {
    fake.options.r1 = optionsOf({ roles: [{ ...CLIENT, name: { en: 'Old answer' } }] });
    fake.options.r2 = optionsOf({ roles: [BOARD] });
    const release = hold('portalLinks.options r1');
    await mount();
    await choose('Blue Boats');
    expect(labelled(words.form.role)).toBeNull();
    await click(button(en.records.field.clear, sheet()));
    await pick('Red Rafts');
    expect(choices(words.form.role)).toEqual(['Board member']);
    await release();
    expect(choices(words.form.role)).toEqual(['Board member']);
    expect(sheet()?.textContent).not.toContain('Old answer');
  });

  it('asks again when the type changes, and lets nothing of the old one stand', async () => {
    fake.options.c1 = optionsOf({ roles: [BOARD] });
    await mount();
    await choose();
    await type(people.form.type, 'contact');
    expect(labelled(words.form.role)).toBeNull();
    await pick('Pat');
    expect(made('portalLinks.options').at(-1)).toEqual({ typeId: 'contact', recordId: 'c1' });
    expect(choices(words.form.role)).toEqual(['Board member']);
  });

  it('says why no role can be used, and has no way to save', async () => {
    const faults = Object.keys(words.faults);
    fake.options.r2 = optionsOf({
      roles: [],
      unusable: faults.map((fault) => ({ id: fault, name: { en: `Role ${fault}` }, fault })),
    });
    await mount();
    await choose();
    expect(slot('no-role')?.textContent).toBe(words.form.noneUsable);
    const reasons = [...(slot('unusable-roles')?.querySelectorAll('li') ?? [])].map(
      (li) => li.textContent,
    );
    expect(reasons).toEqual(faults.map((fault) => `Role ${fault}: ${words.faults[fault]}`));
    expect(button(words.form.save, sheet()).getAttribute('aria-disabled')).toBe('true');
    await save();
    expect(made('portalLinks.create')).toEqual([]);
  });

  it('lists the roles that cannot be used below one that can', async () => {
    fake.options.r2 = optionsOf({
      unusable: [{ id: 'x', name: { en: 'Partner' }, fault: 'exceeds_own_rights' }],
    });
    await mount();
    await choose();
    expect(slot('unusable-roles')?.textContent).toContain(
      `Partner: ${words.faults.exceeds_own_rights}`,
    );
    expect(control<HTMLSelectElement>(words.form.role).value).toBe('r-client');
  });

  it('says that there is no role for customers at all', async () => {
    fake.options.r2 = optionsOf({ roles: [] });
    await mount();
    await choose();
    expect(slot('no-role')?.textContent).toBe(words.form.noRole);
  });

  it.each([
    ['who may open it gets the way to the settings', MANAGER, 1],
    ['another member does not', {}, 0],
  ])('while the portal is off nothing can be saved: %s', async (_name, over, ways) => {
    fake.me = meOf(over);
    fake.options.r2 = optionsOf({ portalOn: false });
    await mount();
    await choose();
    expect(slot('portal-off')?.textContent).toContain(words.form.portalOff);
    expect(buttons(words.form.save, sheet())).toEqual([]);
    const links = sheet()?.querySelectorAll<HTMLElement>('a[href="/settings/portal"]');
    expect(links).toHaveLength(ways);
    if (links?.[0]) {
      await click(links[0]);
      expect(fake.pushed).toEqual(['/settings/portal']);
    }
  });

  it.each([
    [refused('FORBIDDEN'), 'You may not share this record.'],
    [validation('recordId', 'unknown_record'), words.form.errors.unknown_record],
  ])('says at the record why it cannot be shared', async (refusal, sentence) => {
    fake.refusals['portalLinks.options'] = refusal;
    await mount();
    await choose();
    expect(under('record')).toBe(sentence);
    expect(labelled(words.form.role)).toBeNull();
  });

  it.each([
    ['options_general', new Error('no connection')],
    ['options_general', refused('INTERNAL_SERVER_ERROR')],
  ])('offers to ask again when the choices could not be loaded', async (text, refusal) => {
    fake.refusals['portalLinks.options'] = refusal;
    await mount();
    await choose();
    expect(sheet()?.textContent).toContain(words.form.errors[text]);
    fake.refusals = {};
    await click(button(en.common.tryAgain, sheet()));
    expect(choices(words.form.role)).toEqual(['Client']);
  });

  it('asks before what was chosen is lost', async () => {
    await mount();
    await choose();
    await click(button(en.common.cancel, sheet()));
    expect(dialog()?.textContent).toContain(en.common.leave.title);
    await click(button(en.common.leave.leave, dialog()));
    expect(sheet()).toBeNull();
  });
});

describe('a refusal of create', () => {
  it.each([
    ['record', refused('FORBIDDEN'), 'You may not share this record.'],
    ['record', validation('recordId', 'unknown_record'), words.form.errors.unknown_record],
    ['role', validation('roleId', 'not_portal_role'), words.faults.not_portal_role],
    ['role', validation('roleId', 'role_cannot_read'), words.faults.role_cannot_read],
    ['role', validation('roleId', 'exceeds_own_rights'), words.faults.exceeds_own_rights],
    ['page', validation('pageId', 'unknown_page'), words.form.errors.unknown_page],
    ['param', validation('paramName', 'page_has_no_record_param'), words.form.errors.no_param],
    ['note', validation('note', 'invalid'), words.form.errors.note_invalid],
    ['note', validation('note', 'too_long'), words.form.errors.note_long],
  ])('stands at its field: %s', async (field, refusal, sentence) => {
    fake.refusals['portalLinks.create'] = refusal;
    await mount();
    await choose();
    await type(words.form.note, 'Kept');
    await save();
    expect(under(field)).toBe(sentence);
    expect(sheet()?.textContent).not.toContain('server words');
    expect(control(words.form.note).value).toBe('Kept');
    // It is said until something is changed.
    await type(words.form.note, 'Another');
    expect(under(field)).toBeUndefined();
  });

  it('of the end names the first and the last time', async () => {
    fake.refusals['portalLinks.create'] = validation('expiresAt', 'expiry_out_of_range');
    await mount();
    await choose();
    await save();
    expect(under('end')).toMatch(/^Choose an end between .+\d{4}.+ and .+\d{4}.+\.$/);
  });

  it.each([
    [refused('RATE_LIMITED'), words.form.errors.busy],
    [refused('TENANT_LOCKED'), words.form.errors.notNow],
    [refused('NOT_FOUND'), words.notThere],
    [refused('TENANT_READ_ONLY'), en.billing.readOnly.refused],
    [
      refused('QUOTA_EXCEEDED', { key: 'portal.links', used: 1000, limit: 1000 }),
      'No link was made: the company has 1000 of 1000 public links. Revoke one first.',
    ],
  ])('without a field stands above the buttons', async (refusal, sentence) => {
    fake.refusals['portalLinks.create'] = refusal;
    await mount();
    await choose();
    await save();
    expect(sheet()?.querySelector('[data-slot=alert-description]')).not.toBeNull();
    expect(sheet()?.textContent).toContain(sentence);
  });

  it('because the portal went off says so as before, and takes the button away', async () => {
    fake.refusals['portalLinks.create'] = validation('portal', 'portal_off');
    await mount();
    await choose();
    await save();
    expect(slot('portal-off')?.textContent).toContain(words.form.portalOff);
    expect(buttons(words.form.save, sheet())).toEqual([]);
  });

  // Busy and moving can also refuse the read that follows the write.
  it.each([
    ['whose answer was lost', new Error('no connection')],
    ['of a busy workspace', refused('TENANT_BUSY')],
    ['of a workspace that is moved', refused('TENANT_MOVING')],
  ])('%s says that a link may be there, and reads the list', async (_what, refusal) => {
    fake.refusals['portalLinks.create'] = refusal;
    await mount();
    await choose();
    const reads = made('portalLinks.list').length;
    await save();
    expect(sheet()?.textContent).toContain(words.form.errors.general);
    expect(made('portalLinks.list')).toHaveLength(reads + 1);
  });

  it('comes before the call for a note that is too long and an end that is empty', async () => {
    await mount();
    await choose();
    await type(words.form.note, 'é'.repeat(201));
    expect(sheet()?.textContent).toContain('201 of 200 characters');
    await type(words.form.end, '');
    await save();
    expect(under('note')).toBe(words.form.errors.note_long);
    expect(under('end')).toBe(words.form.errors.end_missing);
    expect(document.activeElement).toBe(control(words.form.end));
    expect(made('portalLinks.create')).toEqual([]);
  });
});

describe('the end of a link', () => {
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  const inZone = (zone: string, run: () => void) => {
    const before = process.env.TZ;
    process.env.TZ = zone;
    try {
      run();
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  };

  it('keeps its bounds over a change to summer time', () => {
    // Summer time begins in Berlin on 28 March 2027 at 02:00, which is 01:00 in UTC.
    inZone('Europe/Berlin', () => {
      const now = Date.parse('2027-03-25T11:00:20.000Z');
      const limits = { minHours: 1, maxDays: 7 };
      const { from, to } = boundsAt(limits, now);
      // Whole minutes inside the bounds: 12:00:20 there is 13:01 to 13:00 one hour later on the clock.
      expect(toInput(from)).toBe('2027-03-25T13:01');
      expect(toInput(to)).toBe('2027-04-01T13:00');
      expect(to - now).toBeLessThanOrEqual(7 * DAY);
      // The first choice keeps the time of day.
      expect(firstEnd(limits, now)).toBe('2027-04-01T12:00');
      expect(instantOf('2027-04-01T12:00')).toBe('2027-04-01T10:00:00.000Z');
      expect(endAllowed('2027-04-01T11:00:00.000Z', limits, now)).toBe(true);
      expect(endAllowed('2027-04-01T11:01:00.000Z', limits, now)).toBe(false);
      expect(endAllowed('2027-03-25T12:01:00.000Z', limits, now)).toBe(true);
      expect(endAllowed('2027-03-25T12:00:00.000Z', limits, now)).toBe(false);
    });
  });

  it('is never first chosen past the last day, also when the clock goes back', () => {
    // Summer time ends in Berlin on 31 October 2027: seven days there are 169 hours.
    inZone('Europe/Berlin', () => {
      const now = Date.parse('2027-10-28T10:00:00.000Z');
      expect(firstEnd({ minHours: 1, maxDays: 7 }, now)).toBe('2027-11-04T11:00');
      expect(firstEnd({ minHours: 1, maxDays: 90 }, now)).toBe('2027-11-04T12:00');
      expect(firstEnd({ minHours: 1, maxDays: 2 }, now)).toBe('2027-10-30T12:00');
    });
  });

  it('has the bounds on its input and the zone in words, and is compared again at the save', async () => {
    fake.options.r2 = optionsOf({ maxDays: 30 });
    await mount();
    await choose();
    const input = control(words.form.end);
    const now = Date.now();
    expect(Date.parse(input.min) - now).toBeGreaterThan(HOUR - 60_000);
    expect(Date.parse(input.max) - now).toBeLessThanOrEqual(30 * DAY);
    const zone = new Intl.DateTimeFormat('en', { timeZoneName: 'long' })
      .formatToParts(new Date(input.value))
      .find((p) => p.type === 'timeZoneName')?.value;
    expect(zone).toBeTruthy();
    expect(sheet()?.querySelector('[data-field=end]')?.textContent).toContain(zone);
    // Two hours ahead is allowed when it is typed, and not any more when it is saved later.
    await type(words.form.end, toInput(now + 2 * HOUR));
    vi.spyOn(Date, 'now').mockReturnValue(now + 90 * 60_000);
    await save();
    expect(under('end')).toContain('Choose an end between');
    expect(made('portalLinks.create')).toEqual([]);
  });

  it.each([
    ['too early', 30 * 60_000],
    ['too late', 91 * DAY],
  ])('is refused before the call when it is %s', async (_name, ahead) => {
    await mount();
    await choose();
    await type(words.form.end, toInput(Date.now() + ahead));
    await save();
    expect(under('end')).toContain('Choose an end between');
    expect(made('portalLinks.create')).toEqual([]);
  });
});

describe('the address of a new link', () => {
  const field = () => control(words.address.label);
  const clipboard = (writeText: (text: string) => Promise<void>) =>
    vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: { writeText } } }));

  /** Every place the page could have left the token in, as one text. */
  async function places(): Promise<string> {
    const { queryClient } = await import('../src/api');
    const inputs = [...document.querySelectorAll<HTMLInputElement>('input, textarea')];
    return JSON.stringify([
      document.documentElement.outerHTML,
      inputs.map((input) => input.value),
      queryClient
        .getQueryCache()
        .getAll()
        .map(({ queryKey, state }) => [queryKey, state]),
      queryClient
        .getMutationCache()
        .getAll()
        .map(({ state, options }) => [state, options.mutationKey]),
      Object.entries(localStorage),
      Object.entries(sessionStorage),
      window.location.href,
      document.title,
      document.cookie,
      window.history.state,
      fake.pushed,
    ]);
  }

  it('stands there marked, and is in one field only while it is shown', async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level),
    );
    await mount();
    await choose();
    await save();
    expect(sheet()?.textContent).toContain(words.address.once);
    expect(field().value).toBe(URL_ONCE);
    expect(field().readOnly).toBe(true);
    expect(document.activeElement).toBe(field());
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, URL_ONCE.length]);
    expect(buttons(words.form.save, sheet())).toEqual([]);
    const { queryClient } = await import('../src/api');
    const cached = JSON.stringify([
      queryClient
        .getMutationCache()
        .getAll()
        .map((m) => m.state),
      queryClient
        .getQueryCache()
        .getAll()
        .map((q) => q.state),
    ]);
    expect(cached).not.toContain(TOKEN);
    for (const e of document.querySelectorAll('*')) {
      if (e === field()) continue;
      for (const { value } of e.attributes) expect(value).not.toContain(TOKEN);
    }
    for (const log of logs) expect(JSON.stringify(log.mock.calls)).not.toContain(TOKEN);
  });

  it('is copied by the button; then closing asks nothing and the token is nowhere', async () => {
    const written: string[] = [];
    clipboard(async (text) => void written.push(text));
    await mount();
    await choose();
    await save();
    expect(await places()).toContain(TOKEN);
    await click(button(words.address.copy, sheet()));
    expect(written).toEqual([URL_ONCE]);
    expect(sheet()?.textContent).toContain(words.address.copied);
    await click(buttons(en.common.close, sheet()).at(-1) as HTMLElement);
    expect(dialog()).toBeNull();
    expect(sheet()).toBeNull();
    expect(await places()).not.toContain(TOKEN);
    // The list has the new row, without the address.
    expect(row('made')?.textContent).toContain('Red Rafts');
  });

  it('asks before it is lost uncopied, and is nowhere afterwards', async () => {
    await mount();
    await choose();
    await save();
    const close = () => buttons(en.common.close, sheet()).at(-1) as HTMLElement;
    await click(close());
    expect(dialog()?.textContent).toContain(words.address.leave.title);
    await click(button(words.address.leave.keep, dialog()));
    expect(field().value).toBe(URL_ONCE);
    await click(close());
    await click(button(words.address.leave.leave, dialog()));
    expect(sheet()).toBeNull();
    expect(await places()).not.toContain(TOKEN);
    // A new drawer begins empty.
    await click(button(words.new, host));
    expect(control<HTMLSelectElement>(people.form.type).value).toBe('');
    expect(await places()).not.toContain(TOKEN);
  });

  it('is copied by hand where the browser has no clipboard, and the whole of it counts', async () => {
    clipboard(async () => {
      throw new Error('not allowed');
    });
    await mount();
    await choose();
    await save();
    await click(button(words.address.copy, sheet()));
    expect(sheet()?.textContent).toContain(words.address.byHand);
    expect(document.activeElement).toBe(field());
    const copy = () =>
      act(async () => {
        field().dispatchEvent(new Event('copy', { bubbles: true }));
      });
    field().setSelectionRange(0, 5);
    await copy();
    expect(sheet()?.textContent).not.toContain(words.address.copied);
    field().select();
    await copy();
    expect(sheet()?.textContent).toContain(words.address.copied);
    await click(buttons(en.common.close, sheet()).at(-1) as HTMLElement);
    expect(sheet()).toBeNull();
  });

  it('is that of the record that was sent: nothing changes while it is made', async () => {
    const release = hold('portalLinks.create');
    await mount();
    await choose();
    await save();
    expect(sheet()?.querySelector('fieldset')?.disabled).toBe(true);
    // A second press sends nothing.
    await click(button(en.common.saving, sheet()));
    await release();
    expect(made('portalLinks.create')).toHaveLength(1);
    expect(field().value).toBe(URL_ONCE);
  });
});
