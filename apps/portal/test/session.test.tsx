// The session on the page (QU23.9 to QU23.12): its poll, another person in the same browser, the end
// of a session by a refusal, by a sign-out that was answered and by one that was not, a portal that
// goes, and the profile. After each of them nothing of the person before is in the document.
import type { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANNA, BO, later, portalServer } from './server';
import {
  answer,
  buttonOf,
  fieldOf,
  meOf,
  mountPortal,
  press,
  problemOf,
  refusal,
  SERVER_TEXT,
  settle,
  stubFetch,
  type,
  unmountPortal,
} from './support';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ME = 'rpc/portal/me';
const SIGN_OUT = 'portal/signout';
const LEFT = 'This device may still be signed in';

/** All a person could see or hear, the values of the fields too. */
const shown = (): string =>
  [
    document.body.innerHTML,
    ...[...document.querySelectorAll('input')].map((input) => input.value),
  ].join('\n');
const ANNAS = /Anna|alpha/i;
const heading = () => document.querySelector('h1')?.textContent;
const address = (): string => window.location.pathname + window.location.search;
/** What the page's own client holds or is asking for. */
const held = (client: QueryClient) =>
  client
    .getQueryCache()
    .getAll()
    .filter(({ state }) => state.data !== undefined || state.fetchStatus !== 'idle');
const pressAnd = async (name: string) => {
  await press(name);
  await settle();
};
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const noAnswer = () => {
  throw new TypeError('Failed to fetch');
};
/** The page is loaded anew at the address it has. */
const reload = async () => {
  await unmountPortal();
  return mountPortal(address());
};

let server: ReturnType<typeof portalServer>;

beforeAll(async () => {
  stubFetch(() => refusal(404, 'NOT_FOUND'));
  await import('../src/router');
  vi.unstubAllGlobals();
}, 120_000);

beforeEach(() => {
  server = portalServer();
  server.cookie = ANNA;
});

afterEach(async () => {
  const text = document.body.textContent;
  vi.useRealTimers();
  await unmountPortal();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.hidden = false;
  expect(text).not.toContain(SERVER_TEXT);
});

const signInAsBo = async () => {
  await type('Email', 'bo@beta.test');
  await pressAnd('Send code');
  await type('Code', '123456');
  await pressAnd('Sign in');
};

describe('portal.me while a page is open', () => {
  it('is asked every 30 s, once, and not in a hidden tab', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await mountPortal('/profile');
    expect(server.count(ME)).toBe(1);
    await pass(30_000);
    expect(server.count(ME)).toBe(2);
    await pass(30_000);
    expect(server.count(ME)).toBe(3);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await pass(120_000);
    expect(server.count(ME)).toBe(3);
    // Back at the front it is asked at once.
    visibility.mockReturnValue('visible');
    await act(
      async () => void document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
    );
    await settle();
    expect(server.count(ME)).toBe(4);
  });

  it('names another person: nothing of the first is left after that tick', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { queryClient } = await mountPortal('/profile');
    await type('Name', 'Anna typed this');
    queryClient.setQueryData(['records'], ['a record of Anna']);
    expect(shown()).toMatch(ANNAS);
    server.cookie = BO;
    await pass(30_000);
    expect(shown()).not.toMatch(ANNAS);
    expect(fieldOf('Name').value).toBe('Bo Beta');
    expect(document.body.textContent).toContain('Beta Inc');
    expect(queryClient.getQueryData(['records'])).toBeUndefined();
    expect(address()).toBe('/profile');
  });

  it('keeps the page when it fails for a moment', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await mountPortal('/profile');
    server.me = () => refusal(503, 'SERVICE_UNAVAILABLE');
    await pass(30_000);
    expect(heading()).toBe('Your profile');
    expect(fieldOf('Name').value).toBe('Anna Alpha');
  });

  it('knows no session any more: all is emptied, and the sign-in page leads back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { queryClient } = await mountPortal('/profile');
    queryClient.setQueryData(['records'], ['a record of Anna']);
    server.cookie = null;
    await pass(30_000);
    await settle();
    expect(address()).toBe('/signin?next=%2Fprofile');
    expect(shown()).not.toMatch(ANNAS);
    expect(
      queryClient
        .getQueryCache()
        .getAll()
        .map((q) => q.queryKey),
    ).not.toContainEqual(['records']);
    await signInAsBo();
    expect(address()).toBe('/profile');
    expect(shown()).not.toMatch(ANNAS);
  });

  it.each<[string, () => Response, string]>([
    ['NOT_FOUND', () => refusal(404, 'NOT_FOUND'), 'There is no portal at this address'],
    [
      'TENANT_LOCKED',
      () => refusal(402, 'TENANT_LOCKED'),
      'The portal is not available at the moment',
    ],
  ])('%s while the profile is open takes the page with it', async (code, refused, title) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { queryClient } = await mountPortal('/profile');
    server.me = refused;
    const portal = later();
    server.bootstrap = portal.reply;
    await pass(30_000);
    // Before bootstrap has answered: no name, no menu, no field.
    expect(shown()).not.toMatch(ANNAS);
    expect(document.querySelector('header, form, a')).toBeNull();
    expect(held(queryClient)).toEqual([]);
    await act(async () =>
      portal.give(
        code === 'NOT_FOUND'
          ? refusal(404, 'NOT_FOUND')
          : Response.json({ name: 'Acme Trading', locked: true }),
      ),
    );
    await settle();
    expect(heading()).toBe(title);
    expect(shown()).not.toMatch(ANNAS);
  });
});

describe('a sign-out', () => {
  it('with an answer: the page is empty before it, and `left` goes with it', async () => {
    const { queryClient } = await mountPortal('/profile');
    const wait = later();
    server.signout = wait.reply;
    const asked = server.count(ME);
    const entries = window.history.length;
    await press('Sign out');
    // In the tick of the press already.
    expect(shown()).not.toMatch(ANNAS);
    await settle();
    expect(address()).toBe('/signin?left=1');
    expect(document.querySelector('[role="status"]')?.textContent).toBe('Signing you out');
    expect(document.body.textContent).not.toContain(LEFT);
    expect(held(queryClient)).toEqual([]);
    expect(server.count(ME)).toBe(asked);
    server.cookie = null;
    await act(async () => wait.give(Response.json({ ok: true })));
    await settle();
    expect(address()).toBe('/signin');
    // The page of the person was replaced, not left behind in the history.
    expect(window.history.length).toBe(entries);
    expect(fieldOf('Email').value).toBe('');
    expect(server.count(SIGN_OUT)).toBe(1);
  });

  it('with a read under way: its answer, when it comes, shows nobody', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { queryClient } = await mountPortal('/profile');
    const read = later();
    server.me = read.reply;
    await pass(30_000);
    expect(server.count(ME)).toBe(2);
    server.signout = noAnswer;
    await pressAnd('Sign out');
    await act(async () => read.give(answer(ANNA)));
    await settle();
    expect(address()).toBe('/signin?left=1');
    expect(shown()).not.toMatch(ANNAS);
    expect(held(queryClient)).toEqual([]);
  });

  it('without an answer, then the page loaded anew: nobody lands in the pages of the first', async () => {
    server.signout = noAnswer;
    await mountPortal('/profile');
    await pressAnd('Sign out');
    const asked = server.count(ME);
    expect(address()).toBe('/signin?left=1');
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(LEFT);
    expect(document.activeElement).toBe(buttonOf('Sign out again'));
    expect(fieldOf('Email').closest('[hidden]')).toBeNull();

    await reload();
    expect(address()).toBe('/signin?left=1');
    expect(document.body.textContent).toContain(LEFT);
    expect(shown()).not.toMatch(ANNAS);
    // An address alone signs nobody out.
    expect(server.count(SIGN_OUT)).toBe(1);

    // Again without an answer, and what was typed stays.
    await type('Email', 'bo@beta.test');
    await pressAnd('Sign out again');
    expect(server.count(SIGN_OUT)).toBe(2);
    expect(document.body.textContent).toContain(LEFT);
    expect(fieldOf('Email').value).toBe('bo@beta.test');
    expect(server.count(ME)).toBe(asked);

    // The cookie of Anna is still there; Bo signs in all the same, and gets his own pages.
    expect(server.cookie).toBe(ANNA);
    await signInAsBo();
    expect(address()).toBe('/');
    expect(heading()).toBe('Hello, Bo Beta');
    expect(shown()).not.toMatch(ANNAS);
    expect(server.count(ME)).toBe(asked + 1);
  });

  it('that works the second time says so by the plain form', async () => {
    await mountPortal('/signin?left=1');
    expect(server.count(ME)).toBe(0);
    await pressAnd('Sign out again');
    expect(server.cookie).toBeNull();
    expect(address()).toBe('/signin');
    expect(document.body.textContent).not.toContain(LEFT);
    expect(document.activeElement).toBe(fieldOf('Email'));
  });

  it('that is not known to have worked leaves no way back by the history', async () => {
    server.signout = noAnswer;
    const { router } = await mountPortal('/');
    await act(async () => router.navigate({ to: '/profile' }));
    await settle();
    await pressAnd('Sign out');
    const asked = server.count(ME);
    await act(async () => router.navigate({ to: '/', replace: true }));
    await settle();
    expect(address()).toBe('/signin?left=1');
    expect(shown()).not.toMatch(ANNAS);
    // Also in a page that was loaded with `left` and goes to another address of its own.
    const { router: anew } = await reload();
    await act(async () => anew.navigate({ to: '/profile' }));
    await settle();
    expect(address()).toBe('/signin?left=1');
    expect(shown()).not.toMatch(ANNAS);
    expect(server.count(ME)).toBe(asked);
  });

  it.each([503, 429, 404])('answered with %s is not known to have worked', async (status) => {
    server.signout = () => refusal(status, 'WHATEVER');
    await mountPortal('/profile');
    await pressAnd('Sign out');
    expect(address()).toBe('/signin?left=1');
    expect(document.body.textContent).toContain(LEFT);
  });

  it.each([
    ['/profile', 'Sign out'],
    ['/signin?left=1', 'Sign out again'],
  ])('on %s ends the session for a page of an old build too', async (path, name) => {
    await mountPortal(path);
    server.minBuild = 'build-test-next';
    await pressAnd(name);
    expect(server.cookie).toBeNull();
    expect(server.count(SIGN_OUT)).toBe(1);
    expect(address()).toBe('/signin');
    expect(document.body.textContent).not.toContain(LEFT);
    expect(shown()).not.toMatch(ANNAS);
    // What the page asks for next names its build and is refused: the new version is offered.
    expect(document.querySelector('[data-slot="refresh-line"]')?.textContent).toContain(
      'A new version is there.',
    );
  });

  it('refused because the portal is shut shows that, and nobody', async () => {
    await mountPortal('/profile');
    server.signout = () => refusal(402, 'TENANT_LOCKED');
    server.bootstrap = () => Response.json({ name: 'Acme Trading', locked: true });
    await pressAnd('Sign out');
    expect(heading()).toBe('The portal is not available at the moment');
    // The address still says it when the portal is there again.
    expect(address()).toBe('/signin?left=1');
    expect(shown()).not.toMatch(ANNAS);
  });

  it('is asked once for a double press, and does not cross a sign-in under way', async () => {
    const wait = later();
    server.signout = wait.reply;
    await mountPortal('/profile');
    await act(async () => {
      const button = buttonOf('Sign out');
      button.click();
      button.click();
    });
    await act(async () => wait.fail());
    await settle();
    expect(server.count(SIGN_OUT)).toBe(1);
    const start = later();
    server.start = start.reply;
    await type('Email', 'bo@beta.test');
    await press('Send code');
    await press('Sign out again');
    expect(server.count(SIGN_OUT)).toBe(1);
  });
});

describe('what the page runtime keeps of a person', () => {
  /** How often the runtime's caches were emptied, and whether work begun now is still this person's. */
  const watchRuntime = async () => {
    const { onRuntimeCacheCleared, ownCache } = await import('@erp/runtime');
    const { queryClient } = await import('../src/api');
    const emptied = vi.fn();
    onRuntimeCacheCleared(emptied);
    return { emptied, work: ownCache(queryClient) };
  };

  it.each<[string, () => Promise<void>]>([
    ['a sign-out nobody answers', () => pressAnd('Sign out')],
    [
      'a refused session',
      async () => {
        server.cookie = null;
        await pass(30_000);
      },
    ],
    [
      'another person',
      async () => {
        server.cookie = BO;
        await pass(30_000);
      },
    ],
  ])('goes with %s', async (_name, ends) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await mountPortal('/profile');
    server.signout = noAnswer;
    const { emptied, work } = await watchRuntime();
    expect(work.mine()).toBe(true);
    await ends();
    expect(emptied).toHaveBeenCalled();
    expect(work.mine()).toBe(false);
  });
});

describe('a page the browser kept in its memory', () => {
  it('is hidden as it goes and loaded anew when it comes back', async () => {
    const reloaded = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
    await mountPortal('/profile');
    const event = (name: string, persisted: boolean) =>
      Object.assign(new Event(name), { persisted });
    window.dispatchEvent(event('pageshow', false));
    window.dispatchEvent(event('pagehide', false));
    expect(reloaded).not.toHaveBeenCalled();
    expect(document.body.hidden).toBe(false);
    window.dispatchEvent(event('pagehide', true));
    expect(document.body.hidden).toBe(true);
    window.dispatchEvent(event('pageshow', true));
    expect(reloaded).toHaveBeenCalled();
  });
});

describe('the profile', () => {
  it('shows the name to change, the address and the record to read', async () => {
    await mountPortal('/profile');
    expect(heading()).toBe('Your profile');
    expect(fieldOf('Name').value).toBe('Anna Alpha');
    const facts = [...document.querySelectorAll('dl > div')].map((fact) =>
      [...fact.children].map((part) => part.textContent),
    );
    expect(facts).toEqual([
      ['Email', 'anna@alpha.test'],
      ['On behalf of', 'Alpha Ltd'],
    ]);
  });

  it.each([null, { typeId: 'type-1', id: 'record-1', label: null }])(
    'has no line for a record without a name (%o)',
    async (record) => {
      server.cookie = { ...meOf(), record } as typeof ANNA;
      await mountPortal('/profile');
      expect(document.querySelectorAll('dt')).toHaveLength(1);
      expect(shown()).not.toContain('record-1');
    },
  );

  it('saves the name once, says so, and the next pages have it', async () => {
    const wait = later();
    server.save = wait.reply;
    const { router } = await mountPortal('/profile');
    await type('Name', '  Anna Andersson ');
    await act(async () => {
      buttonOf('Save').click();
      buttonOf('Save').click();
    });
    expect(buttonOf('Saving…').getAttribute('aria-disabled')).toBe('true');
    expect(server.count('rpc/portal/profileSet')).toBe(1);
    expect(server.lastBody('rpc/portal/profileSet')).toEqual({ json: { name: 'Anna Andersson' } });
    await act(async () => wait.give(answer({ name: 'Anna Andersson' })));
    await settle();
    expect(document.querySelector('form [role="status"]')?.textContent).toBe('Your name is saved.');
    expect(fieldOf('Name').value).toBe('Anna Andersson');
    await act(async () => router.navigate({ to: '/' }));
    await settle();
    expect(heading()).toBe('Hello, Anna Andersson');
  });

  it('asks for a name, and says when it was not saved, with the input kept', async () => {
    await mountPortal('/profile');
    await type('Name', '   ');
    await pressAnd('Save');
    expect(problemOf('Name')).toBe('Enter your name.');
    expect(server.count('rpc/portal/profileSet')).toBe(0);
    server.save = () => refusal(503, 'SERVICE_UNAVAILABLE');
    await type('Name', 'Anna Berg');
    expect(problemOf('Name')).toBeNull();
    await pressAnd('Save');
    expect(problemOf('Name')).toBe('Your name was not saved. Try again in a moment.');
    expect(fieldOf('Name').value).toBe('Anna Berg');
    expect(document.activeElement).toBe(fieldOf('Name'));
    // Once: a change is never tried again by itself.
    expect(server.count('rpc/portal/profileSet')).toBe(1);
  });

  it('a name that is saved late is not put on the next person', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const wait = later();
    server.save = wait.reply;
    await mountPortal('/profile');
    await type('Name', 'Anna Andersson');
    await press('Save');
    server.cookie = BO;
    await pass(30_000);
    await act(async () => wait.give(answer({ name: 'Anna Andersson' })));
    await settle();
    expect(shown()).not.toMatch(ANNAS);
    expect(fieldOf('Name').value).toBe('Bo Beta');
  });
});
