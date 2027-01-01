// "Approvals" (autobuild/archive/TUI04/steps/TUI04S11.md): the two screens `/approvals` and `/approvals/$id`,
// rendered by the real client router inside the real shell against a fake API (set up as in
// page-data-settings.test.tsx). The fake answers like the server: the lists by filter and cursor,
// one approval, and a decision, with `me.approvals.open` for the number at the menu. Each test loads
// the app's modules afresh.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';
import { withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  me: null as unknown,
  config: null as unknown,
  /** What each call answers, by `group.procedure`; throws to refuse. */
  answers: {} as Record<string, (input: never) => unknown>,
  /** Calls held until the test lets them go, by name. */
  held: {} as Record<string, Promise<void> | undefined>,
  calls: [] as { name: string; input: unknown }[],
}));

function fakeApi(): unknown {
  const answer = async (name: string, input: unknown): Promise<unknown> => {
    fake.calls.push({ name, input });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fake.held[name];
    if (name === 'me.get') return structuredClone(fake.me);
    if (name === 'config.resolved') return structuredClone(fake.config);
    if (name === 'branding.get') return { name: 'Acme', logoUrl: null };
    if (name === 'tenants.mine') return [];
    const found = fake.answers[name];
    if (!found) throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
    return structuredClone(found(input as never));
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
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const text = en.workflows.approvals;
const errors = en.workflows.callErrors;

type Item = {
  id: string;
  title: string;
  createdAt: string;
  dueAt: string | null;
  state: 'open' | 'approved' | 'rejected' | 'cancelled';
  workflowName: string;
  record: { typeId: string; recordId: string; label: string } | null;
  myDecision: 'approve' | 'reject' | null;
};
type Person = {
  id: string;
  name: string;
  decision: 'approve' | 'reject' | null;
  decidedAt: string | null;
  comment: string | null;
};

const item = (id: string, over: Partial<Item> = {}): Item => ({
  id,
  title: `Title ${id}`,
  createdAt: '2026-12-01T10:00:00.000Z',
  dueAt: null,
  state: 'open',
  workflowName: 'Big deals',
  record: null,
  myDecision: null,
  ...over,
});
const person = (id: string, name: string, over: Partial<Person> = {}): Person => ({
  id,
  name,
  decision: null,
  decidedAt: null,
  comment: null,
  ...over,
});

/** The approvals of the fake server. */
const server = {
  items: [] as Item[],
  people: {} as Record<string, Person[]>,
  pageSize: 20,
};

const openItems = () => server.items.filter((i) => i.state === 'open' && i.myDecision === null);

const meOf = (over: Record<string, unknown> = {}) =>
  withShell({
    user: { id: 'u1', email: 'a@b.c', name: 'Ada' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: {} as Record<string, boolean>,
    features: ['core', 'workflows.approvals'],
    approvals: { open: openItems().length },
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
    ...over,
  });

const refusal = (code: string, data?: unknown, status?: number) =>
  Object.assign(new Error('server words'), { code, data, ...(status ? { status } : {}) });

function serve(): void {
  fake.answers = {
    'approvals.list': ({ filter, cursor }: { filter: string; cursor?: string }) => {
      const all = server.items.filter(
        (i) => (i.state === 'open' && i.myDecision === null) === (filter === 'open'),
      );
      const from = cursor ? Number(cursor) : 0;
      const next = from + server.pageSize;
      return {
        items: all.slice(from, next),
        nextCursor: next < all.length ? String(next) : null,
        open: openItems().length,
      };
    },
    'approvals.get': ({ id }: { id: string }) => {
      const found = server.items.find((i) => i.id === id);
      if (!found) throw refusal('NOT_FOUND');
      return { ...found, assignees: server.people[id] ?? [person('u1', 'Ada')] };
    },
    'approvals.decide': (input: { id: string; decision: 'approve' | 'reject' }) => {
      const found = server.items.find((i) => i.id === input.id) as Item;
      found.myDecision = input.decision;
      found.state = input.decision === 'approve' ? 'approved' : 'rejected';
      (fake.me as { approvals: { open: number } }).approvals.open = openItems().length;
      fake.me = meOf();
      return { state: found.state };
    },
  };
}

compileAppFirst(
  () => import('../src/screens/approvals.tsx'),
  () => import('../src/screens/approvals.$id.tsx'),
);

let mounted: { root: Root; host: HTMLElement } | null = null;
let host: HTMLElement;

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  // The workspace's colours are read without the API client: none here, and no server to ask.
  vi.stubGlobal('fetch', async () => ({ ok: false, json: async () => ({}) }));
  server.items = [item('a1'), item('a2')];
  server.people = {};
  server.pageSize = 20;
  fake.me = meOf();
  fake.config = {
    version: 1,
    config: {
      recordTypes: [],
      navigation: [],
      roles: [],
      heldRoleIds: [],
      grants: {},
      pages: [
        {
          id: 'p1',
          key: 'deal',
          name: { en: 'Deal' },
          params: [{ name: 'id' }],
          root: { type: 'detail', settings: { typeId: 'deals', recordId: { var: 'page.id' } } },
        },
      ],
    },
  };
  fake.held = {};
  fake.calls = [];
  serve();
});

afterEach(async () => {
  if (mounted) {
    const { root, host: at } = mounted;
    await act(async () => root.unmount());
    at.remove();
    mounted = null;
  }
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** What `find` finds, once it is there; each look has an `act` of its own. */
async function appears<T>(find: () => T | null | undefined | false, what: string): Promise<T> {
  return vi.waitFor(
    async () => {
      await act(() => new Promise((r) => setTimeout(r, 5)));
      const found = find();
      if (found === null || found === undefined || found === false) throw new Error(what);
      return found;
    },
    { timeout: 4_000 },
  );
}

/** Lets what was started go on, where a test then asks that nothing has happened. */
async function settle(n = 10): Promise<void> {
  for (let i = 0; i < n; i++) await act(() => new Promise((r) => setTimeout(r, 5)));
}

async function mountApp(path: string) {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  queryClient.setDefaultOptions({
    ...queryClient.getDefaultOptions(),
    queries: { ...queryClient.getDefaultOptions().queries, retry: false },
  });
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  host = document.createElement('div');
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
          { client: queryClient },
          createElement(RouterProvider, { router }),
        ),
      ),
    );
  });
  return { queryClient, router };
}

const page = () => host.querySelector<HTMLElement>('[data-slot="approvals-page"]');
const one = () => host.querySelector<HTMLElement>('[data-slot="approval-page"]');
const row = (id: string) => host.querySelector<HTMLElement>(`[data-approval="${id}"]`);
const made = (name: string) => fake.calls.filter((c) => c.name === name).map((c) => c.input);
const approvalCalls = () => fake.calls.filter((c) => c.name.startsWith('approvals.'));
const link = (href: string) => host.querySelector<HTMLAnchorElement>(`main a[href="${href}"]`);
const button = (name: string, within: ParentNode = document) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent === name);
const action = (name: string) =>
  document.querySelector<HTMLButtonElement>(`[data-action="${name}"]`);
const tab = (name: string) =>
  [...host.querySelectorAll<HTMLElement>('[role="tab"]')].find((e) => e.textContent === name);
const dialog = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
const field = () => host.querySelector<HTMLTextAreaElement>('textarea[name="comment"]');
const stateOf = () =>
  page()?.querySelector('[role="tabpanel"] [data-slot="page-state"]')?.getAttribute('data-state');
const notFound = () => host.textContent?.includes(en.shell.notFoundTitle) === true;
const menuEntry = () => host.querySelector('a[href="/approvals"]')?.closest('li') ?? null;

async function click(element: HTMLElement | null | undefined) {
  if (!element) throw new Error('nothing to click');
  element.focus();
  await act(async () => element.click());
}

async function type(value: string) {
  const input = await appears(field, 'no comment field');
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  await act(async () => {
    set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function press(element: Element | null | undefined, key: string) {
  if (!element) throw new Error('nothing to press a key on');
  await act(async () => {
    element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

async function openOne(id = 'a1') {
  const app = await mountApp(`/approvals/${id}`);
  await appears(() => one()?.querySelector('h2'), 'the approval did not show');
  return app;
}

function gate(name: string): () => void {
  let release: () => void = () => {};
  fake.held[name] = new Promise<void>((resolve) => {
    release = resolve;
  });
  return () => release();
}

describe('the list', () => {
  it('shows the open ones at first paint, with the record as a link, a name or nothing', async () => {
    server.items = [
      item('a1', { record: { typeId: 'deals', recordId: 'r1', label: 'Big deal' } }),
      item('a2', { record: { typeId: 'notes', recordId: 'r2', label: 'A note' } }),
      item('a3', { workflowName: 'Quiet' }),
    ];
    const release = gate('approvals.list');
    await mountApp('/approvals');
    await appears(() => made('approvals.list').length === 1, 'the loader did not ask');
    // The loader waits: the page, and so any loading state of its list, is not drawn yet.
    expect(page()).toBeNull();
    release();
    await appears(() => row('a1'), 'no rows');
    expect(made('approvals.list')).toEqual([{ filter: 'open' }]);
    expect(link('/p/p1?id=r1')?.textContent).toBe('Big deal');
    expect(row('a2')?.textContent).toContain('A note');
    expect(row('a2')?.querySelector('a[href^="/p/"]')).toBeNull();
    expect(row('a3')?.querySelectorAll('td')[2]?.innerHTML).toBe('');
    expect(row('a3')?.textContent).toContain('Quiet');
    expect(link('/approvals/a1')?.textContent).toBe('Title a1');
    expect(row('a1')?.querySelector('time')?.getAttribute('title')).toBe(
      '2026-12-01T10:00:00.000Z',
    );
    // The open tab has no state and no decision of one's own.
    expect(page()?.querySelectorAll('th')).toHaveLength(5);
  });

  it('marks in words what is overdue, only while it waits', async () => {
    server.items = [
      item('late', { dueAt: '2020-01-01T00:00:00.000Z' }),
      item('soon', { dueAt: '2999-01-01T00:00:00.000Z' }),
      item('over', { dueAt: '2020-01-01T00:00:00.000Z', state: 'approved' }),
    ];
    await mountApp('/approvals');
    await appears(() => row('late'), 'no rows');
    expect(row('late')?.querySelector('[data-slot="overdue"]')?.textContent).toContain(
      text.overdue,
    );
    expect(row('soon')?.querySelector('[data-slot="overdue"]')).toBeNull();
    const { router } = await import('../src/router.tsx');
    await act(async () => router.history.replace('/approvals?tab=decided'));
    await appears(() => row('over'), 'no decided row');
    expect(row('over')?.querySelector('[data-slot="overdue"]')).toBeNull();
  });

  it('goes to "Decided" by the arrow keys, with each state and the own decision', async () => {
    server.items = [
      item('w', { myDecision: 'approve' }),
      item('y', { state: 'approved', myDecision: 'approve' }),
      item('n', { state: 'rejected', myDecision: 'reject' }),
      item('c', { state: 'cancelled' }),
    ];
    await mountApp('/approvals');
    const open = await appears(() => tab(text.tabs.open), 'no tabs');
    await act(async () => open.focus());
    await press(open, 'ArrowRight');
    await appears(() => row('y'), 'the decided ones did not show');
    expect(window.location.search).toBe('?tab=decided');
    expect(document.activeElement).toBe(tab(text.tabs.decided));
    expect(tab(text.tabs.decided)?.getAttribute('aria-selected')).toBe('true');
    const cells = (id: string) =>
      [...(row(id)?.querySelectorAll('td') ?? [])].slice(5).map((td) => td.textContent);
    expect(cells('w')).toEqual([text.state.open, text.decision.approve]);
    expect(cells('y')).toEqual([text.state.approved, text.decision.approve]);
    expect(cells('n')).toEqual([text.state.rejected, text.decision.reject]);
    expect(cells('c')).toEqual([text.state.cancelled, '']);
  });

  it('says so when nothing waits and when nothing is decided', async () => {
    server.items = [];
    await mountApp('/approvals');
    await appears(() => stateOf() === 'empty', 'not empty');
    expect(page()?.textContent).toContain('Nothing waits for you.');
    const { router } = await import('../src/router.tsx');
    await act(async () => router.history.replace('/approvals?tab=decided'));
    await appears(() => page()?.textContent?.includes(text.empty.decided), 'no decided text');
  });

  it('shows that it loads, that it failed, and tries again', async () => {
    fake.answers['approvals.list'] = () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    await mountApp('/approvals');
    await appears(() => stateOf() === 'error', 'no error');
    expect(page()?.textContent).not.toContain('server words');
    const release = gate('approvals.list');
    serve();
    await click(button(en.common.tryAgain, page() as HTMLElement));
    await appears(() => page()?.querySelector('[role="status"]')?.textContent, 'nothing is said');
    expect(row('a1')).toBeNull();
    release();
    await appears(() => row('a1'), 'no rows after trying again');
    // A list that was never read shows the loading state.
    const slow = gate('approvals.list');
    const { router } = await import('../src/router.tsx');
    await act(async () => router.history.replace('/approvals?tab=decided'));
    await appears(() => stateOf() === 'loading', 'no loading state');
    slow();
    await appears(() => stateOf() === 'empty', 'not empty');
  });

  it('loads more by the cursor and puts the focus on the first new row', async () => {
    server.items = [item('a1'), item('a2'), item('a3')];
    server.pageSize = 2;
    await mountApp('/approvals');
    await appears(() => row('a2'), 'no rows');
    expect(row('a3')).toBeNull();
    const answers = fake.answers['approvals.list'] as (input: never) => unknown;
    fake.answers['approvals.list'] = () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    await click(button(text.loadMore));
    await appears(() => page()?.textContent?.includes(text.loadMoreFailed), 'no failure said');
    expect(row('a2')).not.toBeNull();
    fake.answers['approvals.list'] = answers;
    await click(button(text.loadMore));
    await appears(() => row('a3'), 'no third row');
    expect(made('approvals.list').at(-1)).toEqual({ filter: 'open', cursor: '2' });
    expect(button(text.loadMore)).toBeUndefined();
    await appears(() => document.activeElement === link('/approvals/a3'), 'focus was lost');
  });

  it('is cards on a phone, with the badge and every fact', async () => {
    const real = window.matchMedia.bind(window);
    vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
      query === '(max-width: 639px)'
        ? ({ matches: true, addEventListener() {}, removeEventListener() {} } as never)
        : real(query),
    );
    server.items = [
      item('y', {
        state: 'approved',
        myDecision: 'approve',
        record: { typeId: 'deals', recordId: 'r1', label: 'Big deal' },
      }),
    ];
    await mountApp('/approvals?tab=decided');
    const card = await appears(() => row('y'), 'no card');
    expect(card.tagName).toBe('LI');
    expect(page()?.querySelector('table')).toBeNull();
    expect(card.className).toContain('rounded-xl');
    expect(card.querySelector('[data-status="approved"]')?.textContent).toBe(text.state.approved);
    expect(card.textContent).toContain('Big deals');
    expect(card.textContent).toContain(`${text.columns.mine}: ${text.decision.approve}`);
    expect(card.querySelector('a[href="/p/p1?id=r1"]')).not.toBeNull();
    // What a finger presses is 40 px high: both links of the card, and the tabs in their list.
    for (const a of card.querySelectorAll('a')) {
      expect(a.className.split(' ')).toEqual(
        expect.arrayContaining(['max-sm:inline-flex', 'max-sm:min-h-10']),
      );
    }
    expect(host.querySelector('[role="tablist"]')?.className).toContain('max-sm:h-12!');
  });
});

describe('who has the screens', () => {
  it.each(['/approvals', '/approvals/a1'])(
    'without the feature %s is the not-found page: no entry, no number, no request',
    async (path) => {
      fake.me = meOf({ features: ['core'] });
      await mountApp(path);
      await appears(notFound, 'no not-found page');
      await settle();
      expect(approvalCalls()).toEqual([]);
      expect(menuEntry()).toBeNull();
    },
  );

  it('is the not-found page alone once the server knows no approvals any more', async () => {
    fake.answers['approvals.list'] = () => {
      throw refusal('NOT_FOUND');
    };
    await mountApp('/approvals');
    await appears(notFound, 'no not-found page');
    expect(page()).toBeNull();
    expect(host.querySelectorAll('main h1')).toHaveLength(1);
  });

  it('has a loader that reads nothing without the feature or for a locked workspace', async () => {
    const { loadData } = await import('../src/screens/approvals.tsx');
    const { queryClient } = await import('../src/api.ts');
    await loadData(meOf({ features: ['core'] }) as never, queryClient);
    await loadData(meOf({ locked: true }) as never, queryClient);
    expect(fake.calls).toEqual([]);
    await loadData(meOf() as never, queryClient);
    expect(made('approvals.list')).toEqual([{ filter: 'open' }]);
    expect(queryClient.getQueryData(['approvals', 'list', 'open'])).toBeDefined();
  });

  it('asks nothing of the approvals on another page of the app, which shows the number', async () => {
    (fake.config as { config: { pages: unknown[] } }).config.pages = [];
    await mountApp('/');
    await appears(() => menuEntry(), 'no menu entry');
    await settle();
    expect(approvalCalls()).toEqual([]);
    expect(menuEntry()?.textContent).toContain(text.menu);
    expect(menuEntry()?.textContent).toContain('2 approvals waiting');
  });

  it('shows somebody who was not asked the not-found page and nothing of the approval', async () => {
    server.items = [];
    await mountApp('/approvals/a1');
    await appears(notFound, 'no not-found page');
    expect(one()).toBeNull();
    expect(host.textContent).not.toContain('Title a1');
  });
});

describe('one approval', () => {
  it('shows what it is about and who was asked, with their decisions and comments', async () => {
    server.items = [
      item('a1', {
        dueAt: '2020-01-01T00:00:00.000Z',
        record: { typeId: 'deals', recordId: 'r1', label: 'Big deal' },
      }),
    ];
    server.people.a1 = [
      person('u1', 'Ada'),
      person('u2', 'Bo', {
        decision: 'approve',
        decidedAt: '2026-12-02T08:00:00.000Z',
        comment: 'Looks right',
      }),
      person('u3', ''),
    ];
    await openOne();
    const shown = one() as HTMLElement;
    expect(shown.querySelector('h1')?.textContent).toBe('Title a1');
    // Its title is a text somebody wrote: a long word wraps and never widens a phone's page.
    expect(shown.querySelector('h1')?.classList.contains('wrap-anywhere')).toBe(true);
    expect(shown.querySelector('[data-status="open"]')?.textContent).toBe(text.state.open);
    expect(shown.textContent).toContain('Big deals');
    expect(link('/p/p1?id=r1')?.textContent).toBe('Big deal');
    expect(shown.querySelector('[data-slot="overdue"]')).not.toBeNull();
    // A name is muted and its value stands out, as on every detail page; a long value wraps.
    for (const dt of shown.querySelectorAll('dt')) {
      expect([...dt.classList]).toContain('text-muted-foreground');
      expect([...(dt.nextElementSibling as Element).classList]).toEqual(
        expect.arrayContaining(['font-semibold', 'wrap-anywhere']),
      );
    }
    const who = (id: string) => shown.querySelector(`[data-person="${id}"]`)?.textContent;
    expect(who('u1')).toBe(`Ada (you)${text.decision.pending}`);
    expect(who('u2')).toContain('Looks right');
    expect(who('u2')).toContain(`${text.decision.approve} · `);
    expect(who('u3')).toContain(text.someone);
    expect(field()).not.toBeNull();
  });

  it('calls the reader without a name as the user menu does, and nobody "left"', async () => {
    fake.me = meOf({ user: { id: 'u1', email: 'a@b.c', name: '' } });
    // The server's `''`: a member without a name, or one who is no longer a member.
    server.people.a1 = [person('u1', ''), person('u2', '')];
    await openOne();
    const who = (id: string) => one()?.querySelector(`[data-person="${id}"]`)?.textContent;
    expect(who('u1')).toBe(`a@b.c (you)${text.decision.pending}`);
    expect(who('u2')).toBe(`Someone${text.decision.pending}`);
  });

  it('says that it failed to load and tries again', async () => {
    fake.answers['approvals.get'] = () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    await mountApp('/approvals/a1');
    const again = await appears(() => button(en.common.tryAgain), 'no way to try again');
    serve();
    await click(again);
    await appears(() => one()?.querySelector('h2'), 'it did not load');
    expect(made('approvals.get')).toEqual([{ id: 'a1' }, { id: 'a1' }]);
  });

  it.each([
    [
      'who decided, when one of them was enough',
      { state: 'rejected' },
      [person('u1', 'Ada'), person('u2', 'Bo', { decision: 'reject' })],
      'Decided by Bo.',
    ],
    ['that its workflow was stopped', { state: 'cancelled' }, [person('u1', 'Ada')], 'stopped'],
    [
      'that the others are waited for',
      { myDecision: 'approve' },
      [person('u1', 'Ada', { decision: 'approve' }), person('u2', 'Bo')],
      'waiting',
    ],
  ] as const)('says %s, and asks nothing more', async (_name, over, people, says) => {
    server.items = [item('a1', over)];
    server.people.a1 = [...people];
    await openOne();
    const outcome = one()?.querySelector('[data-slot="outcome"]')?.textContent;
    expect(outcome).toBe(says === 'stopped' || says === 'waiting' ? text[says] : says);
    expect(one()?.querySelector('[data-slot="decide"]')).toBeNull();
  });
});

describe('the decision', () => {
  it('approves untouched with nothing but the decision, then reads and shows it all anew', async () => {
    const { router } = await openOne();
    await appears(() => menuEntry()?.textContent?.includes('2 approvals waiting'), 'no number');
    fake.calls = [];
    await click(action('approve'));
    await appears(() => page() && row('a2'), 'not back at the list');
    const [sent] = made('approvals.decide') as Record<string, string>[];
    expect(Object.keys(sent ?? {}).sort()).toEqual(['commandId', 'decision', 'id']);
    expect(sent).toMatchObject({ id: 'a1', decision: 'approve' });
    expect(router.state.location.pathname).toBe('/approvals');
    expect(row('a1')).toBeNull();
    await appears(() => document.activeElement === page()?.querySelector('h1'), 'focus not moved');
    await appears(() => document.body.textContent?.includes(text.done.approve), 'no toast');
    await appears(() => menuEntry()?.textContent?.includes('1 approval waiting'), 'old number');
    expect(made('me.get').length).toBeGreaterThan(0);
    expect(made('approvals.get')).toEqual([{ id: 'a1' }]);
    expect(made('approvals.list')).toContainEqual({ filter: 'open' });
  });

  it('asks before it rejects, gives the focus back, and sends the comment', async () => {
    await openOne();
    await type('Too dear');
    await click(action('reject'));
    await appears(dialog, 'no question');
    expect(dialog()?.textContent).toContain(text.confirm.title);
    expect(dialog()?.contains(document.activeElement)).toBe(true);
    await press(document.activeElement, 'Escape');
    await appears(() => !dialog(), 'the question stays');
    await appears(() => document.activeElement === action('reject'), 'focus not given back');
    expect(made('approvals.decide')).toEqual([]);
    await click(action('reject'));
    await appears(dialog, 'no question');
    await click(button(en.common.cancel, dialog() as HTMLElement));
    await appears(() => !dialog(), 'the question stays');
    expect(made('approvals.decide')).toEqual([]);
    await click(action('reject'));
    await click(await appears(() => action('confirm-reject'), 'no confirm'));
    await appears(() => page(), 'not back at the list');
    expect(made('approvals.decide')).toEqual([
      expect.objectContaining({ decision: 'reject', comment: 'Too dear' }),
    ]);
    await appears(() => document.body.textContent?.includes(text.done.reject), 'no toast');
  });

  it('counts the comment by characters and refuses more than 1,000', async () => {
    await openOne();
    const used = () => one()?.querySelector('[data-slot="used"]')?.textContent;
    // Each of these is one character and two UTF-16 units.
    await type('\u{1F600}'.repeat(1001));
    expect(used()).toBe('1001 of 1000 characters');
    expect(field()?.getAttribute('aria-invalid')).toBe('true');
    expect(one()?.textContent).toContain(errors.too_long);
    await click(action('approve'));
    expect(document.activeElement).toBe(field());
    await click(action('reject'));
    await settle();
    expect(dialog()).toBeNull();
    expect(made('approvals.decide')).toEqual([]);
    await type('\u{1F600}'.repeat(1000));
    expect(used()).toBe('1000 of 1000 characters');
    expect(field()?.hasAttribute('aria-invalid')).toBe(false);
    await click(action('approve'));
    await appears(() => made('approvals.decide').length === 1, 'not sent');
  });

  it('sends one command for a double press, and the buttons keep the focus', async () => {
    await openOne();
    const release = gate('approvals.decide');
    await click(action('approve'));
    await click(action('approve'));
    await appears(() => action('approve')?.getAttribute('aria-disabled') === 'true', 'not busy');
    await click(action('approve'));
    expect(action('approve')?.disabled).toBe(false);
    expect(document.activeElement).toBe(action('approve'));
    expect(made('approvals.decide')).toHaveLength(1);
    release();
    await appears(() => page(), 'not back at the list');
    expect(made('approvals.decide')).toHaveLength(1);
  });

  it('takes no second press between the answer and the list', async () => {
    await openOne();
    // The list is slow: the page of the approval stands until it is there.
    const release = gate('approvals.list');
    const reread = gate('approvals.get');
    await click(action('approve'));
    await appears(() => document.body.textContent?.includes(text.done.approve), 'no answer');
    await settle();
    expect(action('approve')?.getAttribute('aria-disabled')).toBe('true');
    await click(action('approve'));
    await click(action('reject'));
    await settle();
    expect(dialog()).toBeNull();
    expect(made('approvals.decide')).toHaveLength(1);
    release();
    reread();
    await appears(() => page(), 'not back at the list');
    expect(made('approvals.decide')).toHaveLength(1);
  });

  it('says a refusal at the form and brings it into sight', async () => {
    const shown = vi.spyOn(Element.prototype, 'scrollIntoView');
    await openOne();
    fake.answers['approvals.decide'] = () => {
      throw refusal('FORBIDDEN');
    };
    await click(action('approve'));
    const said = await appears(
      () => one()?.querySelector<HTMLElement>('[data-slot="problem"]'),
      'nothing is said',
    );
    expect(said.nextElementSibling?.getAttribute('data-slot')).toBe('decide');
    expect(shown.mock.contexts).toEqual([said]);
    expect(document.activeElement).toBe(action('approve'));
  });

  it('sends the same command again after no answer, and a new one after a refusal', async () => {
    await openOne();
    let failure: unknown = new TypeError('Failed to fetch');
    fake.answers['approvals.decide'] = () => {
      throw failure;
    };
    const ids = () => (made('approvals.decide') as { commandId: string }[]).map((c) => c.commandId);
    const send = async (count: number) => {
      await appears(() => !action('approve')?.getAttribute('aria-disabled'), 'still busy');
      await click(action('approve'));
      await appears(() => ids().length === count, 'not sent');
      // The next failure is set once this one was answered, or a slow machine answers with the next.
      await appears(() => !action('approve')?.getAttribute('aria-disabled'), 'not answered');
    };
    await send(1);
    await appears(() => one()?.textContent?.includes(errors.generic), 'no text');
    await send(2);
    failure = refusal('BAD_GATEWAY', undefined, 502);
    await send(3);
    failure = refusal('TENANT_READ_ONLY');
    await send(4);
    await send(5);
    const [first, second, third, fourth, fifth] = ids();
    expect([second, third, fourth]).toEqual([first, first, first]);
    expect(fifth).not.toBe(first);
  });

  it.each([
    ['not_open', { state: 'cancelled' }, text.stopped],
    ['decided', { state: 'rejected', myDecision: 'reject' }, null],
  ] as const)(
    'on a conflict (%s) reads it again and says what happened',
    async (reason, now, says) => {
      await openOne();
      fake.answers['approvals.decide'] = () => {
        Object.assign(server.items[0] as Item, now);
        throw refusal('CONFLICT', { reason });
      };
      await click(action('approve'));
      await appears(() => one()?.querySelector(`[data-status="${now.state}"]`), 'not read again');
      expect(one()?.textContent).toContain(errors[reason]);
      expect(one()?.querySelector('[data-slot="outcome"]')?.textContent ?? null).toBe(says);
      expect(one()?.querySelector('[data-slot="decide"]')).toBeNull();
      expect(made('me.get').length).toBeGreaterThan(1);
      // The pressed button is gone: the focus is on what happened.
      expect(document.activeElement).toBe(one()?.querySelector('[data-slot="problem"]'));
    },
  );

  it('stays where the person went while the answer was on its way', async () => {
    const { router } = await openOne();
    const release = gate('approvals.decide');
    await click(action('approve'));
    await appears(() => made('approvals.decide').length === 1, 'not sent');
    await act(async () => router.history.push('/approvals/a2'));
    await appears(() => one()?.querySelector('h1')?.textContent === 'Title a2', 'not on the next');
    release();
    await appears(() => document.body.textContent?.includes(text.done.approve), 'no toast');
    await settle();
    expect(router.state.location.pathname).toBe('/approvals/a2');
  });

  it('is the not-found page when the server no longer knows it', async () => {
    await openOne();
    fake.answers['approvals.decide'] = () => {
      throw refusal('NOT_FOUND');
    };
    await click(action('approve'));
    await appears(notFound, 'no not-found page');
    expect(one()).toBeNull();
  });

  it.each([
    ['a preview that changes nothing', 'FORBIDDEN', errors.forbidden],
    ['a read-only workspace', 'TENANT_READ_ONLY', errors.tenant_read_only],
  ])('keeps what was typed and says why in %s', async (_name, code, says) => {
    const { router } = await openOne();
    fake.answers['approvals.decide'] = () => {
      throw refusal(code);
    };
    await type('Keep me');
    await click(action('approve'));
    await appears(() => one()?.querySelector('[role="alert"]')?.textContent === says, 'no text');
    expect(field()?.value).toBe('Keep me');
    expect(one()?.textContent).not.toContain('server words');
    expect(router.state.location.pathname).toBe('/approvals/a1');
  });

  it('says, reads and sends nothing once another person has signed in', async () => {
    const { queryClient, router } = await openOne();
    const release = gate('approvals.decide');
    await click(action('approve'));
    await appears(() => made('approvals.decide').length === 1, 'not sent');
    fake.me = meOf({ user: { id: 'u2', email: 'b@b.c', name: 'Bo' } });
    await act(async () => {
      queryClient.setQueryData(['me'], fake.me);
    });
    await appears(() => field() && one()?.textContent?.includes(text.assignees), 'no new page');
    await settle();
    const before = fake.calls.length;
    release();
    await settle(20);
    expect(fake.calls.slice(before).map((c) => c.name)).toEqual([]);
    expect(made('approvals.decide')).toHaveLength(1);
    expect(router.state.location.pathname).toBe('/approvals/a1');
    expect(document.body.textContent).not.toContain(text.done.approve);
    expect(one()?.querySelector('[role="alert"]')).toBeNull();
  });

  it('has both buttons 44 px high on a phone', async () => {
    await openOne();
    for (const name of ['approve', 'reject']) {
      expect(action(name)?.className.split(' ')).toEqual(
        expect.arrayContaining(['h-11', 'sm:h-9']),
      );
      expect(action(name)?.tagName).toBe('BUTTON');
    }
  });
});

describe('the shared parts', () => {
  it('name a refusal by its reason or code, and say the general text for an unknown one', async () => {
    const { workflowProblem } = await import('../src/views/workflows/errors.ts');
    expect(workflowProblem(refusal('CONFLICT', { reason: 'command_used' }))).toBe('command_used');
    expect(workflowProblem(refusal('CONFLICT', { reason: 'new_one' }))).toBe('conflict');
    expect(workflowProblem(refusal('VALIDATION', { issues: [{ code: 'too_long' }] }))).toBe(
      'too_long',
    );
    expect(workflowProblem(refusal('VALIDATION', { issues: [{ code: 'other' }] }))).toBe('invalid');
    expect(workflowProblem(refusal('TEAPOT'))).toBe('generic');
    expect(workflowProblem(refusal('toString'))).toBe('generic');
  });

  it('says how long something took in its two largest units', async () => {
    const { Duration } = await import('../src/views/workflows/parts.tsx');
    const { I18nextProvider, initI18n } = await import('@erp/i18n');
    const { createRoot } = await import('react-dom/client');
    const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
    host = document.createElement('div');
    const root = createRoot(host);
    mounted = { root, host };
    const took = async (to: string | null) => {
      await act(async () => {
        root.render(
          createElement(
            I18nextProvider,
            { i18n },
            createElement(Duration, { from: '2026-12-01T00:00:00.000Z', to }),
          ),
        );
      });
      return host.textContent;
    };
    expect(await took('2026-12-01T00:00:00.000Z')).toBe('0 sec');
    expect(await took('2026-12-01T00:02:05.000Z')).toBe('2 min 5 sec');
    expect(await took('2026-12-02T03:04:05.000Z')).toBe('1 day 3 hr');
    expect(await took('2026-12-01T01:00:09.000Z')).toBe('1 hr');
    expect(await took(null)).toBe('');
  });
});
