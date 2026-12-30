// The portal app in a test: its real modules, loaded afresh, with `fetch` answered by the test. The
// answers have the form the portal's server writes (`errorResponse` for a refusal).
import { readFileSync } from 'node:fs';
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

type Answer = (request: Request) => Response | Promise<Response>;

/** Answers every `fetch` with `reply`; gives the requests made. Call it before a module loads. */
export function stubFetch(reply: Answer): Request[] {
  const requests: Request[] = [];
  vi.stubGlobal('__BUILD_ID__', 'build-test');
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

/** Draws the app at `path`, with modules of its own; the modules a test works with. */
export async function mountPortal(path = '/', lang = 'en') {
  vi.resetModules();
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const api = await import('../src/api');
  const { onEmpty } = await import('../src/views/root');
  const { router } = await import('../src/router');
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
    root.render(
      createElement(I18nextProvider, { i18n }, createElement(RouterProvider, { router })),
    );
  });
  await settle();
  return { ...api, onEmpty, router, i18n, host };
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
