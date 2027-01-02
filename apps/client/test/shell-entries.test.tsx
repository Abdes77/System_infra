// The client draws the server's entries (TUI01S04): the user menu, `/settings`, the page of a
// locked module, `/p/<id>` of one, the gate of the pages found by file. The real client router of
// `src/router.tsx` with the real shell; the API is a fake that counts its calls, the host a flag.
import { readFileSync } from 'node:fs';
import { createElement, act as reactAct } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  host: { app: false },
  me: null as unknown,
  /** What `shell.module` answers, or the error code it fails with. */
  module: null as unknown,
  moduleError: undefined as string | undefined,
  /** While set, `shell.module` waits for it before it answers. */
  moduleHold: null as Promise<void> | null,
  /** How many of the next `me.get` calls fail, as when the network is away. */
  meFailures: 0,
  pages: [] as unknown[],
  navigation: [] as unknown[],
  counts: {} as Record<string, number>,
  /** The error code the next `ai.converse` fails with. */
  converseError: undefined as string | undefined,
  /** The titles of the kept conversations, newest first. */
  conversations: [] as string[],
}));

function fakeApi(): unknown {
  const answer = async (name: string): Promise<unknown> => {
    fake.counts[name] = (fake.counts[name] ?? 0) + 1;
    await new Promise((resolve) => setTimeout(resolve, 0));
    const fail = (code: string): never => {
      throw Object.assign(new Error(code), { code });
    };
    switch (name) {
      case 'me.get':
        if (fake.meFailures > 0) {
          fake.meFailures -= 1;
          return fail('NETWORK');
        }
        return structuredClone(fake.me);
      case 'config.resolved':
        return {
          version: 1,
          config: {
            recordTypes: [],
            navigation: fake.navigation,
            pages: fake.pages,
            roles: [],
            heldRoleIds: [],
            grants: {},
          },
        };
      case 'branding.get':
        return { name: 'Acme', logoUrl: null };
      case 'shell.module':
        await fake.moduleHold;
        return fake.moduleError ? fail(fake.moduleError) : structuredClone(fake.module);
      case 'ai.ask':
        return { answer: 'There are 12 deals.', stopped: 'done' };
      case 'ai.converse':
        if (fake.converseError) return fail(fake.converseError);
        return {
          conversationId: 'c1',
          title: 'How many deals?',
          message: {
            seq: 2,
            parts: [{ kind: 'text', text: 'There are 12 deals.' }],
            stopped: 'done',
            createdAt: '2026-12-01T10:00:00.000Z',
          },
        };
      case 'ai.conversationList':
        return {
          items: fake.conversations.map((title, n) => ({
            id: `c${fake.conversations.length - n}`,
            title,
            updatedAt: '2026-12-01T10:00:00.000Z',
            closed: false,
          })),
          nextCursor: null,
        };
      case 'connections.list':
        return { rows: [], nextCursor: null };
      case 'connections.types':
        return { types: [] };
      case 'staffAccess.list':
        return { items: [], nextCursor: null };
      default:
        return fail('NOT_FOUND');
    }
  };
  const group = (groupName: string) =>
    new Proxy(
      {},
      {
        get: (_, procedure) =>
          typeof procedure === 'string' ? () => answer(`${groupName}.${procedure}`) : undefined,
      },
    );
  return new Proxy(
    {},
    { get: (_, name) => (typeof name === 'string' && name !== 'then' ? group(name) : undefined) },
  );
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => fake.host.app,
}));

const GRANTS = {
  customize: true,
  manageMembers: true,
  'config.edit.pages': false,
  'config.edit.data': false,
  'config.edit.workflows': true,
  'config.edit.roles': false,
  'config.publish': false,
};
type Entry = {
  key: string;
  labelKey: string;
  to: string;
  icon?: string;
  group?: 'admin';
  locked?: 'plan' | 'trial';
  pageId?: string;
};
const entry = (key: string, labelKey: string, to: string, more: Partial<Entry> = {}): Entry => ({
  key,
  labelKey,
  to,
  ...more,
});
const BUILDER = entry('builder', 'shell:builder', '/builder');
const SETTINGS = entry('settings', 'shell:settings.menu', '/settings', { group: 'admin' });
const MEMBERS = entry('members', 'shell:members.menu', '/settings/members', { icon: 'users' });
const CONNECTIONS = entry('connections', 'connectors:menu', '/settings/connections');
const DOMAIN = entry('domain', 'shell:domain.menu', '/module/domain', { locked: 'plan' });

const shellOf = (over: { user?: Entry[]; settings?: Entry[]; menu?: Entry[] } = {}) => ({
  user: [],
  settings: [],
  menu: [],
  numbers: [],
  ask: false,
  ...over,
});
const meOf = (over: Record<string, unknown> = {}) => ({
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: GRANTS,
  features: ['core', 'connectors.core'],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
  shell: shellOf({
    user: [BUILDER],
    settings: [MEMBERS, CONNECTIONS],
    menu: [SETTINGS],
  }),
  ...over,
});

const PRICE = { unitAmount: 2500, currency: 'eur', interval: 'month' };
const moduleOf = (over: Record<string, unknown> = {}) => ({
  key: 'domain',
  labelKey: 'shell:domain.menu',
  aboutKey: 'shell:domain.about',
  icon: 'globe',
  reason: 'plan',
  plans: [
    { key: 'standard', name: 'Standard', price: PRICE },
    { key: 'large', name: 'Large', price: null },
  ],
  current: { unitAmount: 900, currency: 'eur', interval: 'year' },
  canBuy: true,
  payer: null,
  ...over,
});

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
  shell: { domain: { about: string }; modules: Record<string, string> };
  records: { chat: { history: { notSaved: string } } };
};

let mounted: { root: Root; host: HTMLElement } | null = null;

/** Counts the tests of the file; one that ran out of time is over, though its code still waits. */
let turn = 0;
/**
 * Waits for `work`, and throws when the test that asked is over by then: it would go on in the
 * page of the next one, and two `act` at once leave React's `act` drawing nothing any more, so
 * every later test would run out of time as well.
 */
async function ours<T>(work: Promise<T>): Promise<T> {
  const asked = turn;
  const got = await work;
  if (asked !== turn) throw new Error('the test that waited for this is over');
  return got;
}

/** The last `act`, for `afterEach`: the next one begins when it has ended. */
let acting: Promise<unknown> = Promise.resolve();
function act(work: () => unknown): Promise<void> {
  const done = (async () => {
    await reactAct(async () => {
      await work();
    });
  })();
  acting = done.catch(() => {});
  return ours(done);
}

async function settle(n = 15): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function mountApp(path: string) {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await ours(import('@erp/i18n'));
  const { QueryClientProvider } = await ours(import('@tanstack/react-query'));
  const { RouterProvider } = await ours(import('@tanstack/react-router'));
  const { createRoot } = await ours(import('react-dom/client'));
  const { queryClient } = await ours(import('../src/api.ts'));
  const { router } = await ours(import('../src/router.tsx'));
  const i18n = await ours(initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) }));
  const host = document.createElement('div');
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
  await settle();
  const go = async (to: string) => {
    await act(async () => {
      router.history.push(to);
    });
    await settle();
  };
  const h1 = () => [...host.querySelectorAll('h1')].map((h) => h.textContent);
  const at = () => router.state.location.pathname;
  return { host, router, queryClient, go, h1, at };
}

/** Waits (the chunks are real and load when first asked for) until `check` holds. */
const until = (check: () => void) => ours(vi.waitFor(check, { timeout: 5000 }));

/** Opens the user menu with the keyboard and returns the labels of its lines. */
async function userMenu(host: HTMLElement): Promise<string[]> {
  const button = host.querySelector<HTMLButtonElement>('[data-slot="user-menu"]');
  await act(async () => {
    button?.focus();
    button?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  await settle();
  return [...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent ?? '');
}

// The app, the pages that are chunks and the block of the page `deal`.
compileAppFirst(
  () => import('../src/screens/settings.tsx'),
  () => import('../src/screens/settings.connections.tsx'),
  () => import('../src/screens/settings.staff-access.tsx'),
  () => import('../src/views/module.tsx'),
  () => import('../../../packages/blocks/src/blocks/text/Component.tsx'),
);

beforeEach(() => {
  vi.resetModules();
  fake.host.app = false;
  fake.me = meOf();
  fake.module = moduleOf();
  fake.moduleError = undefined;
  fake.moduleHold = null;
  fake.meFailures = 0;
  fake.pages = [];
  fake.navigation = [];
  fake.counts = {};
  fake.converseError = undefined;
  fake.conversations = ['How many deals?'];
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
  );
});

afterEach(async () => {
  turn += 1;
  await acting;
  if (mounted) {
    const { root, host } = mounted;
    await act(async () => root.unmount());
    host.remove();
    mounted = null;
  }
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('the user menu', () => {
  it('holds what the server answers and signing out, whatever grants and features say', async () => {
    const app = await mountApp('/');
    expect(await userMenu(app.host)).toEqual(['Customize', 'Sign out']);
  });

  it('holds only signing out when the answer has no entry, or is not there', async () => {
    fake.me = meOf({ shell: shellOf() });
    let app = await mountApp('/');
    expect(await userMenu(app.host)).toEqual(['Sign out']);
    await act(async () => mounted?.root.unmount());
    document.body.replaceChildren();
    mounted = null;
    vi.resetModules();
    fake.me = meOf({ shell: undefined });
    app = await mountApp('/');
    expect(await userMenu(app.host)).toEqual(['Sign out']);
  });

  const SECURITY = 'http://app.localhost/account';
  const signIn = (accountUrl: string | null) => ({
    methods: ['email-code'],
    authenticatedAt: '2026-12-30T00:00:00.000Z',
    accountUrl,
  });

  it('has "Account security", a link in the same tab to the address the answer names', async () => {
    fake.me = meOf({ signIn: signIn(SECURITY) });
    const app = await mountApp('/');
    expect(await userMenu(app.host)).toEqual(['Customize', 'Account security', 'Sign out']);
    const assign = vi.fn();
    const { location } = window;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: Object.assign(new URL(location.href), { assign }),
    });
    try {
      const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (i) => i.textContent === 'Account security',
      );
      await act(async () => item?.click());
      expect(assign).toHaveBeenCalledWith(SECURITY);
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: location });
    }
  });

  it('has no "Account security" without an address for it, nor in a support session', async () => {
    fake.me = meOf({ signIn: signIn(null) });
    let app = await mountApp('/');
    expect(await userMenu(app.host)).toEqual(['Customize', 'Sign out']);
    await act(async () => mounted?.root.unmount());
    document.body.replaceChildren();
    mounted = null;
    vi.resetModules();
    fake.me = meOf({
      signIn: signIn(SECURITY),
      support: { staffName: 'Sam', reason: 'help', expiresAt: '2026-12-31T00:00:00.000Z' },
    });
    app = await mountApp('/');
    const inSupport = await userMenu(app.host);
    expect(inSupport).toContain('Sign out');
    expect(inSupport).not.toContain('Account security');
  });

  it('opening the shell sends no request that main does not send', async () => {
    await mountApp('/');
    // Counted on the code before this step: the second `me.get` is the welcome page's, which
    // reads it in the page runtime's client.
    expect(fake.counts).toEqual({ 'me.get': 2, 'config.resolved': 1, 'branding.get': 1 });
  });
});

describe('the "Ask" button', () => {
  const withAsk = () =>
    meOf({ features: ['core', 'connectors.core', 'ai.chat'], shell: shellOf({ ask: true }) });
  const askButton = (host: HTMLElement) =>
    host.querySelector<HTMLButtonElement>('[data-slot="ask-button"]');
  const panel = () => document.querySelector<HTMLElement>('[data-ask-panel]');
  const input = () => panel()?.querySelector('input') ?? null;
  const press = async (el: HTMLElement | null | undefined) => {
    if (!el) throw new Error('there is nothing to press');
    await act(async () => el.click());
    await settle();
  };
  /**
   * Presses "Ask" once it is there: the shell is drawn when the code of the blocks of the page the
   * user lands on has arrived, however long that takes.
   */
  const pressAsk = async (host: HTMLElement) => {
    await until(() => expect(askButton(host)).not.toBeNull());
    await press(askButton(host));
  };
  /** Watches the load of the chat block of the shell's registry. */
  async function chatLoads() {
    const { loadBlocks, registry } = await import('../src/views/shell.tsx');
    await loadBlocks();
    const chat = registry.get('chat');
    if (!chat) throw new Error('no chat block');
    return vi.spyOn(chat, 'component');
  }

  it('is there only when the answer says so', async () => {
    fake.me = meOf({ features: ['core', 'ai.chat'] });
    const app = await mountApp('/');
    expect(app.host.querySelector('[data-slot="user-menu"]')).not.toBeNull();
    expect(askButton(app.host)).toBeNull();
    fake.me = withAsk();
    await act(async () => {
      await app.queryClient.refetchQueries();
    });
    await settle();
    expect(askButton(app.host)?.textContent).toBe('Ask');
  });

  it('loads the chat with the first press, keeps the conversation and gives the focus back', async () => {
    fake.me = withAsk();
    const app = await mountApp('/');
    const loads = await chatLoads();
    await settle();
    expect(loads).not.toHaveBeenCalled();
    expect(panel()).toBeNull();

    await pressAsk(app.host);
    await until(() => expect(input()).not.toBeNull());
    expect(loads).toHaveBeenCalledOnce();
    expect(panel()?.querySelector('[data-slot="sheet-title"]')?.textContent).toBe('Ask');
    await until(() => expect(document.activeElement).toBe(input()));

    // A question and its answer.
    await act(async () => {
      const field = input() as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        field,
        'How many deals?',
      );
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press(panel()?.querySelector<HTMLButtonElement>('button[type="submit"]'));
    const said = () =>
      [...(panel()?.querySelectorAll('[data-role]') ?? [])].map((m) => m.textContent);
    await until(() => expect(said()).toHaveLength(2));
    const conversation = said();
    expect(conversation[1]).toContain('There are 12 deals.');

    // A press in the chat is no press outside.
    await act(async () => {
      input()?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    });
    await settle();
    expect(panel()).not.toBeNull();

    // Closed with Escape: the button has the focus, and the page is as it was.
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    });
    await settle();
    expect(panel()).toBeNull();
    await until(() => expect(document.activeElement).toBe(askButton(app.host)));

    // Another page of the shell, then open again: the same conversation, the input at once.
    await app.go('/settings');
    await until(() => expect(app.at()).toBe('/settings'));
    await pressAsk(app.host);
    expect(said()).toEqual(conversation);
    await until(() => expect(document.activeElement).toBe(input()));
    expect(fake.counts['ai.ask']).toBe(1);
  });

  it('leaves the focus in the input when the shell is drawn again', async () => {
    fake.me = withAsk();
    const app = await mountApp('/');
    await pressAsk(app.host);
    await until(() => expect(input()).not.toBeNull());
    await until(() => expect(document.activeElement).toBe(input()));
    const typing = input();
    const moved: Node[] = [];
    const seen = new MutationObserver((records) =>
      moved.push(...records.flatMap((r) => [...r.removedNodes]).filter((n) => n.contains(typing))),
    );
    seen.observe(document.body, { childList: true, subtree: true });

    // The answer that is read again and again says something else: the shell follows.
    fake.me = meOf({
      features: ['core', 'connectors.core', 'ai.chat'],
      shell: shellOf({ ask: true, user: [BUILDER] }),
      user: { id: 'u1', email: 'a@b.c', name: 'Another name' },
    });
    await act(async () => {
      await app.queryClient.refetchQueries();
    });
    await settle();
    expect(app.host.querySelector('[data-slot="user-menu"]')?.textContent).toContain(
      'Another name',
    );
    expect(input()).toBe(typing);
    expect(document.activeElement).toBe(typing);
    expect(moved).toEqual([]);
    seen.disconnect();
  });

  it.each([
    ['takes no more questions', 'CONVERSATION_FULL', 3],
    ['is closed', 'CONVERSATION_CLOSED', 0],
  ])('keeps a conversation that %s, with the way on in focus', async (_name, code, left) => {
    fake.me = meOf({
      features: ['core', 'connectors.core', 'ai.chat', 'ai.history'],
      shell: shellOf({ ask: true }),
    });
    const app = await mountApp('/');
    const block = () => panel()?.querySelector('[data-slot="chat-block"]');
    const said = () =>
      [...(panel()?.querySelectorAll('[data-role]') ?? [])].map((m) => m.textContent);
    const question = async (text: string) => {
      await act(async () => {
        const field = input() as HTMLInputElement;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
          field,
          text,
        );
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await press(panel()?.querySelector<HTMLButtonElement>('button[type="submit"]'));
    };
    const openAgain = async () => {
      const buttons = [...(panel()?.querySelectorAll('button') ?? [])];
      await press(buttons.find((b) => b.textContent === 'Close'));
      expect(panel()).toBeNull();
      await pressAsk(app.host);
    };
    await pressAsk(app.host);
    await until(() => expect(input()).not.toBeNull());
    await question('How many deals?');
    await until(() => expect(said()).toHaveLength(2));
    const drawn = block();
    const answered = said();

    // With the list of conversations open beside it.
    const toggle = () => block()?.querySelector<HTMLButtonElement>('button[aria-expanded]');
    await press(toggle());
    expect(toggle()?.getAttribute('aria-expanded')).toBe('true');
    await openAgain();
    expect(block()).toBe(drawn);
    expect(said()).toEqual(answered);
    expect(toggle()?.getAttribute('aria-expanded')).toBe('true');
    await until(() => expect(document.activeElement).toBe(input()));

    // Then without an input.
    fake.converseError = code;
    await question('And now?');
    await until(() => expect(input()).toBeNull());
    expect(said()).toHaveLength(left);
    const ended = panel()?.textContent;
    await openAgain();
    expect(block()).toBe(drawn);
    expect(panel()?.textContent).toBe(ended);
    const wayOn = panel()?.querySelector('[data-slot="chat-way-on"] button');
    expect(wayOn?.textContent).toBe('New conversation');
    await until(() => expect(document.activeElement).toBe(wayOn));
    expect(fake.counts['ai.converse']).toBe(2);

    // From there on as at the start.
    await press(wayOn as HTMLElement);
    await until(() => expect(document.activeElement).toBe(input()));
    expect(input()).not.toBeNull();
  });

  describe('as the chat behaves on its page', () => {
    const block = () => panel()?.querySelector<HTMLElement>('[data-slot="chat-block"]');
    const toggle = () => block()?.querySelector<HTMLButtonElement>('button[aria-expanded]');
    const isListed = () => toggle()?.getAttribute('aria-expanded') === 'true';
    const question = () =>
      document.querySelector<HTMLElement>('[data-slot="conversation-delete-dialog"]');
    const named = (name: string, root: ParentNode | null | undefined = panel()) =>
      [...(root?.querySelectorAll('button') ?? [])].find(
        (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
      );
    const titles = () => [...(block()?.querySelectorAll('li bdi') ?? [])].map((b) => b.textContent);
    const focusOn = (el: HTMLElement | null | undefined) => act(async () => el?.focus());
    const pressEscape = async () => {
      await act(async () => {
        document.activeElement?.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
      });
      await settle();
    };
    /** The open panel of somebody whose conversations are kept, or are not. */
    async function openPanel(kept = true) {
      fake.me = meOf({
        features: ['core', 'connectors.core', 'ai.chat', ...(kept ? ['ai.history'] : [])],
        shell: shellOf({ ask: true }),
      });
      const app = await mountApp('/');
      await pressAsk(app.host);
      await until(() => expect(input()).not.toBeNull());
      await until(() => expect(document.activeElement).toBe(input()));
      return app;
    }

    it.each([
      ['the question', () => input()],
      ['an entry', () => named('How many deals?', block())],
      ['the close button', () => named('Close')],
    ])('Escape on %s closes the open list only, the next one the panel', async (_name, from) => {
      const app = await openPanel();
      await press(toggle());
      expect(isListed()).toBe(true);
      await focusOn(from());
      expect(document.activeElement).toBe(from());
      await pressEscape();
      expect(panel()).not.toBeNull();
      expect(isListed()).toBe(false);
      expect(document.activeElement).toBe(toggle());
      await pressEscape();
      expect(panel()).toBeNull();
      await until(() => expect(document.activeElement).toBe(askButton(app.host)));
    });

    it('Escape on the question before a delete closes that only, then the list, then the panel', async () => {
      await openPanel();
      await press(toggle());
      const opener = named('Delete: How many deals?');
      await focusOn(opener);
      await press(opener);
      expect(question()).not.toBeNull();
      await pressEscape();
      expect(question()).toBeNull();
      expect(isListed()).toBe(true);
      await until(() => expect(document.activeElement).toBe(opener));
      await pressEscape();
      expect(panel()).not.toBeNull();
      expect(isListed()).toBe(false);
      await pressEscape();
      expect(panel()).toBeNull();
    });

    it('a record opened over the panel closes alone, and the panel has the focus where it was', async () => {
      fake.pages = [
        {
          id: 'deal',
          key: 'deal',
          title: { en: 'Deal' },
          params: [],
          vars: [],
          root: { id: 'b1', type: 'text', v: 1, settings: { text: { en: 'A deal' } } },
        },
      ];
      fake.navigation = [
        { id: 'n1', key: 'deal', label: { en: 'Deal' }, pageId: 'deal', children: [] },
      ];
      const app = await openPanel();
      await press(toggle());
      const from = named('How many deals?', block());
      await focusOn(from);
      await app.go('/settings?drawer=deal');
      const drawer = () => document.querySelector('[data-slot="drawer-page"]');
      // `/settings` is a chunk: the drawer comes and goes with its route.
      await until(() => expect(drawer()).not.toBeNull());
      await settle();
      expect(panel()?.contains(document.activeElement)).toBe(false);
      await pressEscape();
      await until(() => expect(drawer()).toBeNull());
      expect(panel()).not.toBeNull();
      expect(isListed()).toBe(true);
      await until(() => expect(document.activeElement).toBe(from));
    });

    it.each([
      ['is full', 'CONVERSATION_FULL'],
      ['is closed', 'CONVERSATION_CLOSED'],
      ['is gone', 'NOT_FOUND'],
    ])(
      'a conversation that %s while the panel has the focus gives it to the way on',
      async (_name, code) => {
        await openPanel();
        fake.converseError = code;
        await act(async () => {
          const field = input() as HTMLInputElement;
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
            field,
            'A',
          );
          field.dispatchEvent(new Event('input', { bubbles: true }));
        });
        // Drawn as in a browser, where what watches the drawer comes before the effects of the chat.
        const at = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
        at.IS_REACT_ACT_ENVIRONMENT = false;
        try {
          input()?.form?.requestSubmit();
          await until(() => expect(input()).toBeNull());
          await new Promise((resolve) => setTimeout(resolve, 50));
        } finally {
          at.IS_REACT_ACT_ENVIRONMENT = true;
        }
        const wayOn = panel()?.querySelector('[data-slot="chat-way-on"] button');
        expect(wayOn?.textContent).toBe('New conversation');
        expect(document.activeElement).toBe(wayOn);
      },
    );

    it('says of a chat that is not kept only what is true here too', async () => {
      await openPanel(false);
      expect(block()?.textContent).toContain(en.records.chat.history.notSaved);
      expect(block()?.textContent).not.toContain('when you leave this page');
    });

    it('a list opened anew holds what was added elsewhere, by its button or with the panel', async () => {
      const app = await openPanel();
      await press(toggle());
      expect(titles()).toEqual(['How many deals?']);
      await press(toggle());
      fake.conversations = ['Asked on the page', 'How many deals?'];
      await press(toggle());
      expect(titles()).toEqual(['Asked on the page', 'How many deals?']);

      await press(named('Close'));
      expect(panel()).toBeNull();
      fake.conversations = ['Asked later', 'Asked on the page', 'How many deals?'];
      await pressAsk(app.host);
      expect(isListed()).toBe(true);
      expect(titles()).toEqual(['Asked later', 'Asked on the page', 'How many deals?']);
    });
  });

  it('says when the chat could not be loaded, and tries again with the next press', async () => {
    fake.me = withAsk();
    const app = await mountApp('/');
    const loads = await chatLoads();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    loads.mockRejectedValueOnce(new Error('away')).mockRejectedValueOnce(new Error('away'));
    await pressAsk(app.host);
    await until(() =>
      expect(panel()?.querySelector('[data-slot="block-placeholder"]')).not.toBeNull(),
    );
    await press(panel()?.querySelector<HTMLButtonElement>('button'));
    expect(panel()).toBeNull();
    await pressAsk(app.host);
    await until(() => expect(input()).not.toBeNull());
    vi.restoreAllMocks();
  });
});

/** The title of the open page, drawn as every page of the app draws it (`PageHeader`). */
const titleOf = (host: HTMLElement) =>
  host.querySelector('main [data-slot="page-header"] h1')?.textContent;

describe('/settings', () => {
  const links = (host: HTMLElement) =>
    [...host.querySelectorAll('[data-slot="settings-label"]')].map((l) => l.textContent);

  it('lists the entries of the answer, each a link to its address', async () => {
    const app = await mountApp('/settings');
    await until(() => expect(app.h1()).toContain('Settings'));
    expect(links(app.host)).toEqual(['Members', 'Connections']);
    expect(titleOf(app.host)).toBe('Settings');
    expect(
      app.host.querySelector('[aria-labelledby="settings-title"] #settings-title'),
    ).not.toBeNull();
    expect(app.host.querySelector('[data-setting="members"] svg')).not.toBeNull();
    await act(async () => {
      app.host.querySelector<HTMLAnchorElement>('[data-setting="connections"]')?.click();
    });
    await settle();
    await until(() => expect(app.at()).toBe('/settings/connections'));
    // Every page under it has one link back.
    await until(() =>
      expect(app.host.querySelector('[data-slot="settings-back"]')?.textContent).toBe('Settings'),
    );
    await act(async () => {
      app.host.querySelector<HTMLAnchorElement>('[data-slot="settings-back"]')?.click();
    });
    await settle();
    expect(app.at()).toBe('/settings');
    expect(app.host.querySelector('[data-slot="settings-back"]')).toBeNull();
  });

  it('says of a locked entry that it is locked and leads to its module page', async () => {
    fake.me = meOf({
      shell: shellOf({ settings: [MEMBERS, DOMAIN], menu: [SETTINGS] }),
    });
    const app = await mountApp('/settings');
    await until(() => expect(app.h1()).toContain('Settings'));
    const locked = app.host.querySelector<HTMLAnchorElement>('[data-setting="domain"]');
    expect(locked?.textContent).toBe('DomainNot in your plan');
    expect(locked?.getAttribute('href')).toBe('/module/domain');
    await act(async () => locked?.click());
    await settle();
    await until(() => expect(app.h1()).toContain('Domain'));
    expect(app.at()).toBe('/module/domain');
  });

  it('is not found without entries', async () => {
    fake.me = meOf({ shell: shellOf() });
    const app = await mountApp('/settings');
    await until(() => expect(app.h1()).toContain('Page not found'));
    expect(titleOf(app.host)).toBe('Page not found');
  });
});

describe('the page of a locked module', () => {
  const locked = () => meOf({ shell: shellOf({ settings: [DOMAIN], menu: [SETTINGS] }) });

  it('says what it does and costs, and the buyer gets the button to the plan page', async () => {
    fake.me = locked();
    const app = await mountApp('/module/domain');
    await until(() => expect(app.h1()).toContain('Domain'));
    expect(titleOf(app.host)).toBe('Domain');
    expect(
      app.host.querySelector('[aria-labelledby="module-title"] #module-title svg'),
    ).not.toBeNull();
    const text = app.host.textContent ?? '';
    expect(text).toContain('Not in your plan');
    expect(text).toContain(en.shell.domain.about);
    expect(text).toContain('€25.00 per person and month');
    expect(text).toContain('Price on request');
    expect(text).toContain('You pay now: €9.00 per person and year');
    expect(text).not.toContain('Ask ');
    await act(async () => {
      [...app.host.querySelectorAll('button')].find((b) => b.textContent === 'See plans')?.click();
    });
    await settle();
    expect(app.at()).toBe('/billing');
  });

  it('tells someone who may not buy whom to ask, with the address', async () => {
    fake.me = locked();
    fake.module = moduleOf({ canBuy: false, payer: { name: 'Pat Payer', email: 'pat@b.c' } });
    const app = await mountApp('/module/domain');
    await until(() => expect(app.host.textContent).toContain('Ask Pat Payer'));
    expect(app.host.querySelector('a[href="mailto:pat@b.c"]')?.textContent).toBe('pat@b.c');
    expect(app.host.textContent).not.toContain('See plans');
  });

  it('says "Ask your administrator" when nobody is known, and what a trial leaves out', async () => {
    fake.me = locked();
    fake.module = moduleOf({
      canBuy: false,
      reason: 'trial',
      plans: [{ key: 'standard', name: 'Standard', price: PRICE }],
      current: PRICE,
    });
    const app = await mountApp('/module/domain');
    await until(() => expect(app.host.textContent).toContain('Ask your administrator'));
    expect(app.host.textContent).toContain(en.shell.modules.trialNote);
    expect(app.host.textContent).toContain('Not in your present offer');
    // The plan offered is the plan in force: its price is not said twice.
    expect(app.host.textContent).not.toContain('You pay now');
  });

  it('shows a skeleton while loading, Page not found, and an error with another try', async () => {
    fake.me = locked();
    const app = await mountApp('/');
    // While the answer is on its way: the skeleton, said as "Loading" to a screen reader.
    let release: () => void = () => {};
    fake.moduleHold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await app.go('/module/domain');
    const skeleton = () => app.host.querySelector('[role="status"] [data-slot="skeleton"]');
    await until(() => expect(skeleton()).not.toBeNull());
    expect(app.host.querySelector('[role="status"]')?.textContent).toBe('Loading…');
    expect(app.h1()).toEqual([]);
    fake.moduleHold = null;
    await act(async () => release());
    await until(() => expect(app.h1()).toContain('Domain'));
    expect(skeleton()).toBeNull();

    app.queryClient.removeQueries({ queryKey: ['shell-module'] });
    fake.moduleError = 'INTERNAL_SERVER_ERROR';
    await app.go('/');
    await app.go('/module/domain');
    await until(() => expect(app.host.textContent).toContain(en.shell.modules.loadFailed));
    fake.moduleError = undefined;
    await act(async () => {
      [...app.host.querySelectorAll('button')].find((b) => b.textContent === 'Try again')?.click();
    });
    await settle();
    await until(() => expect(app.h1()).toContain('Domain'));
    app.queryClient.removeQueries({ queryKey: ['shell-module'] });
    fake.moduleError = 'NOT_FOUND';
    await app.go('/');
    await app.go('/module/domain');
    await until(() => expect(app.h1()).toContain('Page not found'));
  });

  it('goes to an open module instead, replacing the history entry, and asks nothing', async () => {
    const app = await mountApp('/');
    const before = app.router.history.length;
    await app.go('/module/connections');
    await until(() => expect(app.at()).toBe('/settings/connections'));
    expect(app.router.history.length).toBe(before + 1);
    expect(fake.counts['shell.module']).toBeUndefined();
  });

  it('stands in the place of its page of the company app, which reads nothing', async () => {
    const PAGE = '0190a2c4-0000-7000-8000-0000000000aa';
    fake.me = meOf({
      shell: shellOf({
        menu: [
          entry('domain', 'shell:domain.menu', '/module/domain', { locked: 'plan', pageId: PAGE }),
        ],
      }),
    });
    const app = await mountApp(`/p/${PAGE}`);
    await until(() => expect(app.h1()).toContain('Domain'));
    expect(app.host.textContent).not.toContain('Page not found');
    expect(app.at()).toBe(`/p/${PAGE}`);
    expect(Object.keys(fake.counts).filter((call) => call.startsWith('records.'))).toEqual([]);
  });
});

describe('the gate of the pages found by file', () => {
  it('opens by the address, by the entry, for every member; closed and locked otherwise', async () => {
    const { gateOf, lockedModuleOf } = await import('../src/gate.ts');
    const me = meOf({
      shell: shellOf({
        settings: [MEMBERS, DOMAIN],
        menu: [
          SETTINGS,
          entry('domain', 'shell:domain.menu', '/module/domain', { locked: 'plan', pageId: 'p9' }),
        ],
      }),
    }) as never;
    expect(gateOf(me, { path: '/settings/members' })).toBe('open');
    expect(gateOf(me, { path: '/settings/staff-access', entry: 'members' })).toBe('open');
    expect(gateOf(me, { path: '/account', access: 'member' })).toBe('open');
    expect(gateOf(me, { path: '/settings/domain', entry: 'domain' })).toEqual({
      locked: 'domain',
    });
    // Its entry leads to the module page, so by address the screen is not found.
    expect(gateOf(me, { path: '/settings/domain' })).toBe('closed');
    expect(gateOf(me, { path: '/settings/posts/$id' })).toBe('closed');
    expect(gateOf(me, { path: '/settings/posts/$id', entry: 'posts' })).toBe('closed');
    expect(gateOf({ ...(me as object), shell: undefined } as never, { path: '/x' })).toBe(
      'unknown',
    );
    expect(gateOf(undefined, { path: '/x' })).toBe('unknown');
    expect(lockedModuleOf(me, '/p/p9?a=1')).toBe('domain');
    expect(lockedModuleOf(me, '/p/other')).toBeUndefined();
    expect(lockedModuleOf(me, '/settings')).toBeUndefined();
  });

  it('turns a file name into an address and reads a parameter', async () => {
    const { screenPath, screenRoutes } = await import('../src/screens.tsx');
    expect(screenPath('./screens/settings.connections.tsx')).toBe('/settings/connections');
    expect(screenPath('./screens/settings.posts.$id.tsx')).toBe('/settings/posts/$id');

    const { createMemoryHistory, createRootRoute, createRouter, RouterProvider, useParams } =
      await import('@tanstack/react-router');
    const { createRoot } = await import('react-dom/client');
    const { QueryClientProvider } = await import('@tanstack/react-query');
    const { I18nextProvider, initI18n } = await import('@erp/i18n');
    const { queryClient, meQuery } = await import('../src/api.ts');
    const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
    let loaded = 0;
    const Post = () =>
      createElement('p', { 'data-testid': 'post' }, `post ${useParams({ strict: false }).id}`);
    const root = createRootRoute();
    const routes = screenRoutes(
      {
        './screens/settings.posts.$id.tsx': async () => ({
          default: Post,
          entry: 'members',
          loadData: async () => {
            loaded += 1;
          },
        }),
        './screens/settings.posts.tsx': async () => ({ default: Post }),
        './screens/account.tsx': async () => ({ default: Post, access: 'member' }),
      },
      root,
    );
    queryClient.setQueryData(meQuery().queryKey, meOf() as never);
    const router = createRouter({
      routeTree: root.addChildren(routes),
      history: createMemoryHistory({ initialEntries: ['/settings/posts/7'] }),
    });
    const host = document.createElement('div');
    document.body.append(host);
    const view = createRoot(host);
    mounted = { root: view, host };
    await act(async () => {
      view.render(
        createElement(
          I18nextProvider,
          { i18n },
          createElement(
            QueryClientProvider,
            { client: queryClient },
            createElement(RouterProvider, { router: router as never }),
          ),
        ),
      );
    });
    await settle();
    await until(() => expect(host.textContent).toContain('post 7'));
    expect(loaded).toBe(1);
    const go = async (to: string) => {
      await act(async () => {
        router.history.push(to);
      });
      await settle();
    };
    // Neither `entry` nor `access`, and no entry with this address: nobody.
    await go('/settings/posts');
    await until(() => expect(host.textContent).toContain('Page not found'));
    await go('/account');
    await until(() => expect(host.querySelector('[data-testid="post"]')).not.toBeNull());
    // A new answer asks the gate again.
    await go('/settings/posts/8');
    await until(() => expect(host.textContent).toContain('post 8'));
    await act(async () => {
      queryClient.setQueryData(meQuery().queryKey, meOf({ shell: shellOf() }) as never);
    });
    await settle();
    await until(() => expect(host.textContent).toContain('Page not found'));
  });

  it('never says "Page not found" while a kept answer without shell is read anew, also after a failed read', async () => {
    fake.me = meOf({ shell: undefined });
    const app = await mountApp('/');
    const seen: string[] = [];
    const observer = new MutationObserver(() => seen.push(app.host.textContent ?? ''));
    observer.observe(app.host, { childList: true, subtree: true, characterData: true });
    try {
      // The route's own read fails; the page then asks again, and that answer has the entries.
      fake.me = meOf();
      fake.meFailures = 1;
      await app.go('/settings/connections');
      await until(() =>
        expect(
          app.host.querySelector('section[aria-labelledby="connections-title"]'),
        ).not.toBeNull(),
      );
      expect(seen.length).toBeGreaterThan(0);
      for (const text of seen) expect(text).not.toContain('Page not found');
    } finally {
      observer.disconnect();
    }
  });

  it('says at once that a kept answer without shell could not be read anew without a connection', async () => {
    fake.me = meOf({ shell: undefined });
    const app = await mountApp('/');
    const { onlineManager } = await import('@tanstack/react-query');
    try {
      onlineManager.setOnline(false);
      fake.meFailures = 100;
      await app.go('/settings/connections');
      await until(() => expect(app.host.querySelector('[role="alert"]')).not.toBeNull());
      expect(app.host.textContent).not.toContain('Page not found');
      // The page's own words inside the shell, not the error page in the place of everything.
      const alert = app.host.querySelector('[role="alert"]');
      expect(alert?.querySelector('p')?.textContent).toBe(en.shell.modules.loadFailed);
      expect(app.host.querySelector('[data-slot="user-menu"]')).not.toBeNull();
      expect(app.at()).toBe('/settings/connections');
      // Another try asks the server whatever the browser says of the connection.
      const asked = fake.counts['me.get'] ?? 0;
      fake.me = meOf();
      fake.meFailures = 0;
      await act(async () => alert?.querySelector('button')?.click());
      await until(() =>
        expect(
          app.host.querySelector('section[aria-labelledby="connections-title"]'),
        ).not.toBeNull(),
      );
      expect(fake.counts['me.get']).toBe(asked + 1);
      expect(onlineManager.isOnline()).toBe(false);
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('draws the module page for a locked screen and reads no data of it', async () => {
    fake.me = meOf({
      shell: shellOf({
        settings: [entry('members', 'shell:members.menu', '/module/members', { locked: 'plan' })],
        menu: [SETTINGS],
      }),
    });
    fake.module = moduleOf({ key: 'members', labelKey: 'shell:members.menu' });
    const app = await mountApp('/settings/staff-access');
    await until(() => expect(app.h1()).toContain('Members'));
    expect(fake.counts['staffAccess.list']).toBeUndefined();
  });

  it('is not found for a page whose entry the answer does not hold, with no data read', async () => {
    fake.me = meOf({ shell: shellOf({ settings: [MEMBERS], menu: [SETTINGS] }) });
    const app = await mountApp('/settings/connections');
    await until(() => expect(app.h1()).toContain('Page not found'));
    expect(fake.counts['connections.list']).toBeUndefined();
  });
});
