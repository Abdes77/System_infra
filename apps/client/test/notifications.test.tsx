// `/inbox` (TUI01S19): the member's notifications, in the real app with its router and shell. The
// API is a fake that keeps the rows, so a reading after a change answers what was written.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Row {
  id: string;
  kind: string;
  createdAt: string;
  readAt: string | null;
  actor: { id: string; name: string } | null;
  title: string;
  body: string | null;
  typeId: string | null;
  recordId: string | null;
  link: string | null;
}

type Wait = ((name: string, input: unknown) => Promise<void> | undefined) | undefined;

const fake = vi.hoisted(() => ({
  rows: [] as unknown[],
  feature: true,
  /** While set, `notifications.list` fails with it; `''` is a failure of the connection. */
  listError: undefined as string | undefined,
  changeError: false,
  /** Without a connection every call fails, without a code. */
  away: false,
  /** What a call waits for before the server hears it, and before its answer arrives. */
  sent: undefined as Wait,
  answered: undefined as Wait,
  calls: [] as { name: string; input: unknown }[],
  pages: [] as unknown[],
}));

const rows = () => fake.rows as Row[];
const unread = () => Math.min(100, rows().filter((r) => !r.readAt).length);

function answer(name: string, input: Record<string, unknown> = {}): unknown {
  switch (name) {
    case 'me.get':
      return {
        user: { id: 'u1', email: 'a@b.c', name: 'A' },
        tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
        roles: [],
        grants: {},
        features: fake.feature ? ['core', 'notifications.inbox'] : ['core'],
        permissionsVersion: 1,
        configVersion: 1,
        billingAlert: null,
        locked: false,
        support: null,
        ...(fake.feature ? { inbox: { unread: unread() } } : {}),
        shell: {
          user: [],
          settings: [],
          ask: false,
          menu: fake.feature
            ? [{ key: 'notifications', labelKey: 'notifications:menu', to: '/inbox' }]
            : [],
          numbers:
            fake.feature && unread() > 0
              ? [{ key: 'notifications', count: unread(), textKey: 'notifications:unread' }]
              : [],
        },
      };
    case 'config.resolved':
      return {
        version: 1,
        config: {
          recordTypes: [],
          navigation: [],
          pages: fake.pages,
          roles: [],
          heldRoleIds: [],
          grants: {},
        },
      };
    case 'branding.get':
      return { name: 'Acme', logoUrl: null };
    case 'notifications.list': {
      if (fake.listError !== undefined) {
        throw Object.assign(new Error('list'), fake.listError ? { code: fake.listError } : {});
      }
      const listed = rows().filter((r) => input.filter !== 'unread' || !r.readAt);
      const from = input.cursor ? listed.findIndex((r) => r.id === input.cursor) + 1 : 0;
      const items = listed.slice(from, from + Number(input.limit));
      const more = from + items.length < listed.length;
      return structuredClone({
        items,
        nextCursor: more ? (items.at(-1) as Row).id : null,
        unread: unread(),
      });
    }
    case 'notifications.markRead':
    case 'notifications.archive': {
      if (fake.changeError) throw Object.assign(new Error('change'), { code: 'INTERNAL' });
      const ids = (input.ids as string[] | undefined) ?? rows().map((r) => r.id);
      if (name === 'notifications.archive') {
        fake.rows = rows().filter((r) => !ids.includes(r.id));
      } else {
        for (const row of rows()) {
          if (ids.includes(row.id)) row.readAt = input.read ? '2026-12-30T10:00:00.000Z' : null;
        }
      }
      return { changed: ids.length };
    }
    default:
      throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
  }
}

vi.mock('@orpc/client', () => {
  const group = (groupName: string) =>
    new Proxy(
      {},
      {
        get: (_, procedure) =>
          typeof procedure === 'string'
            ? async (input?: Record<string, unknown>) => {
                const name = `${groupName}.${procedure}`;
                fake.calls.push({ name, input });
                await new Promise((resolve) => setTimeout(resolve, 0));
                await fake.sent?.(name, input);
                if (fake.away) throw new TypeError('Failed to fetch');
                const given = answer(name, input);
                await fake.answered?.(name, input);
                return given;
              }
            : undefined,
      },
    );
  return {
    createORPCClient: () =>
      new Proxy(
        {},
        { get: (_, n) => (typeof n === 'string' && n !== 'then' ? group(n) : undefined) },
      ),
  };
});
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));

const idOf = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** Row `n`; a lower number is newer. */
const row = (n: number, more: Partial<Row> = {}): Row => ({
  id: idOf(n),
  kind: 'comment.mention',
  createdAt: new Date(Date.UTC(2026, 11, 29) - n * 60_000).toISOString(),
  readAt: null,
  actor: { id: 'u2', name: 'Berta' },
  title: `Notification ${n}`,
  body: null,
  typeId: null,
  recordId: null,
  link: null,
  ...more,
});
const many = (count: number) => Array.from({ length: count }, (_, i) => row(i + 1));

const PAGE = {
  id: 'contact',
  key: 'contact',
  title: { en: 'Contact' },
  params: [{ name: 'id' }],
  root: [{ type: 'detail', settings: { typeId: 'T', recordId: { var: 'page.id' } } }],
};

let mounted: { root: Root; host: HTMLElement } | null = null;

async function settle(n = 25): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function mountApp(path: string) {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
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
  const $ = <E extends HTMLElement = HTMLElement>(selector: string) =>
    host.querySelector<E>(selector);
  const lines = () => [...host.querySelectorAll<HTMLElement>('[data-notification]')];
  const line = (n: number) => $(`[data-notification="${idOf(n)}"]`);
  const click = async (element: Element | null | undefined) => {
    expect(element).toBeTruthy();
    await act(async () => (element as HTMLElement).click());
    await settle();
  };
  const button = (within: HTMLElement | null, text: string) =>
    [...(within?.querySelectorAll('button') ?? [])].find((b) => b.textContent === text);
  const badge = () => $('[data-slot="nav-badge"]')?.textContent ?? '';
  const at = () => `${router.state.location.pathname}${router.state.location.searchStr}`;
  return { host, router, queryClient, $, lines, line, click, button, badge, at };
}

/** A promise and what lets it go. */
function gate() {
  let open = () => {};
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

const listCalls = () => fake.calls.filter((c) => c.name === 'notifications.list');
const writes = () =>
  fake.calls.filter((c) => /notifications\.(markRead|archive)/.test(c.name)).map((c) => c.input);

compileAppFirst(() => import('../src/screens/inbox.tsx'));

beforeEach(() => {
  vi.resetModules();
  Object.assign(fake, {
    rows: [],
    feature: true,
    listError: undefined,
    changeError: false,
    away: false,
    sent: undefined,
    answered: undefined,
    calls: [],
    pages: [PAGE],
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
    const { root, host } = mounted;
    await act(async () => root.unmount());
    host.remove();
    mounted = null;
  }
  document.body.replaceChildren();
  // A chunk still loading would meet the next app's `api.ts` after `vi.resetModules`.
  await vi.dynamicImportSettled();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('the page', () => {
  it('lists newest first, 25 at a time, with who, when and what is unread in words', async () => {
    fake.rows = [
      row(1, { body: 'Please look.' }),
      row(2, { readAt: row(2).createdAt, actor: null }),
    ];
    fake.rows.push(...many(30).slice(2));
    const app = await mountApp('/inbox');
    expect(app.$('h1')?.textContent).toBe('Notifications');
    expect(app.lines()).toHaveLength(25);
    expect(app.lines()[0]?.textContent).toContain('Notification 1');
    expect(app.lines()[0]?.textContent).toContain('Please look.');
    expect(app.lines()[0]?.textContent).toContain('Berta');
    expect(app.lines()[0]?.querySelector('time')?.textContent).toMatch(/2026/);
    expect(app.lines()[0]?.textContent).toContain('Unread');
    expect(app.line(2)?.textContent).not.toMatch(/Unread|Berta/);
    expect(listCalls()[0]?.input).toEqual({ filter: 'all', limit: 25 });
    await app.click(app.$('[data-action="more"]'));
    expect(app.lines()).toHaveLength(30);
    expect(app.$('[data-action="more"]')).toBeNull();
  });

  it('shows the unread ones alone under "Unread"', async () => {
    fake.rows = [row(1), row(2, { readAt: row(2).createdAt })];
    const app = await mountApp('/inbox');
    await app.click(app.$('[data-filter="unread"]'));
    expect(app.lines()).toHaveLength(1);
    expect(app.$('[data-filter="unread"]')?.getAttribute('aria-pressed')).toBe('true');
    await app.click(app.$('[data-filter="all"]'));
    expect(app.lines()).toHaveLength(2);
  });

  it('draws a title and a body as text', async () => {
    const hostile = '<img src=x onerror="window.broken=1"><script>1</script>';
    fake.rows = [row(1, { title: hostile, body: hostile })];
    const app = await mountApp('/inbox');
    expect(app.line(1)?.textContent).toContain(hostile);
    expect(app.line(1)?.querySelector('img, script')).toBeNull();
  });
});

describe('opening a line', () => {
  it('marks it read and goes to its record, and the number falls', async () => {
    fake.rows = [row(1, { typeId: 'T', recordId: 'R', link: '/settings' }), row(2)];
    const app = await mountApp('/inbox');
    expect(app.badge()).toBe('2');
    const link = app.line(1)?.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/p/contact?id=R');
    await app.click(link);
    expect(app.at()).toBe('/p/contact?id=R');
    expect(writes()).toEqual([{ ids: [idOf(1)], read: true }]);
    expect(app.badge()).toBe('1');
  });

  it('follows a link of this address', async () => {
    fake.rows = [row(1, { link: '/inbox?from=link' })];
    const app = await mountApp('/inbox');
    await app.click(app.line(1)?.querySelector('a'));
    expect(app.at()).toBe('/inbox?from=link');
    expect(writes()).toEqual([{ ids: [idOf(1)], read: true }]);
  });

  it('marks it read when it opens in a tab of its own, and stays', async () => {
    fake.rows = [row(1, { typeId: 'T', recordId: 'R' }), row(2, { typeId: 'T', recordId: 'S' })];
    const app = await mountApp('/inbox');
    // The browser opens the tab itself: the click is not taken from it.
    const press = async (n: number, type: string, init: MouseEventInit) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
      let taken: boolean | undefined;
      const seen = (e: Event) => {
        taken = e.defaultPrevented;
        e.preventDefault();
      };
      window.addEventListener(type, seen, { once: true });
      await act(async () => void app.line(n)?.querySelector('a')?.dispatchEvent(event));
      await settle();
      expect(taken).toBe(false);
    };
    await press(1, 'click', { ctrlKey: true });
    await press(2, 'auxclick', { button: 1 });
    expect(app.at()).toBe('/inbox');
    expect(writes()).toEqual([
      { ids: [idOf(1)], read: true },
      { ids: [idOf(2)], read: true },
    ]);
    expect(app.badge()).toBe('');
  });

  it('only marks read when the link leads elsewhere or there is none', async () => {
    fake.rows = [
      row(1, { link: 'https://evil.example/x' }),
      row(2, { link: '//evil.example/x' }),
      row(3),
    ];
    const app = await mountApp('/inbox');
    for (const n of [1, 2, 3]) {
      expect(app.line(n)?.querySelector('a')).toBeNull();
      await app.click(app.button(app.line(n), `Notification ${n}`));
    }
    expect(app.at()).toBe('/inbox');
    expect(writes()).toHaveLength(3);
    expect(app.badge()).toBe('');
  });
});

describe('the actions', () => {
  it('marks as read and unread, archives one and marks all, and the number follows', async () => {
    fake.rows = [row(1), row(2), row(3)];
    const app = await mountApp('/inbox');
    await app.click(app.button(app.line(1), 'Mark as read'));
    expect(app.badge()).toBe('2');
    await app.click(app.button(app.line(1), 'Mark as unread'));
    expect(app.badge()).toBe('3');
    await app.click(app.button(app.line(2), 'Archive'));
    expect(app.line(2)).toBeNull();
    expect(app.badge()).toBe('2');
    await app.click(app.$('[data-action="read-all"]'));
    expect(app.badge()).toBe('');
    expect(app.lines().filter((l) => l.dataset.unread)).toHaveLength(0);
    expect(app.$<HTMLButtonElement>('[data-action="read-all"]')?.disabled).toBe(true);
    expect(writes()).toEqual([
      { ids: [idOf(1)], read: true },
      { ids: [idOf(1)], read: false },
      { ids: [idOf(2)] },
      { all: true, read: true },
    ]);
    // The number changed by what the page did: the list was not read again for it.
    expect(listCalls()).toHaveLength(1);
  });

  it('shows the number before the write is answered', async () => {
    fake.rows = [row(1), row(2)];
    const app = await mountApp('/inbox');
    await act(async () => app.button(app.line(1), 'Mark as read')?.click());
    expect(app.queryClient.getQueryData<{ inbox: { unread: number } }>(['me'])?.inbox.unread).toBe(
      1,
    );
    await settle();
  });

  it('says that a change did not work and shows what the server has', async () => {
    fake.rows = [row(1)];
    fake.changeError = true;
    const app = await mountApp('/inbox');
    await app.click(app.button(app.line(1), 'Archive'));
    expect(app.$('[data-slot="notification-change-failed"]')).not.toBeNull();
    expect(app.line(1)).not.toBeNull();
    expect(app.badge()).toBe('1');
  });
});

describe('a change beside a reading', () => {
  it('reads the list again when the change came before its first answer', async () => {
    fake.rows = [row(1), row(2)];
    const first = gate();
    fake.answered = (name) => (name === 'notifications.list' ? first.wait : undefined);
    const app = await mountApp('/inbox');
    expect(app.lines()).toHaveLength(0);
    await app.click(app.$('[data-action="read-all"]'));
    fake.answered = undefined;
    first.open();
    await settle();
    expect(app.lines()).toHaveLength(2);
    expect(app.lines().filter((l) => l.dataset.unread)).toHaveLength(0);
  });

  it('keeps the number when an older answer arrives after the change', async () => {
    fake.rows = [row(1), row(2)];
    const app = await mountApp('/inbox');
    const older = gate();
    const write = gate();
    fake.answered = (name) => (name === 'me.get' ? older.wait : undefined);
    fake.sent = (name) => (name === 'notifications.markRead' ? write.wait : undefined);
    await act(async () => {
      void app.queryClient.refetchQueries({ queryKey: ['me'] });
    });
    await settle();
    await app.click(app.button(app.line(1), 'Mark as read'));
    older.open();
    await settle();
    expect(app.badge()).toBe('1');
    expect(app.line(1)?.dataset.unread).toBeUndefined();
    write.open();
    await settle();
    expect(app.badge()).toBe('1');
  });

  it('does not bring back a line whose change is still under way', async () => {
    fake.rows = [row(1), row(2), row(3)];
    const app = await mountApp('/inbox');
    const second = gate();
    fake.sent = (name, input) =>
      name === 'notifications.markRead' && (input as { ids: string[] }).ids[0] === idOf(2)
        ? second.wait
        : undefined;
    await act(async () => app.button(app.line(2), 'Mark as read')?.click());
    await app.click(app.button(app.line(1), 'Mark as read'));
    expect(app.badge()).toBe('1');
    expect(app.line(2)?.dataset.unread).toBeUndefined();
    second.open();
    await settle();
    expect(app.badge()).toBe('1');
  });

  it('takes a change back that was made without a connection', async () => {
    fake.rows = [row(1), row(2)];
    const app = await mountApp('/inbox');
    fake.away = true;
    await app.click(app.button(app.line(1), 'Archive'));
    expect(app.$('[data-slot="notification-change-failed"]')).not.toBeNull();
    expect(app.$('[data-slot="notifications-problem"]')?.textContent).toContain(
      'You have no connection.',
    );
    expect(app.lines()).toHaveLength(2);
    expect(app.badge()).toBe('2');
  });
});

describe('reading again', () => {
  it('reads on focus and when the number in the menu changes', async () => {
    fake.rows = [row(2)];
    const app = await mountApp('/inbox');
    fake.rows = [row(1), row(2)];
    await act(async () => app.queryClient.refetchQueries({ queryKey: ['me'] }));
    await settle();
    expect(app.lines()).toHaveLength(2);
    fake.rows = [row(1, { title: 'Changed' }), row(2)];
    const { focusManager } = await import('@tanstack/react-query');
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await settle();
    expect(app.line(1)?.textContent).toContain('Changed');
  });
});

describe('the line the address names', () => {
  it('is marked, scrolled to, read, and leaves the address', async () => {
    const scrolled = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrolled;
    fake.rows = [row(1), row(2)];
    const app = await mountApp(`/inbox?n=${idOf(2).toUpperCase()}`);
    expect(app.line(2)?.dataset.marked).toBe('true');
    expect(scrolled).toHaveBeenCalled();
    expect(writes()).toEqual([{ ids: [idOf(2)], read: true }]);
    expect(app.at()).toBe('/inbox');
    expect(app.badge()).toBe('1');
  });

  it('is found on a later page', async () => {
    fake.rows = many(120);
    const app = await mountApp(`/inbox?n=${idOf(90)}`);
    expect(app.line(90)?.dataset.marked).toBe('true');
    expect(listCalls()).toHaveLength(4);
    expect(app.at()).toBe('/inbox');
  });

  it('is said to be gone after three further pages', async () => {
    fake.rows = many(130);
    const app = await mountApp(`/inbox?n=${idOf(110)}`);
    expect(app.$('[data-slot="notification-gone"]')?.textContent).toBe(
      'This notification is no longer here.',
    );
    expect(listCalls()).toHaveLength(4);
    expect(writes()).toEqual([]);
    expect(app.at()).toBe('/inbox');
  });

  it('is looked for in a new reading when the address names it on the open page', async () => {
    fake.rows = [row(2)];
    const app = await mountApp('/inbox');
    fake.rows = [row(1), row(2)];
    await act(async () => app.router.history.push(`/inbox?n=${idOf(1)}`));
    await settle();
    expect(app.line(1)?.dataset.marked).toBe('true');
    expect(app.$('[data-slot="notification-gone"]')).toBeNull();
  });

  it('is still looked for when a change crosses that reading', async () => {
    fake.rows = [row(2), row(3)];
    const app = await mountApp('/inbox');
    fake.rows = [row(1), ...rows()];
    const reading = gate();
    fake.answered = (name) => (name === 'notifications.list' ? reading.wait : undefined);
    await act(async () => app.router.history.push(`/inbox?n=${idOf(1)}`));
    await settle();
    await app.click(app.button(app.line(3), 'Mark as read'));
    fake.answered = undefined;
    reading.open();
    await settle();
    expect(app.$('[data-slot="notification-gone"]')).toBeNull();
    expect(app.line(1)?.dataset.marked).toBe('true');
    expect(app.line(3)?.dataset.unread).toBeUndefined();
    expect(app.badge()).toBe('1');
  });

  it('ignores a wrong value', async () => {
    fake.rows = [row(1)];
    const app = await mountApp('/inbox?n=nonsense');
    expect(app.lines()).toHaveLength(1);
    expect(app.$('[data-slot="notification-gone"]')).toBeNull();
    expect(writes()).toEqual([]);
  });
});

describe('the states', () => {
  it('has a sentence for an empty list', async () => {
    const app = await mountApp('/inbox');
    expect(app.$('[data-slot="notifications-empty"]')?.textContent).toBe(
      'You have no notifications.',
    );
    await app.click(app.$('[data-filter="unread"]'));
    expect(app.$('[data-slot="notifications-empty"]')?.textContent).toBe(
      'You have nothing unread.',
    );
  });

  it('has a sentence for a failed reading, and reads again when asked', async () => {
    fake.listError = 'INTERNAL';
    const app = await mountApp('/inbox');
    const problem = () => app.$('[data-slot="notifications-problem"]');
    expect(problem()?.textContent).toContain('Your notifications could not be loaded.');
    fake.listError = undefined;
    fake.rows = [row(1)];
    await app.click(app.button(problem(), 'Try again'));
    expect(problem()).toBeNull();
    expect(app.lines()).toHaveLength(1);
  });

  it('has a sentence for no connection', async () => {
    fake.listError = '';
    const app = await mountApp('/inbox');
    expect(app.$('[data-slot="notifications-problem"]')?.textContent).toContain(
      'You have no connection.',
    );
  });

  it('is not found without the feature', async () => {
    fake.feature = false;
    const app = await mountApp('/inbox');
    expect(app.$('h1')?.textContent).not.toBe('Notifications');
    expect(app.host.textContent).toContain('Page not found');
    expect(listCalls()).toHaveLength(0);
  });
});
