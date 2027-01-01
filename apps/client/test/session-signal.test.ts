// What the tabs of one address tell each other of sign-in and sign-out, and what a tab does with
// it: it asks the server and believes nothing else. The API client and `fetch` are fakes, the query
// client and its owner rule are the app's; the screens are in shell-other-user.test.tsx.
import { MutationObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { otherTab } from './session-channel.ts';

const fake = vi.hoisted(() => ({
  api: { me: { get: vi.fn() }, tenants: { mine: vi.fn() } },
}));
vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));

const TOKEN = 'raw-session-token';
const meOf = (user: string) => ({
  user: { id: user, email: `${user}@b.c`, name: `Name of ${user}` },
  tenant: { id: 't1' },
  permissionsVersion: 1,
});
/** The whole answer of `get-session`; only the id and the address may be kept. */
const sessionOf = (user: string) => ({
  session: { id: 'session-id', token: TOKEN, userId: user, ipAddress: '10.1.2.3' },
  user: { id: user, email: `${user}@b.c`, name: `Name of ${user}`, twoFactorEnabled: true },
});
const refusal = (code: string) => Object.assign(new Error(code), { code });

type App = typeof import('../src/api.ts') &
  typeof import('../src/session-signal.ts') &
  Pick<typeof import('@erp/ui/sign-out'), 'stillSignedIn'>;
let app: App;
let tabs: ReturnType<typeof otherTab>;
let stops: (() => void)[] = [];
/** What `get-session` answers; the sign-in and sign-out routes answer as the server does. */
let session: () => Response;
const asked = (path: string) =>
  vi.mocked(fetch).mock.calls.filter(([url]) => url === path && path.length > 0).length;
const events: string[] = [];

async function load(): Promise<void> {
  // A chunk still loading would meet the next app's `api.ts` after `vi.resetModules`.
  await vi.dynamicImportSettled();
  vi.resetModules();
  app = {
    ...(await import('../src/api.ts')),
    ...(await import('../src/session-signal.ts')),
    // The cover's own state, of the same loading as the app's.
    stillSignedIn: (await import('@erp/ui/sign-out')).stillSignedIn,
  };
  for (const name of ['unauthenticated', 'other-person'] as const) {
    stops.push(app.onAppEvent(name, () => events.push(name)));
  }
}
/** The tab on `path`, as `Root` starts it. */
function follow(path = '/p/1'): void {
  stops.push(app.followSession(() => path));
}
const focus = () => window.dispatchEvent(new Event('focus'));
/** What the app tells the other tabs goes through a chunk of its own. */
const told = async () => {
  await vi.dynamicImportSettled();
  await Promise.resolve();
};
const pass = (ms = 100) => vi.advanceTimersByTimeAsync(ms);
/** Whether the page of this app is covered: its sign-out waits for the server's yes. */
const stillSignedIn = () => app.stillSignedIn();
/** What the server answers to the next sign-outs, in order: a status, or no answer; then yes. */
function leaves(...answers: (number | Error)[]): void {
  const plain = vi.mocked(fetch).getMockImplementation();
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (url !== '/api/auth/sign-out') return (plain?.(url, init) ?? Response.json({})) as Response;
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return new Response('{}', { status: next ?? 200 });
  });
}

beforeEach(async () => {
  vi.clearAllMocks();
  fake.api.me.get.mockReset().mockResolvedValue(meOf('u1'));
  fake.api.tenants.mine.mockReset().mockResolvedValue({ tenants: [] });
  events.length = 0;
  session = () => Response.json(sessionOf('u1'));
  tabs = otherTab();
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/auth/get-session') return session();
      if (url === '/api/auth/sign-in/email-otp') return Response.json(sessionOf('u1'));
      return Response.json({});
    }),
  );
  await load();
  vi.useFakeTimers();
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  stops = [];
  app.queryClient.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The tab holds u1, by an answer of the server. */
async function heldByFirst(): Promise<void> {
  await app.queryClient.fetchQuery(app.meQuery());
  app.queryClient.setQueryData(['members'], ['seen by the first']);
  fake.api.me.get.mockClear();
}
const members = () => app.queryClient.getQueryData(['members']);

describe('a tab of a workspace hears another', () => {
  it('a burst of messages gives one request, and its answer the tab to the other person', async () => {
    await heldByFirst();
    follow();
    fake.api.me.get.mockResolvedValue(meOf('u2'));
    for (const message of [null, undefined, 'u2', 'u2', undefined]) tabs.tell(message);
    await pass();
    expect(fake.api.me.get).toHaveBeenCalledTimes(1);
    expect(app.queryClient.getQueryData(['me'])).toEqual(meOf('u2'));
    expect(members()).toBeUndefined();
    await pass(4_000);
    expect(fake.api.me.get).toHaveBeenCalledTimes(1);
  });

  it('the same person gives no request', async () => {
    await heldByFirst();
    follow();
    tabs.tell('u1');
    await pass(1_000);
    expect(fake.api.me.get).not.toHaveBeenCalled();
  });

  it.each([
    ['another id', 'u9'],
    ['nobody', null],
    ['nothing', undefined],
  ])(
    'a false message (%s) changes nothing: the server still names the same person',
    async (_name, message) => {
      await heldByFirst();
      const me = app.queryClient.getQueryData(['me']);
      follow();
      tabs.sent.length = 0;
      tabs.tell(message);
      await pass();
      expect(fake.api.me.get).toHaveBeenCalledTimes(1);
      expect(app.queryClient.getQueryData(['me'])).toBe(me);
      expect(members()).toEqual(['seen by the first']);
      expect(events).toEqual([]);
      // Nor does it start talk between the tabs.
      expect(tabs.sent).toEqual([message]);
    },
  );

  it('a message of another kind is not a sign-in', async () => {
    await heldByFirst();
    follow();
    for (const message of [{ kind: 'x' }, 7, true, ['u2']]) tabs.tell(message);
    await pass(1_000);
    expect(fake.api.me.get).not.toHaveBeenCalled();
  });

  it('is not content with an answer asked for before the message', async () => {
    await heldByFirst();
    follow();
    let late: (me: unknown) => void = () => {};
    fake.api.me.get.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    void app.queryClient.refetchQueries({ queryKey: ['me'] });
    fake.api.me.get.mockResolvedValue(meOf('u2'));
    tabs.tell('u2');
    await pass();
    late(meOf('u1'));
    await pass();
    expect(app.queryClient.getQueryData(['me'])).toEqual(meOf('u2'));
  });

  it.each(['/login', '/login/password', '/login/second-factor'])(
    'a tab on %s does nothing, also with a person in its cache',
    async (path) => {
      await heldByFirst();
      follow(path);
      tabs.tell('u2');
      tabs.tell(null);
      focus();
      await pass(10_000);
      expect(fake.api.me.get).not.toHaveBeenCalled();
    },
  );

  it('a tab that holds nobody does nothing', async () => {
    follow('/accept-invitation');
    tabs.tell('u2');
    focus();
    await pass(10_000);
    expect(fake.api.me.get).not.toHaveBeenCalled();
  });

  it('asks, once it listens, about what was told while the page loaded', async () => {
    await heldByFirst();
    fake.api.me.get.mockResolvedValue(meOf('u2'));
    // The page is not drawn yet: nothing listens.
    for (const message of [undefined, 'u2']) tabs.tell(message);
    await pass(1_000);
    expect(fake.api.me.get).not.toHaveBeenCalled();
    follow();
    await pass();
    expect(fake.api.me.get).toHaveBeenCalledTimes(1);
    expect(app.queryClient.getQueryData(['me'])).toEqual(meOf('u2'));
    expect(members()).toBeUndefined();
  });

  it('asks nothing when it starts to listen and only the same person was told of', async () => {
    await heldByFirst();
    tabs.tell('u1');
    follow();
    await pass(1_000);
    // Nor a second time: what was told is asked about once.
    for (const stop of stops.splice(0)) stop();
    follow();
    await pass(1_000);
    expect(fake.api.me.get).not.toHaveBeenCalled();
  });

  it('a sign-in page that starts to listen asks nothing about what was told before', async () => {
    await heldByFirst();
    tabs.tell('u2');
    follow('/login');
    await pass(1_000);
    expect(fake.api.me.get).not.toHaveBeenCalled();
  });

  it('without BroadcastChannel nothing breaks, and the focus of the window does it', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    await load();
    await heldByFirst();
    follow();
    expect(await app.signInWithCode('a@b.c', '123456')).toBe('session');
    fake.api.me.get.mockResolvedValue(meOf('u2'));
    focus();
    await pass();
    expect(app.queryClient.getQueryData(['me'])).toEqual(meOf('u2'));
    expect(members()).toBeUndefined();
  });

  it('gives up what the person before had begun, as the poll does', async () => {
    const { ownCache } = await import('@erp/runtime');
    await heldByFirst();
    follow();
    const own = ownCache(app.queryClient);
    const save = new MutationObserver(app.queryClient, { mutationFn: () => new Promise(() => {}) });
    void save.mutate();
    // A false message first: the work goes on.
    tabs.tell('u2');
    await pass();
    expect(own.mine()).toBe(true);
    expect(app.queryClient.getMutationCache().getAll()).toHaveLength(1);
    fake.api.me.get.mockResolvedValue(meOf('u2'));
    tabs.tell('u2');
    await pass();
    expect(own.mine()).toBe(false);
    expect(app.queryClient.getMutationCache().getAll()).toHaveLength(0);
  });
});

describe('a second factor is being entered in another tab', () => {
  const begins = (tab = 'x') => tabs.tell({ factor: 'begins', tab });
  const ends = (tab = 'x') => tabs.tell({ factor: 'ends', tab });
  // On screen, as in the app: nothing goes because nobody looked at it for 5 minutes.
  beforeEach(() => {
    for (const key of ['me', 'members']) {
      app.queryClient.setQueryDefaults([key], { gcTime: Number.POSITIVE_INFINITY });
    }
  });

  it('nothing is read until it is over, then once; the same person changes nothing', async () => {
    await heldByFirst();
    const me = app.queryClient.getQueryData(['me']);
    follow();
    // A focus just before it is not read either.
    focus();
    begins();
    tabs.tell(null);
    focus();
    void app.queryClient.refetchQueries({ queryKey: ['me'] });
    await pass(9 * 60_000);
    focus();
    await pass(10_000);
    expect(fake.api.me.get).not.toHaveBeenCalled();
    ends();
    // The sign-in itself is told in the same moment.
    tabs.tell();
    await pass(4_000);
    expect(fake.api.me.get).toHaveBeenCalledTimes(1);
    expect(app.queryClient.getQueryData(['me'])).toBe(me);
    expect(members()).toEqual(['seen by the first']);
    expect(events).toEqual([]);
    // It is awake again.
    await pass(10_000);
    focus();
    await pass();
    expect(fake.api.me.get).toHaveBeenCalledTimes(2);
  });

  it('a tab that never says that it is over is waited for 10 minutes, from its last word', async () => {
    await heldByFirst();
    follow();
    begins();
    await pass(6 * 60_000);
    begins();
    await pass(9 * 60_000);
    expect(fake.api.me.get).not.toHaveBeenCalled();
    fake.api.me.get.mockResolvedValue(meOf('u2'));
    await pass(61_000);
    expect(fake.api.me.get).toHaveBeenCalledTimes(1);
    expect(app.queryClient.getQueryData(['me'])).toEqual(meOf('u2'));
    expect(members()).toBeUndefined();
  });

  it('two at once: the first to end wakes nobody', async () => {
    await heldByFirst();
    follow();
    begins('x');
    begins('y');
    ends('x');
    ends('unknown');
    await pass(1_000);
    expect(fake.api.me.get).not.toHaveBeenCalled();
    ends('y');
    await pass();
    expect(fake.api.me.get).toHaveBeenCalledTimes(1);
  });

  it('a reading that is still under way keeps the rest of the page waiting', async () => {
    await heldByFirst();
    follow();
    begins();
    const list = vi.fn(async () => 'rows');
    void app.queryClient.fetchQuery({ queryKey: ['list'], queryFn: list });
    let answer: (me: unknown) => void = () => {};
    fake.api.me.get.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    ends();
    await pass();
    expect(fake.api.me.get).toHaveBeenCalledTimes(1);
    expect(list).not.toHaveBeenCalled();
    answer(meOf('u1'));
    await pass();
    expect(list).toHaveBeenCalledTimes(1);
  });

  it.each(['/login', '/login/second-factor'])('a tab on %s does not rest', async (path) => {
    await heldByFirst();
    follow(path);
    begins();
    await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
    expect(fake.api.me.get).toHaveBeenCalledTimes(1);
  });

  it('a tab that holds nobody does not rest', async () => {
    follow('/accept-invitation');
    begins();
    await app.queryClient.fetchQuery(app.meQuery());
    expect(fake.api.me.get).toHaveBeenCalledTimes(1);
  });

  it('this tab says so without a name, and that it is over once: also when it is left', async () => {
    await heldByFirst();
    tabs.sent.length = 0;
    app.tellFactor(false);
    app.tellFactor(true);
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('pagehide'));
    app.tellFactor(false);
    app.tellFactor(true);
    app.tellFactor(false);
    const said = tabs.sent as { factor: string; tab: string }[];
    expect(said.map(({ factor }) => factor)).toEqual(['begins', 'ends', 'begins', 'ends']);
    for (const message of said) expect(Object.keys(message)).toEqual(['factor', 'tab']);
    expect(new Set(said.map(({ tab }) => tab)).size).toBe(1);
    expect(JSON.stringify(said)).not.toMatch(/u1|b\.c/);
  });
});

describe('me is refused, but not for want of a session', () => {
  it.each([
    ['somebody else, who may not come in here', () => Response.json(sessionOf('u2')), true],
    ['nobody', () => Response.json(null), true],
    ['the same person', () => Response.json(sessionOf('u1')), false],
    ['no answer', () => new Response('', { status: 503 }), false],
  ])('get-session names %s', async (_name, answer, ended) => {
    await heldByFirst();
    follow();
    fake.api.me.get.mockRejectedValue(refusal('FORBIDDEN'));
    session = answer;
    tabs.tell();
    await pass();
    expect(events).toEqual(ended ? ['unauthenticated'] : []);
  });
});

describe('the user comes back to the window', () => {
  it('reads me at once, at most once in 5 seconds, and does not forget the last time', async () => {
    await heldByFirst();
    follow();
    // A browser may tell of it twice.
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    focus();
    await pass();
    expect(fake.api.me.get).toHaveBeenCalledTimes(1);
    await pass(1_000);
    focus();
    focus();
    await pass(3_000);
    expect(fake.api.me.get).toHaveBeenCalledTimes(1);
    await pass(1_000);
    expect(fake.api.me.get).toHaveBeenCalledTimes(2);
    await pass(60_000);
    expect(fake.api.me.get).toHaveBeenCalledTimes(2);
  });

  it('not when it is hidden, nor after the page stopped listening', async () => {
    await heldByFirst();
    follow();
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    hidden.mockRestore();
    await pass(10_000);
    focus();
    for (const stop of stops.splice(0)) stop();
    focus();
    tabs.tell('u2');
    await pass(10_000);
    expect(fake.api.me.get).not.toHaveBeenCalled();
  });
});

describe('what a tab says', () => {
  it('whom it learned of before this code was there', async () => {
    vi.resetModules();
    const { queryClient } = await import('../src/api.ts');
    queryClient.setQueryData(['me'], meOf('u3'));
    expect(tabs.sent).toEqual([]);
    await import('../src/session-signal.ts');
    expect(tabs.sent).toEqual(['u3']);
  });

  it('who it learned is signed in, once per person, and again after somebody signed out', async () => {
    await heldByFirst();
    await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
    expect(tabs.sent).toEqual(['u1']);
    await app.signOut();
    await told();
    expect(tabs.sent).toEqual(['u1', null]);
    await app.queryClient.fetchQuery(app.meQuery());
    expect(tabs.sent).toEqual(['u1', null, 'u1']);
  });

  it('a finished typed sign-in, without saying whose; not a challenge or a refusal', async () => {
    const answer = (body: unknown, status = 200) =>
      vi.mocked(fetch).mockResolvedValueOnce(Response.json(body, { status }));
    answer({ twoFactorRedirect: true });
    expect(await app.signInWithCode('a@b.c', '123456')).toBe('challenge');
    answer({}, 400);
    expect(await app.signInWithCode('a@b.c', '123456')).toBe('refused');
    await told();
    expect(tabs.sent).toEqual([]);
    expect(await app.signInWithCode('a@b.c', '123456')).toBe('session');
    await told();
    expect(tabs.sent).toEqual([undefined]);
  });

  it('a sign-out only once the server answered', async () => {
    let answered: (r: Response) => void = () => {};
    vi.mocked(fetch).mockReturnValueOnce(new Promise((resolve) => (answered = resolve)));
    const done = app.signOut();
    await pass(1_000);
    await told();
    expect(tabs.sent).toEqual([]);
    answered(Response.json({}));
    await done;
    await told();
    expect(tabs.sent).toEqual([null]);
  });

  it('a sign-out the server did not confirm: nothing on a try without its yes, then once', async () => {
    leaves(new TypeError('Failed to fetch'), 503, 429);
    let ended = false;
    void app.signOut().then(() => {
      ended = true;
    });
    // No answer, then refused after 2 s, then again after 5 s more: still signed in, in every tab.
    for (const [ms, tries] of [
      [1_000, 1],
      [1_000, 2],
      [5_000, 3],
    ] as const) {
      await pass(ms);
      await told();
      expect([asked('/api/auth/sign-out'), tabs.sent, ended]).toEqual([tries, [], false]);
      expect(stillSignedIn()).toBe(true);
    }
    await pass(15_000);
    await told();
    expect([asked('/api/auth/sign-out'), tabs.sent, ended]).toEqual([4, [null], true]);
    expect(stillSignedIn()).toBe(false);
  });

  it('a second press joins the first: the server is asked by one, and the tabs are told once', async () => {
    let answered: (r: Response) => void = () => {};
    vi.mocked(fetch).mockReturnValueOnce(new Promise((resolve) => (answered = resolve)));
    const both = Promise.all([app.signOut(), app.signOut()]);
    await pass(1_000);
    answered(Response.json({}));
    expect(await both).toEqual([true, true]);
    await told();
    expect([asked('/api/auth/sign-out'), tabs.sent]).toEqual([1, [null]]);
    // The next one is a sign-out of its own.
    await app.signOut();
    await told();
    expect([asked('/api/auth/sign-out'), tabs.sent]).toEqual([2, [null, null]]);
  });

  it('a sign-out that waits for the server asks at once when another tab tells of one', async () => {
    leaves(503);
    let ended = false;
    void app.signOut().then(() => {
      ended = true;
    });
    await pass(1_000);
    // A sign-in told meanwhile is no reason to ask: the session may be that person's.
    tabs.tell('u2');
    tabs.tell();
    await pass(500);
    expect([asked('/api/auth/sign-out'), ended]).toEqual([1, false]);
    tabs.tell(null);
    await pass(0);
    await told();
    expect([asked('/api/auth/sign-out'), ended]).toEqual([2, true]);
    expect(tabs.sent).toEqual(['u2', undefined, null, null]);
  });

  it('nothing when the server names another sign-in, and the press never ends as a sign-out', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await app.queryClient.fetchQuery(app.ownerQuery());
    await told();
    const before = [...tabs.sent];
    const plain = vi.mocked(fetch).getMockImplementation();
    const named: unknown[] = [];
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (url !== '/api/auth/sign-out')
        return (plain?.(url, init) ?? Response.json({})) as Response;
      named.push(new Headers(init?.headers).get('x-erp-sign-out-of'));
      return Response.json({ code: 'ANOTHER_SESSION' }, { status: 409 });
    });
    const ended = vi.fn();
    void app.signOut().then(ended, ended);
    await pass(3_600_000);
    await told();
    expect(named).toEqual(['u1']);
    expect(tabs.sent).toEqual(before);
    expect(ended).not.toHaveBeenCalled();
    expect(stillSignedIn()).toBe(true);
    expect(app.queryClient.getQueryData(['owner'])).toBeUndefined();
  });

  it('under the cover of such a sign-out it is not read who is signed in', async () => {
    leaves(503);
    void app.signOut();
    await pass(1_000);
    vi.mocked(fetch).mockClear();
    await expect(app.queryClient.fetchQuery({ ...app.ownerQuery(), retry: false })).rejects.toThrow(
      'signing out',
    );
    expect(asked('/api/auth/get-session')).toBe(0);
    expect(app.queryClient.getQueryData(['owner'])).toBeUndefined();
    expect(tabs.sent).toEqual([]);
    await pass(1_000);
    expect(stillSignedIn()).toBe(false);
  });

  it('never an address, a name or anything of the session', async () => {
    await app.signInWithCode('u1@b.c', '123456');
    await heldByFirst();
    await app.queryClient.fetchQuery(app.ownerQuery());
    await app.signOut();
    await told();
    expect(tabs.sent.length).toBeGreaterThan(2);
    for (const message of tabs.sent) expect([undefined, null, 'u1']).toContain(message);
  });
});

describe('the platform address, which has no me', () => {
  const owner = () => app.queryClient.getQueryData(['owner']);
  async function platformOfFirst(): Promise<void> {
    await app.queryClient.fetchQuery(app.ownerQuery());
    app.queryClient.setQueryData(['tenants'], { tenants: ['of the first'] });
    app.queryClient.setQueryData(['branding', 'design-default'], 'default');
    vi.mocked(fetch).mockClear();
  }

  it('keeps the id and the address, and nothing else of the answer', async () => {
    await platformOfFirst();
    expect(owner()).toEqual({ id: 'u1', email: 'u1@b.c' });
    const all = app.queryClient.getQueryCache().getAll();
    const kept = JSON.stringify(all.map((q) => [q.queryKey, q.state]));
    for (const secret of [TOKEN, 'session-id', '10.1.2.3', 'Name of', 'twoFactor']) {
      expect(kept).not.toContain(secret);
    }
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(TOKEN);
  });

  it('is empty in the tick in which another id is known, whoever asked', async () => {
    const { ownCache } = await import('@erp/runtime');
    await platformOfFirst();
    const save = new MutationObserver(app.queryClient, { mutationFn: () => new Promise(() => {}) });
    void save.mutate();
    const own = ownCache(app.queryClient);
    const seen: unknown[] = [];
    stops.push(
      app.onAppEvent('other-person', () => {
        const { queryClient } = app;
        seen.push(queryClient.getQueryData(['tenants']), queryClient.getMutationCache().getAll());
      }),
    );
    app.queryClient.setQueryData(['owner'], { id: 'u2', email: 'u2@b.c' });
    expect(app.queryClient.getQueryData(['tenants'])).toBeUndefined();
    expect(seen).toEqual([undefined, []]);
    expect(own.mine()).toBe(false);
    // The platform's own look is nobody's.
    expect(app.queryClient.getQueryData(['branding', 'design-default'])).toBe('default');
  });

  it('asks get-session once for a burst, and nothing for the same person', async () => {
    await platformOfFirst();
    follow('/');
    tabs.tell('u1');
    await pass(1_000);
    expect(asked('/api/auth/get-session')).toBe(0);
    session = () => Response.json(sessionOf('u2'));
    for (const message of [null, undefined, 'u2']) tabs.tell(message);
    await pass();
    expect(asked('/api/auth/get-session')).toBe(1);
    expect(owner()).toEqual({ id: 'u2', email: 'u2@b.c' });
    expect(app.queryClient.getQueryData(['tenants'])).toBeUndefined();
    expect(events).toEqual(['other-person']);
  });

  it('nobody goes the way of an ended session', async () => {
    await platformOfFirst();
    follow('/');
    session = () => Response.json(null);
    tabs.tell(null);
    await pass();
    expect(events).toEqual(['unauthenticated']);
  });

  it('an answer that does not come changes nothing', async () => {
    await platformOfFirst();
    follow('/');
    session = () => new Response('', { status: 503 });
    tabs.tell();
    await pass();
    expect(events).toEqual([]);
    expect(owner()).toEqual({ id: 'u1', email: 'u1@b.c' });
    expect(app.queryClient.getQueryData(['tenants'])).toEqual({ tenants: ['of the first'] });
  });

  it('opens for somebody not known when the server did not say, and leaves them for whoever is named', async () => {
    session = () => new Response('', { status: 503 });
    await app.queryClient.fetchQuery(app.ownerQuery());
    expect(owner()).toEqual({ id: '', email: '' });
    expect(tabs.sent).toEqual([]);
    app.queryClient.setQueryData(['tenants'], { tenants: ['of somebody'] });
    follow('/');
    session = () => Response.json(sessionOf('u2'));
    tabs.tell();
    await pass();
    expect(events).toEqual(['other-person']);
    expect(app.queryClient.getQueryData(['tenants'])).toBeUndefined();
  });
});
