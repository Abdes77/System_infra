// "Settings, Workflows" (autobuild/archive/TUI04/steps/TUI04S12.md): `/settings/workflows`, rendered by the real
// client router inside the real shell against a fake API (set up as in approvals.test.tsx). The fake
// answers like the server: the published workflows with their counts, what is used of the plan's
// limits, and "cancel all", which answers how many runs it cancelled. Each test loads the app's
// modules afresh.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
const text = en.workflows.settings;
const errors = en.workflows.callErrors;

type Workflow = {
  id: string;
  key: string;
  name: string;
  triggerKind: 'record' | 'schedule' | 'button' | 'webhook';
  enabled: boolean;
  runs7d: number;
  failed7d: number;
  open: number;
};

const workflow = (id: string, over: Partial<Workflow> = {}): Workflow => ({
  id,
  key: `key_${id}`,
  name: `Flow ${id}`,
  triggerKind: 'record',
  enabled: true,
  runs7d: 0,
  failed7d: 0,
  open: 0,
  ...over,
});

const usageOf = () => ({
  month: { runs: 10, calls: 20, skippedLimit: 0, skippedChain: 0 },
  today: { emails: 3 },
  limits: { runsPerMonth: 2000, callsPerMonth: 5000, emailsPerDay: 200, active: 50 },
});

/** The workflows of the fake server. */
const server = { items: [] as Workflow[], usage: usageOf() };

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

const refusal = (code: string) => Object.assign(new Error('server words'), { code });

function serve(): void {
  fake.answers = {
    'workflows.list': () => server,
    'workflows.cancel': ({ workflowId }: { workflowId: string }) => {
      const found = server.items.find((w) => w.id === workflowId) as Workflow;
      const cancelled = found.open;
      found.open = 0;
      return { cancelled };
    },
  };
}

compileAppFirst(() => import('../src/screens/settings.workflows.tsx'));

let mounted: { root: Root; host: HTMLElement } | null = null;
let host: HTMLElement;

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  // The workspace's colours are read without the API client: none here, and no server to ask.
  vi.stubGlobal('fetch', async () => ({ ok: false, json: async () => ({}) }));
  server.items = [
    workflow('w1', { name: 'Big deals', runs7d: 1234, failed7d: 2, open: 3 }),
    workflow('w2', { triggerKind: 'schedule', enabled: false }),
  ];
  server.usage = usageOf();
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

async function mountApp(path = '/settings/workflows') {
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
  return { queryClient, router, i18n };
}

const page = () => host.querySelector<HTMLElement>('[data-slot="workflows-page"]');
const row = (id: string) => host.querySelector<HTMLElement>(`[data-workflow="${id}"]`);
const meter = (limit: string) =>
  host.querySelector<HTMLElement>(`[data-limit="${limit}"] [role="meter"]`);
const bar = (limit: string) =>
  host.querySelector<HTMLElement>(`[data-limit="${limit}"] [data-slot="meter-bar"]`);
const then = (limit: string) =>
  host.querySelector(`[data-limit="${limit}"] [data-slot="then"]`)?.textContent ?? null;
const made = (name: string) => fake.calls.filter((c) => c.name === name).map((c) => c.input);
const workflowCalls = () => fake.calls.filter((c) => c.name.startsWith('workflows.'));
const menuOf = (id: string) =>
  row(id)?.querySelector<HTMLButtonElement>('[data-slot="workflow-menu"]') ?? null;
const item = () => document.querySelector<HTMLElement>('[data-action="cancel-all"]');
const dialog = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
const confirm = () => document.querySelector<HTMLElement>('[data-action="confirm-cancel"]');
const stateOf = () => page()?.querySelector('[data-slot="page-state"]')?.getAttribute('data-state');
const notFound = () => host.textContent?.includes(en.shell.notFoundTitle) === true;
const said = (words: string) => document.body.textContent?.includes(words) === true;
const entry = () => host.querySelector('a[href="/settings/workflows"]');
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

async function opened() {
  const app = await mountApp();
  await appears(() => row('w1'), 'no workflows');
  return app;
}

/** Opens the menu of a row by the keyboard and takes "Cancel all open runs". */
async function ask(id = 'w1') {
  const trigger = menuOf(id) as HTMLButtonElement;
  await act(async () => trigger.focus());
  await press(trigger, 'Enter');
  await click(await appears(item, 'no menu'));
  await appears(dialog, 'no question');
}

async function cancelAll(id = 'w1') {
  await ask(id);
  await click(confirm());
}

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

describe('the published workflows', () => {
  it('shows each with what starts it, its state, its week and its open runs', async () => {
    await opened();
    const cells = (id: string) =>
      [...(row(id)?.querySelectorAll('th, td') ?? [])].slice(0, 6).map((c) => c.textContent);
    expect(cells('w1')).toEqual(['Big deals', text.trigger.record, text.on, '1,234', '2', '3']);
    expect(cells('w2')).toEqual(['Flow w2', text.trigger.schedule, text.off, '0', '0', '0']);
    const links = [...(row('w1')?.querySelectorAll('a') ?? [])];
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/settings/workflows/runs?workflow=w1',
      '/settings/workflows/runs?workflow=w1&status=failed',
    ]);
    expect(links.map((a) => a.getAttribute('aria-label'))).toEqual([
      'Runs in 7 days: 1,234, Big deals',
      'Failed in 7 days: 2, Big deals',
    ]);
    // One request says it all.
    expect(workflowCalls().map((c) => c.name)).toEqual(['workflows.list']);
  });

  it('says that none is published, and still what is used', async () => {
    server.items = [];
    await mountApp();
    await appears(() => said(text.list.empty), 'not empty');
    expect(page()?.querySelector('table')).toBeNull();
    expect(meter('runs')?.getAttribute('aria-valuenow')).toBe('10');
    expect(meter('active')?.getAttribute('aria-valuenow')).toBe('0');
  });

  it('writes the numbers in the reader’s language', async () => {
    const { i18n } = await opened();
    await act(async () => {
      await i18n.changeLanguage('de');
    });
    await appears(() => row('w1')?.textContent?.includes('1.234'), 'not in German');
    expect(meter('runs')?.getAttribute('aria-valuetext')).toBe('10 of 2.000');
  });

  it('is cards on a phone, each fact in words and every target high enough', async () => {
    phone();
    await opened();
    const card = row('w1') as HTMLElement;
    expect(card.tagName).toBe('LI');
    expect(page()?.querySelector('table')).toBeNull();
    expect(card.textContent).toContain(`${text.columns.trigger}: ${text.trigger.record}`);
    expect([...card.querySelectorAll('a')].map((a) => a.textContent)).toEqual([
      'Runs in 7 days: 1,234',
      'Failed in 7 days: 2',
    ]);
    for (const a of card.querySelectorAll('a')) {
      expect(a.className.split(' ')).toContain('max-sm:min-h-10');
    }
    expect(card.textContent).toContain('Open runs: 3');
    expect(menuOf('w1')?.className.split(' ')).toContain('max-sm:size-11');
    await act(async () => (menuOf('w1') as HTMLElement).focus());
    await press(menuOf('w1'), 'Enter');
    expect((await appears(item, 'no menu')).className.split(' ')).toContain('max-sm:min-h-11');
  });

  it('shows that it loads, that it failed, and tries again', async () => {
    fake.answers['workflows.list'] = () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    await mountApp();
    await appears(() => stateOf() === 'error', 'no error');
    expect(page()?.textContent).not.toContain('server words');
    const release = gate('workflows.list');
    serve();
    await click(button(en.common.tryAgain, page() as HTMLElement));
    await appears(() => page()?.querySelector('[role="status"]')?.textContent, 'nothing is said');
    expect(row('w1')).toBeNull();
    release();
    await appears(() => row('w1'), 'no rows after trying again');
  });

  it('reads again when the tab is seen again, and says when that failed', async () => {
    await opened();
    (server.items[0] as Workflow).open = 7;
    await seenAgain();
    await appears(() => row('w1')?.querySelectorAll('td')[4]?.textContent === '7', 'not read');
    fake.answers['workflows.list'] = () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    await seenAgain();
    await appears(() => said(text.stale), 'nothing is said');
    expect(row('w1')).not.toBeNull();
    serve();
    await click(button(en.common.tryAgain, page() as HTMLElement));
    await appears(() => !said(text.stale), 'still stale');
    // The pressed button is gone: the focus goes on at the title.
    expect(document.activeElement).toBe(page()?.querySelector('h1'));
  });

  it('leaves the focus where it is when the list is read again by itself', async () => {
    await opened();
    fake.answers['workflows.list'] = () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    await seenAgain();
    await appears(() => said(text.stale), 'nothing is said');
    await act(async () => menuOf('w1')?.focus());
    serve();
    await seenAgain();
    await appears(() => !said(text.stale), 'still stale');
    expect(document.activeElement).toBe(menuOf('w1'));
  });

  it('offers the builder only where the workspace has it', async () => {
    fake.me = meOf({ features: ['core', 'workflows.core', 'builder'] });
    const { queryClient } = await opened();
    const link = () => page()?.querySelector('a[href="/builder"]');
    expect(link()?.textContent).toBe(text.builder);
    fake.me = meOf();
    await act(async () => {
      queryClient.setQueryData(['me'], fake.me);
    });
    await appears(() => !link(), 'the link stays');
  });
});

describe('who has the page', () => {
  it('is in Settings for who may edit workflows', async () => {
    await mountApp('/settings');
    const link = await appears(entry, 'no entry');
    expect(link.textContent).toContain(en.workflows.menu);
    await click(link as HTMLElement);
    await appears(() => row('w1'), 'the entry does not lead to the page');
  });

  it.each([
    ['without the right', { grants: { customize: false, manageMembers: true } }],
    [
      'without the feature',
      { features: ['core'], grants: { manageMembers: true, 'config.edit.workflows': true } },
    ],
  ])('is the not-found page %s: no entry and no request', async (_name, over) => {
    fake.me = meOf(over);
    const { router } = await mountApp();
    await appears(notFound, 'no not-found page');
    await settle();
    expect(workflowCalls()).toEqual([]);
    expect(host.textContent).not.toContain('Big deals');
    await act(async () => router.history.push('/settings'));
    await appears(() => !notFound(), 'still on the not-found page');
    await settle();
    expect(entry()).toBeNull();
  });

  it('asks for the right itself, also where the shell still names the entry', async () => {
    const me = meOf();
    me.grants = { manageMembers: true };
    fake.me = me;
    await mountApp();
    await appears(notFound, 'no not-found page');
    await settle();
    expect(workflowCalls()).toEqual([]);
  });

  it('leads to the module page where the module is locked, and reads nothing', async () => {
    const me = meOf({ features: ['core'] });
    me.shell.settings.push({
      key: 'workflows',
      labelKey: 'workflows:menu',
      to: '/module/workflows',
      locked: 'plan',
    } as never);
    fake.me = me;
    fake.answers['shell.module'] = () => ({
      key: 'workflows',
      labelKey: 'workflows:menu',
      aboutKey: 'workflows:about',
      reason: 'plan',
      plans: [],
    });
    await mountApp();
    await appears(() => said(en.workflows.about), 'no module page');
    expect(workflowCalls()).toEqual([]);
  });

  it('has a loader that reads nothing for who may not open it', async () => {
    const { loadData } = await import('../src/screens/settings.workflows.tsx');
    const { queryClient } = await import('../src/api.ts');
    await loadData(meOf({ features: ['core'] }) as never, queryClient);
    await loadData(meOf({ grants: {} }) as never, queryClient);
    await loadData(meOf({ locked: true }) as never, queryClient);
    expect(fake.calls).toEqual([]);
    await loadData(meOf() as never, queryClient);
    expect(made('workflows.list')).toHaveLength(1);
    expect(queryClient.getQueryData(['workflows'])).toBeDefined();
  });

  it.each(['FORBIDDEN', 'NOT_FOUND'])(
    'names no workflow once the server answers %s',
    async (code) => {
      await opened();
      fake.answers['workflows.list'] = () => {
        throw refusal(code);
      };
      await seenAgain();
      await appears(notFound, 'no not-found page');
      expect(page()).toBeNull();
      expect(host.textContent).not.toContain('Big deals');
    },
  );
});

describe('what is used of the limits', () => {
  it.each([
    [0, 'free', 'normal', '0%'],
    [79, 'free', 'normal', '79%'],
    [80, 'near', 'near', '80%'],
    [100, 'full', 'over', '100%'],
    [130, 'over', 'over', '100%'],
  ] as const)('draws all four meters at %i of 100 as %s', async (used, state, tone, width) => {
    server.usage = {
      month: { runs: used, calls: used, skippedLimit: 0, skippedChain: 0 },
      today: { emails: used },
      limits: { runsPerMonth: 100, callsPerMonth: 100, emailsPerDay: 100, active: 100 },
    };
    server.items = Array.from({ length: used }, (_, i) => workflow(`n${i}`));
    // Off ones are not counted.
    server.items.push(workflow('w1', { enabled: false }));
    await opened();
    const words = text.usage.value[state].replace('{{used}}', used).replace('{{limit}}', '100');
    for (const limit of ['runs', 'calls', 'emails', 'active']) {
      expect(meter(limit)?.getAttribute('aria-valuetext'), limit).toBe(words);
      expect(meter(limit)?.parentElement?.getAttribute('data-tone'), limit).toBe(tone);
      expect(bar(limit)?.style.inlineSize, limit).toBe(width);
      const more = limit === 'active' && state === 'over' ? 'over' : 'then';
      expect(then(limit), limit).toBe(state === 'free' ? null : text.usage[limit][more]);
    }
  });

  it('allows nothing with a limit of 0: a full bar from the start, in words', async () => {
    server.usage = {
      month: { runs: 0, calls: 0, skippedLimit: 0, skippedChain: 0 },
      today: { emails: 0 },
      limits: { runsPerMonth: 0, callsPerMonth: 0, emailsPerDay: 0, active: 0 },
    };
    server.items = [workflow('w1', { enabled: false })];
    await opened();
    for (const limit of ['runs', 'calls', 'emails', 'active']) {
      expect(meter(limit)?.getAttribute('aria-valuetext'), limit).toBe('0 of 0, none allowed');
      expect(meter(limit)?.getAttribute('aria-valuemax'), limit).toBe('0');
      expect(meter(limit)?.getAttribute('aria-valuenow'), limit).toBe('0');
      expect(bar(limit)?.style.inlineSize, limit).toBe('100%');
      expect(then(limit), limit).toBe(text.usage[limit].then);
    }
  });

  it('says that nothing can be published while more are on than a limit of 0 allows', async () => {
    server.usage.limits.active = 0;
    await opened();
    expect(meter('active')?.getAttribute('aria-valuetext')).toBe('1 of 0, none allowed');
    expect(then('active')).toBe(text.usage.active.over);
  });

  it('shows a limit that staff raised at the next read', async () => {
    server.usage.month.runs = 2000;
    await opened();
    expect(meter('runs')?.getAttribute('aria-valuetext')).toBe('2,000 of 2,000, limit reached');
    server.usage.limits.runsPerMonth = 5000;
    await seenAgain();
    await appears(
      () => meter('runs')?.getAttribute('aria-valuetext') === '2,000 of 5,000',
      'old limit',
    );
    expect(then('runs')).toBeNull();
  });

  it.each([
    ['limit', 4, 0],
    ['chain', 0, 1],
  ] as const)('says what was not started only over 0 (%s)', async (why, byLimit, byChain) => {
    server.usage.month.skippedLimit = byLimit;
    server.usage.month.skippedChain = byChain;
    await opened();
    const lines = [...host.querySelectorAll('[data-skipped]')];
    expect(lines.map((l) => l.getAttribute('data-skipped'))).toEqual([why]);
    expect(lines[0]?.textContent).toBe(
      text.usage.skipped[why].replace('{{number}}', String(byLimit || byChain)),
    );
  });
});

describe('cancel all open runs', () => {
  it('asks with the name and the number, says how many, and reads list and `me` anew', async () => {
    await opened();
    await ask();
    expect(dialog()?.textContent).toContain('Cancel all open runs of Big deals?');
    expect(dialog()?.textContent).toContain('3 open runs are cancelled, and the approvals');
    expect(made('workflows.cancel')).toEqual([]);
    fake.calls = [];
    await click(confirm());
    await appears(() => said('3 runs of Big deals cancelled.'), 'no success');
    expect(made('workflows.cancel')).toEqual([{ workflowId: 'w1' }]);
    await appears(() => row('w1')?.querySelectorAll('td')[4]?.textContent === '0', 'old number');
    expect(made('me.get').length).toBeGreaterThan(0);
    await appears(() => document.activeElement === menuOf('w1'), 'focus not given back');
  });

  it('works by keyboard alone, and gives the focus back when the runs are kept', async () => {
    await opened();
    await ask();
    expect(dialog()?.contains(document.activeElement)).toBe(true);
    await press(document.activeElement, 'Escape');
    await appears(() => !dialog(), 'the question stays');
    await appears(() => document.activeElement === menuOf('w1'), 'focus not given back');
    await ask();
    await click(button(text.cancel.keep, dialog() as HTMLElement));
    await appears(() => !dialog(), 'the question stays');
    await appears(() => document.activeElement === menuOf('w1'), 'focus not given back');
    expect(made('workflows.cancel')).toEqual([]);
  });

  it('asks nothing where no run is open', async () => {
    await opened();
    await act(async () => (menuOf('w2') as HTMLElement).focus());
    await press(menuOf('w2'), 'Enter');
    const off = await appears(item, 'no menu');
    expect(off.getAttribute('aria-disabled')).toBe('true');
    await click(off);
    await settle();
    expect(dialog()).toBeNull();
  });

  it('says so when the runs had ended meanwhile', async () => {
    await opened();
    await ask();
    (server.items[0] as Workflow).open = 0;
    await click(confirm());
    await appears(
      () => said('No run of Big deals was left to cancel: they had ended meanwhile.'),
      'nothing is said',
    );
  });

  it('takes no second press until the list is read again', async () => {
    await opened();
    const list = gate('workflows.list');
    await cancelAll();
    await appears(() => said('3 runs of Big deals cancelled.'), 'no success');
    await settle();
    // The answer is there, the new list is not: the old number must not be asked for again.
    expect(row('w1')?.textContent).toContain(text.cancel.busy);
    await press(menuOf('w1'), 'Enter');
    const again = await appears(item, 'no menu');
    expect(again.getAttribute('aria-disabled')).toBe('true');
    await click(again);
    await settle();
    expect(dialog()).toBeNull();
    list();
    await appears(() => !row('w1')?.textContent?.includes(text.cancel.busy), 'still busy');
    expect(made('workflows.cancel')).toHaveLength(1);
  });

  it.each([
    ['FORBIDDEN', 'FORBIDDEN', errors.forbidden],
    ['a read-only workspace', 'TENANT_READ_ONLY', errors.tenant_read_only],
    ['a failure', 'INTERNAL_SERVER_ERROR', errors.generic],
  ])('keeps the page and says why at the workflow: %s', async (_name, code, words) => {
    const shown = vi.spyOn(Element.prototype, 'scrollIntoView');
    await opened();
    fake.answers['workflows.cancel'] = () => {
      throw refusal(code);
    };
    await cancelAll();
    const problem = await appears(
      () => row('w1')?.querySelector<HTMLElement>('[data-slot="problem"]'),
      'nothing is said',
    );
    expect(problem.textContent).toBe(words);
    expect(shown.mock.contexts).toContain(problem);
    expect(page()?.textContent).not.toContain('server words');
    expect(row('w2')?.querySelector('[data-slot="problem"]')).toBeNull();
    // Free again, and the words go with the next try.
    serve();
    await cancelAll();
    await appears(() => said('3 runs of Big deals cancelled.'), 'no success');
    expect(row('w1')?.querySelector('[data-slot="problem"]')).toBeNull();
  });

  it('says, reads and sends nothing once another person has signed in', async () => {
    const { queryClient } = await opened();
    const release = gate('workflows.cancel');
    await cancelAll();
    await appears(() => made('workflows.cancel').length === 1, 'not sent');
    fake.me = meOf({ user: { id: 'u2', email: 'b@b.c', name: 'Bo' } });
    await act(async () => {
      queryClient.setQueryData(['me'], fake.me);
    });
    await appears(
      () => row('w1') && !row('w1')?.textContent?.includes(text.cancel.busy),
      'old page',
    );
    await settle();
    const before = fake.calls.length;
    release();
    await settle(20);
    expect(fake.calls.slice(before).map((c) => c.name)).toEqual([]);
    expect(said('3 runs of Big deals cancelled.')).toBe(false);
  });

  it('drops the question when the workflow is no longer published', async () => {
    await opened();
    await ask();
    const [first, second] = server.items as [Workflow, Workflow];
    server.items = [second];
    await seenAgain();
    await appears(() => !dialog(), 'the question stays');
    await appears(
      () => document.activeElement === page()?.querySelector('h1'),
      'the focus is lost',
    );
    server.items = [first, second];
    await seenAgain();
    await appears(() => row('w1'), 'not back');
    await settle();
    expect(dialog()).toBeNull();
  });
});
