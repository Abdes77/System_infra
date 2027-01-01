// "Settings, Workflows, Runs" (autobuild/archive/TUI04/steps/TUI04S14.md): `/settings/workflows/runs`, rendered by
// the real client router inside the real shell against a fake API (set up as in
// workflow-settings.test.tsx). The fake answers like the server: runs of the filter asked for, in
// pages, one run with its steps, "cancel" and "try again". Each test loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RUN_ERROR_CODES } from '../../../packages/server/src/workflows/codes.ts';
import { compileAppFirst } from './compile-app.ts';
import { withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  me: null as unknown,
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
    if (name === 'config.resolved') {
      const config = { recordTypes: [], navigation: [], roles: [], heldRoleIds: [], grants: {} };
      return { version: 1, config: { ...config, pages: [] } };
    }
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
const arXB = JSON.parse(readFileSync('packages/i18n/locales/ar-XB.json', 'utf8'));
const text = en.workflows.runs;
const status = en.workflows.status;
const errors = en.workflows.callErrors;

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const W1 = uuid(1);
const W2 = uuid(2);
const GONE = uuid(3);
const TYPE = uuid(50);
const RECORD = uuid(60);

type Run = {
  id: string;
  workflowId: string;
  workflowName: string;
  triggerKind: 'record' | 'schedule' | 'button' | 'webhook';
  status: 'running' | 'waiting' | 'paused' | 'done' | 'failed' | 'cancelled';
  depth: number;
  startedAt: string;
  finishedAt: string | null;
  errorCode: string | null;
  errorStep: string | null;
  record: { typeId: string; recordId: string; label: string } | null;
  startedBy: { id: string; name: string } | null;
};
type Step = {
  id: string;
  stepId: string;
  name: string;
  type: string;
  status: string;
  startedAt: string | null;
  finishedAt: string | null;
  errorCode: string | null;
  waitUntil: string | null;
  output: Record<string, string | number | boolean>;
};

const run = (n: number, over: Partial<Run> = {}): Run => ({
  id: uuid(100 + n),
  workflowId: W1,
  workflowName: 'Big deals',
  triggerKind: 'record',
  status: 'done',
  depth: 0,
  startedAt: '2026-12-20T10:00:00.000Z',
  finishedAt: '2026-12-20T10:01:05.000Z',
  errorCode: null,
  errorStep: null,
  record: null,
  startedBy: { id: 'u9', name: 'Grace' },
  ...over,
});
const step = (n: number, type: string, over: Partial<Step> = {}): Step => ({
  id: uuid(200 + n),
  stepId: `s${n}`,
  name: '',
  type,
  status: 'done',
  startedAt: '2026-12-20T10:00:00.000Z',
  finishedAt: '2026-12-20T10:00:02.000Z',
  errorCode: null,
  waitUntil: null,
  output: {},
  ...over,
});

const server = {
  runs: [] as Run[],
  steps: [] as Step[],
  pageSize: 20,
};

const meOf = (over: Record<string, unknown> = {}) =>
  withShell({
    user: { id: 'u1', email: 'a@b.c', name: 'Ada' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: { 'config.edit.workflows': true } as Record<string, boolean>,
    features: ['core', 'workflows.core'],
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
    ...over,
  });
const secondPerson = () => meOf({ user: { id: 'u2', email: 'b@b.c', name: 'Bo' }, grants: {} });

const refusal = (code: string, data?: unknown) =>
  Object.assign(new Error('server words'), { code, data });

const published = () => [
  { id: W1, key: 'big', name: 'Big deals', triggerKind: 'record', enabled: true },
  { id: W2, key: 'weekly', name: '', triggerKind: 'schedule', enabled: false },
];

const found = (runId: string) => {
  const one = server.runs.find((r) => r.id === runId);
  if (!one) throw refusal('NOT_FOUND');
  return one;
};

type Asked = { workflowId?: string; status?: string; cursor?: string };

function serve(): void {
  fake.answers = {
    'workflows.list': () => ({
      items: published(),
      usage: { month: {}, today: {}, limits: {} },
    }),
    'workflows.runs': ({ workflowId, status, cursor }: Asked) => {
      const all = server.runs.filter(
        (r) => (!workflowId || r.workflowId === workflowId) && (!status || r.status === status),
      );
      const from = Number(cursor ?? 0);
      const to = from + server.pageSize;
      return { items: all.slice(from, to), nextCursor: to < all.length ? String(to) : null };
    },
    'workflows.runGet': ({ runId }: { runId: string }) => ({
      run: found(runId),
      steps: server.steps,
    }),
    'workflows.cancel': ({ runId }: { runId: string }) => {
      const one = found(runId);
      const open = ['running', 'waiting', 'paused'].includes(one.status);
      if (open) one.status = 'cancelled';
      return { cancelled: open ? 1 : 0 };
    },
    'workflows.retry': ({ runId }: { runId: string }) => {
      const one = found(runId);
      one.status = 'running';
      one.errorCode = null;
      return { ok: true };
    },
  };
}

compileAppFirst(() => import('../src/screens/settings.workflows.runs.tsx'));

let mounted: { root: Root; host: HTMLElement } | null = null;
let host: HTMLElement;

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal('fetch', async () => ({ ok: false, json: async () => ({}) }));
  // jsdom has no `CSS`; a browser does.
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  server.runs = [run(1), run(2, { workflowId: W2, workflowName: 'Weekly', status: 'failed' })];
  server.steps = [];
  server.pageSize = 20;
  fake.me = meOf();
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
  vi.useRealTimers();
  Reflect.deleteProperty(document, 'visibilityState');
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

async function mountApp(path = '/settings/workflows/runs') {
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
  const i18n = await initI18n({
    fetcher: async (url: string) => ({
      ok: true,
      json: async () => (url.includes('ar-XB') ? arXB : en),
    }),
  });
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
  return { queryClient, router, i18n };
}

const page = () => host.querySelector<HTMLElement>('[data-slot="runs-page"]');
const row = (n: number) => host.querySelector<HTMLElement>(`[data-run="${uuid(100 + n)}"]`);
const rows = () => [...host.querySelectorAll('[data-run]')];
const opener = (n: number) =>
  row(n)?.querySelector<HTMLButtonElement>('[data-action="open-run"]') ?? null;
/** The whole sheet, with its button "Close". */
const drawer = () =>
  document
    .querySelector('[data-slot="run-drawer"]')
    ?.closest<HTMLElement>('[data-slot="sheet-content"]') ?? null;
const steps = () => [...(drawer()?.querySelectorAll<HTMLElement>('ol > li') ?? [])];
const dialog = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
const inDrawer = (action: string) =>
  drawer()?.querySelector<HTMLButtonElement>(`[data-action="${action}"]`) ?? null;
const saidIn = () => drawer()?.querySelector('[data-slot="said"]')?.textContent ?? '';
const filter = (value: string) => host.querySelector<HTMLButtonElement>(`[data-filter="${value}"]`);
const select = () =>
  host.querySelector<HTMLSelectElement>('[data-slot="workflow-filter"]') as HTMLSelectElement;
const made = (name: string) => fake.calls.filter((c) => c.name === name).map((c) => c.input);
const asked = () => made('workflows.runs') as Asked[];
const workflowCalls = () => fake.calls.filter((c) => c.name.startsWith('workflows.'));
const notFound = () => host.textContent?.includes(en.shell.notFoundTitle) === true;
const said = (words: string) => document.body.textContent?.includes(words) === true;
const address = () => window.location.pathname + window.location.search;
const button = (name: string, within: ParentNode = document) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent === name);

async function click(element: HTMLElement | null | undefined) {
  if (!element) throw new Error('nothing to click');
  element.focus();
  await act(async () => element.click());
}

async function press(element: Element | null | undefined, key: string) {
  if (!element) throw new Error('nothing to press a key on');
  await act(async () => {
    element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

/** The tab is seen again, as a browser says it. */
const seenAgain = () =>
  act(async () => {
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  });

function gate(name: string): () => void {
  let release: () => void = () => {};
  fake.held[name] = new Promise<void>((resolve) => {
    release = resolve;
  });
  return () => release();
}

function phone(): void {
  const real = window.matchMedia.bind(window);
  vi.spyOn(window, 'matchMedia').mockImplementation((query) =>
    query === '(max-width: 639px)'
      ? ({ matches: true, addEventListener() {}, removeEventListener() {} } as never)
      : real(query),
  );
}

async function choose(value: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
    set?.call(select(), value);
    select().dispatchEvent(new Event('change', { bubbles: true }));
  });
}

async function opened(path?: string) {
  const app = await mountApp(path);
  await appears(() => rows().length > 0, 'no runs');
  return app;
}

/** The page with run `n` in its drawer, as its address. */
async function openedRun(n: number) {
  const app = await mountApp(`/settings/workflows/runs?run=${uuid(100 + n)}`);
  await appears(() => drawer()?.querySelector('dl'), 'no run');
  return app;
}

async function confirmCancel() {
  await click(inDrawer('cancel-run'));
  await appears(dialog, 'no question');
  await click(document.querySelector<HTMLElement>('[data-action="confirm-cancel"]'));
}

/** Only the timer of the refresh is the test's; everything else goes on as it does. */
const holdTimer = () => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
async function tenSeconds() {
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  await settle();
}

describe('the list of runs', () => {
  it('shows every status in words, and why a paused one waits', async () => {
    const all = ['running', 'waiting', 'paused', 'done', 'failed', 'cancelled'] as const;
    server.runs = all.map((s, i) => run(i + 1, { status: s }));
    await opened();
    expect(rows().map((r) => r.querySelector('[data-status]')?.textContent)).toEqual(
      all.map((s) => status[s]),
    );
    expect(row(3)?.textContent).toContain(text.paused);
    expect(row(2)?.textContent).not.toContain(text.paused);
  });

  it('shows workflow, trigger, person, record, time, duration and problem of a run', async () => {
    server.runs = [
      run(1, {
        status: 'failed',
        errorCode: 'forbidden',
        record: { typeId: TYPE, recordId: RECORD, label: 'Acme deal' },
      }),
    ];
    await opened();
    const cells = [...(row(1)?.querySelectorAll('td') ?? [])].map((c) => c.textContent);
    expect(cells[0]).toBe('Big deals');
    expect(cells[1]).toBe(`${en.workflows.settings.trigger.record} · Grace`);
    expect(cells[2]).toBe('Acme deal');
    expect(row(1)?.querySelector('time')?.getAttribute('datetime')).toBe(
      '2026-12-20T10:00:00.000Z',
    );
    expect(cells[5]).toBe('1 min 5 sec');
    expect(cells[6]).toBe(en.workflows.errors.forbidden);
    // The list is read for the filters, the list and nothing else.
    expect(workflowCalls().map((c) => c.name)).toEqual(['workflows.list', 'workflows.runs']);
  });

  it('shows the trigger alone where the server names nobody, and no hint of one', async () => {
    server.runs = [run(1, { startedBy: null }), run(2, { startedBy: { id: 'u8', name: '' } })];
    await opened();
    const by = (n: number) => row(n)?.querySelector('[data-slot="started-by"]')?.textContent;
    expect(by(1)).toBe(en.workflows.settings.trigger.record);
    expect(by(2)).toBe(
      `${en.workflows.settings.trigger.record} · ${en.workflows.approvals.someone}`,
    );
    expect(row(1)?.querySelectorAll('td')[2]?.textContent).toBe('');
  });

  it('calls the reader as the approvals do: by the e-mail without a name, and "you"', async () => {
    fake.me = meOf({ user: { id: 'u1', email: 'a@b.c', name: '' } });
    server.runs = [run(1, { triggerKind: 'button', startedBy: { id: 'u1', name: '' } })];
    await opened();
    const words = `${en.workflows.settings.trigger.button} · a@b.c (you)`;
    const by = (within: ParentNode | null | undefined) =>
      within?.querySelector('[data-slot="started-by"]')?.textContent;
    expect(by(row(1))).toBe(words);
    await click(opener(1));
    await appears(() => by(drawer()) !== undefined, 'no run');
    expect(by(drawer())).toBe(words);
  });

  it('says that nothing has run, and that nothing fits the filters', async () => {
    server.runs = [];
    await mountApp();
    await appears(() => said(text.none), 'not empty');
    expect(page()?.querySelector('table')).toBeNull();
    await click(filter('failed'));
    await appears(() => said(text.noneFiltered), 'not filtered');
    expect(said(text.none)).toBe(false);
  });

  it('shows that it loads, that it failed, and tries again', async () => {
    fake.answers['workflows.runs'] = () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    await mountApp();
    const state = () => [...(page()?.querySelectorAll('[data-slot="page-state"]') ?? [])].at(-1);
    await appears(() => state()?.getAttribute('data-state') === 'error', 'no error');
    expect(page()?.textContent).not.toContain('server words');
    serve();
    const release = gate('workflows.runs');
    await click(button(en.common.tryAgain, page() as HTMLElement));
    await appears(() => state()?.querySelector('[role="status"]')?.textContent, 'nothing said');
    release();
    await appears(() => row(1), 'no rows after trying again');
  });

  it('loads more, keeps what is on screen and goes on at the first new row', async () => {
    server.runs = [1, 2, 3].map((n) => run(n));
    server.pageSize = 2;
    await opened();
    expect(rows()).toHaveLength(2);
    const release = gate('workflows.runs');
    const more = page()?.querySelector<HTMLButtonElement>('[data-action="load-more"]');
    await click(more);
    await click(more);
    await settle();
    expect(rows()).toHaveLength(2);
    release();
    await appears(() => rows().length === 3, 'no third run');
    expect(asked().map((a) => a.cursor)).toEqual([undefined, '2']);
    await appears(() => document.activeElement === opener(3), 'focus lost');
  });

  it('keeps the rows when more cannot be loaded, and loads it at the next press', async () => {
    server.runs = [1, 2, 3].map((n) => run(n));
    server.pageSize = 2;
    await opened();
    const answer = fake.answers['workflows.runs'] as (input: never) => unknown;
    fake.answers['workflows.runs'] = () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    const more = () => page()?.querySelector<HTMLButtonElement>('[data-action="load-more"]');
    await click(more());
    await appears(() => said(text.loadMoreFailed), 'nothing said');
    expect(rows()).toHaveLength(2);
    fake.answers['workflows.runs'] = answer;
    await click(more());
    await appears(() => rows().length === 3, 'no third run');
    expect(said(text.loadMoreFailed)).toBe(false);
  });

  it('leaves the focus where somebody went while more was on its way', async () => {
    server.runs = [1, 2, 3].map((n) => run(n));
    server.pageSize = 2;
    await opened();
    const release = gate('workflows.runs');
    await click(page()?.querySelector<HTMLElement>('[data-action="load-more"]'));
    await act(async () => select().focus());
    release();
    await appears(() => rows().length === 3, 'no third run');
    await settle();
    expect(document.activeElement).toBe(select());
  });

  it('loads more of the list a filter shows while more of another is on its way', async () => {
    server.runs = [1, 2, 3, 4, 5, 6].map((n) => run(n, { status: n > 3 ? 'failed' : 'done' }));
    server.pageSize = 2;
    await opened();
    const release = gate('workflows.runs');
    const more = () => page()?.querySelector<HTMLButtonElement>('[data-action="load-more"]');
    await click(more());
    await settle(2);
    fake.held = {};
    await click(filter('failed'));
    await appears(() => rows().length === 2 && row(4) && more(), 'not filtered');
    await click(more());
    await appears(() => rows().length === 3, 'the press was dropped');
    release();
    await settle();
    expect(rows()).toHaveLength(3);
  });

  it('gives the focus on when the list could be read again', async () => {
    const { queryClient } = await opened();
    fake.answers['workflows.runs'] = () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['workflowRuns'] });
    });
    await appears(() => said(text.stale), 'nothing said');
    expect(rows()).toHaveLength(2);
    serve();
    await click(button(en.common.tryAgain, page() as HTMLElement));
    await appears(() => !said(text.stale), 'still said');
    await settle();
    expect(page()?.contains(document.activeElement)).toBe(true);
  });

  it('names a workflow without a name by its key, as the settings do', async () => {
    server.runs = [run(1, { workflowId: W2, workflowName: '' })];
    await opened();
    expect(opener(1)?.textContent).toBe('weekly');
    await click(opener(1));
    await appears(() => drawer()?.textContent?.includes('Run of weekly'), 'not named');
  });

  it('is the not-found page without the right, and asks nothing', async () => {
    fake.me = meOf({ grants: {} });
    await mountApp();
    await appears(notFound, 'page shown');
    await settle();
    expect(workflowCalls()).toEqual([]);
  });

  it('is the not-found page once the server refuses the runs', async () => {
    fake.answers['workflows.runs'] = () => {
      throw refusal('FORBIDDEN');
    };
    await mountApp();
    await appears(notFound, 'page shown');
    expect(page()).toBeNull();
  });
});

describe('the filters', () => {
  it('lists the published workflows, and asks for the one chosen', async () => {
    await opened();
    expect([...select().options].map((o) => o.textContent)).toEqual([
      text.filter.allWorkflows,
      'Big deals',
      'weekly',
    ]);
    await choose(W2);
    await appears(() => rows().length === 1 && row(2), 'not filtered');
    expect(address()).toBe(`/settings/workflows/runs?workflow=${W2}`);
    expect(asked().at(-1)).toEqual({ workflowId: W2 });
  });

  it('asks for the status pressed, says which is on, and goes back to all', async () => {
    await opened();
    await click(filter('failed'));
    await appears(() => rows().length === 1 && row(2), 'not filtered');
    expect(address()).toBe('/settings/workflows/runs?status=failed');
    expect(filter('failed')?.getAttribute('aria-pressed')).toBe('true');
    expect(filter('all')?.getAttribute('aria-pressed')).toBe('false');
    expect(asked().at(-1)).toEqual({ status: 'failed' });
    await click(filter('all'));
    await appears(() => rows().length === 2, 'not back');
    expect(address()).toBe('/settings/workflows/runs');
  });

  it('lands filtered from a link of the settings page, both filters at once', async () => {
    await opened(`/settings/workflows/runs?workflow=${W2}&status=failed`);
    expect(asked()).toEqual([{ workflowId: W2, status: 'failed' }]);
    expect(select().value).toBe(W2);
    expect(filter('failed')?.getAttribute('aria-pressed')).toBe('true');
    await choose('');
    await appears(() => address() === '/settings/workflows/runs?status=failed', 'not both');
  });

  it('ignores a value that names nothing', async () => {
    await opened('/settings/workflows/runs?workflow=nope&status=lost&run=7');
    expect(asked()).toEqual([{}]);
    expect(select().value).toBe('');
    expect(filter('all')?.getAttribute('aria-pressed')).toBe('true');
    expect(drawer()).toBeNull();
    expect(made('workflows.runGet')).toEqual([]);
  });

  it('keeps a workflow that is no longer published, under the name of its runs', async () => {
    server.runs = [run(1, { workflowId: GONE, workflowName: 'Old flow' })];
    await opened(`/settings/workflows/runs?workflow=${GONE}`);
    expect(select().value).toBe(GONE);
    expect(select().selectedOptions[0]?.textContent).toBe('Old flow (no longer published)');
  });

  it('says that the workflows could not be read, calls none unpublished, and reads them again', async () => {
    fake.answers['workflows.list'] = () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    server.runs = [run(2, { workflowId: W2, workflowName: '' })];
    await opened(`/settings/workflows/runs?workflow=${W2}`);
    await appears(() => said(text.filter.failed), 'nothing said');
    expect(select().value).toBe(W2);
    expect(select().selectedOptions[0]?.textContent).toBe(text.filter.unknown);
    expect(opener(2)?.textContent).toBe(text.filter.unknown);
    serve();
    await click(button(en.common.tryAgain, page() as HTMLElement));
    await appears(() => select().selectedOptions[0]?.textContent === 'weekly', 'not read again');
    expect(said(text.filter.failed)).toBe(false);
    await settle();
    expect(page()?.contains(document.activeElement)).toBe(true);
  });

  it('keeps the page, its focus and what does not depend on it', async () => {
    await opened();
    const before = page();
    const title = before?.querySelector('h1');
    filter('done')?.focus();
    const release = gate('workflows.runs');
    await click(filter('done'));
    await settle();
    expect(page()).toBe(before);
    expect(page()?.querySelector('h1')).toBe(title);
    expect(document.activeElement).toBe(filter('done'));
    release();
    await appears(() => row(1) && !row(2), 'not filtered');
    expect(document.activeElement).toBe(filter('done'));
    expect(made('workflows.list')).toHaveLength(1);
  });
});

describe('one run', () => {
  it('opens by keyboard and gives the focus back to its row when closed', async () => {
    await opened();
    await act(async () => opener(2)?.focus());
    // Enter on a button is a click.
    await click(opener(2));
    await appears(() => drawer()?.querySelector('dl'), 'no run');
    expect(address()).toBe(`/settings/workflows/runs?run=${uuid(102)}`);
    expect(drawer()?.contains(document.activeElement)).toBe(true);
    expect(drawer()?.textContent).toContain('Run of Weekly');
    await press(document.activeElement, 'Escape');
    await appears(() => !drawer(), 'still open');
    expect(address()).toBe('/settings/workflows/runs');
    await appears(() => document.activeElement === opener(2), 'focus not back');
  });

  it('lists the steps in order, each status in words, with times and what wakes it', async () => {
    const all = ['queued', 'running', 'waiting', 'done', 'failed', 'skipped', 'cancelled'] as const;
    server.steps = all.map((s, i) =>
      step(i + 1, 'wait', {
        status: s,
        name: `Step ${i + 1}`,
        waitUntil: '2026-12-25T08:00:00.000Z',
      }),
    );
    await openedRun(1);
    expect(steps().map((li) => li.querySelector('h3')?.textContent)).toEqual(
      all.map((_s, i) => `Step ${i + 1}`),
    );
    expect(steps().map((li) => li.querySelector('[data-status]')?.textContent)).toEqual(
      all.map((s) => status[s]),
    );
    // Only a step that waits says when it goes on.
    expect(steps().map((li) => li.querySelector('[data-slot="wakes"]') !== null)).toEqual(
      all.map((s) => s === 'waiting'),
    );
    expect(steps()[3]?.textContent).toContain('2 sec');
    // The head and the facts look as in the other drawers and detail pages.
    const drawer = document.querySelector('[data-slot="run-drawer"]') as Element;
    expect(drawer.querySelector('[data-slot="sheet-title"]')?.classList.contains('text-lg')).toBe(
      true,
    );
    const values = [...drawer.querySelectorAll('dd')];
    expect(values.length).toBeGreaterThan(1);
    expect(values.every((dd) => dd.classList.contains('font-semibold'))).toBe(true);
  });

  it('says what each kind of step did, and nothing of a member it does not know', async () => {
    const out = text.output;
    const cases: [string, Step['output'], string[]][] = [
      ['condition', { branch: 'then' }, [out.branch.then]],
      ['condition', { branch: 'else' }, [out.branch.else]],
      ['approval', { approvalId: uuid(7), decision: 'approved' }, [out.decision.approved]],
      ['approval', { approvalId: uuid(7), decision: 'rejected' }, [out.decision.rejected]],
      ['approval', { approvalId: uuid(7) }, [out.asked]],
      ['createRecord', { recordId: uuid(8) }, [out.recordWritten]],
      ['updateRecord', { skipped: true }, [out.recordLeft]],
      ['email', { email: 'sent' }, [out.emailSent]],
      ['email', { email: 'none' }, [out.emailNobody]],
      ['email', { email: 'suppressed' }, [out.emailNotSent]],
      ['email', { email: 'unconfirmed' }, [out.emailUnconfirmed]],
      ['callConnector', { status: 204 }, [out.http.replace('{{status}}', '204')]],
      // A wait that its time woke ends without an output (jobs/workflows-step.ts).
      ['wait', {}, [out.waited]],
      ['wait', { waited: false }, [out.notWaited]],
      ['ai', {}, [out.ai]],
      ['notify', { secret: 'value' }, []],
    ];
    server.steps = cases.map(([type, output], i) => step(i + 1, type, { output }));
    await openedRun(1);
    const lines = (li: HTMLElement) =>
      [...li.querySelectorAll('[data-slot="output"]')].map((p) => p.textContent);
    expect(steps().map(lines)).toEqual(cases.map(([, , words]) => words));
    expect(drawer()?.textContent).not.toContain('value');
    // Only who was asked can open an approval.
    expect(drawer()?.querySelector('a[href*="/approvals"]')).toBeNull();
    expect(steps()[0]?.querySelector('h3')?.textContent).toBe(
      en.workflowEditor.steps.condition.name,
    );
  });

  it('does not say that a step waited while it still waits', async () => {
    server.steps = [step(1, 'wait', { status: 'waiting' }), step(2, 'wait', { status: 'queued' })];
    await openedRun(1);
    expect(drawer()?.querySelector('[data-slot="output"]')).toBeNull();
  });

  it('has words for every member a step’s output can have', async () => {
    const source = readFileSync('packages/server/src/procedures/workflows.ts', 'utf8');
    const reduced = source.slice(
      source.indexOf('export function reducedOutput'),
      source.indexOf('async function runWithSteps'),
    );
    const written = [...reduced.matchAll(/out\.(\w+) =|bool\('(\w+)'\)/g)].map((m) => m[1] ?? m[2]);
    const contract = readFileSync('packages/api-contract/src/contract/workflows.ts', 'utf8');
    const doc = contract.slice(
      contract.indexOf("The step's output reduced"),
      contract.indexOf('output: z.record'),
    );
    const named = [...doc.matchAll(/`(\w+)`/g)].map((m) => m[1]);
    expect([...new Set(written)].sort()).toEqual([...named].sort());

    const { stepWords } = await import('../src/views/workflows/run-words.tsx');
    const sample: Record<string, [string, string | number | boolean]> = {
      branch: ['condition', 'then'],
      decision: ['approval', 'approved'],
      reason: ['approval', 'no_approvers'],
      approvalId: ['approval', uuid(7)],
      recordId: ['createRecord', uuid(8)],
      skipped: ['updateRecord', true],
      email: ['email', 'sent'],
      status: ['callConnector', 200],
      waited: ['wait', true],
    };
    for (const member of named) {
      const [type, value] = sample[member as string] ?? ['', ''];
      const [line] = stepWords({ type, status: 'done', output: { [member as string]: value } });
      const key = line?.key.replace('workflows:', '').split('.') ?? ['none'];
      const words = key.reduce((at, part) => at?.[part], en.workflows);
      expect(words, member).toEqual(expect.any(String));
    }
  });

  it('has its words for every code a run fails with, at the run and at the step', async () => {
    for (const code of RUN_ERROR_CODES) expect(en.workflows.errors[code], code).toBeTruthy();
    server.steps = RUN_ERROR_CODES.map((code, i) =>
      step(i + 1, 'wait', { status: 'failed', errorCode: code }),
    );
    server.runs = [run(1, { status: 'failed', errorCode: 'account_waited' })];
    await openedRun(1);
    expect(steps().map((li) => li.querySelector('[data-error]')?.textContent)).toEqual(
      RUN_ERROR_CODES.map((code) => en.workflows.errors[code]),
    );
    expect(drawer()?.querySelector('[data-slot="run-error"]')?.textContent).toBe(
      en.workflows.errors.account_waited,
    );
  });

  it('names a code it does not know, in small type', async () => {
    server.runs = [run(1, { status: 'failed', errorCode: 'brand_new' })];
    await openedRun(1);
    const problem = drawer()?.querySelector('[data-slot="run-error"]');
    expect(problem?.textContent).toBe(`${text.unknownError} brand_new`);
    expect(problem?.querySelector('small')?.textContent).toBe('brand_new');
    expect(row(1)?.querySelector('small')?.textContent).toBe('brand_new');
  });

  it('links a written record whose type the page knows, and no other', async () => {
    server.runs = [run(1, { record: { typeId: TYPE, recordId: RECORD, label: 'Acme deal' } })];
    server.steps = [
      step(1, 'updateRecord', { output: { recordId: RECORD } }),
      step(2, 'createRecord', { output: { recordId: uuid(61) } }),
    ];
    await openedRun(1);
    expect(steps()[0]?.textContent).toContain('Acme deal');
    expect(steps()[1]?.textContent).not.toContain('Acme deal');
    expect(steps()[1]?.textContent).toContain(text.output.recordWritten);
  });

  it('says that a run is gone, and closes to the title', async () => {
    await mountApp(`/settings/workflows/runs?run=${uuid(999)}`);
    await appears(() => said(text.gone), 'nothing said');
    expect(inDrawer('cancel-run')).toBeNull();
    await press(document.activeElement, 'Escape');
    await appears(() => !drawer(), 'still open');
    await appears(
      () => document.activeElement === page()?.querySelector('h1'),
      'focus not at the title',
    );
  });

  it('says that the run could not be read, and reads it again', async () => {
    fake.answers['workflows.runGet'] = () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    await mountApp(`/settings/workflows/runs?run=${uuid(101)}`);
    await appears(() => said(en.common.loadFailed), 'no error');
    serve();
    await click(button(en.common.tryAgain, drawer() as HTMLElement));
    await appears(() => drawer()?.querySelector('dl'), 'no run');
  });
});

describe('cancel and try again', () => {
  beforeEach(() => {
    server.runs = [run(1, { status: 'waiting', finishedAt: null })];
  });

  it('asks before it cancels, then reads list and run anew', async () => {
    await openedRun(1);
    await click(inDrawer('cancel-run'));
    await appears(dialog, 'no question');
    await click(button(text.cancel.keep, dialog() as HTMLElement));
    await appears(() => !dialog(), 'still asking');
    expect(made('workflows.cancel')).toEqual([]);
    await appears(() => document.activeElement === inDrawer('cancel-run'), 'focus lost');
    fake.calls = [];
    await confirmCancel();
    await appears(() => saidIn().includes(text.said.done), 'nothing said');
    expect(made('workflows.cancel')).toEqual([{ runId: uuid(101) }]);
    await appears(
      () => row(1)?.querySelector('[data-status="cancelled"]') && !inDrawer('cancel-run'),
      'old state',
    );
    expect(drawer()?.querySelector('[data-status="cancelled"]')).not.toBeNull();
    expect(made('workflows.runs').length).toBeGreaterThan(0);
    expect(made('workflows.runGet').length).toBeGreaterThan(0);
    // The button is gone: the focus goes on at what is said.
    await appears(() => document.activeElement?.getAttribute('data-slot') === 'said', 'focus lost');
  });

  it('says that a run was over already', async () => {
    await openedRun(1);
    (server.runs[0] as Run).status = 'done';
    await confirmCancel();
    await appears(() => saidIn().includes(text.said.over), 'nothing said');
    await appears(() => row(1)?.querySelector('[data-status="done"]'), 'old state');
  });

  it('takes no second press until both are read again', async () => {
    await openedRun(1);
    const release = gate('workflows.runGet');
    await confirmCancel();
    await appears(() => saidIn().includes(text.working), 'not busy');
    await click(inDrawer('cancel-run'));
    await settle();
    expect(dialog()).toBeNull();
    release();
    await appears(() => !inDrawer('cancel-run'), 'still there');
    expect(made('workflows.cancel')).toHaveLength(1);
  });

  it('says what "try again" does, and more where nothing was sent late', async () => {
    server.runs = [run(1, { status: 'failed', errorCode: 'forbidden' })];
    await openedRun(1);
    expect(drawer()?.textContent).toContain(text.retry.text);
    expect(drawer()?.textContent).not.toContain(text.retry.textSends);
    (server.runs[0] as Run).errorCode = 'account_waited';
    await seenAgain();
    await act(async () => {
      const { queryClient } = await import('../src/api.ts');
      await queryClient.invalidateQueries({ queryKey: ['workflowRun'] });
    });
    await appears(() => drawer()?.textContent?.includes(text.retry.textSends), 'not said');
  });

  it('starts a failed run again, and reads list and run anew', async () => {
    server.runs = [run(1, { status: 'failed', errorCode: 'forbidden' })];
    await openedRun(1);
    fake.calls = [];
    await click(inDrawer('retry'));
    await appears(() => saidIn().includes(text.said.again), 'nothing said');
    expect(made('workflows.retry')).toEqual([{ runId: uuid(101) }]);
    await appears(() => row(1)?.querySelector('[data-status="running"]'), 'list not read');
    await appears(() => inDrawer('cancel-run') && !inDrawer('retry'), 'drawer not read');
    await appears(() => document.activeElement?.getAttribute('data-slot') === 'said', 'focus lost');
  });

  it('takes the focus to what is said also from the drawer, where a browser puts it', async () => {
    server.runs = [run(1, { status: 'failed', errorCode: 'forbidden' })];
    await openedRun(1);
    const release = gate('workflows.runGet');
    await click(inDrawer('retry'));
    await appears(() => saidIn().includes(text.working), 'not busy');
    // The focus trap of the drawer takes it when the button that had it goes.
    await act(async () => drawer()?.focus());
    expect(document.activeElement).toBe(drawer());
    release();
    await appears(() => document.activeElement?.getAttribute('data-slot') === 'said', 'focus lost');
  });

  it('sends "try again" once for two presses at once', async () => {
    server.runs = [run(1, { status: 'failed', errorCode: 'forbidden' })];
    await openedRun(1);
    await act(async () => {
      inDrawer('retry')?.click();
      inDrawer('retry')?.click();
    });
    await appears(() => saidIn().includes(text.said.again), 'nothing said');
    await settle();
    expect(made('workflows.retry')).toHaveLength(1);
  });

  it('does not say that a run goes on once it failed again', async () => {
    holdTimer();
    server.runs = [run(1, { status: 'failed', errorCode: 'forbidden' })];
    await openedRun(1);
    await click(inDrawer('retry'));
    await appears(() => saidIn().includes(text.said.again) && inDrawer('cancel-run'), 'not again');
    (server.runs[0] as Run).status = 'failed';
    await tenSeconds();
    await appears(() => inDrawer('retry'), 'not read');
    expect(saidIn()).not.toContain(text.said.again);
  });

  it.each([
    [
      'a run that did not fail',
      refusal('VALIDATION', { issues: [{ path: 'runId', code: 'not_failed' }] }),
      errors.not_failed,
    ],
    ['FORBIDDEN', refusal('FORBIDDEN'), errors.forbidden],
    ['a read-only workspace', refusal('TENANT_READ_ONLY'), errors.tenant_read_only],
  ])('says why "try again" is refused: %s', async (_name, error, words) => {
    server.runs = [run(1, { status: 'failed' })];
    const shown = vi.spyOn(Element.prototype, 'scrollIntoView');
    await openedRun(1);
    fake.answers['workflows.retry'] = () => {
      throw error;
    };
    fake.calls = [];
    await click(inDrawer('retry'));
    await appears(() => saidIn().includes(words), 'nothing said');
    expect(saidIn()).not.toContain('server words');
    expect(shown).toHaveBeenCalled();
    // What stands now is read, and the button, which holds the focus, takes a press again.
    await appears(() => !inDrawer('retry')?.getAttribute('aria-disabled'), 'still busy');
    expect(made('workflows.runs')).toHaveLength(1);
    expect(made('workflows.runGet')).toHaveLength(1);
    expect(document.activeElement).toBe(inDrawer('retry'));
  });
});

describe('the refresh every ten seconds', () => {
  it('reads again while a shown run is open, and stops when all are over', async () => {
    holdTimer();
    server.runs = [run(1, { status: 'running' })];
    await opened();
    await tenSeconds();
    expect(made('workflows.runs')).toHaveLength(2);
    (server.runs[0] as Run).status = 'done';
    await tenSeconds();
    await appears(() => row(1)?.querySelector('[data-status="done"]'), 'not read');
    fake.calls = [];
    await tenSeconds();
    await tenSeconds();
    expect(fake.calls.filter((c) => c.name !== 'me.get')).toEqual([]);
  });

  it('does not start when no shown run is open, and does for the run in the drawer', async () => {
    holdTimer();
    await opened();
    await tenSeconds();
    expect(made('workflows.runs')).toHaveLength(1);
    server.runs = [run(1), run(2, { status: 'paused' })];
    await click(filter('done'));
    await appears(() => row(1) && !row(2), 'not filtered');
    await act(async () => {
      const { router } = await import('../src/router.tsx');
      router.history.push(`/settings/workflows/runs?status=done&run=${uuid(102)}`);
    });
    await appears(() => drawer()?.querySelector('dl'), 'no run');
    fake.calls = [];
    await tenSeconds();
    expect(made('workflows.runGet')).toHaveLength(1);
  });

  it('stops in a hidden tab, and goes on when it is seen', async () => {
    holdTimer();
    server.runs = [run(1, { status: 'waiting' })];
    await opened();
    let seen = 'hidden';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => seen });
    fake.calls = [];
    await tenSeconds();
    await tenSeconds();
    expect(fake.calls).toEqual([]);
    seen = 'visible';
    await tenSeconds();
    expect(made('workflows.runs')).toHaveLength(1);
  });

  it('stops once a second person has signed in', async () => {
    holdTimer();
    server.runs = [run(1, { status: 'running' })];
    await opened();
    fake.me = secondPerson();
    fake.calls = [];
    await tenSeconds();
    await appears(notFound, 'still the page of the first');
    fake.calls = [];
    await tenSeconds();
    await tenSeconds();
    expect(workflowCalls()).toEqual([]);
  });

  it.each(['cancel', 'retry'])('sends no "%s" in the name of a second person', async (what) => {
    server.runs = [run(1, { status: what === 'retry' ? 'failed' : 'running' })];
    await openedRun(1);
    // Signed in in another tab beside this one: nothing has told this page yet.
    fake.me = secondPerson();
    fake.calls = [];
    if (what === 'retry') await click(inDrawer('retry'));
    else await confirmCancel();
    await appears(notFound, 'still the page of the first');
    await settle();
    expect([...made('workflows.cancel'), ...made('workflows.retry')]).toEqual([]);
  });

  it('says and reads nothing when the second person comes before the answer', async () => {
    server.runs = [run(1, { status: 'running' })];
    const { queryClient } = await openedRun(1);
    const release = gate('workflows.cancel');
    await confirmCancel();
    await appears(() => made('workflows.cancel').length === 1, 'not sent');
    fake.me = secondPerson();
    await act(async () => {
      queryClient.setQueryData(['me'], fake.me);
    });
    await appears(notFound, 'still the page of the first');
    await settle();
    const before = fake.calls.length;
    release();
    await settle(20);
    expect(fake.calls.slice(before)).toEqual([]);
    expect(said(text.said.done)).toBe(false);
    // The refusal of what was given up is not said to the second person either.
    expect(said(errors.generic)).toBe(false);
  });
});

describe('at 390 px and in another language', () => {
  it('is cards with every fact, a drawer of full width and targets for a finger', async () => {
    phone();
    server.runs = [run(1, { status: 'failed', errorCode: 'forbidden' })];
    await opened();
    const card = row(1) as HTMLElement;
    expect(card.tagName).toBe('LI');
    expect(page()?.querySelector('table')).toBeNull();
    expect(card.textContent).toContain('Grace');
    expect(card.textContent).toContain('1 min 5 sec');
    expect(card.textContent).toContain(en.workflows.errors.forbidden);
    expect(opener(1)?.className.split(' ')).toContain('max-sm:min-h-10');
    expect(filter('all')?.className.split(' ')).toContain('max-sm:h-10');
    expect(select().className.split(' ')).toContain('max-sm:h-11');
    await click(opener(1));
    await appears(() => inDrawer('retry'), 'no run');
    expect(drawer()?.className.split(' ')).toContain('w-full');
    expect(inDrawer('retry')?.className.split(' ')).toContain('h-11');
  });

  it('takes every text from the catalog in ar-XB, right to left', async () => {
    server.runs = [run(1, { status: 'paused' })];
    server.steps = [step(1, 'ai')];
    const { i18n } = await openedRun(1);
    await act(async () => {
      await i18n.changeLanguage('ar-XB');
    });
    const xb = arXB.workflows.runs;
    await appears(() => said(xb.title), 'not translated');
    for (const words of [xb.help, xb.filter.all, xb.columns.startedBy, xb.paused]) {
      expect(page()?.textContent).toContain(words);
    }
    for (const words of [xb.oneHelp, xb.steps, xb.output.ai, xb.cancel.action]) {
      expect(drawer()?.textContent).toContain(words);
    }
    expect(document.documentElement.dir).toBe('rtl');
  });
});
