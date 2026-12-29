// The page `/shared/<id>`: every state it has, what it says and what it never says, where the focus
// goes, and how often it asks. The real client router of `src/router.tsx` with the real shell, the
// real catalog and the real blocks; the API is a stand-in that notes its calls, the host a flag.
import { readFileSync } from 'node:fs';
import type { ScreenDoc } from '@erp/api-contract/screen';
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import { newId } from '@erp/db/id';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** What `screens.sharedGet` answers for an id: the share, or the code of its refusal. */
type Shared = Record<string, unknown> | string;
const fake = vi.hoisted(() => ({
  host: { app: false },
  me: null as unknown,
  recordTypes: [] as unknown[],
  shares: {} as Record<string, Record<string, unknown> | string>,
  /** While set, `screens.sharedGet` waits for it before it answers. */
  hold: null as Promise<void> | null,
  /** Every call, what was shared, and the ids `screens.sharedGet` was asked for. */
  calls: [] as string[],
  shared: [] as unknown[],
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
      case 'screens.sharedGet': {
        const { id } = input as { id: string };
        fake.asked.push(id);
        // The answer is that of the moment of the call, however late it comes.
        const share = fake.shares[id] ?? 'NOT_FOUND';
        await fake.hold;
        if (typeof share === 'string') return fail(share);
        return structuredClone(share);
      }
      case 'screens.share':
        fake.shared.push(structuredClone(input));
        return { id: B, path: `/shared/${B}`, state: 'ready' };
      default:
        return fail('NOT_FOUND');
    }
  };
  const group = (g: string) =>
    new Proxy(
      {},
      {
        get: (_, p) =>
          typeof p === 'string' ? (input: unknown) => answer(`${g}.${p}`, input) : undefined,
      },
    );
  return new Proxy(
    {},
    { get: (_, g) => (typeof g === 'string' && g !== 'then' ? group(g) : undefined) },
  );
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
const T = catalogs.en.sharing.page as Record<string, string>;
const TRY_AGAIN: string = catalogs.en.common.tryAgain;
const F = catalogs.en.sharing.form as Record<string, string>;

const fixture = JSON.parse(
  readFileSync('packages/server/test/assistant/fixtures/screens/every-block.json', 'utf8'),
) as { recordTypes: ResolvedRecordType[]; screens: ScreenDoc[] };

const FEATURES = ['core', 'calendar.view', 'assistant.screens', 'assistant.share'];
const meOf = (features = FEATURES) => ({
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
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
const at = (id: string) => `/shared/${id}`;

const EXPIRES = '2027-01-15T12:00:00.000Z';
const say = (words: string): ScreenDoc => ({
  format: 1,
  title: '',
  root: { id: newId(), type: 'text', v: 1, settings: { text: { en: words } } } as BlockNode,
});
/** The screen of the fixture whose one block is of this type, as the server stores it: no title. */
function sample(type: string): ScreenDoc {
  const found = fixture.screens.find((s) => s.root.type === type);
  if (!found) throw new Error(`no screen of type ${type}`);
  return { ...found, title: '' };
}
const WORDS = 'Twelve jobs are open.';
const shareOf = (over: Record<string, unknown> = {}) => ({
  title: 'Jobs of the week',
  owner: { id: 'u2', name: 'Mia Berg' },
  mine: false,
  screen: say(WORDS),
  removed: 0,
  expiresAt: EXPIRES,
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
/** Holds the answers of `screens.sharedGet`; the function lets them go. */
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
  return { host, main, go, h1, roles, again, press, queryClient };
}
type App = Awaited<ReturnType<typeof open>>;

/** The screen is drawn: its text block shows. */
const drawn = (app: App, words = WORDS) =>
  until(() => expect(app.main().textContent).toContain(words));
const REFUSED = [T.refused];
const isRefusal = (app: App) =>
  until(() => {
    expect(app.h1()).toEqual(REFUSED);
    expect(app.main().textContent).toBe(`${T.refused}${T.refusedHelp}`);
  });

compileAppFirst(
  () => import('../src/screens/shared.$shareId.tsx'),
  () => import('../../../packages/runtime/src/render/AnswerScreen.tsx'),
  () => import('../../../packages/runtime/src/share/ShareScreen.tsx'),
);

beforeEach(() => {
  vi.resetModules();
  Object.assign(fake, {
    host: { app: false },
    me: meOf(),
    recordTypes: [],
    shares: { [A]: shareOf() } satisfies Record<string, Shared>,
    hold: null,
    calls: [],
    shared: [],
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

describe('the shared page', () => {
  it('draws the screen, its title, who shared it and until when', async () => {
    const app = await open(at(A));
    await drawn(app);
    expect(app.h1()).toEqual(['Jobs of the week']);
    const { textContent } = app.main();
    expect(textContent).toContain('Shared by Mia Berg');
    expect(textContent).toContain('Can be opened until January 15, 2027');
    expect(app.main().querySelector('[data-slot="answer-screen"]')?.textContent).toBe(WORDS);
    // Nothing is missing, so nothing is said of it; and the end of the title row is empty.
    expect(app.roles('status')).toEqual([]);
    expect(app.roles('alert')).toEqual([]);
    expect(app.main().querySelector('button')).toBeNull();
  });

  it('says that it loads: one line for its code, a skeleton for the answer', async () => {
    const { Pending } = await import('../src/screens/shared.$shareId.tsx');
    const release = hold();
    const app = await open(at(A));
    await until(() => expect(app.roles('status')).toEqual([T.loading]));
    expect(app.h1()).toEqual([T.loading]);
    expect(app.main().querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    await release();
    await drawn(app);
    expect(app.main().querySelector('[data-slot="skeleton"]')).toBeNull();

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
    expect(line.innerHTML).toBe(`<p class="text-sm text-muted-foreground">${T.loading}</p>`);
    await act(async () => root.unmount());
  });

  it('shows a skeleton under the title while the code that draws the screen loads', async () => {
    let release = () => {};
    const code = new Promise<void>((resolve) => {
      release = resolve;
    });
    const path = '../../../packages/runtime/src/render/AnswerScreen.tsx';
    vi.doMock(path, async (original) => {
      await code;
      return original();
    });
    const app = await open(at(A));
    await until(() => expect(app.h1()).toEqual(['Jobs of the week']));
    expect(app.roles('status')).toEqual([T.loading]);
    expect(app.main().querySelector('[data-slot="skeleton"]')).not.toBeNull();
    release();
    await drawn(app);
    expect(app.main().querySelector('[data-slot="skeleton"]')).toBeNull();
    expect(app.h1()).toEqual(['Jobs of the week']);
  });

  it.each([
    [1, '1 part of this screen is not shown to you.'],
    [2, '2 parts of this screen are not shown to you.'],
  ])('says in a status that parts are missing: %i', async (removed, text) => {
    fake.shares[A] = shareOf({ removed });
    const app = await open(at(A));
    await drawn(app);
    expect(app.roles('status')).toEqual([text]);
    expect(app.roles('alert')).toEqual([]);
  });

  it('says who shared it: the viewer himself, or a colleague without a name', async () => {
    fake.shares[A] = shareOf({ mine: true });
    fake.shares[B] = shareOf({ owner: { id: 'u2', name: ' ' } });
    const app = await open(at(A));
    await drawn(app);
    expect(app.main().textContent).toContain('You shared this screen');
    expect(app.main().textContent).not.toContain('Mia Berg');
    await app.go(at(B));
    await until(() => expect(app.main().textContent).toContain('Shared by a colleague'));
  });

  it('with nothing left to show: the title, who shared it and one sentence, no number', async () => {
    fake.shares[A] = shareOf({ screen: null, removed: 3 });
    const app = await open(at(A));
    await until(() => expect(app.roles('status')).toEqual([T.nothing]));
    expect(app.h1()).toEqual(['Jobs of the week']);
    expect(app.main().textContent).toBe(`Jobs of the weekShared by Mia Berg${T.nothing}`);
    expect(app.main().querySelector('[data-slot="answer-screen"]')).toBeNull();
  });

  it('refuses in one text and an alert, without a title or a name', async () => {
    fake.shares = {};
    const app = await open(at(A));
    await isRefusal(app);
    expect(app.roles('alert')).toEqual([`${T.refused}${T.refusedHelp}`]);
    expect(app.again()).toBeUndefined();
    expect(fake.asked).toEqual([A]);
  });

  it.each(['7', A.toUpperCase(), `${A}0`, `${A}%2F`])(
    'refuses %s, which is no id, in the same text and asks nothing',
    async (id) => {
      const app = await open(`/shared/${id}`);
      await isRefusal(app);
      expect(app.roles('alert')).toEqual([`${T.refused}${T.refusedHelp}`]);
      expect(fake.asked).toEqual([]);
    },
  );

  it.each(['assistant.share', 'assistant.screens'])(
    'is not found without %s, and asks nothing',
    async (key) => {
      fake.me = meOf(FEATURES.filter((f) => f !== key));
      const app = await open(at(A));
      await until(() => expect(app.h1()).toEqual([catalogs.en.shell.notFoundTitle]));
      expect(fake.asked).toEqual([]);
    },
  );

  it('is not found on the app host', async () => {
    fake.host.app = true;
    const app = await open(at(A));
    expect(app.host.textContent).not.toContain('Jobs of the week');
    expect(fake.asked).toEqual([]);
  });

  it('any other error is an alert with a button, and the page asks no second time itself', async () => {
    fake.shares[A] = 'RATE_LIMITED';
    const app = await open(at(A));
    await until(() => expect(app.h1()).toEqual([T.failed]));
    expect(app.roles('alert')).toEqual([T.failed]);
    expect(app.again()).toBeDefined();
    expect(fake.asked).toEqual([A]);
  });

  it('"Try again" keeps the focus while it loads and when it failed again', async () => {
    fake.shares[A] = 'INTERNAL';
    const app = await open(at(A));
    await until(() => expect(app.again()).toBeDefined());
    const button = app.again();
    const alert = app.main().querySelector('[role="alert"]');
    const release = hold();
    await app.press();
    expect(document.activeElement).toBe(button);
    expect(button?.getAttribute('aria-disabled')).toBe('true');
    expect(app.h1()).toEqual([T.failed]);
    expect(app.roles('status')).toEqual([T.loading]);
    // A second press while it loads asks nothing more.
    await app.press();
    expect(fake.asked).toEqual([A, A]);
    await release();
    expect(app.again()).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(button?.hasAttribute('aria-disabled')).toBe(false);
    // A new alert, so that a screen reader says it again.
    expect(app.main().querySelector('[role="alert"]')).not.toBe(alert);
    expect(app.roles('alert')).toEqual([T.failed]);

    // The next share starts as its own page: it loads, and nothing of this failure stands there.
    fake.shares[B] = shareOf();
    const next = hold();
    await app.go(at(B));
    await until(() => expect(app.h1()).toEqual([T.loading]));
    await next();
    await drawn(app);
  });

  it('"Try again" gives the focus to the title when the screen came, and to the refusal', async () => {
    fake.shares[A] = 'INTERNAL';
    const app = await open(at(A));
    await until(() => expect(app.again()).toBeDefined());
    fake.shares[A] = shareOf();
    await app.press();
    await drawn(app);
    expect(app.h1()).toEqual(['Jobs of the week']);
    expect(document.activeElement).toBe(app.host.querySelector('h1'));

    fake.shares[B] = 'INTERNAL';
    await app.go(at(B));
    await until(() => expect(app.again()).toBeDefined());
    fake.shares[B] = 'NOT_FOUND';
    await app.press();
    await isRefusal(app);
    expect(document.activeElement).toBe(app.host.querySelector('h1'));
  });

  it('without a connection says so at once, and the returning one asks nothing by itself', async () => {
    const app = await open('/');
    const { onlineManager } = await import('@tanstack/react-query');
    await act(async () => onlineManager.setOnline(false));
    fake.shares[A] = 'NETWORK';
    await app.go(at(A));
    await until(() => expect(app.h1()).toEqual([T.failed]));
    fake.shares[A] = shareOf();
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(app.h1()).toEqual([T.failed]);
    expect(fake.asked).toEqual([A]);
  });

  it('in the test language: the date in it, the title and the name in their own direction', async () => {
    fake.shares[A] = shareOf({ removed: 2 });
    const app = await open(at(A), 'ar-XB');
    await drawn(app);
    const there = catalogs['ar-XB'].sharing.page as Record<string, string>;
    const date = new Intl.DateTimeFormat('ar-XB', { dateStyle: 'long' }).format(new Date(EXPIRES));
    expect(date).not.toContain('January');
    const { textContent } = app.main();
    expect(textContent).toContain(there.until?.replace('{{date}}', date));
    expect(textContent).toContain(there.by?.replace('{{name}}', 'Mia Berg'));
    expect(textContent).not.toContain('Shared by');
    const own = [...app.main().querySelectorAll('[dir="auto"]')].map((e) => e.textContent);
    expect(own.slice(0, 2)).toEqual(['Jobs of the week', 'Mia Berg']);
  });

  it('shows a long title and markup in the title and the name as text that may break', async () => {
    const long = 'W'.repeat(120);
    fake.shares[A] = shareOf({ title: long });
    fake.shares[B] = shareOf({
      title: '<img src=x onerror=alert(1)> [a](https://evil.example)',
      owner: { id: 'u2', name: '<b>Mia</b> {{date}} $t(refused)' },
    });
    const app = await open(at(A));
    await drawn(app);
    expect(app.h1()).toEqual([long]);
    expect(app.host.querySelector('h1')?.className).toContain('wrap-anywhere');
    await app.go(at(B));
    await until(() =>
      expect(app.h1()).toEqual(['<img src=x onerror=alert(1)> [a](https://evil.example)']),
    );
    expect(app.main().textContent).toContain('Shared by <b>Mia</b> {{date}} $t(refused)');
    expect(app.main().querySelector('img, a, b')).toBeNull();
    const who = [...app.main().querySelectorAll('p')].find((p) =>
      p.textContent?.startsWith('Shared by'),
    );
    expect(who?.className).toContain('wrap-anywhere');
  });

  it('never writes the id, the title or the name into the log', async () => {
    const written = ['log', 'info', 'warn', 'error', 'debug'].map((name) =>
      vi.spyOn(console, name as 'log').mockImplementation(() => {}),
    );
    const app = await open(at(A));
    await drawn(app);
    fake.shares[B] = 'INTERNAL';
    await app.go(at(B));
    await until(() => expect(app.again()).toBeDefined());
    const lines = JSON.stringify(written.flatMap((spy) => spy.mock.calls.map(String)));
    for (const secret of [A, B, 'Jobs of the week', 'Mia Berg']) {
      expect(lines).not.toContain(secret);
    }
  });

  it('the page calls `screens.sharedGet` alone; the blocks read through the runtime', async () => {
    const app = await open('/');
    const before = fake.calls.length;
    await app.go(at(A));
    await drawn(app);
    expect(fake.calls.slice(before).filter((name) => name !== 'me.get')).toEqual([
      'screens.sharedGet',
    ]);
    expect(fake.calls).not.toContain('records.totals');

    fake.recordTypes = fixture.recordTypes;
    fake.shares[B] = shareOf({ screen: sample('figure') });
    await act(async () => {
      await app.queryClient.refetchQueries({ queryKey: ['config'] });
    });
    const since = fake.calls.length;
    await app.go(at(B));
    await until(() => expect(fake.calls.slice(since)).toContain('records.totals'));
    expect(fake.calls.slice(since)[0]).toBe('screens.sharedGet');
    expect(fake.calls.filter((name) => name.startsWith('screens.'))).toHaveLength(2);
  });

  it('asks once at the first visit and once more at the second', async () => {
    const app = await open(at(A));
    await drawn(app);
    expect(fake.asked).toEqual([A]);
    await app.go('/');
    expect(app.main().textContent).not.toContain('Jobs of the week');
    await app.go(at(A));
    await drawn(app);
    expect(fake.asked).toEqual([A, A]);
  });

  it('a share taken back since the last visit is refused, and nothing of it is shown', async () => {
    const app = await open(at(A));
    await drawn(app);
    await app.go('/');
    fake.shares = {};
    const release = hold();
    await app.go(at(A));
    // Nothing of the first visit while the second one is asked for either.
    await until(() => expect(app.h1()).toEqual([T.loading]));
    expect(app.main().textContent).not.toMatch(/Jobs of the week|Mia Berg|Twelve/);
    await release();
    await isRefusal(app);
  });

  it('an error goes before an answer the cache still holds', async () => {
    const app = await open(at(A));
    await drawn(app);
    for (const [code, h1] of [
      ['INTERNAL', T.failed],
      ['NOT_FOUND', T.refused],
    ] as const) {
      fake.shares[A] = code;
      await act(async () => {
        await app.queryClient.refetchQueries({ queryKey: ['shared-screen'] });
      });
      await settle();
      expect(app.queryClient.getQueryData(['shared-screen', A])).toBeDefined();
      expect(app.h1()).toEqual([h1]);
      expect(app.main().textContent).not.toMatch(/Jobs of the week|Mia Berg|Twelve/);
    }
  });

  it('from the address of one share to that of another: one call each, nothing left', async () => {
    fake.shares[B] = shareOf({
      title: 'Costs',
      owner: { id: 'u3', name: 'Noor' },
      screen: say('Nine costs.'),
    });
    const app = await open(at(A));
    await drawn(app);
    const release = hold();
    await app.go(at(B));
    await until(() => expect(app.h1()).toEqual([T.loading]));
    expect(app.main().textContent).not.toMatch(/Jobs of the week|Mia Berg|Twelve/);
    await release();
    await drawn(app, 'Nine costs.');
    expect(app.h1()).toEqual(['Costs']);
    expect(app.main().textContent).not.toMatch(/Jobs of the week|Mia Berg|Twelve/);
    expect(fake.asked).toEqual([A, B]);
  });

  it('a window that gets the focus again asks nothing', async () => {
    const app = await open(at(A));
    await drawn(app);
    const { focusManager, onlineManager } = await import('@tanstack/react-query');
    for (const manager of [
      (on: boolean) => focusManager.setFocused(on),
      (on: boolean) => onlineManager.setOnline(on),
    ]) {
      await act(async () => manager(false));
      await act(async () => manager(true));
      await settle();
    }
    focusManager.setFocused(undefined);
    expect(fake.asked).toEqual([A]);
    expect(app.h1()).toEqual(['Jobs of the week']);
  });

  describe('"Share"', () => {
    const shareButton = (app: App) =>
      [...app.main().querySelectorAll('button')].find((b) => b.textContent === F.share);
    const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
    const titleField = () => dialog()?.querySelector<HTMLInputElement>('input[type="text"]');
    const press = async (button: HTMLButtonElement | null | undefined) => {
      if (!button) throw new Error('no button');
      await act(async () => button.click());
      await settle();
    };
    /** The form of the page opens, and a title is typed. */
    const fillIn = async (app: App, title: string) => {
      await until(() => expect(shareButton(app)).toBeDefined());
      await press(shareButton(app));
      const field = titleField();
      expect(field?.value).toBe('');
      await act(async () => {
        const { set } = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value') ?? {};
        set?.call(field, title);
        field?.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(titleField()?.value).toBe(title);
    };

    it('the owner shares the screen again, and gets a new address', async () => {
      const screen = say(WORDS);
      fake.shares[A] = shareOf({ mine: true, screen });
      const app = await open(at(A));
      await drawn(app);
      await fillIn(app, 'Again');
      // The title of the first share is not put in.
      expect(dialog()?.textContent).not.toContain('Jobs of the week');
      await press(dialog()?.querySelector<HTMLButtonElement>('button[type="submit"]'));
      expect(fake.shared).toEqual([
        expect.objectContaining({ screen, kind: 'link', to: 'link', title: 'Again' }),
      ]);
      expect(titleField()?.value).toBe(`${window.location.origin}/shared/${B}`);
      // The page behind it stays as it was, and asked nothing again.
      expect(app.h1()).toEqual(['Jobs of the week']);
      expect(fake.asked).toEqual([A]);
    });

    it.each<[string, () => void]>([
      ['for a colleague', () => {}],
      [
        'when nothing of the screen is left',
        () => {
          fake.shares[A] = shareOf({ mine: true, screen: null, removed: 1 });
        },
      ],
      [
        'in a read-only workspace',
        () => {
          fake.shares[A] = shareOf({ mine: true });
          fake.me = { ...meOf(), stage: 'restricted' };
        },
      ],
      [
        'in a support session',
        () => {
          fake.shares[A] = shareOf({ mine: true });
          fake.me = { ...meOf(), support: { staffId: 's1', expiresAt: EXPIRES } };
        },
      ],
    ])('is not there %s', async (_, set) => {
      set();
      const app = await open(at(A));
      await until(() => expect(app.h1()).toEqual(['Jobs of the week']));
      // The button is a chunk: long enough for one that should not come.
      await settle(30);
      expect(shareButton(app)).toBeUndefined();
    });

    it('from one share to another with the form open: the next one is closed and empty', async () => {
      fake.shares[A] = shareOf({ mine: true });
      fake.shares[B] = shareOf({ mine: true, title: 'Costs', screen: say('Nine costs.') });
      const app = await open(at(A));
      await drawn(app);
      await fillIn(app, 'Typed for the first');
      await app.go(at(B));
      await drawn(app, 'Nine costs.');
      expect(dialog()).toBeNull();
      expect(document.body.innerHTML).not.toContain('Typed for the first');
      // Opens the form of the second, and finds its title empty.
      await fillIn(app, 'Typed for the second');
      expect(fake.shared).toEqual([]);
    });
  });

  describe('"What you have shared"', () => {
    const link = (app: App) =>
      [...app.main().querySelectorAll('a')].find((a) => a.textContent === F.ownShares);

    it.each<[string, () => void]>([
      ['', () => {}],
      [
        'when nothing of the screen is left',
        () => {
          fake.shares[A] = shareOf({ mine: true, screen: null, removed: 1 });
        },
      ],
      [
        'in a read-only workspace',
        () => {
          fake.me = { ...meOf(), stage: 'restricted' };
        },
      ],
    ])('leads the owner to the list %s', async (_, set) => {
      fake.shares[A] = shareOf({ mine: true });
      set();
      const app = await open(at(A));
      await until(() => expect(link(app)?.getAttribute('href')).toBe('/settings/shared'));
    });

    it.each<[string, () => void]>([
      ['for a colleague', () => {}],
      [
        'in a support session, where the list is refused',
        () => {
          fake.shares[A] = shareOf({ mine: true });
          fake.me = { ...meOf(), support: { staffId: 's1', expiresAt: EXPIRES } };
        },
      ],
    ])('is not there %s', async (_, set) => {
      set();
      const app = await open(at(A));
      await until(() => expect(app.h1()).toEqual(['Jobs of the week']));
      expect(link(app)).toBeUndefined();
    });
  });

  it('an answer that comes after somebody else signed in is not drawn: they get their own', async () => {
    fake.shares[A] = shareOf({ mine: true, title: 'Of the owner', screen: say('Owner only.') });
    const release = hold();
    const app = await open(at(A));
    await until(() => expect(fake.asked).toEqual([A]));

    fake.me = { ...meOf(), user: { id: 'u9', email: 'z@b.c', name: 'Z' } };
    fake.shares[A] = shareOf({ title: 'For the second' });
    const seen: string[] = [];
    const watch = new MutationObserver(() => seen.push(document.body.innerHTML));
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    await act(async () => {
      app.queryClient.setQueryData(['me'], fake.me);
    });
    await settle();
    await release();
    await drawn(app);
    watch.disconnect();
    expect(fake.asked.length).toBeGreaterThan(1);
    expect(app.h1()).toEqual(['For the second']);
    expect(app.main().textContent).toContain('Mia Berg');
    for (const html of seen) expect(html).not.toMatch(/Of the owner|Owner only/);
  });

  it('what was drawn and typed is gone in the moment somebody else is signed in', async () => {
    fake.shares[A] = shareOf({ mine: true, title: 'Of the owner', screen: say('Owner only.') });
    const app = await open(at(A));
    await drawn(app, 'Owner only.');
    fake.me = { ...meOf(), user: { id: 'u9', email: 'z@b.c', name: 'Z' } };
    fake.shares[A] = 'NOT_FOUND';
    await act(async () => {
      app.queryClient.setQueryData(['me'], fake.me);
    });
    await isRefusal(app);
    expect(document.body.innerHTML).not.toMatch(/Of the owner|Owner only/);
    expect(app.queryClient.getQueryData(['shared-screen', A])).toBeUndefined();
  });

  it('goes with the session: nothing of it stays in the cache', async () => {
    const app = await open(at(A));
    await drawn(app);
    const { forgetSession } = await import('../src/views/root.tsx');
    expect(app.queryClient.getQueryData(['shared-screen', A])).toBeDefined();
    forgetSession();
    expect(app.queryClient.getQueryData(['shared-screen', A])).toBeUndefined();
  });
});
