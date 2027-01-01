// The page behind a public link (QU23.20 to QU23.23), with the app's real modules, runtime and blocks
// and the server answered here: what it draws and asks, each state it can be in, another link in the
// same tab, its end, and that the secret goes nowhere but into the link's own header.
import type { BlockNode, ResolvedConfig, ResolvedField, ResolvedPage } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepListeners, openInTab, TOKEN_A, TOKEN_B } from './link-support';
import {
  answer,
  BOOTSTRAP,
  buttonOf,
  catalogOf,
  configOf,
  isBootstrap,
  meOf,
  mountPortal,
  pathOf,
  press,
  refusal,
  SERVER_TEXT,
  settle,
  stubFetch,
  unmountPortal,
} from './support';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const id = (n: number) => `0190b7d1-0000-7000-8000-${String(n).padStart(12, '0')}`;
const QUOTE = id(1);
const NUMBER = id(11);
const DAYS = id(12);
const PLAN = id(13);
const PAGE = id(31);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const KEY = 'erp.portal.link';

const field = (fieldId: string, type: string, name: string, more: object = {}) =>
  ({
    id: fieldId,
    key: `f${fieldId.slice(-2)}`,
    typeId: QUOTE,
    type,
    name: { en: name },
    order: 1,
    readonly: false,
    ...more,
  }) as ResolvedField;
const no = { allow: false } as const;

/** The configuration of a link: one page, no menu, one type. */
const CONFIG = configOf({
  recordTypes: [
    {
      id: QUOTE,
      key: 'quote',
      name: { en: 'Quote' },
      pluralName: { en: 'Quotes' },
      storage: 'json',
      labelFieldId: NUMBER,
      fields: [
        field(NUMBER, 'text', 'Number'),
        field(DAYS, 'number', 'Days left', { readonly: true, computed: { formula: '' } }),
        field(PLAN, 'attachment', 'Plans'),
      ],
      access: { read: { allow: true }, create: no, update: no, delete: no },
    },
  ] as unknown as ResolvedConfig['recordTypes'],
  pages: [
    {
      id: PAGE,
      key: 'quote',
      title: { en: 'Your quote' },
      params: [{ name: 'quote', type: 'id', required: true }],
      vars: [],
      root: {
        id: id(41),
        type: 'detail',
        v: 1,
        settings: {
          typeId: QUOTE,
          recordId: { var: 'page.quote' },
          sections: [{ fields: [NUMBER, DAYS, PLAN] }],
        },
      } as BlockNode,
    } as unknown as ResolvedPage,
  ],
});

const at = '2030-01-01T00:00:00.000Z';
const quoteOf = (recordId: string, number: string, files: string[] = []) => ({
  id: recordId,
  typeId: QUOTE,
  ownerId: null,
  createdAt: at,
  createdBy: null,
  updatedAt: at,
  updatedBy: null,
  version: 1,
  values: { [NUMBER]: number, ...(files.length > 0 ? { [PLAN]: files } : {}) },
});

type Reply = (request: Request) => Response | Promise<Response>;

/** The server of two links, each to a quote of its own; a test replaces what it answers. */
function linkServer() {
  const links: Record<string, { n: number; number: string; expiresAt: string }> = {
    [TOKEN_A]: { n: 21, number: 'Q-7', expiresAt: new Date(Date.now() + 9 * DAY).toISOString() },
    [TOKEN_B]: { n: 22, number: 'Q-8', expiresAt: new Date(Date.now() + 5 * DAY).toISOString() },
  };
  const linkOf = (request: Request) => links[request.headers.get('x-portal-link') ?? ''];
  const missing = () => refusal(404, 'NOT_FOUND');
  const server = {
    links,
    /** The files of the quotes. */
    files: [] as string[],
    bootstrap: (() => Response.json(BOOTSTRAP)) as Reply,
    replies: {
      'portal/linkOpen': (request) => {
        const link = linkOf(request);
        if (!link) return missing();
        const { n, expiresAt } = link;
        const recordId = id(n);
        return answer({
          link: {
            id: id(50 + n),
            expiresAt,
            typeId: QUOTE,
            recordId,
            pageId: PAGE,
            paramName: 'quote',
          },
        });
      },
      'portal/me': (request) => {
        const link = linkOf(request);
        if (!link) return missing();
        const { n, number, expiresAt } = link;
        return answer({
          ...meOf(),
          portalUser: null,
          link: { id: id(50 + n), expiresAt },
          record: { typeId: QUOTE, id: id(n), label: number },
        });
      },
      'portal/config': () => answer(CONFIG),
      'portal/records/get': (request) => {
        const link = linkOf(request);
        return link ? answer(quoteOf(id(link.n), link.number, server.files)) : missing();
      },
      'portal/records/labels': () => answer({}),
      'portal/records/computed': (request) => {
        const link = linkOf(request);
        return answer({ [id(link?.n ?? 0)]: { [DAYS]: { value: 12, partial: false } } });
      },
    } as Record<string, Reply>,
    requests: [] as Request[],
    /** Every address the window had at a request. */
    addresses: [] as string[],
    /** The procedures asked since `requests` was emptied. */
    asked: () => server.requests.map((r) => pathOf(r).replace('rpc/portal/', '')),
    count: (name: string) => server.asked().filter((asked) => asked === name).length,
  };
  server.requests = stubFetch((request) => {
    server.addresses.push(window.location.href);
    if (isBootstrap(request)) return server.bootstrap(request);
    const reply = server.replies[pathOf(request).replace('rpc/', '')];
    if (!reply) throw new Error(`the test has no answer for ${pathOf(request)}`);
    return reply(request);
  });
  return server;
}

const shown = (): string => document.body.textContent ?? '';
const heading = () => document.querySelector('h1')?.textContent;
const until = async (done: () => boolean): Promise<void> => {
  for (let k = 0; k < 200 && !done(); k++) await settle(2);
  if (!done()) throw new Error(`never happened; on the page: ${shown()}`);
};
const says = (text: string) => until(() => shown().includes(text));
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const comeBack = () =>
  act(async () => void document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
const kept = () => sessionStorage.getItem(KEY);
const dateOf = (iso: string) =>
  new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

const CLOSED =
  'It may have ended, or the company has closed it for now. Ask whoever sent it for a new one, or try again later.';
const AT_L = `${window.location.origin}/l`;

let server: ReturnType<typeof linkServer>;
let dropListeners = () => {};
const consoles: ReturnType<typeof vi.spyOn>[] = [];

/** The page is loaded at `path`; what was on screen before goes, as with a page that is left. */
async function load(path: string): Promise<Awaited<ReturnType<typeof mountPortal>>> {
  await unmountPortal();
  dropListeners();
  dropListeners = keepListeners();
  return mountPortal(path);
}

beforeAll(async () => {
  const drop = keepListeners();
  stubFetch(() => refusal(404, 'NOT_FOUND'));
  const { registry } = await import('../src/registry');
  await Promise.all(registry.list().map((block) => block.component()));
  await import('../src/link-page');
  drop();
  vi.unstubAllGlobals();
}, 120_000);

beforeEach(() => {
  sessionStorage.clear();
  consoles.length = 0;
  for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const)
    consoles.push(vi.spyOn(console, name).mockImplementation(() => {}));
  server = linkServer();
});

afterEach(async () => {
  const text = shown();
  const written = consoles
    .flatMap((spy) => spy.mock.calls.flat())
    .map((said) => (said instanceof Error ? `${said.stack} ${JSON.stringify(said)}` : String(said)))
    .join('\n');
  vi.useRealTimers();
  await unmountPortal();
  dropListeners();
  dropListeners = () => {};
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  const everywhere = [
    text,
    document.documentElement.outerHTML,
    written,
    ...server.addresses,
    ...server.requests.map((request) => request.url),
    JSON.stringify(window.history.state),
    JSON.stringify(localStorage),
    document.cookie,
  ].join('\n');
  expect(text).not.toContain(SERVER_TEXT);
  for (const token of [TOKEN_A, TOKEN_B]) expect(everywhere).not.toContain(token);
  expect(Object.keys(sessionStorage).filter((key) => key !== KEY)).toEqual([]);
});

describe('an open link', () => {
  it('shows its record on the page of the company, with its end, and nothing of a frame', async () => {
    const { router } = await load(`/l#${TOKEN_A}`);
    await says('Q-7');
    expect(heading()).toBe('Your quote');
    expect(shown()).toContain('Acme Trading');
    const { expiresAt } = server.links[TOKEN_A] as { expiresAt: string };
    expect(document.querySelector('[data-slot="link-until"]')?.textContent).toBe(
      `Can be opened until ${dateOf(expiresAt)}`,
    );
    expect(document.title).toBe('Acme Trading');
    expect(document.querySelector('nav, [data-slot="user-menu"], [data-slot="app-shell"]')).toBe(
      null,
    );
    expect(window.location.href).toBe(AT_L);
    expect(router.state.location.href).toBe('/l');
    // Each is asked once, in the order the page needs them.
    expect(server.asked().filter((name) => !name.startsWith('records/labels'))).toEqual([
      'portal/bootstrap',
      'linkOpen',
      'config',
      'me',
      'records/get',
      'records/computed',
    ]);
  });

  it('has taken the token out of the address before a request and before the router', async () => {
    const replaced = vi.spyOn(window.history, 'replaceState');
    dropListeners();
    dropListeners = keepListeners();
    vi.resetModules();
    window.history.pushState(null, '', `/l#${TOKEN_A}`);
    const host = document.createElement('div');
    host.id = 'root';
    document.body.append(host);
    const portal = fetch;
    vi.stubGlobal('fetch', async (input: string | Request, init?: RequestInit) =>
      String(input).startsWith('/locales/')
        ? Response.json(catalogOf('en'))
        : portal(input as Request, init),
    );
    await act(async () => void (await import('../src/main')));
    await says('Q-7');
    // The router writes into the address as soon as it is made.
    expect(replaced.mock.calls.length).toBeGreaterThan(1);
    expect(replaced.mock.calls[0]?.[2]).toBe('/l');
    expect(new Set(server.addresses)).toEqual(new Set([AT_L]));
    const { router } = await import('../src/router');
    expect(router.state.location.hash).toBe('');
    host.remove();
  });

  it('sends its token with every call of its client, and only to its own address', async () => {
    await load(`/l#${TOKEN_A}`);
    await says('Q-7');
    const calls = server.requests.filter((request) => !isBootstrap(request));
    expect(calls.length).toBeGreaterThan(4);
    for (const call of calls) {
      expect(call.headers.get('x-portal-link')).toBe(TOKEN_A);
      expect(new URL(call.url).origin).toBe(window.location.origin);
    }
    for (const call of server.requests.filter(isBootstrap))
      expect(call.headers.has('x-portal-link')).toBe(false);
  });

  it('leaves the session of the tab alone, whose calls never carry it', async () => {
    const { portalApi, queryClient } = await load(`/l#${TOKEN_A}`);
    await says('Q-7');
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    server.requests.length = 0;
    await portalApi.portal.config();
    expect(server.requests[0]?.headers.has('x-portal-link')).toBe(false);
    // The signed-in pages of the same tab, with the link still held.
    server.replies['portal/me'] = () => answer(meOf());
    server.replies['portal/config'] = () => answer(configOf());
    server.requests.length = 0;
    await load('/');
    await says('Hello, Anna Alpha');
    expect(kept()).toContain(TOKEN_A);
    expect(server.count('me')).toBe(1);
    for (const call of server.requests) expect(call.headers.has('x-portal-link')).toBe(false);
  });

  it('has the token in no key of a cache', async () => {
    const { QueryCache } = await import('@tanstack/react-query');
    const built = vi.spyOn(QueryCache.prototype, 'build');
    await load(`/l#${TOKEN_A}`);
    await says('Q-7');
    const keys = built.mock.calls.map(([, options]) => JSON.stringify(options.queryKey));
    expect(keys.some((key) => key.includes('records'))).toBe(true);
    expect(keys.join()).not.toContain(TOKEN_A);
  });

  it('opens after a reload, without the link in the address', async () => {
    await load(`/l#${TOKEN_A}`);
    await says('Q-7');
    await load('/l');
    await says('Q-7');
    expect(window.location.href).toBe(AT_L);
  });

  it('opens where the browser refuses the storage', async () => {
    vi.stubGlobal(
      'sessionStorage',
      new Proxy({} as Storage, {
        get() {
          throw new DOMException('refused', 'SecurityError');
        },
      }),
    );
    await load(`/l#${TOKEN_A}`);
    await says('Q-7');
    vi.unstubAllGlobals();
    expect(kept()).toBeNull();
  });

  it('follows the runtime within its page only, and never in the address', async () => {
    const seen: { navigate?: (href: string) => void; href?: () => string } = {};
    vi.doMock('@erp/runtime', async (original) => {
      const runtime = await original<typeof import('@erp/runtime')>();
      return {
        ...runtime,
        AppRuntime: (props: Parameters<typeof runtime.AppRuntime>[0]) => {
          seen.navigate = props.navigate as (href: string) => void;
          seen.href = () => props.location as string;
          return null;
        },
      };
    });
    try {
      await load(`/l#${TOKEN_A}`);
      await until(() => seen.href !== undefined);
      const first = `/p/${PAGE}?quote=${id(21)}`;
      expect(seen.href?.()).toBe(first);
      const entries = window.history.length;
      for (const href of [
        '/',
        '/profile',
        '/signin',
        `/p/${id(32)}`,
        'mailto:a@b.test',
        'http://',
        `https://evil.test/p/${PAGE}`,
        `//evil.test/p/${PAGE}`,
        `javascript:/p/${PAGE}`,
      ])
        await act(async () => seen.navigate?.(href));
      expect(seen.href?.()).toBe(first);
      await act(async () => seen.navigate?.(`${first}&drawer=x`));
      expect(seen.href?.()).toBe(`${first}&drawer=x`);
      expect(window.location.href).toBe(AT_L);
      expect(window.history.length).toBe(entries);
    } finally {
      vi.doUnmock('@erp/runtime');
    }
  });
});

describe('a link that is not open', () => {
  it('waits without a word, then says that it loads', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server.replies['portal/linkOpen'] = () => new Promise(() => {});
    await load(`/l#${TOKEN_A}`);
    await pass(1000);
    expect(document.querySelector('main [role="status"]')?.textContent).toBe('Loading…');
    expect(document.querySelector('h1')).toBeNull();
  });

  it('without a token asks for nothing and says what to do', async () => {
    await load('/l');
    expect(heading()).toBe('Open the link you were sent again');
    expect(server.asked()).toEqual(['portal/bootstrap']);
    await load('/l#broken');
    expect(heading()).toBe('Open the link you were sent again');
    expect(kept()).toBeNull();
    // The link opened in this very page.
    await act(() => openInTab(TOKEN_A));
    await says('Q-7');
  });

  it('that is suspended says so, keeps its token, and opens by "Try again" once it is open', async () => {
    const { 'portal/linkOpen': open } = server.replies;
    const closed: Reply = () => refusal(404, 'NOT_FOUND');
    server.replies['portal/linkOpen'] = closed;
    await load(`/l#${TOKEN_A}`);
    await says('This link does not open');
    expect(heading()).toBe('This link does not open');
    expect(shown()).toContain(CLOSED);
    expect(server.asked()).toEqual(['portal/bootstrap', 'linkOpen']);
    expect(kept()).toContain(TOKEN_A);
    // Pressed while it is still closed: the button stays, and with it the focus.
    let give = (_: Response) => {};
    server.replies['portal/linkOpen'] = () =>
      new Promise<Response>((resolve) => {
        give = resolve;
      });
    buttonOf('Try again').focus();
    await press('Try again');
    expect(buttonOf('Loading…').getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(buttonOf('Loading…'));
    await press('Loading…');
    expect(server.count('linkOpen')).toBe(2);
    await act(async () => give(refusal(404, 'NOT_FOUND')));
    await until(() => shown().includes('Try again'));
    expect(heading()).toBe('This link does not open');
    // A reload while it is closed says the same.
    server.replies['portal/linkOpen'] = closed;
    await load('/l');
    await says(CLOSED);
    expect(kept()).toContain(TOKEN_A);
    server.replies['portal/linkOpen'] = open as Reply;
    await press('Try again');
    await says('Q-7');
  });

  it('that was suspended opens after a reload', async () => {
    const { 'portal/linkOpen': open } = server.replies;
    server.replies['portal/linkOpen'] = () => refusal(404, 'NOT_FOUND');
    await load(`/l#${TOKEN_A}`);
    await says(CLOSED);
    server.replies['portal/linkOpen'] = open as Reply;
    await load('/l');
    await says('Q-7');
  });

  it.each<[string, () => Response, string]>([
    [
      'too many requests',
      () => refusal(429, 'RATE_LIMITED', { retryAfterSeconds: 0.01 }),
      'Too many requests at the moment',
    ],
    [
      'a busy company',
      () => refusal(429, 'TENANT_BUSY', { retryAfterSeconds: 0.01 }),
      'Too many requests at the moment',
    ],
    [
      'a shut company',
      () => refusal(402, 'TENANT_LOCKED'),
      'The portal is not available at the moment',
    ],
    ['a company that moves', () => refusal(503, 'TENANT_MOVING'), 'The portal could not be loaded'],
    ['no database', () => refusal(503, 'SERVICE_UNAVAILABLE'), 'The portal could not be loaded'],
    ['a fault', () => refusal(500, 'INTERNAL_SERVER_ERROR'), 'The portal could not be loaded'],
    [
      'no answer',
      () => {
        throw new TypeError('Failed to fetch');
      },
      'The portal could not be loaded',
    ],
  ])('%s is not blamed on the link, wherever it happens', async (_name, refuse, title) => {
    for (const path of ['portal/linkOpen', 'portal/config', 'portal/me']) {
      const { [path]: reply } = server.replies;
      server.replies[path] = refuse;
      await load(`/l#${TOKEN_A}`);
      await until(() => heading() === title);
      expect(shown()).not.toMatch(/This link|new one/);
      expect(kept()).toContain(TOKEN_A);
      server.replies[path] = reply as Reply;
      await press('Try again');
      await says('Q-7');
    }
  });

  it('of a portal that is shut says so from bootstrap', async () => {
    server.bootstrap = () => Response.json({ ...BOOTSTRAP, locked: true });
    server.replies['portal/linkOpen'] = () => refusal(402, 'TENANT_LOCKED');
    await load(`/l#${TOKEN_A}`);
    await until(() => heading() === 'The portal is not available at the moment');
    expect(kept()).toContain(TOKEN_A);
  });

  it('whose page is not there though it is open is not blamed either', async () => {
    server.replies['portal/config'] = () => refusal(404, 'NOT_FOUND');
    await load(`/l#${TOKEN_A}`);
    await until(() => heading() === 'The portal could not be loaded');
    expect(server.count('linkOpen')).toBe(2);
  });
});

describe('another link in the same tab', () => {
  it('takes the place of the first: nothing of it is drawn or asked any more', async () => {
    await load(`/l#${TOKEN_A}`);
    await says('Q-7');
    server.requests.length = 0;
    let give = () => {};
    const { 'portal/linkOpen': open } = server.replies;
    server.replies['portal/linkOpen'] = (request) =>
      new Promise((resolve) => {
        give = () => resolve((open as Reply)(request) as Response);
      });
    await act(() => openInTab(TOKEN_B));
    // At once, before anything of the second is known.
    expect(shown()).not.toContain('Q-7');
    expect(shown()).not.toContain('Your quote');
    await act(async () => give());
    await says('Q-8');
    expect(shown()).not.toContain('Q-7');
    expect(window.location.href).toBe(AT_L);
    expect(server.requests.length).toBeGreaterThan(3);
    for (const call of server.requests) expect(call.headers.get('x-portal-link')).toBe(TOKEN_B);
    expect(kept()).not.toContain(TOKEN_A);
  });

  it('drops what the first still waits for: an answer, and the next try of a read', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let give = (_: Response) => {};
    server.replies['portal/records/get'] = () =>
      new Promise((resolve) => {
        give = resolve;
      });
    server.replies['portal/records/computed'] = () =>
      refusal(429, 'RATE_LIMITED', { retryAfterSeconds: 5 });
    await load(`/l#${TOKEN_A}`);
    await until(() => server.count('records/get') === 1);
    const answerOfFirst = give;
    await act(() => openInTab(TOKEN_B));
    server.requests.length = 0;
    await act(async () => answerOfFirst(answer(quoteOf(id(21), 'Q-7'))));
    await pass(2 * MINUTE);
    expect(shown()).not.toContain('Q-7');
    for (const call of server.requests) expect(call.headers.get('x-portal-link')).toBe(TOKEN_B);
  });

  it('shows nothing of how the reads of the first go on: no refusal, no line of a slow read', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const slowLine = () => document.querySelector('[data-slot="slow-line"]')?.textContent;
    const { 'portal/records/computed': computed } = server.replies;
    let give = (_: Response) => {};
    server.files = [id(61)];
    server.replies['portal/files/info'] = () =>
      new Promise((resolve) => {
        give = resolve;
      });
    server.replies['portal/records/computed'] = () =>
      refusal(429, 'RATE_LIMITED', { retryAfterSeconds: 50 });
    // The toaster shows again what the tests before this one left there.
    (await import('@erp/ui')).toast.dismiss();
    await load(`/l#${TOKEN_A}`);
    await until(() => server.count('files/info') === 1 && server.count('records/computed') === 1);
    await pass(5000);
    expect(slowLine()).toBeTruthy();
    const answerOfFirst = give;
    server.files = [];
    server.replies['portal/records/computed'] = computed as Reply;
    await act(() => openInTab(TOKEN_B));
    await act(async () => answerOfFirst(refusal(503, 'SERVICE_UNAVAILABLE')));
    await says('Q-8');
    await settle();
    expect(slowLine()).toBe('');
    expect(document.querySelector('[data-sonner-toast]')).toBeNull();
  });

  it('of which the first question is still under way is not answered by the first', async () => {
    const { 'portal/linkOpen': open } = server.replies;
    let give = () => {};
    server.replies['portal/linkOpen'] = (request) =>
      new Promise((resolve) => {
        give = () => resolve((open as Reply)(request) as Response);
      });
    await load(`/l#${TOKEN_A}`);
    const giveFirst = give;
    await act(() => openInTab(TOKEN_B));
    await act(async () => giveFirst());
    await settle();
    expect(server.count('config')).toBe(0);
    expect(kept()).toBe(JSON.stringify({ token: TOKEN_B, expiresAt: null }));
    await act(async () => give());
    await says('Q-8');
  });
});

describe('a record or a file that is refused', () => {
  it('while the link is open leaves its block to say it', async () => {
    server.files = [id(61)];
    server.replies['portal/files/info'] = () => refusal(404, 'NOT_FOUND');
    await load(`/l#${TOKEN_A}`);
    await says('Q-7');
    await until(() => server.count('linkOpen') === 2);
    await settle();
    expect(heading()).toBe('Your quote');
    expect(shown()).toContain('Q-7');
    expect(shown()).not.toContain('This link');
    expect(server.count('linkOpen')).toBe(2);
    const files = document.querySelector('[data-slot^="record-files"]')?.textContent;
    expect(files).toBeTruthy();
  });

  it('with the link takes the page away', async () => {
    server.files = [id(61)];
    server.replies['portal/files/info'] = () => {
      server.replies['portal/linkOpen'] = () => refusal(404, 'NOT_FOUND');
      return refusal(404, 'NOT_FOUND');
    };
    await load(`/l#${TOKEN_A}`);
    await says(CLOSED);
    expect(shown()).not.toContain('Q-7');
    expect(shown()).not.toContain('Can be opened until');
  });

  it('by a company that was shut meanwhile says that', async () => {
    server.replies['portal/records/get'] = () => {
      server.replies['portal/linkOpen'] = () => refusal(402, 'TENANT_LOCKED');
      return refusal(402, 'TENANT_LOCKED');
    };
    await load(`/l#${TOKEN_A}`);
    await until(() => heading() === 'The portal is not available at the moment');
  });
});

describe('a quiet page', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  it('asks nothing in five minutes, with a calculated field on it', async () => {
    await load(`/l#${TOKEN_A}`);
    await says('Q-7');
    await until(() => server.count('records/computed') === 1);
    await settle();
    server.requests.length = 0;
    await pass(5 * MINUTE);
    expect(server.asked()).toEqual([]);
    expect(shown()).toContain('Q-7');
  });

  it('asks when the window comes back, but only after more than a minute', async () => {
    // A refused read is no reason to ask sooner.
    server.replies['portal/records/computed'] = () => refusal(500, 'INTERNAL_SERVER_ERROR');
    await load(`/l#${TOKEN_A}`);
    await says('Q-7');
    await until(() => server.count('records/computed') === 1);
    await settle();
    server.requests.length = 0;
    await pass(50_000);
    await comeBack();
    await settle();
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(server.asked()).toEqual([]);
    await pass(11_000);
    await comeBack();
    await settle();
    expect(server.asked().sort()).toEqual([
      'config',
      'linkOpen',
      'me',
      'records/computed',
      'records/get',
    ]);
    server.requests.length = 0;
    await pass(5 * MINUTE);
    expect(server.asked()).toEqual([]);
  });

  it('shows what changed meanwhile, and stays when that question fails', async () => {
    await load(`/l#${TOKEN_A}`);
    await says('Q-7');
    const [shownPage] = CONFIG.pages;
    server.replies['portal/config'] = () =>
      answer({ ...CONFIG, pages: [{ ...shownPage, title: { en: 'Your offer' } }] });
    await pass(2 * MINUTE);
    await comeBack();
    await until(() => heading() === 'Your offer');
    server.replies['portal/linkOpen'] = () => refusal(503, 'SERVICE_UNAVAILABLE');
    await pass(2 * MINUTE);
    await comeBack();
    await settle();
    expect(heading()).toBe('Your offer');
    expect(shown()).toContain('Q-7');
    // The link was revoked.
    server.replies['portal/linkOpen'] = () => refusal(404, 'NOT_FOUND');
    await pass(2 * MINUTE);
    await comeBack();
    await says(CLOSED);
    expect(shown()).not.toContain('Q-7');
  });
});

describe('the end of a link', () => {
  const endIn = (ms: number): string => {
    const link = server.links[TOKEN_A] as { expiresAt: string };
    link.expiresAt = new Date(Date.now() + ms).toISOString();
    return link.expiresAt;
  };
  const over = () => {
    server.replies['portal/linkOpen'] = () => refusal(404, 'NOT_FOUND');
  };
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  it('that comes while the page is open: asked once, said, and the token is forgotten', async () => {
    const end = endIn(10 * MINUTE);
    await load(`/l#${TOKEN_A}`);
    await says('Q-7');
    over();
    server.requests.length = 0;
    await pass(9 * MINUTE);
    expect(server.asked()).toEqual([]);
    expect(shown()).toContain('Q-7');
    await pass(MINUTE + 1000);
    await until(() => heading() === `This link ended on ${dateOf(end)}`);
    expect(shown()).toContain('Ask whoever sent it for a new one.');
    expect(shown()).not.toContain('Q-7');
    expect(shown()).not.toContain('Try again');
    expect(server.asked()).toEqual(['linkOpen']);
    expect(kept()).toBeNull();
    await pass(5 * MINUTE);
    await comeBack();
    expect(server.asked()).toEqual(['linkOpen']);
    await load('/l');
    expect(heading()).toBe('Open the link you were sent again');
  });

  it('that lies 40 days ahead is not taken for now', async () => {
    const end = endIn(40 * DAY);
    await load(`/l#${TOKEN_A}`);
    await says('Q-7');
    server.requests.length = 0;
    await pass(39 * DAY);
    expect(server.asked()).toEqual([]);
    over();
    await pass(DAY + 1000);
    await until(() => heading() === `This link ended on ${dateOf(end)}`);
    expect(server.asked()).toEqual(['linkOpen']);
  });

  it('that the server does not see yet leaves the page, and is asked once', async () => {
    endIn(MINUTE);
    await load(`/l#${TOKEN_A}`);
    await says('Q-7');
    server.requests.length = 0;
    await pass(6 * MINUTE);
    expect(server.asked()).toEqual(['linkOpen']);
    expect(shown()).toContain('Q-7');
  });

  it('that cannot be asked about shows no record any more, and does not say that it ended', async () => {
    endIn(MINUTE);
    await load(`/l#${TOKEN_A}`);
    await says('Q-7');
    server.replies['portal/linkOpen'] = () => refusal(503, 'SERVICE_UNAVAILABLE');
    await pass(MINUTE + 1000);
    await until(() => heading() === 'The portal could not be loaded');
    expect(shown()).not.toContain('Q-7');
    expect(kept()).toContain(TOKEN_A);
    over();
    await press('Try again');
    await until(() => heading()?.startsWith('This link ended on') === true);
    expect(kept()).toBeNull();
  });

  it('that passed while the page was away is said after a reload', async () => {
    const end = endIn(MINUTE);
    await load(`/l#${TOKEN_A}`);
    await says('Q-7');
    await unmountPortal();
    over();
    await pass(2 * MINUTE);
    // As the tab kept it: the app that was taken off the screen still ran to the end of the link.
    sessionStorage.setItem(KEY, JSON.stringify({ token: TOKEN_A, expiresAt: end }));
    await load('/l');
    await until(() => heading() === `This link ended on ${dateOf(end)}`);
    expect(kept()).toBeNull();
  });
});
