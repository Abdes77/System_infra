// The portal app in a test: its real modules, loaded afresh, with `fetch` answered by the test. The
// answers have the form the portal's server writes (`errorResponse` for a refusal).
import { readFileSync } from 'node:fs';
import type { ResolvedConfig } from '@erp/config';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { vi } from 'vitest';
import { cutCatalog } from '../catalog';

/** What the server writes beside a code; it must never be on the screen. */
export const SERVER_TEXT = 'Server words nobody should read';

/** A refusal as the server writes it. */
export const refusal = (status: number, code: string, data?: unknown): Response =>
  Response.json(
    { json: { defined: true, code, status, message: SERVER_TEXT, data }, meta: [] },
    { status },
  );

/** The answer of a procedure. */
export const answer = (json: unknown): Response => Response.json({ json, meta: [] });

export const BOOTSTRAP = {
  name: 'Acme Trading',
  title: null as Record<string, string> | null,
  logoUrl: null as string | null,
  colors: {} as Record<string, unknown>,
  design: 'vanyre' as unknown,
  mode: null as unknown,
  remember: true,
  locked: false,
};

/** The cut catalog of a language, as the build writes it. */
export const catalogOf = (lang: string): Record<string, unknown> =>
  cutCatalog(JSON.parse(readFileSync(`packages/i18n/locales/${lang}.json`, 'utf8')));

/** What `portal.me` answers for Anna; `more` changes the person. */
export const meOf = (more: { id?: string; name?: string; email?: string } = {}) => ({
  portalUser: { id: 'user-anna', name: 'Anna Alpha', email: 'anna@alpha.test', ...more },
  link: null,
  tenant: { id: 'tenant-acme', name: 'Acme Trading' },
  record: { typeId: 'type-1', id: 'record-1', label: 'Alpha Ltd' as string | null },
  features: ['core', 'portal'],
  permissionsVersion: 1,
  configVersion: 1,
  locked: false,
});

/** `portal.config` of somebody with whom nothing is shared; `more` adds to it. */
export const configOf = (more: Partial<ResolvedConfig> = {}): ResolvedConfig => ({
  recordTypes: [],
  navigation: [],
  pages: [],
  roles: [],
  heldRoleIds: [],
  grants: {
    customize: false,
    manageMembers: false,
    'config.edit.pages': false,
    'config.edit.data': false,
    'config.edit.workflows': false,
    'config.edit.roles': false,
    'config.publish': false,
  },
  ...more,
});

/** The path of a request without `/api/`: `rpc/portal/me`, `portal/signin/start`. */
export const pathOf = (request: Request): string => new URL(request.url).pathname.slice(5);

/** What the page told the other tabs of the browser since `stubFetch`. */
export const told: string[] = [];
let hears: (event: MessageEvent) => void = () => {};
/** The page hears `word` from another tab. */
export const hear = (word: string): void => hears(new MessageEvent('message', { data: word }));
/** In place of the real one, which would reach the tests that run in other threads. */
class OtherTabs {
  postMessage(word: string): void {
    told.push(word);
  }
  addEventListener(_name: string, listener: typeof hears): void {
    hears = listener;
  }
}

type Answer = (request: Request) => Response | Promise<Response>;

/** Answers every `fetch` with `reply`; gives the requests made. Call it before a module loads. */
export function stubFetch(reply: Answer): Request[] {
  const requests: Request[] = [];
  vi.stubGlobal('__BUILD_ID__', 'build-test');
  vi.stubGlobal('__APP_ENV__', 'test');
  told.length = 0;
  vi.stubGlobal('BroadcastChannel', OtherTabs);
  vi.stubGlobal('fetch', async (input: string | Request, init?: RequestInit) => {
    const request =
      input instanceof Request ? input : new Request(new URL(input, window.location.origin), init);
    requests.push(request);
    return reply(request);
  });
  return requests;
}

export const isBootstrap = (request: Request): boolean =>
  new URL(request.url).pathname === '/api/portal/bootstrap';

/** Some turns of the event loop inside `act`, so the router and React settle. */
export async function settle(turns = 10): Promise<void> {
  for (let k = 0; k < turns; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

let mounted: { root: Root; host: HTMLElement } | null = null;

/**
 * Draws the app at `path`, with modules of its own; the modules a test works with. `before` runs with
 * these modules before anything is drawn.
 */
export async function mountPortal(path = '/', lang = 'en', before?: () => Promise<void>) {
  vi.resetModules();
  window.history.replaceState(null, '', path);
  // First, as in `main.tsx`.
  await import('../src/link-token');
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const api = await import('../src/api');
  const { onEmpty } = await import('../src/views/root');
  const session = await import('../src/session');
  const { router } = await import('../src/router');
  // So that the lazy entries are there at once when the app asks for them.
  const pages = await import('../src/pages');
  await import('../src/link-page');
  await before?.();
  const i18n = await initI18n({
    lang,
    fetcher: async (url) => ({
      ok: !url.endsWith('/ar.json'),
      json: async () => catalogOf(url.includes('ar-XB') ? 'ar-XB' : 'en'),
    }),
  });
  await i18n.loadNamespaces('portal');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  await act(async () => {
    const app = createElement(RouterProvider, { router });
    root.render(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(QueryClientProvider, { client: api.queryClient }, app),
      ),
    );
  });
  await settle();
  return { ...api, ...session, onEmpty, router, pages, i18n, host };
}

export async function unmountPortal(): Promise<void> {
  if (!mounted) return;
  const { root, host } = mounted;
  mounted = null;
  await act(async () => root.unmount());
  host.remove();
}

export const buttonOf = (name: string): HTMLButtonElement => {
  const found = [...document.querySelectorAll('button')].find((b) => b.textContent === name);
  if (!found) throw new Error(`no button "${name}" in: ${document.body.textContent}`);
  return found;
};

export const press = (name: string): Promise<void> =>
  act(async () => {
    buttonOf(name).click();
  });

/** Types `text` into the field with this label, as a person does. */
export async function type(label: string, text: string): Promise<void> {
  const input = fieldOf(label);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

export function fieldOf(label: string): HTMLInputElement {
  const found = [...document.querySelectorAll('label')].find((l) => l.textContent === label);
  const input = found && document.getElementById(found.htmlFor);
  if (!input) throw new Error(`no field "${label}" in: ${document.body.textContent}`);
  return input as HTMLInputElement;
}

/** The sentence tied to a field, which must be announced; null without one. */
export function problemOf(label: string): string | null {
  const field = fieldOf(label);
  const id = field.getAttribute('aria-describedby');
  if (id === null) return null;
  const said = document.getElementById(id);
  if (said?.getAttribute('role') !== 'alert' || field.getAttribute('aria-invalid') !== 'true')
    throw new Error(`the problem of "${label}" is not announced`);
  return said.textContent;
}
