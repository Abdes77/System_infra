// The account page (`/account`) for its tests: the real client router of `src/router.tsx` on the
// platform address, a fake API client, `fetch` answering from a script, and the browser's passkey
// dialog played by a fake. Each case loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import { act, createElement, StrictMode } from 'react';
import type { Root } from 'react-dom/client';
import { expect, vi } from 'vitest';
import { FakeTabs, otherTab } from './session-channel.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));

export interface Passkey {
  id: string;
  name: string | null;
  createdAt: string;
  deviceType: string;
  backedUp: boolean;
}
export interface Device {
  id: string;
  host: string | null;
  workspace: string | null;
  userAgent: string | null;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  methods: string[];
  current: boolean;
}

const factsOf = () => ({
  email: 'mia@acme.test',
  deployed: ['email-code', 'password', 'totp', 'passkey', 'google', 'microsoft'],
  password: true,
  authenticator: false,
  providers: [] as string[],
  passkeys: [] as Passkey[],
  fresh: true,
});

export const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export const device = (more: Partial<Device> = {}): Device => ({
  id: 's1',
  host: 'app.localhost',
  workspace: null,
  userAgent: CHROME,
  createdAt: '2026-12-01T10:00:00.000Z',
  lastActiveAt: '2026-12-02T10:00:00.000Z',
  expiresAt: '2027-01-01T10:00:00.000Z',
  methods: ['email-code'],
  current: true,
  ...more,
});

// One state for the test file and the mocks: a module loaded again must not have its own.
const shared = <T>(name: string, first: () => T): T => {
  const all = globalThis as unknown as Record<string, unknown>;
  all[name] ??= first();
  return all[name] as T;
};

export const fake = shared('erpAccountFake', () => ({
  host: { app: true },
  owner: { id: 'u1', email: 'mia@acme.test' } as { id: string; email: string } | null,
  facts: factsOf(),
  devices: [device()] as Device[],
  tenants: [{ id: 't1', name: 'Acme', host: 'acme.ws.localhost' }],
  /** Error codes by procedure. */
  errors: {} as Record<string, string | undefined>,
  errorData: {} as Record<string, unknown>,
  called: [] as [string, unknown][],
  /** What `signInAgain` answers. */
  signsInAgain: true,
  /** Whether asking opens the window; not when the person signed in there a moment ago. */
  windowOpens: true,
  askedAgain: 0,
}));

/** The answers to come of `/api/auth/...`, by path. */
export const script = shared(
  'erpAccountScript',
  () => ({}) as Record<string, (Response | Error)[]>,
);
export const posted = shared('erpAccountPosted', () => [] as { path: string; body: unknown }[]);
let consoleCalls: unknown[][] = [];

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

export function fakeApi(): unknown {
  const answer = async (name: string, input: unknown): Promise<unknown> => {
    fake.called.push([name, input]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const code = fake.errors[name];
    if (code) throw Object.assign(new Error(code), { code, data: fake.errorData[name] });
    switch (name) {
      case 'signin.account':
        return structuredClone(fake.facts);
      case 'signin.devices':
        return { devices: structuredClone(fake.devices) };
      case 'signin.deviceEnd': {
        const { sessionId } = input as { sessionId: string };
        const before = fake.devices.length;
        fake.devices = fake.devices.filter((d) => d.id !== sessionId);
        return { ended: fake.devices.length < before };
      }
      case 'signin.devicesEndOthers':
        fake.devices = fake.devices.filter((d) => d.current);
        return { ended: 1 };
      case 'tenants.mine':
        return { tenants: structuredClone(fake.tenants) };
      case 'tenants.handoff':
        return { url: 'http://acme.ws.localhost/api/handoff/redeem?token=x' };
      default:
        throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
    }
  };
  const group = (g: string) =>
    new Proxy(
      {},
      {
        get: (_, p) =>
          typeof p === 'string' ? (input?: unknown) => answer(`${g}.${p}`, input) : undefined,
      },
    );
  return new Proxy(
    {},
    { get: (_, g) => (typeof g === 'string' && g !== 'then' ? group(g) : undefined) },
  );
}

/** What `/api/signin/options` answers on the platform. */
export const options = shared('erpAccountOptions', () => ({}) as Record<string, unknown>);

async function fetchFake(input: unknown, init: RequestInit = {}): Promise<Response> {
  const url = new URL(String(input), 'http://localhost');
  const path = url.pathname;
  if (path === '/api/signin/options') return json(200, options);
  if (!path.startsWith('/api/auth/')) return json(200, { colors: {} });
  if (init.method === 'POST' || path.startsWith('/api/auth/passkey/')) {
    posted.push({ path, body: init.body ? JSON.parse(String(init.body)) : undefined });
  }
  const next = script[path]?.shift();
  if (next instanceof Error) throw next;
  if (next) return next;
  if (path === '/api/auth/get-session') {
    return json(200, fake.owner && { session: { id: 'sess', token: 'raw' }, user: fake.owner });
  }
  if (path === '/api/auth/sign-out') {
    fake.owner = null;
    return json(200, {});
  }
  return json(500, {});
}

export async function settle(n = 15): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

let mounted: { root: Root; host: HTMLElement; destroy: () => void } | null = null;
let tabs: ReturnType<typeof otherTab>;

export function reset(): void {
  vi.resetModules();
  fake.host.app = true;
  fake.owner = { id: 'u1', email: 'mia@acme.test' };
  fake.facts = factsOf();
  fake.devices = [device()];
  fake.tenants = [{ id: 't1', name: 'Acme', host: 'acme.ws.localhost' }];
  fake.errors = {};
  fake.errorData = {};
  fake.called = [];
  fake.signsInAgain = true;
  fake.windowOpens = true;
  fake.askedAgain = 0;
  for (const path of Object.keys(script)) delete script[path];
  posted.length = 0;
  consoleCalls = [];
  Object.assign(options, { methods: ['email-code', 'passkey'], workspace: null, session: 'full' });
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal('fetch', vi.fn(fetchFake));
  vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {});
  tabs = otherTab();
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void consoleCalls.push(args));
  }
}

export const tell = (message?: unknown) => tabs.tell(message);

export async function unmount(): Promise<void> {
  if (mounted) {
    const { root, host, destroy } = mounted;
    await act(async () => root.unmount());
    destroy();
    host.remove();
    mounted = null;
  }
  document.body.replaceChildren();
  // A chunk still loading would meet the next app's `api.ts` after `vi.resetModules`.
  await vi.dynamicImportSettled();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}

export async function open(href = '/account') {
  window.history.replaceState(null, '', '/signup');
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  queryClient.clear();
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host, destroy: router.history.destroy };
  await act(async () => {
    root.render(
      createElement(
        StrictMode,
        null,
        createElement(
          I18nextProvider,
          { i18n },
          createElement(
            QueryClientProvider,
            { client: queryClient },
            createElement(RouterProvider, { router }),
          ),
        ),
      ),
    );
  });
  await settle();
  const visited: string[] = [];
  router.history.subscribe(({ location }) => visited.push(location.href));
  await act(async () => router.history.push(href));
  await settle();

  /** The page and its open windows. */
  const text = () => document.body.textContent ?? '';
  const section = (title: string) =>
    [...document.querySelectorAll('section')].find(
      (s) => s.querySelector('h2')?.textContent === title,
    ) ?? null;
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const button = (label: string, within: ParentNode = document) =>
    [...within.querySelectorAll('button')].find(
      (b) => b.textContent === label || b.getAttribute('aria-label') === label,
    );
  const press = async (label: string, within?: ParentNode | null) => {
    const b = button(label, within ?? dialog() ?? document);
    if (!b) throw new Error(`no button "${label}" in: ${text()}`);
    await act(async () => b.click());
    await settle();
  };
  const fill = async (selector: string, value: string) => {
    const input = document.querySelector<HTMLInputElement>(selector);
    if (!input) throw new Error(`no field ${selector} in: ${text()}`);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  /** Sends the form that holds the field. */
  const submit = async (selector: string) => {
    await act(async () => {
      document
        .querySelector(selector)
        ?.closest('form')
        ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await settle();
  };
  /** Comes back to the window. */
  const focus = async () => {
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await settle();
  };
  /** Everything that outlives the screen, as one text. */
  const kept = () =>
    JSON.stringify([
      window.location.href,
      window.history.state,
      visited,
      { ...localStorage },
      { ...sessionStorage },
      queryClient
        .getQueryCache()
        .getAll()
        .map((q) => [q.queryKey, q.state]),
      queryClient
        .getMutationCache()
        .getAll()
        .map((m) => m.state),
      FakeTabs.sent,
      consoleCalls.map((args) => args.map(String)),
    ]);
  const at = () => router.state.location.href;
  return {
    router,
    queryClient,
    text,
    section,
    dialog,
    button,
    press,
    fill,
    submit,
    focus,
    kept,
    at,
  };
}

export type App = Awaited<ReturnType<typeof open>>;

export const until = (check: () => void) =>
  vi.waitFor(
    async () => {
      await settle(2);
      check();
    },
    { timeout: 5000 },
  );

export const expectText = (app: App, ...texts: string[]) => {
  for (const t of texts) expect(app.text()).toContain(t);
};
