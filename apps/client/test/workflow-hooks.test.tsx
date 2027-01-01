// Incoming addresses (autobuild/archive/TUI04/steps/TUI04S13.md): the drawer `?addresses=` over Settings,
// Workflows, and the secret that is shown once; rendered by the real client router inside the real
// shell against a fake API (set up as in workflow-settings.test.tsx). A secret is only ever compared
// as a boolean, so no failing expectation prints it.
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
const text = en.workflows.addresses;
const errors = en.workflows.callErrors;

type Hook = {
  id: string;
  url: string;
  createdAt: string;
  rotatedAt: string | null;
  disabled: boolean;
};

const urlOf = (id: string) => `https://acme.example.com/api/hooks/${id}`;
const hook = (id: string, over: Partial<Hook> = {}): Hook => ({
  id,
  url: urlOf(id),
  createdAt: '2026-12-01T10:00:00.000Z',
  rotatedAt: null,
  disabled: false,
  ...over,
});

const workflow = (id: string, name: string, triggerKind: string) => ({
  id,
  key: `key_${id}`,
  name,
  triggerKind,
  enabled: true,
  runs7d: 0,
  failed7d: 0,
  open: 0,
});

/** The fake server: the workflows, the addresses of `w1`, and the secrets it has made. */
const server = {
  items: [] as ReturnType<typeof workflow>[],
  hooks: [] as Hook[],
  secrets: [] as string[],
  /** Whether the person may make an address or renew a secret. */
  mayIssue: true,
};

const newSecret = () => {
  const secret = `whsec_${Math.random().toString(36).slice(2)}${server.secrets.length}`;
  server.secrets.push(secret);
  return secret;
};

const meOf = (over: Record<string, unknown> = {}) =>
  withShell({
    user: { id: 'u1', email: 'a@b.c', name: 'Ada' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: { 'config.edit.workflows': true } as Record<string, boolean>,
    features: ['core', 'workflows.core', 'workflows.incoming'],
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
    ...over,
  });

const refusal = (code: string, issue?: string) =>
  Object.assign(new Error('server words'), {
    code,
    ...(issue ? { data: { issues: [{ path: 'id', code: issue }] } } : {}),
  });

function serve(): void {
  fake.answers = {
    'workflows.list': () => ({
      items: server.items,
      usage: {
        month: { runs: 0, calls: 0, skippedLimit: 0, skippedChain: 0 },
        today: { emails: 0 },
        limits: { runsPerMonth: 2000, callsPerMonth: 5000, emailsPerDay: 200, active: 50 },
      },
    }),
    'workflowHooks.list': () => ({ items: server.hooks, mayIssue: server.mayIssue }),
    'workflowHooks.create': ({ id }: { id: string }) => {
      server.hooks.push(hook(id));
      return { id, url: urlOf(id), secret: newSecret() };
    },
    'workflowHooks.rotate': ({ id }: { id: string }) => {
      const found = server.hooks.find((h) => h.id === id) as Hook;
      found.rotatedAt = '2026-12-02T10:00:00.000Z';
      return { secret: newSecret() };
    },
    'workflowHooks.remove': ({ id }: { id: string }) => {
      (server.hooks.find((h) => h.id === id) as Hook).disabled = true;
      return { ok: true };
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
  server.items = [workflow('w1', 'Orders in', 'webhook'), workflow('w2', 'Nightly', 'schedule')];
  server.hooks = [];
  server.secrets = [];
  server.mayIssue = true;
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

async function mountApp(path = '/settings/workflows?addresses=w1') {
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

const q = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector);
/** The whole sheet, with its button "Close". */
const drawer = () =>
  q('[data-slot="addresses"]')?.closest<HTMLElement>('[data-slot="sheet-content"]') ?? null;
const card = (id: string) => q(`[data-hook="${id}"]`);
const inCard = (id: string, action: string) =>
  card(id)?.querySelector<HTMLButtonElement>(`[data-action="${action}"]`) ?? null;
const newButton = () => q<HTMLButtonElement>('[data-action="new-address"]');
const secretDialog = () => q('[data-secret-dialog]');
const copied = () => q('[data-action="copied"]');
const confirm = () => q('[data-action="confirm"]');
const question = () => confirm()?.closest<HTMLElement>('[role="dialog"]') ?? null;
const problem = () => q('[data-slot="problem"]');
const secretField = () => q<HTMLTextAreaElement>('[data-slot="secret-value"]');
const menuOf = (id: string) => q(`[data-workflow="${id}"] [data-slot="workflow-menu"]`);
const made = (name: string) => fake.calls.filter((c) => c.name === name).map((c) => c.input);
const hookCalls = () => fake.calls.filter((c) => c.name.startsWith('workflowHooks.'));
const said = (words: string) => document.body.textContent?.includes(words) === true;
const button = (name: string, within: ParentNode = document) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent === name);
const stateOf = () =>
  drawer()?.querySelector('[data-slot="page-state"]')?.getAttribute('data-state');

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

/** The drawer of `w1`, once its addresses (or that there is none) stand in it. */
async function opened() {
  const app = await mountApp();
  await appears(() => newButton(), 'no drawer');
  return app;
}

/** Makes an address and answers its secret, once the dialog shows it. */
async function makeOne(): Promise<string> {
  await click(newButton());
  await appears(secretDialog, 'no dialog');
  return server.secrets.at(-1) as string;
}

type App = Awaited<ReturnType<typeof mountApp>>;

/** Where the secret is: elements and their values, caches, the address, storage, the console. */
function placesWith(app: App, secret: string, console_: unknown[]): string[] {
  const has = (value: unknown) => String(value).includes(secret);
  const json = (value: unknown) => has(JSON.stringify(value));
  const fields = [...document.querySelectorAll<HTMLTextAreaElement>('textarea, input')];
  const storage = [window.localStorage, window.sessionStorage].flatMap((s) =>
    Array.from({ length: s.length }, (_, i) => s.getItem(s.key(i) as string)),
  );
  return [
    has(document.documentElement.innerHTML) && 'element',
    fields.some((f) => has(f.value)) && 'field',
    json(
      app.queryClient
        .getQueryCache()
        .getAll()
        .map((entry) => entry.state),
    ) && 'query',
    json(
      app.queryClient
        .getMutationCache()
        .getAll()
        .map((entry) => entry.state),
    ) && 'mutation',
    (has(window.location.href) || json(window.history.state)) && 'address',
    storage.some(has) && 'storage',
    console_.some(json) && 'console',
  ].filter((place): place is string => typeof place === 'string');
}

/** Everything written to the console from now on. */
function listen(): unknown[] {
  const lines: unknown[] = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => {
      lines.push(args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : a)));
    });
  }
  return lines;
}

const signInAnother = async (app: App) => {
  fake.me = meOf({ user: { id: 'u2', email: 'b@b.c', name: 'Bo' } });
  await act(async () => {
    app.queryClient.setQueryData(['me'], fake.me);
  });
};

describe('the drawer', () => {
  it('opens from the row of an incoming-call workflow only, by keyboard, and goes back there', async () => {
    await mountApp('/settings/workflows');
    const trigger = await appears(() => menuOf('w1'), 'no rows');
    await act(async () => (menuOf('w2') as HTMLElement).focus());
    await press(menuOf('w2'), 'Enter');
    await appears(() => q('[data-action="cancel-all"]'), 'no menu');
    expect(q('[data-action="addresses"]')).toBeNull();
    await press(document.activeElement, 'Escape');
    await appears(() => !q('[data-action="cancel-all"]'), 'menu stays');
    await act(async () => trigger.focus());
    await press(trigger, 'Enter');
    await click(await appears(() => q('[data-action="addresses"]'), 'no item'));
    await appears(newButton, 'no drawer');
    expect(window.location.search).toBe('?addresses=w1');
    expect(drawer()?.contains(document.activeElement)).toBe(true);
    expect(drawer()?.textContent).toContain('Incoming addresses of Orders in');
    expect(made('workflowHooks.list')).toEqual([{ workflowId: 'w1' }]);
    await press(document.activeElement, 'Escape');
    await appears(() => !drawer(), 'the drawer stays');
    expect(window.location.search).toBe('');
    await appears(() => document.activeElement === menuOf('w1'), 'focus not given back');
  });

  it('says that there is none yet, with the button, and that a secret is shown once', async () => {
    await opened();
    expect(stateOf()).toBe('empty');
    expect(drawer()?.textContent).toContain(text.none);
    expect(drawer()?.textContent).toContain(text.once);
  });

  it('offers no secret to who may not have one, and says why', async () => {
    server.mayIssue = false;
    server.hooks = [hook('h1')];
    await mountApp();
    await appears(() => card('h1'), 'no card');
    const actions = [...(drawer()?.querySelectorAll('button[data-action]') ?? [])];
    expect(actions.map((b) => b.getAttribute('data-action'))).toEqual(['remove']);
    expect(drawer()?.textContent).toContain(text.notYours);
    expect(drawer()?.textContent).not.toContain(text.once);
  });

  it('keeps the focus at its place when the right to a secret goes', async () => {
    server.hooks = [hook('h1')];
    await opened();
    await appears(() => inCard('h1', 'rotate'), 'no button');
    await act(async () => inCard('h1', 'rotate')?.focus());
    server.mayIssue = false;
    // As Chromium does when it takes away what has the focus.
    const gone = new FocusEvent('focusout', { bubbles: true, relatedTarget: null });
    await act(async () => inCard('h1', 'rotate')?.dispatchEvent(gone));
    await seenAgain();
    await appears(() => !inCard('h1', 'rotate'), 'still there');
    await settle();
    expect(document.activeElement).toBe(card('h1'));
    // Pressed just before it went: refused in words, which have the focus then.
    server.mayIssue = true;
    await seenAgain();
    await appears(newButton, 'no button');
    fake.answers['workflowHooks.create'] = () => {
      server.mayIssue = false;
      throw refusal('FORBIDDEN');
    };
    await click(newButton());
    await appears(() => !newButton() && problem(), 'not refused');
    await settle();
    expect(document.activeElement).toBe(problem());
    // A question that is open then closes, and nothing is sent.
    server.mayIssue = true;
    await seenAgain();
    await appears(() => inCard('h1', 'rotate'), 'no button');
    await click(inCard('h1', 'rotate'));
    await appears(question, 'no question');
    server.mayIssue = false;
    await seenAgain();
    await appears(() => !question(), 'still asked');
    await settle();
    expect(document.activeElement).toBe(card('h1'));
    expect(made('workflowHooks.rotate')).toEqual([]);
  });

  it('lists several, left to right, a removed one last, marked and without buttons', async () => {
    server.hooks = [
      hook('h1', { disabled: true }),
      hook('h2', { rotatedAt: '2026-12-02T10:00:00.000Z' }),
      hook('h3'),
    ];
    await opened();
    await appears(() => card('h3'), 'no cards');
    const ids = [...document.querySelectorAll('[data-hook]')].map((c) =>
      c.getAttribute('data-hook'),
    );
    expect(ids).toEqual(['h2', 'h3', 'h1']);
    const url = card('h2')?.querySelector('[data-slot="url"]');
    expect(url?.textContent).toBe(urlOf('h2'));
    expect(url?.getAttribute('dir')).toBe('ltr');
    expect(url?.className.split(' ')).toContain('break-all');
    expect(card('h2')?.textContent).toContain(text.changed);
    expect(card('h3')?.textContent).not.toContain(text.changed);
    expect(card('h3')?.textContent).toContain(text.made);
    expect(card('h1')?.textContent).toContain(text.removedMark);
    expect(card('h1')?.querySelectorAll('button')).toHaveLength(0);
    expect(card('h3')?.textContent).not.toContain(text.removedMark);
    for (const b of card('h3')?.querySelectorAll('button[data-action]') ?? []) {
      expect(b.className.split(' ')).toContain('h-11');
    }
  });

  it('shows that it loads, that it failed, and tries again', async () => {
    fake.answers['workflowHooks.list'] = () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    await mountApp();
    await appears(() => stateOf() === 'error', 'no error');
    expect(drawer()?.textContent).not.toContain('server words');
    expect(newButton()).toBeNull();
    serve();
    const release = gate('workflowHooks.list');
    await click(button(en.common.tryAgain, drawer() as HTMLElement));
    await appears(() => drawer()?.textContent?.includes(en.common.loading), 'not loading');
    release();
    await appears(newButton, 'not read');
    expect(stateOf()).toBe('empty');
  });

  it('hides addresses that could not be read again, and says so', async () => {
    server.hooks = [hook('h1')];
    await opened();
    await appears(() => card('h1'), 'no card');
    fake.answers['workflowHooks.list'] = () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    await seenAgain();
    await appears(() => said(text.stale), 'nothing is said');
    expect(card('h1')).toBeNull();
    serve();
    await click(button(en.common.tryAgain, drawer() as HTMLElement));
    await appears(() => card('h1'), 'not read again');
  });

  it.each([
    ['FORBIDDEN', errors.forbidden],
    ['NOT_FOUND', errors.not_found],
  ])('names no address once the server answers the list with %s', async (code, words) => {
    server.hooks = [hook('h1')];
    await opened();
    await appears(() => card('h1'), 'no card');
    fake.answers['workflowHooks.list'] = () => {
      throw refusal(code);
    };
    await seenAgain();
    await appears(() => said(words), 'nothing is said');
    expect(card('h1')).toBeNull();
    expect(newButton()).toBeNull();
  });

  it('says in one sentence that the feature is off, and asks nothing', async () => {
    fake.me = meOf({ features: ['core', 'workflows.core'] });
    await mountApp();
    await appears(() => said(text.off), 'no sentence');
    await settle();
    expect(hookCalls()).toEqual([]);
    expect(newButton()).toBeNull();
  });

  it.each(['w2', 'nothing"]'])('asks nothing for %s, which takes no incoming call', async (id) => {
    await mountApp(`/settings/workflows?addresses=${encodeURIComponent(id)}`);
    await appears(() => said(text.gone), 'no sentence');
    await settle();
    expect(hookCalls()).toEqual([]);
    await press(document.activeElement, 'Escape');
    await appears(() => !drawer(), 'the drawer stays');
  });
});

describe('the secret of an address', () => {
  it('is shown with the address and the recipe, in a dialog only its button closes', async () => {
    await opened();
    const secret = await makeOne();
    const id = (made('workflowHooks.create')[0] as { id: string }).id;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(made('workflowHooks.create')).toEqual([{ id, workflowId: 'w1' }]);
    const dialog = secretDialog() as HTMLElement;
    const named = (attribute: string) =>
      document.getElementById(dialog.getAttribute(attribute) as string)?.textContent;
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(named('aria-labelledby')).toBe(text.secret.title);
    expect(named('aria-describedby')).toBe(text.secret.warning);
    expect(secretField()?.value === secret).toBe(true);
    expect(secretField()?.readOnly).toBe(true);
    expect(q<HTMLTextAreaElement>('[data-slot="address-value"]')?.value).toBe(urlOf(id));
    const example = q('[data-slot="example"]')?.textContent ?? '';
    expect(example).toContain(`curl -X POST '${urlOf(id)}'`);
    expect(example).toContain("-hmac '<secret>'");
    expect(example.includes(secret)).toBe(false);
    expect(q('[data-slot="recipe"]')?.textContent).toContain('x-erp-signature: t=<unix seconds>');
    expect(dialog.querySelector('[data-slot="dialog-close"]')).toBeNull();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await press(document.activeElement, 'Escape');
    await act(async () => {
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      document.body.click();
    });
    await settle();
    expect(secretDialog()).not.toBeNull();
    expect(drawer()).not.toBeNull();
    expect(q('[data-slot="sheet-title"]')?.classList.contains('text-lg')).toBe(true);
    // On a small screen what it says scrolls, and the one button that closes it stays in sight.
    expect(dialog.className.split(' ')).toContain('max-h-[calc(100dvh-2rem)]');
    const body = q('[data-slot="secret-body"]') as HTMLElement;
    expect(body.className.split(' ')).toContain('overflow-y-auto');
    expect(body.contains(secretField())).toBe(true);
    expect(body.contains(q('[data-slot="recipe"]'))).toBe(true);
    expect(dialog.contains(copied())).toBe(true);
    expect(body.contains(copied())).toBe(false);
  });

  it('is nowhere after "I have copied it", and the focus is back on its button', async () => {
    const lines = listen();
    const app = await opened();
    await click(newButton());
    await appears(secretDialog, 'no dialog');
    const secret = server.secrets[0] as string;
    // The check finds it while it is there.
    expect(placesWith(app, secret, lines)).toEqual(['element', 'field', 'mutation']);
    await click(copied());
    await appears(() => !secretDialog(), 'the dialog stays');
    await settle();
    expect(placesWith(app, secret, lines)).toEqual([]);
    expect(app.queryClient.getMutationCache().getAll()).toHaveLength(0);
    await appears(() => document.activeElement === newButton(), 'focus not given back');
  });

  it('is nowhere once the page is left with the dialog open', async () => {
    const lines = listen();
    const app = await opened();
    const secret = await makeOne();
    await act(async () => app.router.history.push('/settings'));
    await appears(() => !secretDialog() && !drawer(), 'still there');
    await settle();
    expect(placesWith(app, secret, lines)).toEqual([]);
    await act(async () => app.router.history.push('/settings/workflows?addresses=w1'));
    await appears(newButton, 'not back');
    await settle();
    expect(secretDialog()).toBeNull();
  });

  // The browser may keep the page as it stands and show it again on "back".
  it('is taken from the page before it is left for another site, at once', async () => {
    const lines = listen();
    const app = await opened();
    const secret = await makeOne();
    let places = ['not looked'];
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'));
      places = placesWith(app, secret, lines).filter((place) => place !== 'mutation');
    });
    expect(places).toEqual([]);
    await settle();
    expect(placesWith(app, secret, lines)).toEqual([]);
    // Back on the page: the next one is shown.
    await appears(() => !newButton()?.getAttribute('aria-disabled'), 'still busy');
    await makeOne();
    expect(secretField()?.value === server.secrets[1]).toBe(true);
  });

  it('is not shown on "back" when the page was left before the answer', async () => {
    const lines = listen();
    const app = await opened();
    const release = gate('workflowHooks.create');
    await click(newButton());
    await appears(() => made('workflowHooks.create').length === 1, 'not sent');
    await act(async () => window.dispatchEvent(new Event('pagehide')));
    release();
    await appears(() => !newButton()?.getAttribute('aria-disabled'), 'still busy');
    await settle();
    expect(server.secrets).toHaveLength(1);
    expect(secretDialog()).toBeNull();
    expect(placesWith(app, server.secrets[0] as string, lines)).toEqual([]);
    expect(document.querySelectorAll('[data-hook]')).toHaveLength(1);
  });

  it('is nowhere once another person has signed in', async () => {
    const lines = listen();
    const app = await opened();
    const secret = await makeOne();
    await signInAnother(app);
    await appears(() => !secretDialog(), 'the dialog stays');
    await settle();
    expect(placesWith(app, secret, lines)).toEqual([]);
  });

  // Another tab of the browser: this one hears of it only by asking, and with the change feed on
  // nothing else asks when the tab is seen again.
  it.each(['open', 'pending'])(
    'is nowhere once the tab is seen again by an administrator who signed in in another (%s)',
    async (at) => {
      const features = ['core', 'workflows.core', 'workflows.incoming', 'changes.feed'];
      fake.me = meOf({ features });
      const lines = listen();
      const app = await opened();
      const release = gate('workflowHooks.create');
      await click(newButton());
      if (at === 'open') {
        release();
        await appears(secretDialog, 'no dialog');
      } else await appears(() => made('workflowHooks.create').length === 1, 'not sent');
      fake.me = meOf({ user: { id: 'u2', email: 'b@b.c', name: 'Bo' }, features });
      await seenAgain();
      await settle(20);
      release();
      await settle(20);
      expect(server.secrets).toHaveLength(1);
      expect(secretDialog()).toBeNull();
      expect(placesWith(app, server.secrets[0] as string, lines)).toEqual([]);
    },
  );

  it('is not kept when the page is left before the answer', async () => {
    const lines = listen();
    const app = await opened();
    const release = gate('workflowHooks.create');
    await click(newButton());
    await appears(() => made('workflowHooks.create').length === 1, 'not sent');
    await act(async () => app.router.history.push('/settings'));
    await appears(() => !drawer(), 'still there');
    release();
    await settle(20);
    expect(server.secrets).toHaveLength(1);
    expect(secretDialog()).toBeNull();
    expect(placesWith(app, server.secrets[0] as string, lines)).toEqual([]);
  });

  it.each([
    ['New address', 'create', false],
    ['New address, whose id is taken', 'create', true],
    ['New secret', 'rotate', false],
  ] as const)('never opens for a second person while %s is pending', async (_name, what, taken) => {
    server.hooks = [hook('h1')];
    const lines = listen();
    const app = await opened();
    await appears(() => card('h1'), 'no card');
    if (taken) {
      fake.answers['workflowHooks.create'] = () => {
        throw refusal('VALIDATION', 'id_taken');
      };
    }
    const release = gate(`workflowHooks.${what}`);
    if (what === 'create') await click(newButton());
    else {
      await click(inCard('h1', 'rotate'));
      await click(await appears(confirm, 'no question'));
    }
    await appears(() => made(`workflowHooks.${what}`).length === 1, 'not sent');
    await signInAnother(app);
    await appears(() => newButton() && !said(text.working), 'old drawer');
    await settle();
    const before = fake.calls.length;
    release();
    await settle(20);
    expect(fake.calls.slice(before).map((c) => c.name)).toEqual([]);
    expect(made(`workflowHooks.${what}`)).toHaveLength(1);
    expect(secretDialog()).toBeNull();
    expect(problem()).toBeNull();
    for (const secret of server.secrets) expect(placesWith(app, secret, lines)).toEqual([]);
  });

  it('can be copied, and a failed copy says so and leaves the text selectable', async () => {
    const written: string[] = [];
    const clipboard = { writeText: async (value: string) => void written.push(value) };
    vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue(clipboard as never);
    await opened();
    const secret = await makeOne();
    const copy = () => q(`[aria-label="${text.secret.copy}"]`);
    await click(copy());
    await appears(() => said(en.email.copy.done), 'not said');
    expect(written.length === 1 && written[0] === secret).toBe(true);
    clipboard.writeText = async () => {
      throw new Error('denied');
    };
    await click(copy());
    await appears(() => said(en.email.copy.failed), 'failure not said');
    const field = secretField() as HTMLTextAreaElement;
    await act(async () => field.focus());
    expect(field.disabled).toBe(false);
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd === secret.length).toBe(true);
  });
});

describe('what is sent', () => {
  it('makes one address on two presses, and no other until the list is read', async () => {
    await opened();
    const release = gate('workflowHooks.create');
    const make = newButton() as HTMLButtonElement;
    await act(async () => {
      make.click();
      make.click();
    });
    await appears(() => make.getAttribute('aria-disabled') === 'true', 'not busy');
    await click(make);
    const list = gate('workflowHooks.list');
    release();
    await appears(secretDialog, 'no dialog');
    await click(copied());
    await appears(() => !secretDialog(), 'the dialog stays');
    // The answer is there, the new list is not.
    expect(newButton()?.getAttribute('aria-disabled')).toBe('true');
    await click(newButton());
    await settle();
    expect(made('workflowHooks.create')).toHaveLength(1);
    list();
    await appears(() => !newButton()?.getAttribute('aria-disabled'), 'still busy');
    expect(document.querySelectorAll('[data-hook]')).toHaveLength(1);
  });

  it('takes a new id once when the id is taken, and says when that is taken too', async () => {
    await opened();
    let left = 1;
    const create = fake.answers['workflowHooks.create'] as (input: never) => unknown;
    fake.answers['workflowHooks.create'] = (input) => {
      if (left-- > 0) throw refusal('VALIDATION', 'id_taken');
      return create(input);
    };
    await makeOne();
    const [first, second] = made('workflowHooks.create') as { id: string }[];
    expect(made('workflowHooks.create')).toHaveLength(2);
    expect(second?.id).not.toBe(first?.id);
    await click(copied());
    await appears(() => newButton() && !newButton()?.getAttribute('aria-disabled'), 'busy');
    fake.calls = [];
    left = 5;
    await click(newButton());
    await appears(() => problem()?.textContent === errors.id_taken, 'nothing is said');
    await settle();
    expect(made('workflowHooks.create')).toHaveLength(2);
    expect(secretDialog()).toBeNull();
  });

  it('asks before a new secret, shows it once and goes back to the button', async () => {
    server.hooks = [hook('h1')];
    await opened();
    await appears(() => card('h1'), 'no card');
    await click(inCard('h1', 'rotate'));
    await appears(confirm, 'no question');
    expect(question()?.textContent).toContain(`The old secret of ${urlOf('h1')} stops at once.`);
    await click(button(en.common.cancel, question() as HTMLElement));
    await appears(() => !confirm(), 'the question stays');
    await appears(() => document.activeElement === inCard('h1', 'rotate'), 'focus lost');
    expect(made('workflowHooks.rotate')).toEqual([]);
    await click(inCard('h1', 'rotate'));
    await click(await appears(confirm, 'no question'));
    await appears(secretDialog, 'no dialog');
    expect(made('workflowHooks.rotate')).toEqual([{ id: 'h1' }]);
    expect(secretField()?.value === server.secrets[0]).toBe(true);
    expect(q<HTMLTextAreaElement>('[data-slot="address-value"]')?.value).toBe(urlOf('h1'));
    await click(copied());
    await appears(() => !secretDialog(), 'the dialog stays');
    await appears(() => document.activeElement === inCard('h1', 'rotate'), 'focus not given back');
    await appears(() => card('h1')?.textContent?.includes(text.changed), 'list not read');
  });

  it('asks before removing, then marks the address and keeps the focus on it', async () => {
    server.hooks = [hook('h1'), hook('h2')];
    await opened();
    await appears(() => card('h1'), 'no card');
    await click(inCard('h1', 'remove'));
    await appears(confirm, 'no question');
    expect(question()?.textContent).toContain(`Every call to ${urlOf('h1')} is refused`);
    await press(document.activeElement, 'Escape');
    await appears(() => !confirm(), 'the question stays');
    expect(drawer()).not.toBeNull();
    expect(made('workflowHooks.remove')).toEqual([]);
    await click(inCard('h1', 'remove'));
    await click(await appears(confirm, 'no question'));
    await appears(() => said(text.removed), 'not said');
    await appears(() => card('h1')?.textContent?.includes(text.removedMark), 'not marked');
    expect(made('workflowHooks.remove')).toEqual([{ id: 'h1' }]);
    await appears(() => document.activeElement === card('h1'), 'the focus is lost');
    expect([...document.querySelectorAll('[data-hook]')].at(-1)).toBe(card('h1'));
  });

  it.each(
    (['create', 'rotate', 'remove'] as const).flatMap((what) =>
      (
        [
          ['FORBIDDEN', undefined, errors.forbidden],
          ['TENANT_READ_ONLY', undefined, errors.tenant_read_only],
          ...(what === 'remove'
            ? []
            : [['VALIDATION', 'secrets_unavailable', errors.secrets_unavailable] as const]),
        ] as const
      ).map(([code, issue, words]) => [what, issue ?? code, code, issue, words] as const),
    ),
  )(
    'says why %s was refused (%s), in sight and where it was pressed',
    async (what, _why, code, issue, words) => {
      server.hooks = [hook('h1')];
      const shown = vi.spyOn(Element.prototype, 'scrollIntoView');
      await opened();
      await appears(() => card('h1'), 'no card');
      fake.answers[`workflowHooks.${what}`] = () => {
        throw refusal(code, issue);
      };
      const pressed = () => (what === 'create' ? newButton() : inCard('h1', what));
      const run = async () => {
        await click(pressed());
        if (what !== 'create') await click(await appears(confirm, 'no question'));
      };
      await run();
      const at = await appears(problem, 'nothing is said');
      expect(at.textContent).toBe(words);
      expect(shown.mock.contexts).toContain(at);
      expect(card('h1')?.contains(at)).toBe(what !== 'create');
      expect(drawer()?.textContent).not.toContain('server words');
      expect(secretDialog()).toBeNull();
      expect(q('[data-sonner-toast]')).toBeNull();
      await appears(() => !pressed()?.getAttribute('aria-disabled'), 'still busy');
      expect(document.activeElement).toBe(pressed());
      // The words go with the next try.
      serve();
      await run();
      await appears(() => !problem(), 'the words stay');
    },
  );

  it('says that the workflow is gone when it was unpublished, and puts the focus there', async () => {
    await opened();
    server.items = [server.items[1] as ReturnType<typeof workflow>];
    fake.answers['workflowHooks.create'] = () => {
      throw refusal('NOT_FOUND');
    };
    await click(newButton());
    await appears(() => said(text.gone), 'not said');
    expect(problem()?.textContent).toBe(errors.not_found);
    expect(newButton()).toBeNull();
    await appears(() => document.activeElement === problem(), 'the focus is lost');
  });

  it('marks an address that somebody else removed, and keeps the words and the focus', async () => {
    server.hooks = [hook('h1')];
    await opened();
    await appears(() => card('h1'), 'no card');
    (server.hooks[0] as Hook).disabled = true;
    fake.answers['workflowHooks.rotate'] = () => {
      throw refusal('NOT_FOUND');
    };
    await click(inCard('h1', 'rotate'));
    await click(await appears(confirm, 'no question'));
    await appears(() => card('h1')?.textContent?.includes(text.removedMark), 'not marked');
    expect(problem()?.textContent).toBe(errors.not_found);
    await appears(() => document.activeElement === card('h1'), 'the focus is lost');
  });
});
