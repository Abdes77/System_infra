// The app's own query client when somebody else signed in in another tab (orders 387 and 396): what
// was read for the user before goes in the tick in which `me` names the new one, the workspace's
// branding stays, and a save made without a connection fails at once instead of being sent later
// under another session. The API client is a fake; the query client is the app's.
import { MutationObserver, onlineManager, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  api: { me: { get: vi.fn() }, config: { resolved: vi.fn() }, members: { list: vi.fn() } },
}));
vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));

const meOf = (user: string) => ({
  user: { id: user },
  tenant: { id: 't1' },
  permissionsVersion: 1,
});
type App = typeof import('../src/api.ts');
let app: App;
const stops: (() => void)[] = [];

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  app = await import('../src/api.ts');
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  app.queryClient.clear();
  onlineManager.setOnline(true);
});

const data = (key: string[]) => app.queryClient.getQueryData(key);

describe('another user in this page', () => {
  it('loses what was read for the one before in the same tick; the branding stays', async () => {
    const { queryClient, configQuery } = app;
    fake.api.config.resolved.mockResolvedValue('of the first');
    queryClient.setQueryData(['me'], meOf('u1'));
    queryClient.setQueryData(['members'], ['seen by the first']);
    queryClient.setQueryData(['branding'], { name: 'Acme' });
    const shown = new QueryObserver(queryClient, configQuery());
    stops.push(shown.subscribe(() => {}));
    await vi.waitFor(() => expect(shown.getCurrentResult().data).toBe('of the first'));

    fake.api.config.resolved.mockResolvedValue('of the second');
    queryClient.setQueryData(['me'], meOf('u2'));
    expect(data(['members'])).toBeUndefined();
    expect(data(['config'])).toBeUndefined();
    expect(shown.getCurrentResult().data).toBeUndefined();
    expect(data(['branding'])).toEqual({ name: 'Acme' });
    expect(data(['me'])).toEqual(meOf('u2'));
    await vi.waitFor(() => expect(shown.getCurrentResult().data).toBe('of the second'));
  });

  it('keeps no save of the one before, whose variables are theirs', async () => {
    const { queryClient } = app;
    queryClient.setQueryData(['me'], meOf('u1'));
    const save = new MutationObserver(queryClient, { mutationFn: () => new Promise(() => {}) });
    void save.mutate();
    expect(queryClient.getMutationCache().getAll()).toHaveLength(1);
    queryClient.setQueryData(['me'], meOf('u2'));
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
  });

  it('empties the client a page was read into before its own me came', async () => {
    const { runtimeClient } = await import('../src/page-data.ts');
    const client = runtimeClient(meOf('u1'));
    client.setQueryData(['records', 't1'], 'read ahead for the first');
    client.setQueryData(['me'], meOf('u2'));
    expect(client.getQueryData(['records', 't1'])).toBeUndefined();
  });

  it('keeps everything when me names the same user again', () => {
    const { queryClient } = app;
    queryClient.setQueryData(['me'], meOf('u1'));
    queryClient.setQueryData(['members'], ['x']);
    queryClient.setQueryData(['me'], { ...meOf('u1'), permissionsVersion: 2 });
    expect(data(['members'])).toEqual(['x']);
  });
});

describe('the session ends in this tab', () => {
  /** Whether what the first person began may still go on, by a client no page draws any more. */
  async function held(): Promise<() => boolean> {
    const { ownCache } = await import('@erp/runtime');
    const { runtimeClient } = await import('../src/page-data.ts');
    const of = [app.queryClient, runtimeClient(meOf('u1'))].map((c) => ownCache(c).mine);
    expect(of.map((mine) => mine())).toEqual([true, true]);
    return () => of.some((mine) => mine());
  }

  it('by signing out: nothing the user began goes on after', async () => {
    vi.stubGlobal('__BUILD_ID__', 'test');
    vi.stubGlobal('fetch', async () => new Response('{}'));
    try {
      app.queryClient.setQueryData(['me'], meOf('u1'));
      const goesOn = await held();
      await app.signOut();
      expect(goesOn()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('by a refused session: the same', async () => {
    app.queryClient.setQueryData(['me'], meOf('u1'));
    const goesOn = await held();
    app.emitAppEvent('unauthenticated');
    expect(goesOn()).toBe(false);
  });
});

describe('a save without a connection', () => {
  it('fails at once and is not sent when the connection returns', async () => {
    const send = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    onlineManager.setOnline(false);
    const save = new MutationObserver(app.queryClient, { mutationFn: send });
    await expect(save.mutate()).rejects.toThrow('Failed to fetch');
    expect(save.getCurrentResult()).toMatchObject({ isError: true, isPaused: false });
    onlineManager.setOnline(true);
    await app.queryClient.resumePausedMutations();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
