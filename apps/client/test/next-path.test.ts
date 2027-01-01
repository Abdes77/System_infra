// The search of the sign-in pages (`src/next-path.ts`): the return address is only a path of this
// address, never a sign-in page or the API; each other key is taken where it means something; a
// refused value never reaches a page through the router's search.
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loginHref, secondFactorHref } from '../src/after-sign-in.ts';
import {
  keptOf,
  LONG_NEXT_KEY,
  type SigninSearch,
  safeNext,
  secondFactorTo,
  sharedNext,
  signinSearch,
  takeLongNext,
  wantedPath,
  withKept,
} from '../src/next-path.ts';

const kind = vi.hoisted(() => ({ app: false }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => kind.app,
}));
beforeEach(() => {
  kind.app = false;
});

const LONGEST = `/${'a'.repeat(511)}`;

const REFUSED: [string, unknown][] = [
  ['another host', '//evil.example'],
  ['another host with a backslash', '/\\evil.example'],
  ['two slashes further on', '/a//evil.example'],
  ['an absolute address', 'https://evil.example/'],
  ['an absolute address of this host', 'http://localhost:3000/p/1'],
  ['a script', 'javascript:alert(1)'],
  ['a path without a slash', 'p/1'],
  ['an empty text', ''],
  ['a tab', '/\t/evil.example'],
  ['a line feed', '/p/1\nx'],
  ['DEL', '/p/\u007f'],
  ['a letter outside ASCII', '/p/é'],
  ['a broken escape', '/p/%E0%A4%A'],
  ['513 characters', `${LONGEST}a`],
  ['the sign-in page', '/login'],
  ['the sign-in page with a search', '/login?next=/p/1'],
  ['the second-factor page', '/login/second-factor'],
  ['the sign-in page in capitals', '/LOGIN'],
  ['the sign-in page escaped', '/%6Cogin'],
  ['the sign-in page over a parent', '/p/../login'],
  ['the API', '/api/x'],
  ['the API alone', '/api'],
  ['the API escaped', '/%61pi/auth/sign-out'],
  ['a list', ['/p/1', '/p/2']],
  ['a number', 7],
  ['nothing', undefined],
];

const ACCEPTED = [
  '/',
  '/p/1',
  '/p/1?view=a%2Fb&x=1#row',
  '/p/%C3%A9',
  '/accept-invitation?id=i1',
  '/signup',
  '/loginform',
  '/apis',
  LONGEST,
];

describe('safeNext', () => {
  it.each(REFUSED)('refuses %s', (_, value) => {
    expect(safeNext(value)).toBeUndefined();
    if (typeof value === 'string') {
      expect(secondFactorTo(value)).toBe('/login/second-factor');
      expect(secondFactorHref({ next: value })).toBe('/login/second-factor');
      expect(loginHref({ next: value })).toBe('/login');
    }
  });

  it.each(ACCEPTED)('keeps %s as it is', (value) => {
    expect(safeNext(value)).toBe(value);
  });
});

/** What a page of a route with `signinSearch` reads as its search, opened at `href`. */
async function searchAt(href: string): Promise<Record<string, unknown>> {
  const root = createRootRoute();
  const login = createRoute({
    getParentRoute: () => root,
    path: '/login',
    validateSearch: (search: Record<string, unknown>) => signinSearch(search),
  });
  const router = createRouter({
    routeTree: root.addChildren([login]),
    history: createMemoryHistory({ initialEntries: [href] }),
  });
  await router.load();
  return router.state.matches.at(-1)?.search as Record<string, unknown>;
}

describe('the search of a sign-in page', () => {
  it('names `next` also when it was refused', () => {
    expect(Object.hasOwn(signinSearch({ next: '//evil.example' }), 'next')).toBe(true);
  });

  it.each(['//evil.example', '/\\evil.example', 'https://evil.example', '/login', '/api/x'])(
    'a refused value (%s) is gone for the page, the other keys stay',
    async (next) => {
      const search = await searchAt(`/login?next=${encodeURIComponent(next)}&lang=ar`);
      expect(search.next).toBeUndefined();
      expect(search.lang).toBe('ar');
    },
  );

  it('an accepted value arrives through the address the helpers build', async () => {
    const next = '/p/1?view=a%2Fb&x=1#row';
    expect((await searchAt(loginHref({ next }))).next).toBe(next);
    expect(secondFactorTo(next)).toBe(secondFactorHref({ next }));
  });

  const ID = '0190f200-0000-7000-8000-00000000abcd';
  const HOST = 'acme.ws.localhost';
  /** Key, what the address says, what the page reads on a workspace and on the platform. */
  const KEYS: [keyof SigninSearch, string, unknown, unknown][] = [
    ['shared', ID, ID, undefined],
    ['shared', ID.toUpperCase(), ID.toUpperCase(), undefined],
    ['shared', '7', undefined, undefined],
    ['shared', `${ID}/../../settings`, undefined, undefined],
    ['workspace', HOST, undefined, HOST],
    ['workspace', `a${'b'.repeat(252)}`, undefined, `a${'b'.repeat(252)}`],
    ['workspace', `a${'b'.repeat(253)}`, undefined, undefined],
    ['workspace', 'https://evil.example', undefined, undefined],
    ['workspace', 'evil.example/x', undefined, undefined],
    ['workspace', 'me@evil.example', undefined, undefined],
    ['workspace', 'acme.ws.localhost:3000', undefined, undefined],
    ['workspace', '', undefined, undefined],
    ['method', 'passkey', undefined, 'passkey'],
    ['method', 'google', undefined, 'google'],
    ['method', 'microsoft', undefined, 'microsoft'],
    ['method', 'password', undefined, undefined],
    ['method', 'constructor', undefined, undefined],
    ['again', '1', 1, 1],
    ['again', 'true', undefined, undefined],
    ['again', '0', undefined, undefined],
    ['remember', '1', undefined, 1],
    ['remember', '2', undefined, undefined],
    ['error', 'provider_email_not_verified', ...twice('provider_email_not_verified')],
    ['error', '4711', ...twice('4711')],
    ['error', 'x'.repeat(64), ...twice('x'.repeat(64))],
    ['error', 'x'.repeat(65), undefined, undefined],
    ['error', 'no spaces', undefined, undefined],
    ['error', '<b>', undefined, undefined],
    ['error', '', undefined, undefined],
    // Of the second-factor page alone.
    ['setup', '1', undefined, undefined],
  ];
  function twice(value: string): [string, string] {
    return [value, value];
  }

  it.each(KEYS)('%s=%s', async (key, value, onWorkspace, onPlatform) => {
    for (const [app, expected] of [
      [false, onWorkspace],
      [true, onPlatform],
    ] as const) {
      kind.app = app;
      const search = await searchAt(`/login?${key}=${encodeURIComponent(value)}`);
      expect(search[key]).toBe(expected);
      expect(Object.hasOwn(search, key)).toBe(true);
    }
  });

  it('the second-factor page takes `setup`, and nothing but 1', () => {
    expect(signinSearch({ setup: 1 }, true).setup).toBe(1);
    expect(signinSearch({ setup: '1' }, true).setup).toBe(1);
    expect(signinSearch({ setup: 2 }, true).setup).toBeUndefined();
  });

  it('is passed on from page to page, without `again`, `error` and what the address refuses', () => {
    const search: SigninSearch = {
      ...{ next: '/p/1', shared: ID, workspace: HOST, method: 'google' },
      ...{ again: 1, remember: 1, setup: 1, error: 'x' },
    };
    expect(secondFactorHref(search)).toBe(
      `/login/second-factor?next=%2Fp%2F1&shared=${ID}&setup=1`,
    );
    expect(loginHref(search)).toBe(`/login?next=%2Fp%2F1&shared=${ID}&again=1`);
    kind.app = true;
    const kept = `next=%2Fp%2F1&workspace=${HOST}&method=google&remember=1`;
    expect(secondFactorHref(search)).toBe(`/login/second-factor?${kept}&setup=1`);
    expect(loginHref(search)).toBe(`/login?${kept}&again=1`);
  });

  it('leads to what was shared, then to the kept page, then to `next`', () => {
    expect(wantedPath({ shared: ID, next: '/p/1' })).toBe(`/shared/${ID}`);
    expect(wantedPath({ next: '/p/1' })).toBe('/p/1');
    expect(wantedPath({})).toBeUndefined();
    expect(withKept({ next: '/p/1' }, { signinNext: '/p/2' }).next).toBe('/p/2');
    expect(withKept({ next: '/p/1' }, {}).next).toBe('/p/1');
    expect(withKept({ next: '/p/1' }, { signinNext: '//evil.example' }).next).toBe('/p/1');
    expect(withKept({}, { signinNext: '/login' }).next).toBeUndefined();
  });

  it('a page kept for one person is for nobody else, and never without a word who it is', () => {
    const state = { signinNext: '/p/2', signinFor: 'u1' };
    expect(withKept({ next: '/p/1' }, state, 'u1').next).toBe('/p/2');
    expect(withKept({ next: '/p/1' }, state, 'u2').next).toBe('/p/1');
    expect(withKept({}, state).next).toBeUndefined();
    expect(keptOf(state)).toEqual(state);
    expect(keptOf({ signinNext: '/p/2' })).toEqual({ signinNext: '/p/2' });
  });
});

describe('a wanted path that was too long for a link', () => {
  afterEach(() => sessionStorage.clear());

  it('is read once', () => {
    sessionStorage.setItem(LONG_NEXT_KEY, '/p/1');
    expect(takeLongNext()).toBe('/p/1');
    expect(takeLongNext()).toBeUndefined();
  });

  it.each([
    ['u1', '/p/1'],
    ['u2', undefined],
    [undefined, undefined],
  ])('kept for the person u1, read for %s', (person, path) => {
    sessionStorage.setItem(LONG_NEXT_KEY, 'u1/p/1');
    expect(takeLongNext(person)).toBe(path);
    expect(sessionStorage.length).toBe(0);
  });

  it('that leads elsewhere is refused, and gone', () => {
    sessionStorage.setItem(LONG_NEXT_KEY, '//evil.example');
    expect(takeLongNext()).toBeUndefined();
    expect(sessionStorage.length).toBe(0);
  });

  it('is none where the storage refuses', () => {
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('refused');
    });
    expect(takeLongNext()).toBeUndefined();
    read.mockRestore();
  });
});

describe('the pages that are kept for their person (`sharedNext`)', () => {
  it('the payment page, exactly, and never on the platform address', () => {
    expect(sharedNext('/billing')).toBe('/billing');
    expect(safeNext(sharedNext('/billing'))).toBe('/billing');
    kind.app = true;
    expect(sharedNext('/billing')).toBeUndefined();
  });

  it.each([
    '//billing',
    '///billing',
    '/\\billing',
    '\\billing',
    '/billing/',
    '/billing//evil.example',
    '/billing/x',
    '/billing/../x',
    '/x/../billing',
    '/./billing',
    '/billing/..//evil.example',
    '/billing?next=//evil.example',
    '/billing#x',
    '/billing;x',
    '/billing@evil.example',
    '/billing.evil.example',
    '/billing\n',
    '\n/billing',
    ' /billing',
    '/billing ',
    '/billing\u0000',
    '/BILLING',
    '/Billing',
    '/%62illing',
    '/billin%67',
    '%2Fbilling',
    '/%2Fbilling',
    '/%2F%2Fevil.example/billing',
    '/billing%2F..%2Fx',
    '/b\u0456lling',
    'billing',
    'evil.example/billing',
    '//evil.example/billing',
    'https://evil.example/billing',
    'https://evil.example//billing',
    'http://localhost:3000/billing',
    'javascript:/billing',
    '/shared/billing',
    '/settings/billing',
    '',
  ])('not %j, which only looks like it', (pathname) => {
    expect(sharedNext(pathname)).toBeUndefined();
  });
});
