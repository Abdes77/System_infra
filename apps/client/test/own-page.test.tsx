// The page `/my/<id>` (track TUP3): each state it has, how often it asks, who it asks for, and that
// what stands on it only shows. The real client router of `src/router.tsx` with the real shell, the
// real catalog and the real blocks; the API is a stand-in that notes its calls.
import { readFileSync } from 'node:fs';
import type { ScreenDoc } from '@erp/api-contract/screen';
import type { BlockNode } from '@erp/config';
import { newId } from '@erp/db/id';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** What `personal.pages.get` answers for an id: the page, or the code of its refusal. */
const fake = vi.hoisted(() => ({
  host: { app: false },
  me: null as unknown,
  recordTypes: [] as unknown[],
  pages: {} as Record<string, Record<string, unknown> | string>,
  /** While set, `personal.pages.get` waits for it before it answers. */
  hold: null as Promise<void> | null,
  /** Every call, and the ids `personal.pages.get` was asked for. */
  calls: [] as string[],
  asked: [] as unknown[],
}));

function fakeApi(): unknown {
  const answer = async (name: string, input: unknown): Promise<unknown> => {
    fake.calls.push(name);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const fail = (code: string): never => {
      throw Object.assign(new Error(code), { code });
    };
    switch (name) {
      case 'me.get':
        return structuredClone(fake.me);
      case 'config.resolved':
        return {
          version: 1,
          config: {
            recordTypes: fake.recordTypes,
            navigation: [],
            pages: [],
            roles: [],
            heldRoleIds: [],
            grants: {},
          },
        };
      case 'branding.get':
        return { name: 'Acme', logoUrl: null };
      case 'records.list':
        return { rows: [], nextCursor: null };
      case 'records.totals':
        return { groups: [{ key: null, values: [7] }], truncated: false };
      case 'records.labels':
        return {};
      case 'personal.pages.get': {
        const { id } = input as { id: string };
        fake.asked.push(id);
        // The answer is that of the moment of the call, however late it comes.
        const page = fake.pages[id] ?? 'NOT_FOUND';
        await fake.hold;
        if (typeof page === 'string') return fail(page);
        return structuredClone(page);
      }
      default:
        return fail('NOT_FOUND');
    }
  };
  // The calls of the client are two or three names deep (`personal.pages.get`).
  const node = (path: string[]): unknown =>
    new Proxy((input: unknown) => answer(path.join('.'), input), {
      get: (_, p) => (typeof p === 'string' && p !== 'then' ? node([...path, p]) : undefined),
    });
  return node([]);
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => fake.host.app,
}));

const catalogOf = (lang: string) =>
  JSON.parse(readFileSync(`packages/i18n/locales/${lang}.json`, 'utf8'));
const catalogs: Record<string, ReturnType<typeof catalogOf>> = {
  en: catalogOf('en'),
  'ar-XB': catalogOf('ar-XB'),
};
const C = catalogs.en.common as Record<string, string>;
const NOT_FOUND: string = catalogs.en.shell.notFoundTitle;
const TRY_AGAIN = C.tryAgain;

const FEATURES = ['core', 'calendar.view', 'personal.pages'];
const meOf = (features = FEATURES, user = 'u1') => ({
  user: { id: user, email: 'a@b.c', name: 'A' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: {},
  features,
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
  shell: { user: [], settings: [], menu: [], numbers: [], ask: false },
});

const A = '01a2a0eb-d988-7462-a296-0a6f2349fdc3';
const B = '01a2a0eb-d988-7487-a30c-f8ad4a428266';
const at = (id: string) => `/my/${id}`;

const say = (words: string): ScreenDoc => ({
  format: 1,
  title: '',
  root: { id: newId(), type: 'text', v: 1, settings: { text: { en: words } } } as BlockNode,
});
const WORDS = 'Twelve jobs are open.';
const pageOf = (over: Record<string, unknown> = {}) => ({
  title: 'My week',
  screen: say(WORDS),
  removed: 0,
  version: 1,
  ...over,
});

let mounted: { root: Root; host: HTMLElement; destroy: () => void } | null = null;

async function settle(n = 10): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}
/** Waits (the page and `AnswerScreen` are chunks) until `check` holds. */
async function until(check: () => void): Promise<void> {
  await vi.waitFor(
    async () => {
      await settle(1);
      check();
    },
    // Under the limit of a test, so that a check that never holds ends with its test.
    { timeout: 4000 },
  );
}
/** Holds the answers of `personal.pages.get`; the function lets them go. */
function hold(): () => Promise<void> {
  let release = () => {};
  fake.hold = new Promise((resolve) => {
    release = resolve;
  });
  return async () => {
    fake.hold = null;
    release();
    await settle();
  };
}

async function open(path: string, lang = 'en') {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  const i18n = await initI18n({
    fetcher: async (url) => ({
      ok: true,
      json: async () => catalogs[String(url).includes('ar-XB') ? 'ar-XB' : 'en'],
    }),
  });
  await i18n.changeLanguage(lang);
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host, destroy: router.history.destroy };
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
  await settle();
  const main = () => host.querySelector('main') as HTMLElement;
  const go = async (to: string) => {
    await act(async () => router.history.push(to));
    await settle();
  };
  const h1 = () => [...host.querySelectorAll('h1')].map((h) => h.textContent);
  /** What the elements of a role say, without the empty ones. */
  const roles = (role: string) =>
    [...main().querySelectorAll(`[role="${role}"]`)].map((e) => e.textContent).filter(Boolean);
  const again = () =>
    [...main().querySelectorAll('button')].find((b) => b.textContent === TRY_AGAIN);
  const press = async () => {
    await act(async () => {
      again()?.focus();
      again()?.click();
    });
    await settle();
  };
  /** The calls of `personal.pages.get`. */
  const reads = () => fake.calls.filter((c) => c === 'personal.pages.get').length;
  const region = () => main().querySelector('[data-slot="own-page"]');
  return { host, main, go, h1, roles, again, press, reads, region, queryClient };
}
type App = Awaited<ReturnType<typeof open>>;

/** The screen is drawn: its text block shows. */
const drawn = (app: App, words = WORDS) =>
  until(() => expect(app.main().textContent).toContain(words));
compileAppFirst(
  () => import('../src/screens/my.$pageId.tsx'),
  () => import('../../../packages/runtime/src/render/AnswerScreen.tsx'),
);

beforeEach(() => {
  vi.resetModules();
  Object.assign(fake, {
    host: { app: false },
    me: meOf(),
    recordTypes: [],
    pages: { [A]: pageOf() },
    hold: null,
    calls: [],
    asked: [],
  });
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
  );
});

afterEach(async () => {
  if (mounted) {
    const { root, host, destroy } = mounted;
    await act(async () => root.unmount());
    destroy();
    host.remove();
    mounted = null;
  }
  const { onlineManager } = await import('@tanstack/react-query');
  onlineManager.setOnline(true);
  vi.doUnmock('../../../packages/runtime/src/render/AnswerScreen.tsx');
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const isNotFound = (app: App) => until(() => expect(app.h1()).toEqual([NOT_FOUND]));
const pause = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
/** Somebody else signed in in another tab. */
const other = (app: App) => {
  fake.me = meOf(FEATURES, 'u9');
  app.queryClient.setQueryData(['me'], fake.me);
};

describe('own page view', () => {
  it('own page view: draws the title as the one h1 of a named region, and the screen', async () => {
    const app = await open(at(A));
    await drawn(app);
    expect(app.h1()).toEqual(['My week']);
    const region = app.region() as HTMLElement;
    const label = region.getAttribute('aria-labelledby') as string;
    expect(document.getElementById(label)?.textContent).toBe('My week');
    expect(region.querySelector('h1 span')?.getAttribute('dir')).toBe('auto');
    expect(region.className).toContain('[contain:inline-size]');
    // The stored screen has no title of its own, so no second heading; nothing is missing.
    expect(app.main().querySelector('[data-slot="answer-screen"]')?.textContent).toBe(WORDS);
    expect(app.roles('status')).toEqual([]);
    expect(app.roles('alert')).toEqual([]);
    expect(app.main().querySelector('button')).toBeNull();
    expect(fake.asked).toEqual([A]);
  });

  it('own page view: a title that looks like markup is plain text', async () => {
    const title = '<img src=x onerror=alert(1)><b>mine</b> [a](https://a.test)';
    fake.pages[A] = pageOf({ title });
    const app = await open(at(A));
    await drawn(app);
    expect(app.h1()).toEqual([title]);
    expect(app.region()?.querySelector('img, b, a')).toBeNull();
  });

  it('own page view: says that it loads, for its code and for the answer', async () => {
    const release = hold();
    const app = await open(at(A));
    await until(() => expect(app.roles('status')).toEqual([C.loading]));
    expect(app.h1()).toEqual([C.loading]);
    expect(app.main().querySelector('[data-slot="skeleton"]')).not.toBeNull();
    await release();
    await drawn(app);
    expect(app.main().querySelector('[data-slot="skeleton"]')).toBeNull();

    const { Pending } = await import('../src/screens/my.$pageId.tsx');
    const { createRoot } = await import('react-dom/client');
    const { I18nextProvider, initI18n } = await import('@erp/i18n');
    const i18n = await initI18n({
      fetcher: async () => ({ ok: true, json: async () => catalogs.en }),
    });
    const line = document.createElement('div');
    const root = createRoot(line);
    await act(async () =>
      root.render(createElement(I18nextProvider, { i18n }, createElement(Pending))),
    );
    expect(line.textContent).toBe(C.loading);
    await act(async () => root.unmount());
  });

  it.each([
    [1, '1 part of this screen is not shown to you.'],
    [2, '2 parts of this screen are not shown to you.'],
  ])('own page view: says in a status that parts are missing: %i', async (removed, text) => {
    fake.pages[A] = pageOf({ removed });
    const app = await open(at(A));
    await drawn(app);
    expect(app.roles('status')).toEqual([text]);
  });

  it.each([
    ['an unknown id', undefined],
    ['nothing left to show', pageOf({ screen: null, removed: 3, title: 'Secret plans' })],
  ])('own page view: %s is the "not found" view', async (_name, answer) => {
    fake.pages = answer ? { [A]: answer } : {};
    const app = await open(at(A));
    await until(() => expect(fake.asked).toEqual([A]));
    await isNotFound(app);
    expect(app.region()).toBeNull();
    expect(app.main().textContent).not.toContain('Secret plans');
  });

  it('own page view: without the feature it is not found and asks nothing', async () => {
    fake.me = meOf(FEATURES.filter((f) => f !== 'personal.pages'));
    const app = await open(at(A));
    await isNotFound(app);
    expect(app.reads()).toBe(0);
  });

  it.each(['7', A.toUpperCase(), `${A}0`, `${A}%2F`])(
    'own page view: %s is no id, not found, and nothing is asked',
    async (id) => {
      const app = await open(`/my/${id}`);
      await isNotFound(app);
      expect(app.reads()).toBe(0);
    },
  );

  it('own page view: asks once a visit, not by focus, connection or a reading of the settings', async () => {
    const app = await open(at(A));
    await drawn(app);
    const { focusManager, onlineManager } = await import('@tanstack/react-query');
    const { emitAppEvent } = await import('../src/api.ts');
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
      emitAppEvent('personal-refused');
    });
    await settle();
    focusManager.setFocused(undefined);
    expect(app.reads()).toBe(1);

    await app.go('/');
    await app.go(at(A));
    await drawn(app);
    expect(app.reads()).toBe(2);
  });

  it('own page view: another id is another page, and nothing of the first stays', async () => {
    fake.pages[B] = pageOf({ title: 'My month', screen: say('Nine are done.') });
    const app = await open(at(A));
    await drawn(app);
    const release = hold();
    await app.go(at(B));
    expect(app.main().textContent).not.toContain('My week');
    expect(app.main().textContent).not.toContain(WORDS);
    await release();
    await drawn(app, 'Nine are done.');
    expect(app.h1()).toEqual(['My month']);
    expect(fake.asked).toEqual([A, B]);
  });

  it('own page view: a second visit shows nothing of the first while it waits', async () => {
    const app = await open(at(A));
    await drawn(app);
    await app.go('/');
    // Since then the member lost the right to all that stood on it.
    fake.pages[A] = pageOf({ screen: null, removed: 1 });
    const release = hold();
    await app.go(at(A));
    await until(() => expect(app.reads()).toBe(2));
    expect(app.h1()).toEqual([C.loading]);
    expect(app.main().textContent).not.toContain(WORDS);
    await release();
    await isNotFound(app);
  });

  it('own page view: another id opened while "Try again" waits is loading, not failed', async () => {
    fake.pages = { [A]: 'INTERNAL_SERVER_ERROR', [B]: pageOf({ title: 'My month' }) };
    const app = await open(at(A));
    await until(() => expect(app.h1()).toEqual([C.loadFailed]));
    const release = hold();
    await app.press();
    await app.go(at(B));
    await until(() => expect(fake.asked).toEqual([A, A, B]));
    expect(app.h1()).toEqual([C.loading]);
    expect(app.again()).toBeUndefined();
    await release();
    await drawn(app);
    expect(app.h1()).toEqual(['My month']);
  });

  it('own page view: without a connection it asks at once', async () => {
    const app = await open('/');
    const { onlineManager } = await import('@tanstack/react-query');
    onlineManager.setOnline(false);
    await app.go(at(A));
    await until(() => expect(app.reads()).toBe(1));
  });

  it('own page view: a failure has "Try again", which keeps the focus, and then the title takes it', async () => {
    fake.pages[A] = 'INTERNAL_SERVER_ERROR';
    const app = await open(at(A));
    await until(() => expect(app.h1()).toEqual([C.loadFailed]));
    await pause(50);
    expect(app.reads()).toBe(1);
    expect(app.roles('alert')).toEqual([C.loadFailed]);

    fake.pages[A] = pageOf();
    const release = hold();
    await app.press();
    expect(app.reads()).toBe(2);
    expect(document.activeElement).toBe(app.again());
    expect(app.again()?.getAttribute('aria-disabled')).toBe('true');
    // A second press while it loads asks nothing.
    await app.press();
    expect(app.reads()).toBe(2);
    await release();
    await drawn(app);
    expect(document.activeElement).toBe(app.main().querySelector('h1'));
  });

  it('own page view: "Try again" that finds the page gone moves the focus to "not found"', async () => {
    fake.pages[A] = 'INTERNAL_SERVER_ERROR';
    const app = await open(at(A));
    await until(() => expect(app.h1()).toEqual([C.loadFailed]));
    fake.pages = {};
    await app.press();
    await isNotFound(app);
    expect(document.activeElement?.textContent).toContain(NOT_FOUND);
  });

  it('own page view: when somebody else signs in while it waits, the first answer is drawn for nobody', async () => {
    fake.pages[A] = pageOf({ title: 'Of the first', screen: say('First only.') });
    const release = hold();
    const app = await open(at(A));
    await until(() => expect(app.reads()).toBe(1));
    fake.pages[A] = pageOf({ title: 'Of the second', screen: say('Second.') });
    await act(async () => other(app));
    await settle();
    await release();
    await drawn(app, 'Second.');
    expect(app.h1()).toEqual(['Of the second']);
    expect(document.body.innerHTML).not.toMatch(/Of the first|First only/);
    expect(app.reads()).toBe(2);
  });

  it('own page view: a press of the first user, made as the second signs in, sends nothing', async () => {
    fake.pages[A] = 'INTERNAL_SERVER_ERROR';
    const app = await open(at(A));
    await until(() => expect(app.h1()).toEqual([C.loadFailed]));
    fake.pages[A] = pageOf();
    await act(async () => {
      other(app);
      app.again()?.click();
    });
    await drawn(app);
    // The failed one, and the second user's own.
    expect(app.reads()).toBe(2);
  });

  it('own page view: links in a text are their plain words', async () => {
    const words = [
      '# A heading with [inline](https://inline.test/x)',
      '',
      'Bare https://bare.test and <https://auto.test> and [run](javascript:alert(1)).',
      '',
      '- [in the app](/p/page-1)',
    ].join('\n');
    fake.pages[A] = pageOf({ screen: say(words) });
    const app = await open(at(A));
    await drawn(app, 'A heading with inline');
    expect(app.main().textContent).toContain('in the app');
    expect(app.main().querySelector('[data-slot="answer-screen"] h2')).not.toBeNull();
    expect(app.region()?.querySelector('a[href], a, area')).toBeNull();
    expect(app.h1()).toEqual(['My week']);
  });

  it('own page view: an action, an event or a button planted in the answer cannot be pressed', async () => {
    const act_ = [{ type: 'navigate', to: '/settings' }];
    const node = (type: string, settings: Record<string, unknown>) =>
      ({ id: newId(), type, v: 1, settings, events: { click: act_ } }) as unknown as BlockNode;
    const root = node('tabs', {
      tabs: [{ id: 'first', label: { en: 'First' } }],
      variable: 'tab',
    });
    root.slots = {
      first: [
        node('text', { text: { en: 'Words.' }, buttonLabel: { en: 'Go' }, actions: act_ }),
        node('button', { label: { en: 'Press me' }, actions: act_ }),
      ],
    };
    fake.pages[A] = pageOf({ screen: { format: 1, title: '', root } });
    const app = await open(at(A));
    await drawn(app, 'Words.');
    expect(app.main().textContent).not.toContain('Press me');
    const pressable = [
      ...(app.region() as Element).querySelectorAll(
        'button, a, input, select, textarea, [role="button"]',
      ),
    ];
    // The tab of the tabs block opens its own part and does nothing else.
    expect(pressable.map((e) => e.getAttribute('role'))).toEqual(['tab']);
    const calls = fake.calls.length;
    await act(async () => {
      for (const e of (app.region() as Element).querySelectorAll<HTMLElement>('*')) e.click();
    });
    await settle();
    expect(window.location.pathname).toBe(at(A));
    expect(fake.calls.slice(calls)).toEqual([]);
  });
});
