// The page `/settings/shared` (TAS5S28): the person's own shares, what it says of their mails, when
// it asks again, and "Take back". The real client router of `src/router.tsx` with the real shell and
// the real catalog; the API is a stand-in that notes every call, the host a flag. A held call
// answers with what was there when it was made, as a slow server would.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';
import { withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Recipient = { address: string; state: string };
type Share = {
  id: string;
  kind: 'link' | 'copy';
  title: string;
  path: string | null;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  state: string;
  recipients: Recipient[];
};
/** What `screens.sharedRevoke` answers: the mails that were out, or the code of its refusal. */
type Revoke = number | string;

const fake = vi.hoisted(() => ({
  host: { app: false },
  me: null as unknown,
  /** The pages of `screens.sharedList`, or the code every read is refused with. */
  pages: [] as unknown[][] | string,
  holdList: null as Promise<void> | null,
  holdRevoke: null as Promise<void> | null,
  revoke: 0 as number | string,
  calls: [] as string[],
  cursors: [] as unknown[],
  revoked: [] as string[],
}));

function fakeApi(): unknown {
  const fail = (code: string): never => {
    // A request that got no answer is no error of the contract.
    if (code === 'network') throw new TypeError('Failed to fetch');
    throw Object.assign(new Error(code), { code });
  };
  const answer = async (name: string, input: unknown): Promise<unknown> => {
    fake.calls.push(name);
    await new Promise((resolve) => setTimeout(resolve, 0));
    switch (name) {
      case 'me.get':
        return structuredClone(fake.me);
      case 'config.resolved':
        return {
          version: 1,
          config: {
            recordTypes: [],
            navigation: [],
            pages: [],
            roles: [],
            heldRoleIds: [],
            grants: {},
          },
        };
      case 'branding.get':
        return { name: 'Acme', logoUrl: null };
      case 'screens.sharedList': {
        const { cursor } = input as { cursor?: string };
        fake.cursors.push(cursor ?? null);
        const at = cursor ? Number(cursor) : 0;
        const found =
          typeof fake.pages === 'string'
            ? fake.pages
            : structuredClone({
                items: fake.pages[at] ?? [],
                nextCursor: at + 1 < fake.pages.length ? String(at + 1) : null,
              });
        await fake.holdList;
        return typeof found === 'string' ? fail(found) : found;
      }
      case 'screens.sharedRevoke': {
        const { id } = input as { id: string };
        fake.revoked.push(id);
        await fake.holdRevoke;
        const result: Revoke = fake.revoke;
        if (typeof result === 'string') return fail(result);
        return { id, revokedAt: NOW, alreadySent: result };
      }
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
const T = catalogs.en.sharing.own;
const F = catalogs.en.sharing.form as Record<string, string>;
const C = catalogs.en.common as Record<string, string>;
const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{\{(\w+)\}\}/g, (_, k) => String(values[k]));

const NOW = '2026-12-20T12:00:00.000Z';
const ago = (ms: number) => new Date(Date.parse(NOW) - ms).toISOString();
let ids = 0;
const share = (over: Partial<Share> = {}): Share => {
  ids += 1;
  const id = over.id ?? `01a2a0eb-d988-7462-a296-${String(ids).padStart(12, '0')}`;
  const kind = over.kind ?? 'link';
  return {
    id,
    kind,
    title: `Share ${ids}`,
    path: kind === 'link' ? `/shared/${id}` : null,
    createdAt: ago(3_600_000),
    expiresAt: '2027-03-20T12:00:00.000Z',
    revokedAt: null,
    state: 'sent',
    recipients: [],
    ...over,
  };
};
const to = (state: string, address = `${state}@example.test`): Recipient => ({ address, state });

const FEATURES = ['core', 'assistant.screens', 'assistant.share'];
const meOf = (over: Record<string, unknown> = {}) =>
  withShell({
    user: { id: 'u1', email: 'a@b.c', name: 'A' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants: {},
    features: FEATURES,
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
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
/**
 * Waits until the router shows the page it was sent to. A page is a chunk of its own, and on a busy
 * machine its code takes longer than `settle`: until then the page before is still on screen. Not
 * `vi.waitFor`, which moves the stopped clock of a test on.
 */
async function arrive(router: {
  state: { status: string; resolvedLocation?: { href: string }; location: { href: string } };
}): Promise<void> {
  await settle();
  const until = performance.now() + 4000;
  const there = () =>
    router.state.status === 'idle' &&
    router.state.resolvedLocation?.href === router.state.location.href;
  while (!there()) {
    if (performance.now() > until)
      throw new Error(`never arrived at ${router.state.location.href}`);
    await settle(1);
  }
  await settle();
}
/** Holds the answers of a call; the function lets them go. */
function hold(which: 'holdList' | 'holdRevoke'): () => Promise<void> {
  let release = () => {};
  fake[which] = new Promise((resolve) => {
    release = resolve;
  });
  return async () => {
    fake[which] = null;
    release();
    await settle();
  };
}

async function open(lang = 'en', path = '/settings/shared') {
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
  await arrive(router);
  const main = () => host.querySelector('main') as HTMLElement;
  const go = async (next: string) => {
    await act(async () => router.history.push(next));
    await arrive(router);
  };
  return { host, main, go, queryClient, router };
}
type App = Awaited<ReturnType<typeof open>>;

const rows = (app: App) => [...app.main().querySelectorAll<HTMLElement>('li[data-share]')];
const row = (app: App, n = 0) => rows(app)[n] as HTMLElement;
const badge = (app: App, n = 0) =>
  row(app, n).querySelector('[data-slot="share-state"]')?.textContent;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const confirmButton = () =>
  dialog()?.querySelector<HTMLButtonElement>('[data-slot="take-back-confirm"]');
const alertIn = (el: Element | null | undefined) =>
  el?.querySelector('[role="alert"]')?.textContent ?? null;
/** What the status line of the page says. */
const status = (app: App) =>
  app.main().querySelector('[data-slot="page-state"] p[role="status"]')?.textContent;
const listCalls = () => fake.calls.filter((c) => c === 'screens.sharedList').length;

async function press(button: HTMLElement | null | undefined): Promise<void> {
  if (!button) throw new Error('no button');
  await act(async () => {
    button.focus();
    button.click();
  });
  await settle();
}
const button = (el: ParentNode, text: string) =>
  [...el.querySelectorAll('button')].find((b) => b.textContent === text);
const takeBack = (app: App, n = 0) =>
  press(row(app, n).querySelector<HTMLButtonElement>('[data-slot="take-back"]'));
const closeDialog = () => press(button(dialog() as HTMLElement, C.cancel as string));

compileAppFirst(
  () => import('../src/screens/settings.tsx'),
  () => import('../src/screens/settings.shared.tsx'),
  () => import('../src/screens/settings.tsx'),
  () => import('../src/screens/shared.$shareId.tsx'),
);

beforeEach(() => {
  vi.resetModules();
  Object.assign(fake, {
    host: { app: false },
    me: meOf(),
    pages: [[share()]],
    holdList: null,
    holdRevoke: null,
    revoke: 0,
    calls: [],
    cursors: [],
    revoked: [],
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
  const { focusManager, onlineManager } = await import('@tanstack/react-query');
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('own shares', () => {
  it.each([
    'open',
    'sending',
    'sent',
    'partly_sent',
    'not_sent',
    'rights_changed',
    'taken_back',
    'expired',
  ])('says the state %s in words, and offers what it allows', async (state) => {
    fake.pages = [[share({ state, title: 'Costs' })]];
    const app = await open();
    expect(badge(app)).toBe(T.state[state]);
    const live = state !== 'taken_back' && state !== 'expired';
    expect(row(app).querySelector('[data-slot="take-back"]') !== null).toBe(live);
    expect(row(app).querySelector('a') !== null).toBe(live);
    expect(button(row(app), T.copyAddress) !== undefined).toBe(live);
    expect(row(app).textContent).toContain(T.link);
    // A link that was taken back is not said to open until some day.
    const opens = (T.until as string).split('{{')[0] as string;
    expect(row(app).textContent?.includes(opens)).toBe(state !== 'taken_back');
  });

  it('lists each address with its state in words, newest first, and names its buttons', async () => {
    fake.pages = [
      [
        share({
          title: 'First',
          recipients: [to('waiting'), to('sent'), to('not_sent'), to('unconfirmed')],
        }),
        share({ title: 'Second', kind: 'copy' }),
      ],
    ];
    const app = await open();
    expect(rows(app).map((r) => r.querySelector('h2')?.textContent)).toEqual(['First', 'Second']);
    expect([...row(app).querySelectorAll('li')].map((li) => li.textContent)).toEqual(
      ['waiting', 'sent', 'not_sent', 'unconfirmed'].map(
        (s) => `${s}@example.test${T.recipient[s]}`,
      ),
    );
    expect(row(app, 1).textContent).toContain(T.copy);
    // A copy has no address of its own.
    expect(row(app, 1).querySelector('a')).toBeNull();
    expect(row(app, 1).querySelector('[data-slot="take-back"]')?.getAttribute('aria-label')).toBe(
      fill(T.takeBackNamed, { title: 'Second' }),
    );
  });

  it.each(['not_sent', 'partly_sent'])(
    '%s with an unconfirmed address: not every address is confirmed, never "not sent" of it',
    async (state) => {
      fake.pages = [[share({ state, recipients: [to('unconfirmed', 'x@example.test')] })]];
      const app = await open();
      expect(badge(app)).toBe(T.unconfirmed);
      expect(row(app).textContent).toContain(`x@example.test${T.recipient.unconfirmed}`);
      expect(row(app).textContent).not.toContain(T.state.not_sent);
    },
  );

  it('shows a second page with "Show more", and puts the focus on its first row', async () => {
    fake.pages = [[share({ title: 'One' })], [share({ title: 'Two' })]];
    const app = await open();
    expect(rows(app)).toHaveLength(1);
    await press(button(app.main(), T.more));
    expect(rows(app).map((r) => r.querySelector('h2')?.textContent)).toEqual(['One', 'Two']);
    expect(fake.cursors).toEqual([null, '1']);
    expect(button(app.main(), T.more)).toBeUndefined();
    expect(document.activeElement).toBe(row(app, 1));
  });

  it('a second page that cannot be loaded is said by its own error, and can be asked again', async () => {
    fake.pages = [[share({ title: 'One' })], [share({ title: 'Two' })]];
    const app = await open();
    const pages = fake.pages;
    fake.pages = 'INTERNAL_SERVER_ERROR';
    await press(button(app.main(), T.more));
    expect(alertIn(app.main())).toBe(T.moreFailed);
    expect(rows(app)).toHaveLength(1);
    fake.pages = pages;
    await press(button(app.main(), T.more));
    expect(rows(app)).toHaveLength(2);
    expect(alertIn(app.main())).toBeNull();
  });

  it('asks once at a visit, and once more at the next, whatever was loaded before', async () => {
    fake.pages = [[share()], [share()]];
    const app = await open();
    expect(listCalls()).toBe(1);
    await press(button(app.main(), T.more));
    expect(listCalls()).toBe(2);
    await app.go('/settings');
    // The first visit ends when the next page is drawn, and its code may still be loading.
    await vi.waitFor(async () => {
      await settle(1);
      expect(app.router.state.resolvedLocation?.pathname).toBe('/settings');
    });
    await settle();
    await app.go('/settings/shared');
    expect(listCalls()).toBe(3);
    expect(rows(app)).toHaveLength(1);
  });

  const roundsAfter = async (ms: number) => {
    const before = listCalls();
    await act(async () => {
      vi.advanceTimersByTime(ms);
    });
    await settle();
    return listCalls() - before;
  };
  const fakeClock = () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(new Date(NOW));
  };

  it('asks every 5 s while a young share is sending: not when hidden, not afterwards', async () => {
    fakeClock();
    const young = share({ state: 'sending', createdAt: ago(10_000) });
    const old = share({ state: 'sending', createdAt: ago(3_600_000) });
    fake.pages = [[young], [old]];
    const app = await open();
    expect(await roundsAfter(4_000)).toBe(0);
    expect(await roundsAfter(1_000)).toBe(1);
    await press(button(app.main(), T.more));
    // Every page loaded so far is read in one round.
    expect(await roundsAfter(5_000)).toBe(2);
    const { focusManager } = await import('@tanstack/react-query');
    focusManager.setFocused(false);
    expect(await roundsAfter(60_000)).toBe(0);
    focusManager.setFocused(true);
    await settle();
    fake.pages = [[{ ...young, state: 'sent' }], [{ ...old, state: 'sent' }]];
    expect(await roundsAfter(5_000)).toBe(2);
    expect(badge(app)).toBe(T.state.sent);
    expect(await roundsAfter(120_000)).toBe(0);
  });

  it('asks every 60 s while the newest sending share is older than 2 minutes', async () => {
    fakeClock();
    fake.pages = [[share({ state: 'sending', createdAt: ago(121_000) })]];
    await open();
    expect(await roundsAfter(55_000)).toBe(0);
    expect(await roundsAfter(5_000)).toBe(1);
  });

  it('keeps the list and says no error when a round fails, and the next one comes', async () => {
    fakeClock();
    const one = share({ state: 'sending', createdAt: ago(1_000) });
    fake.pages = [[one]];
    const app = await open();
    fake.pages = 'INTERNAL_SERVER_ERROR';
    expect(await roundsAfter(5_000)).toBe(1);
    expect(rows(app)).toHaveLength(1);
    expect(alertIn(app.main())).toBeNull();
    fake.pages = [[{ ...one, state: 'sent' }]];
    expect(await roundsAfter(5_000)).toBe(1);
    expect(badge(app)).toBe(T.state.sent);
  });

  it('says that nothing was shared, and how to', async () => {
    fake.pages = [[]];
    const app = await open();
    expect(app.main().textContent).toContain(T.empty);
    expect(rows(app)).toHaveLength(0);
  });

  it('says that it loads until the answer is there', async () => {
    const app = await open('en', '/settings');
    const release = hold('holdList');
    await act(async () => app.router.history.push('/settings/shared'));
    // The router shows its loading text only once the data is slow.
    await vi.waitFor(
      async () => {
        await settle(1);
        expect(app.host.textContent).toContain(T.loading);
      },
      { timeout: 4000 },
    );
    await release();
    await vi.waitFor(async () => {
      await settle(1);
      expect(rows(app)).toHaveLength(1);
    });
  });

  it('a list never loaded is an error with "Try again"', async () => {
    fake.pages = 'INTERNAL_SERVER_ERROR';
    const app = await open();
    expect(alertIn(app.main())).toBe(C.loadFailed);
    expect(listCalls()).toBe(1);
    fake.pages = [[share()]];
    await press(button(app.main(), C.tryAgain as string));
    expect(rows(app)).toHaveLength(1);
  });

  it('tells a support session that shares are private', async () => {
    fake.me = meOf({ support: { staffId: 's1', expiresAt: NOW } });
    fake.pages = 'FORBIDDEN';
    const app = await open();
    expect(app.main().textContent).toContain(T.private);
    expect(button(app.main(), C.tryAgain as string)).toBeUndefined();
  });

  it.each([
    ['without the feature', () => (fake.me = meOf({ features: ['core'] }))],
    ['on the app host', () => (fake.host.app = true)],
  ])('is not there %s, and asks for nothing', async (_, set) => {
    set();
    const app = await open();
    await settle(20);
    expect(app.host.textContent).not.toContain(T.title);
    expect(listCalls()).toBe(0);
  });

  it('copies and opens the address of a mailed link', async () => {
    const one = share({ state: 'sent', recipients: [to('sent')], title: 'Costs' });
    fake.pages = [[one]];
    const copied: string[] = [];
    vi.stubGlobal('navigator', {
      ...window.navigator,
      userAgent: window.navigator.userAgent,
      clipboard: { writeText: async (text: string) => void copied.push(text) },
    });
    const app = await open();
    await press(button(row(app), T.copyAddress));
    expect(copied).toEqual([`${window.location.origin}/shared/${one.id}`]);
    expect(row(app).textContent).toContain(F.copied);
    const link = row(app).querySelector('a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(`/shared/${one.id}`);
    await press(link);
    expect(app.router.history.location.pathname).toBe(`/shared/${one.id}`);
  });

  it('without a clipboard the address stands there, selected', async () => {
    const one = share();
    fake.pages = [[one]];
    vi.stubGlobal('navigator', {
      ...window.navigator,
      userAgent: window.navigator.userAgent,
      clipboard: { writeText: async () => Promise.reject(new Error('denied')) },
    });
    const app = await open();
    await press(button(row(app), T.copyAddress));
    expect(row(app).textContent).toContain(F.notCopied);
    expect(row(app).querySelector('input')?.value).toBe(
      `${window.location.origin}/shared/${one.id}`,
    );
  });

  it('in the test language: the title and the address have their own direction', async () => {
    fake.pages = [[share({ title: 'Costs', recipients: [to('sent', 'a@example.test')] })]];
    const app = await open('ar-XB');
    expect(row(app).querySelector('h2 span')?.getAttribute('dir')).toBe('auto');
    expect(row(app).querySelector('[data-recipient] span')?.getAttribute('dir')).toBe('ltr');
    expect(badge(app)).toBe(catalogs['ar-XB']?.sharing.own.state.sent);
  });

  it.each([0, 1, 2])('takes a share back with %i mails out, and says so', async (out) => {
    fake.pages = [[share({ state: 'sending' })]];
    fake.revoke = out;
    const app = await open();
    const release = hold('holdRevoke');
    await takeBack(app);
    await press(confirmButton());
    // The row changes only after the answer, and a second press does nothing.
    expect(badge(app)).toBe(T.state.sending);
    expect(confirmButton()?.getAttribute('aria-disabled')).toBe('true');
    await press(confirmButton());
    expect(fake.revoked).toHaveLength(1);
    fake.pages = [[{ ...(fake.pages as Share[][])[0]?.[0], state: 'taken_back' }]];
    await release();
    expect(dialog()).toBeNull();
    expect(badge(app)).toBe(T.state.taken_back);
    const mails =
      out === 0 ? '' : ` ${fill(out === 1 ? T.mailsOut_one : T.mailsOut_other, { count: out })}`;
    expect(status(app)).toBe(`${T.done}${mails}`);
    expect(document.activeElement).toBe(row(app));
    expect(listCalls()).toBe(2);
  });

  it('with no mail out but an unconfirmed address says that it is not known', async () => {
    const one = share({ state: 'sending', recipients: [to('unconfirmed')] });
    fake.pages = [[one]];
    const app = await open();
    await takeBack(app);
    fake.pages = [[{ ...one, state: 'taken_back' }]];
    await press(confirmButton());
    expect(status(app)).toBe(`${T.done} ${T.unsure}`);
  });

  it('cancelled: nothing is called, and the focus is back on the button', async () => {
    const app = await open();
    await takeBack(app);
    await closeDialog();
    expect(dialog()).toBeNull();
    expect(fake.revoked).toEqual([]);
    expect(document.activeElement).toBe(row(app).querySelector('[data-slot="take-back"]'));
  });

  it('a share gone meanwhile closes the confirmation and asks the list again', async () => {
    fake.revoke = 'NOT_FOUND';
    const app = await open();
    await takeBack(app);
    fake.pages = [[share({ title: 'Another' })]];
    await press(confirmButton());
    expect(dialog()).toBeNull();
    expect(listCalls()).toBe(2);
    expect(rows(app).map((r) => r.querySelector('h2')?.textContent)).toEqual(['Another']);
    expect(status(app)).toBe(T.gone);
  });

  it('asks before it takes a share back, naming it, and speaks of no link for a copy', async () => {
    fake.pages = [[share({ title: 'Costs' }), share({ title: 'Sheet', kind: 'copy' })]];
    const app = await open();
    await takeBack(app, 0);
    expect(dialog()?.textContent).toContain('Costs');
    expect(dialog()?.textContent).toContain(T.confirmLink);
    await closeDialog();
    await takeBack(app, 1);
    expect(dialog()?.textContent).toContain('Sheet');
    expect(dialog()?.textContent).toContain(T.confirmCopy);
    expect(dialog()?.textContent).not.toContain(T.confirmLink);
    expect(T.confirmCopy.toLowerCase()).not.toContain('link');
  });

  it.each([
    ['network', 'link'],
    ['FORBIDDEN', 'copy'],
  ] as const)(
    'a failure (%s) is not certain: the row stays, and a second press succeeds',
    async (code, kind) => {
      fake.pages = [[share({ kind })]];
      fake.revoke = code;
      const app = await open();
      await takeBack(app);
      await press(confirmButton());
      expect(alertIn(dialog())).toBe(kind === 'link' ? T.failedLink : T.failedCopy);
      expect(badge(app)).toBe(T.state.sent);
      expect(app.host.textContent).not.toContain(T.state.taken_back);
      fake.revoke = 0;
      const [[one]] = fake.pages as Share[][];
      fake.pages = [[{ ...(one as Share), state: 'taken_back' }]];
      await press(confirmButton());
      expect(dialog()).toBeNull();
      expect(badge(app)).toBe(T.state.taken_back);
      expect(fake.revoked).toHaveLength(2);
    },
  );

  it('without a connection it fails at once, and nothing is sent when it returns', async () => {
    const app = await open();
    const { onlineManager } = await import('@tanstack/react-query');
    onlineManager.setOnline(false);
    fake.revoke = 'network';
    await takeBack(app);
    await press(confirmButton());
    expect(alertIn(dialog())).toBe(T.failedLink);
    await closeDialog();
    onlineManager.setOnline(true);
    await settle(20);
    expect(fake.revoked).toHaveLength(1);
  });

  it('closed while the call runs: a failure is said on the page', async () => {
    fake.revoke = 'network';
    const app = await open();
    const release = hold('holdRevoke');
    await takeBack(app);
    await press(confirmButton());
    await closeDialog();
    await release();
    expect(dialog()).toBeNull();
    expect(status(app)).toBe(T.failedLink);
    expect(badge(app)).toBe(T.state.sent);
  });

  it('a failure that comes while the next share is asked about is still said after that one', async () => {
    const [first, second] = [share({ title: 'First' }), share({ title: 'Second' })];
    fake.pages = [[first, second]];
    fake.revoke = 'network';
    const app = await open();
    const release = hold('holdRevoke');
    await takeBack(app, 0);
    await press(confirmButton());
    await closeDialog();
    await takeBack(app, 1);
    await release();
    // It is the first one's failure: the open confirmation says nothing of it.
    expect(alertIn(dialog())).toBeNull();
    fake.revoke = 0;
    fake.pages = [[first, { ...second, state: 'taken_back' }]];
    await press(confirmButton());
    expect(status(app)).toBe(`${T.done} ${T.failedLink}`);
    expect([badge(app, 0), badge(app, 1)]).toEqual([T.state.sent, T.state.taken_back]);
    // Asked about again and taken back, there is nothing left to say of the failure.
    fake.pages = [[first, second].map((s) => ({ ...s, state: 'taken_back' }))];
    await takeBack(app, 0);
    await press(confirmButton());
    expect(status(app)).toBe(T.done);
  });

  it('a round begun before the take back and answered after it changes nothing', async () => {
    fakeClock();
    const one = share({
      state: 'sending',
      createdAt: ago(1_000),
      recipients: [to('waiting', 'w@example.test')],
    });
    fake.pages = [[one]];
    const app = await open();
    const releaseRound = hold('holdList');
    expect(await roundsAfter(5_000)).toBe(1);
    // The next read, after the answer, is not held.
    fake.holdList = null;
    fake.pages = [
      [{ ...one, state: 'taken_back', recipients: [to('not_sent', 'w@example.test')] }],
    ];
    await takeBack(app);
    await press(confirmButton());
    await releaseRound();
    expect(badge(app)).toBe(T.state.taken_back);
    expect(row(app).textContent).toContain(`w@example.test${T.recipient.not_sent}`);
  });

  it.each<[string, Revoke]>([
    ['taken back', 1],
    ['gone', 'NOT_FOUND'],
  ])(
    'an answer (%s) after somebody else signed in touches nothing of theirs',
    async (_, result) => {
      fake.revoke = result;
      const app = await open();
      const release = hold('holdRevoke');
      await takeBack(app);
      await press(confirmButton());

      const theirs = share({ title: 'Of the second' });
      fake.pages = [[theirs]];
      fake.me = meOf({ user: { id: 'u9', email: 'z@b.c', name: 'Z' } });
      const releaseList = hold('holdList');
      const before = listCalls();
      await act(async () => {
        app.queryClient.setQueryData(['me'], fake.me);
      });
      await settle();
      expect(listCalls() - before).toBe(1);
      await release();
      await releaseList();
      expect(listCalls() - before).toBe(1);
      const data = app.queryClient.getQueryData(['shared-list']) as { pages: { items: Share[] }[] };
      expect(data.pages[0]?.items).toEqual([theirs]);
    },
  );
});
