// The return address of a sign-in (`src/next-path.ts`): only a path of this address, never a
// sign-in page or the API; a refused value never reaches a page through the router's search.
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';
import { loginHref, nextSearch, safeNext, secondFactorHref } from '../src/next-path.ts';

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
      expect(secondFactorHref(value)).toBe('/login/second-factor');
      expect(loginHref(value)).toBe('/login');
    }
  });

  it.each(ACCEPTED)('keeps %s as it is', (value) => {
    expect(safeNext(value)).toBe(value);
  });
});

/** What a page of a route with `nextSearch` reads as its search, opened at `href`. */
async function searchAt(href: string): Promise<Record<string, unknown>> {
  const root = createRootRoute();
  const login = createRoute({
    getParentRoute: () => root,
    path: '/login',
    validateSearch: nextSearch,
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
    expect(Object.hasOwn(nextSearch({ next: '//evil.example' }), 'next')).toBe(true);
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
    expect((await searchAt(loginHref(next))).next).toBe(next);
  });
});
