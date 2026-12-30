// `/personal-switch`, the stop of the personal layer for ALL companies (TUP5S10,
// docs/design/part-47.md section 8): the console's real router and shell on the REAL client of
// `src/api.ts`. Only `fetch` is faked, by a small server that keeps the four values, so every case
// reads what was sent, or that nothing was. Each test loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import { adminContract, contractToJson, personalSwitchInputSchema } from '@erp/api-contract-admin';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { onlineManager, type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const scope = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean; __APP_ENV__?: string };
scope.IS_REACT_ACT_ENVIRONMENT = true;
scope.__APP_ENV__ = 'production';

type Texts = { [key: string]: string | Texts };
const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as { admin: Texts };
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
/** A text of the page; a missing key fails the test. */
function tx(key: string, values: Record<string, unknown> = {}): string {
  const path = `admin:personalSwitch.${key}`;
  if (!i18n.exists(path)) throw new Error(`no catalog text ${path}`);
  return i18n.t(path, values);
}

type Values = { layout: boolean; fields: boolean; pages: boolean; share: boolean };
type Sent = { path: string; input: unknown };
const PARTS = ['layout', 'fields', 'pages', 'share'] as const;
const NAMES = {
  layout: 'Own layout',
  fields: 'Own fields',
  pages: 'Own pages',
  share: 'Showing own pages to others',
};
const NOW = '2026-12-25T10:20:30.000Z';

/** The server of one test: `share` is stopped, so the four values differ. */
function newServer() {
  return {
    me: { staffId: 'staff-1', roleKey: 'owner', permissions: ['tenants.read', 'jobs.manage'] },
    values: { layout: true, fields: true, pages: true, share: false } as Values,
    last: { reason: null, setBy: null, setAt: null } as Record<string, string | null>,
    refuse: {} as Record<string, string | undefined>,
    hold: {} as Record<string, Promise<void> | undefined>,
    /** A change is stored and its answer is lost on the way. */
    loseAnswer: false,
    sent: [] as Sent[],
  };
}
let server = newServer();
const calls = (path: string) => server.sent.filter((s) => s.path === path);
const sets = () => calls('personalSwitch/set').map((s) => s.input);
const gets = () => calls('personalSwitch/get').length;

async function fakeFetch(target: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(target, init);
  const path = /\/api\/rpc\/(.+)$/.exec(new URL(request.url).pathname)?.[1];
  if (!path) return new Response(null, { status: 404 });
  const body = await request.text();
  const input = body === '' ? undefined : (JSON.parse(body) as { json?: unknown }).json;
  server.sent.push({ path, input });
  const json = (value: unknown, status: number) =>
    new Response(JSON.stringify({ json: value }), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  // The state is what it was when the request came in, however late the answer.
  const read = { ...server.values, ...server.last };
  await server.hold[path];
  const code = server.refuse[path];
  if (code === 'NETWORK') throw new TypeError('Failed to fetch');
  if (code) return json({ defined: true, code, status: 409, message: code }, 409);
  if (path === 'staff/me') return json(server.me, 200);
  if (path === 'personalSwitch/set') {
    const { reason, ...values } = input as Values & { reason: string };
    server.values = values;
    server.last = { reason, setBy: 'staff-1', setAt: NOW };
    if (server.loseAnswer) throw new TypeError('Failed to fetch');
    return json({ ...server.values, ...server.last }, 200);
  }
  if (path === 'personalSwitch/get') return json(read, 200);
  return json({ defined: true, code: 'NOT_FOUND', status: 404, message: '' }, 404);
}

let mounted: { root: Root; host: HTMLElement; client: QueryClient } | null = null;

async function settle(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}
async function until(check: () => void): Promise<void> {
  const end = performance.now() + 2_000;
  for (;;) {
    await settle(1);
    try {
      return check();
    } catch (error) {
      if (performance.now() > end) throw error;
    }
  }
}

/** The console at the page's address, drawn. */
async function open() {
  window.history.replaceState(null, '', '/personal-switch');
  const { createRoot } = await import('react-dom/client');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { queryClient } = await import('../src/api');
  const { router } = await import('../src/router');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host, client: queryClient };
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router} />
        </I18nextProvider>
      </QueryClientProvider>,
    ),
  );
  await until(() => expect(page(host).querySelector('h1')).not.toBeNull());
  await settle();
  return { host, router, client: queryClient };
}
const page = (host: HTMLElement) =>
  host.querySelector('[data-slot="personal-switch-page"]') as HTMLElement;

const nameOf = (el: Element) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim();
/** The one button with this name. */
function button(root: ParentNode, name: string): HTMLButtonElement {
  const found = [...root.querySelectorAll('button')].filter((b) => nameOf(b) === name);
  expect(found, `the button "${name}"`).toHaveLength(1);
  return found[0] as HTMLButtonElement;
}
const rowButton = (host: HTMLElement, part: keyof Values, allowed: boolean) =>
  button(host, `${tx(allowed ? 'stop' : 'allow')}: ${NAMES[part]}`);
const dialogs = () => document.querySelectorAll('[role="dialog"]').length;
const dialog = () => document.querySelector('[role="dialog"]') as HTMLElement;
const reasonBox = () => dialog().querySelector('textarea') as HTMLTextAreaElement;
const confirm = (allow = false) =>
  button(dialog(), tx(allow ? 'ask.confirmAllow' : 'ask.confirmStop'));

async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.focus();
    el.click();
  });
  await settle();
}
async function type(value: string): Promise<void> {
  const box = reasonBox();
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value')?.set;
  await act(async () => {
    set?.call(box, value);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function pressEscape(): Promise<void> {
  await act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  });
  await settle();
}
/** The state of each part, in words, as its row shows it. */
const states = (host: HTMLElement) =>
  Object.fromEntries(
    PARTS.map((part) => [
      part,
      page(host).querySelector(`[data-part="${part}"] [data-slot="badge"]`)?.textContent,
    ]),
  );
const ALLOWED = 'Allowed';
const STOPPED = 'Stopped for all companies';
const alerts = (root: ParentNode) =>
  [...root.querySelectorAll('[role="alert"]')].map((el) => el.textContent);

beforeAll(async () => {
  // Compiles the console once, so no case waits for that.
  await import('../src/router');
}, 30_000);

beforeEach(() => {
  vi.resetModules();
  server = newServer();
  vi.stubGlobal('fetch', fakeFetch);
});

afterEach(async () => {
  if (mounted) {
    const { root, host, client } = mounted;
    await act(async () => root.unmount());
    await settle(1);
    host.remove();
    client.clear();
    mounted = null;
  }
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('the staff page that stops the personal layer', () => {
  it('personal switch page: loading, then the four states in words, with the last reason and its time and no staff id', async () => {
    let answer = () => {};
    server.hold['personalSwitch/get'] = new Promise((resolve) => {
      answer = resolve;
    });
    server.last = { reason: 'A fault in sharing', setBy: 'staff-9', setAt: NOW };
    const { host } = await open();
    expect(page(host).querySelector('[role="status"]')?.textContent).toBe(tx('loading'));
    expect(page(host).querySelectorAll('button')).toHaveLength(0);
    await act(async () => answer());
    await until(() =>
      expect(states(host)).toEqual({
        layout: ALLOWED,
        fields: ALLOWED,
        pages: ALLOWED,
        share: STOPPED,
      }),
    );
    expect(page(host).textContent).toContain('A fault in sharing');
    expect(page(host).querySelector('time')?.dateTime).toBe(NOW);
    expect(page(host).querySelector('time')?.textContent).toMatch(/Dec 25, 2026.*10:20:30.*UTC/);
    expect(page(host).textContent).not.toContain('staff-9');
  });

  it('personal switch page: says that nobody changed it yet, and what a stop means and when it works', async () => {
    const { host } = await open();
    const text = page(host).textContent;
    expect(text).toContain(tx('never'));
    expect(text).toContain('ALL companies');
    expect(text).toContain('Nothing is deleted');
    for (const time of ['within 10 seconds', 'about a minute', 'six minutes']) {
      expect(text).toContain(time);
    }
  });

  it('personal switch page: a failed reading says so and is tried again', async () => {
    server.refuse['personalSwitch/get'] = 'INTERNAL_SERVER_ERROR';
    const { host } = await open();
    expect(alerts(page(host))).toEqual([tx('loadFailed')]);
    expect(page(host).querySelectorAll('[data-part]')).toHaveLength(0);
    server.refuse = {};
    await click(button(page(host), 'Try again'));
    await until(() => expect(page(host).querySelectorAll('[data-part]')).toHaveLength(4));
  });

  it('personal switch page: without jobs.manage it has no entry, says not allowed and asks for nothing', async () => {
    server.me.permissions = ['tenants.read', 'jobs.read'];
    const { host } = await open();
    expect(alerts(page(host))).toEqual([tx('notAllowed')]);
    expect(page(host).querySelectorAll('button')).toHaveLength(0);
    expect(host.querySelector('a[href="/personal-switch"]')).toBeNull();
    expect(host.querySelector('a[href="/operations"]')).not.toBeNull();
    expect(server.sent.filter((s) => s.path.startsWith('personalSwitch/'))).toEqual([]);
  });

  it.each(PARTS)(
    'personal switch page: %s is stopped for all, the other three go as the page shows them',
    async (part) => {
      // Each of the others has a value of its own turn: a swapped pair is seen.
      const values = { layout: true, fields: false, pages: true, share: false, [part]: true };
      server.values = values as Values;
      const { host } = await open();
      await click(rowButton(host, part, true));
      expect(dialog().querySelector('h2')?.textContent).toBe(
        `Stop “${NAMES[part]}” for ALL companies?`,
      );
      await type('  A fault was found  ');
      const read = gets();
      expect(sets()).toEqual([]);
      await click(confirm());
      await until(() => expect(dialogs()).toBe(0));
      expect(sets()).toEqual([{ ...values, [part]: false, reason: 'A fault was found' }]);
      // The state was asked for once more, right before.
      expect(gets()).toBe(read + 1);
      expect(server.sent.slice(-2).map((s) => s.path)).toEqual([
        'personalSwitch/get',
        'personalSwitch/set',
      ]);
      expect(states(host)[part]).toBe(STOPPED);
      expect(page(host).textContent).toContain(tx('done.stop', { part: NAMES[part] }));
      expect(page(host).textContent).toContain('A fault was found');
    },
  );

  it('personal switch page: all four are stopped with one question', async () => {
    const { host } = await open();
    await click(button(host, 'Stop all four'));
    expect(dialog().querySelector('h2')?.textContent).toBe(
      'Stop all four parts for ALL companies?',
    );
    await type('Everything');
    await click(confirm());
    await until(() => expect(dialogs()).toBe(0));
    expect(sets()).toEqual([
      { layout: false, fields: false, pages: false, share: false, reason: 'Everything' },
    ]);
    expect(new Set(Object.values(states(host)))).toEqual(new Set([STOPPED]));
    // Nothing is left to stop; the focus goes to the head of the page, not nowhere.
    expect(button(host, 'Stop all four').disabled).toBe(true);
    expect(document.activeElement).toBe(page(host).querySelector('h1'));
  });

  it('personal switch page: a stopped part is allowed again, and only that one', async () => {
    server.values = { layout: false, fields: true, pages: false, share: false };
    const { host } = await open();
    await click(rowButton(host, 'pages', false));
    expect(dialog().querySelector('h2')?.textContent).toBe(
      'Allow “Own pages” again for ALL companies?',
    );
    await type('Repaired');
    await click(confirm(true));
    await until(() => expect(dialogs()).toBe(0));
    expect(sets()).toEqual([
      { layout: false, fields: true, pages: true, share: false, reason: 'Repaired' },
    ]);
    expect(states(host).pages).toBe(ALLOWED);
    expect(states(host).layout).toBe(STOPPED);
  });

  it('personal switch page: no reason, spaces or two characters keep the confirm button disabled, as the contract has it', async () => {
    const { host } = await open();
    await click(rowButton(host, 'layout', true));
    const values = { layout: true, fields: true, pages: true, share: true };
    for (const reason of ['', '     ', 'ab', '  ab  ', 'abc', ' abc ']) {
      await type(reason);
      const enough = personalSwitchInputSchema.safeParse({ ...values, reason }).success;
      expect(confirm().disabled, `"${reason}"`).toBe(!enough);
      if (!enough) await click(confirm());
    }
    expect(confirm().disabled).toBe(false);
    expect(sets()).toEqual([]);
    expect(gets()).toBe(1);
    const help = document.getElementById(reasonBox().getAttribute('aria-describedby') ?? '');
    expect(help?.textContent).toContain('At least 3 characters');
    // The longest reason too is the contract's.
    const longest = 'x'.repeat(reasonBox().maxLength);
    const fits = (reason: string) =>
      personalSwitchInputSchema.safeParse({ ...values, reason }).success;
    expect([fits(longest), fits(`${longest}x`)]).toEqual([true, false]);
  });

  it('personal switch page: Cancel and Escape close the question, send nothing and give the focus back', async () => {
    const { host } = await open();
    for (const close of [() => click(button(dialog(), 'Cancel')), pressEscape]) {
      const from = rowButton(host, 'fields', true);
      await click(from);
      await type('A good reason');
      await close();
      await until(() => expect(dialogs()).toBe(0));
      await settle();
      expect(document.activeElement).toBe(from);
      // The next question begins empty.
      await click(from);
      expect(reasonBox().value).toBe('');
      await pressEscape();
      await until(() => expect(dialogs()).toBe(0));
    }
    expect(sets()).toEqual([]);
    expect(gets()).toBe(1);
  });

  it('personal switch page: two clicks send one request, and what is on its way cannot be cancelled', async () => {
    const { host } = await open();
    await click(rowButton(host, 'layout', true));
    await type('A good reason');
    let release = () => {};
    server.hold['personalSwitch/set'] = new Promise((resolve) => {
      release = resolve;
    });
    const send = confirm();
    await act(async () => {
      send.click();
      send.click();
    });
    await until(() => expect(sets()).toHaveLength(1));
    expect(button(dialog(), tx('ask.sending')).disabled).toBe(true);
    expect(button(dialog(), 'Cancel').disabled).toBe(true);
    await pressEscape();
    expect(dialogs()).toBe(1);
    expect(states(host).layout).toBe(ALLOWED);
    await act(async () => release());
    await until(() => expect(dialogs()).toBe(0));
    expect(sets()).toHaveLength(1);
    expect(gets()).toBe(2);
  });

  it.each([
    ['personalSwitch/set', 'FORBIDDEN'],
    ['personalSwitch/set', 'NETWORK'],
    ['personalSwitch/get', 'INTERNAL_SERVER_ERROR'],
  ])(
    'personal switch page: %s failing with %s is said in the open question, which keeps the reason',
    async (path, code) => {
      const { host } = await open();
      await click(rowButton(host, 'pages', true));
      await type('A good reason');
      server.refuse[path] = code;
      await click(confirm());
      await until(() => expect(alerts(dialog())).toEqual([tx('ask.failed')]));
      expect(sets()).toHaveLength(path.endsWith('set') ? 1 : 0);
      expect(reasonBox().value).toBe('A good reason');
      expect(states(host).pages).toBe(ALLOWED);
      expect(alerts(page(host))).toEqual([]);
      // Tried again, it goes through.
      server.refuse = {};
      await click(confirm());
      await until(() => expect(dialogs()).toBe(0));
      expect(sets().at(-1)).toEqual({
        layout: true,
        fields: true,
        pages: false,
        share: false,
        reason: 'A good reason',
      });
      expect(states(host).pages).toBe(STOPPED);
    },
  );

  it('personal switch page: after a stop whose answer was lost, Cancel shows what stands now, never the old state', async () => {
    const { host } = await open();
    const from = rowButton(host, 'layout', true);
    await click(from);
    await type('A good reason');
    server.loseAnswer = true;
    await click(confirm());
    await until(() => expect(alerts(dialog())).toEqual([tx('ask.failed')]));
    expect(server.values.layout).toBe(false);
    const read = gets();
    await click(button(dialog(), 'Cancel'));
    await until(() => expect(states(host).layout).toBe(STOPPED));
    expect(gets()).toBe(read + 1);
    expect(sets()).toHaveLength(1);
    expect(page(host).textContent).toContain('A good reason');
    expect(document.activeElement).toBe(rowButton(host, 'layout', false));

    // When that cannot be read either, no state is shown as if it stood.
    await click(rowButton(host, 'layout', false));
    await type('A good reason');
    server.refuse['personalSwitch/get'] = 'NETWORK';
    await click(confirm(true));
    await until(() => expect(alerts(dialog())).toEqual([tx('ask.failed')]));
    await click(button(dialog(), 'Cancel'));
    await until(() => expect(alerts(page(host))).toEqual([tx('loadFailed')]));
    expect(page(host).querySelectorAll('[data-part]')).toHaveLength(0);
    server.refuse = {};
    await click(button(page(host), 'Try again'));
    await until(() => expect(states(host).layout).toBe(STOPPED));
    expect(sets()).toHaveLength(1);
  });

  it('personal switch page: without a connection a stop fails at once and is not sent later', async () => {
    const { host } = await open();
    await click(rowButton(host, 'layout', true));
    await type('A good reason');
    onlineManager.setOnline(false);
    server.refuse['personalSwitch/get'] = 'NETWORK';
    await click(confirm());
    await until(() => expect(alerts(dialog())).toEqual([tx('ask.failed')]));
    await click(button(dialog(), 'Cancel'));
    await until(() => expect(alerts(page(host))).toEqual([tx('loadFailed')]));
    server.refuse = {};
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(sets()).toEqual([]);
    expect(server.values.layout).toBe(true);
  });

  it('personal switch page: a stop a colleague made meanwhile is not lifted: nothing is sent and the new state is shown', async () => {
    const { host } = await open();
    await click(rowButton(host, 'layout', true));
    await type('A good reason');
    server.values = { ...server.values, fields: false };
    server.last = { reason: 'Stopped by a colleague', setBy: 'staff-2', setAt: NOW };
    await click(confirm());
    await until(() => expect(dialogs()).toBe(0));
    expect(sets()).toEqual([]);
    expect(alerts(page(host))).toEqual([tx('changed')]);
    expect(states(host)).toEqual({
      layout: ALLOWED,
      fields: STOPPED,
      pages: ALLOWED,
      share: STOPPED,
    });
    expect(page(host).textContent).toContain('Stopped by a colleague');
  });

  it('personal switch page: every control is named with its part, and page and question say ALL companies', async () => {
    const { host } = await open();
    expect([...page(host).querySelectorAll('button')].map(nameOf)).toEqual([
      'Stop all four',
      'Stop for all companies: Own layout',
      'Stop for all companies: Own fields',
      'Stop for all companies: Own pages',
      'Allow again: Showing own pages to others',
    ]);
    expect(page(host).textContent).toContain('in ALL companies on the platform, not in one');
    const from = rowButton(host, 'fields', true);
    await click(from);
    const named = (attribute: string) =>
      document.getElementById(dialog().getAttribute(attribute) ?? '')?.textContent;
    expect(named('aria-labelledby')).toContain('ALL companies');
    expect(named('aria-describedby')).toContain('ALL companies on the platform, not to one');
    // The focus is in the question, on its first control, which has a label.
    expect(document.activeElement).toBe(reasonBox());
    expect(document.querySelector(`label[for="${reasonBox().id}"]`)?.textContent).toBe('Reason');
    await type('A good reason');
    await click(confirm());
    await until(() => expect(dialogs()).toBe(0));
    await settle();
    // Back on the button of its row, which now allows it again.
    expect(document.activeElement).toBe(rowButton(host, 'fields', false));
  });

  it('personal switch page: opened and left untouched it changes nothing, and a value left out is refused, not read as a stop', async () => {
    const before = structuredClone(server.values);
    const { host, router } = await open();
    await act(async () => router.history.push('/tenants'));
    await until(() => expect(page(host)).toBeNull());
    expect(sets()).toEqual([]);
    expect(server.values).toEqual(before);
    const whole = { ...before, reason: 'A good reason' };
    expect(personalSwitchInputSchema.safeParse(whole).success).toBe(true);
    for (const part of PARTS) {
      const { [part]: _left, ...rest } = whole;
      expect(personalSwitchInputSchema.safeParse(rest).success, part).toBe(false);
    }
  });

  it('personal switch page: another staff member of this browser neither sees nor sends the question of the first', async () => {
    const { host, client } = await open();
    await click(rowButton(host, 'layout', true));
    await type('Typed by the first');
    let release = () => {};
    server.hold['personalSwitch/get'] = new Promise((resolve) => {
      release = resolve;
    });
    await click(confirm());
    expect(gets()).toBe(2);
    // The second signs in while the state is asked for: the first is answered what they saw, so
    // nothing but the session keeps the stop from being sent. What the second is told differs.
    server.me = { ...server.me, staffId: 'staff-2' };
    server.values = { layout: true, fields: false, pages: false, share: false };
    await act(async () => {
      await client.refetchQueries({ queryKey: ['me'] });
    });
    await settle();
    expect(dialogs()).toBe(0);
    expect(document.body.textContent).not.toContain('Typed by the first');
    expect(page(host).querySelectorAll('[data-part]')).toHaveLength(0);
    await act(async () => release());
    await until(() => expect(page(host).querySelectorAll('[data-part]')).toHaveLength(4));
    await settle();
    expect(sets()).toEqual([]);
    expect(states(host)).toEqual({
      layout: ALLOWED,
      fields: STOPPED,
      pages: STOPPED,
      share: STOPPED,
    });
    expect(alerts(page(host))).toEqual([]);
  });

  it('personal switch page: the answer to a save of the first is put into no page of the second', async () => {
    const { host, client } = await open();
    await click(rowButton(host, 'layout', true));
    await type('Typed by the first');
    let release = () => {};
    server.hold['personalSwitch/set'] = new Promise((resolve) => {
      release = resolve;
    });
    await click(confirm());
    await until(() => expect(sets()).toHaveLength(1));
    server.me = { ...server.me, staffId: 'staff-2' };
    await act(async () => {
      await client.refetchQueries({ queryKey: ['me'] });
    });
    await until(() => expect(page(host).querySelectorAll('[data-part]')).toHaveLength(4));
    expect(states(host).layout).toBe(ALLOWED);
    await act(async () => release());
    await settle();
    expect(page(host).textContent).not.toContain('Typed by the first');
    expect(page(host).textContent).not.toContain(tx('done.stop', { part: NAMES.layout }));
    expect(sets()).toHaveLength(1);
  });

  it('personal switch page: the answer to a save of the first does not stop what the second is reading', async () => {
    const { host, client } = await open();
    await click(rowButton(host, 'layout', true));
    await type('Typed by the first');
    let release = () => {};
    server.hold['personalSwitch/set'] = new Promise((resolve) => {
      release = resolve;
    });
    await click(confirm());
    await until(() => expect(sets()).toHaveLength(1));
    let answer = () => {};
    server.hold['personalSwitch/get'] = new Promise((resolve) => {
      answer = resolve;
    });
    const read = gets();
    server.me = { ...server.me, staffId: 'staff-2' };
    await act(async () => {
      await client.refetchQueries({ queryKey: ['me'] });
    });
    await until(() => expect(gets()).toBe(read + 1));
    await act(async () => release());
    await settle();
    await act(async () => answer());
    await until(() => expect(page(host).querySelectorAll('[data-part]')).toHaveLength(4));
    expect(gets()).toBe(read + 1);
  });

  it('personal switch page: its menu label holds no other entry’s label, none holds it, and so for every entry of the menu', async () => {
    // Every permission of the staff contract, so that the menu draws every entry it has.
    server.me.permissions = [
      ...new Set(
        contractToJson(adminContract).procedures.flatMap(
          (p) => (p.meta as { permission?: string } | undefined)?.permission ?? [],
        ),
      ),
    ];
    const { host } = await open();
    const links = [...host.querySelectorAll('[data-slot="sidebar"] a[href]')];
    // All of them: those `shell.tsx` writes itself and those of `care/nav.ts`.
    const { careNav } = await import('../src/views/care/nav');
    const shell = readFileSync('apps/admin/src/views/shell.tsx', 'utf8');
    expect(links).toHaveLength((shell.match(/href: '\//g)?.length ?? 0) + careNav.length);
    const mine = links.filter((a) => a.getAttribute('href') === '/personal-switch');
    expect(mine.map((a) => a.textContent)).toEqual([i18n.t('admin:personalSwitch.nav')]);
    // The words each entry can carry; an entry of `care/nav.ts` also with its number.
    const words = links.map((a) => {
      const countKey = careNav.find(({ to }) => to === a.getAttribute('href'))?.countKey;
      const counted = countKey ? [1, 3].map((count) => i18n.t(`admin:${countKey}`, { count })) : [];
      return [a.textContent ?? '', ...counted].map((label) => label.toLowerCase());
    });
    expect(words.flat()).not.toContain('');
    const clashes = words.flatMap((own, i) =>
      words.flatMap((others, j) =>
        i === j
          ? []
          : own.flatMap((a) => others.filter((b) => a.includes(b)).map((b) => `${a} holds ${b}`)),
      ),
    );
    expect(clashes).toEqual([]);
  });
});
