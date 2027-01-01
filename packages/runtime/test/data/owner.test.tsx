// Two people of one workspace in one browser, in the runtime (orders 387 and 396): `me.get` names
// another user than before, because somebody else signed in in another tab. The keys of the cache
// name no user and two people of one role share `permissionsVersion`, so the user id alone tells
// them apart. Nothing of the first may be held once the second is known, nor drawn, not even until
// the next frame; what the first began never lands in the second's cache and is never sent again.
import { useTimeline } from '@erp/blocks';
import type { RecordRow } from '@erp/records/model';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, type ReactNode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME_KEY } from '../../src/data/keys.ts';
import {
  type Connection,
  type ConnectionState,
  createRuntimeQueryClient,
  type OfflineRuntime,
  onOtherUser,
  pendingView,
  RuntimeDataProvider,
} from '../../src/index.ts';
import {
  actions,
  comment,
  deferred,
  type FakeApi,
  FakeApiError,
  fakeApi,
  fakeComments,
  meOf,
  Probe,
  row,
  seen,
  TotalsProbe,
  tick,
  titles,
} from './helpers.tsx';

const FIRST = [row('a', { title: 'Of the first' })];
const SECOND = [row('b', { title: 'Of the second' })];
const page = (rows: RecordRow[]) => ({ rows, nextCursor: null });

let host: HTMLElement;
let root: Root;
let client: QueryClient;

// Loaded when a record's timeline is first read; here ahead, for its transform does not run on a
// faked clock, and a press below is meant to send at once.
beforeAll(async () => {
  await import('../../src/data/timeline/writes.ts');
});
beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client = createRuntimeQueryClient();
});
afterEach(async () => {
  onlineManager.setOnline(true);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

async function mount(fake: FakeApi, node: ReactNode, offline?: OfflineRuntime): Promise<void> {
  await act(async () => {
    root.render(
      <RuntimeDataProvider
        api={fake.api}
        queryClient={client}
        {...(offline ? { offline } : {})}
        fallback={<p>loading me</p>}
      >
        {node}
      </RuntimeDataProvider>,
    );
  });
  await tick(1);
}

/** The server knows the second user from now on; the page has not asked yet. */
function secondSignsIn(fake: FakeApi, rows: RecordRow[] = SECOND): void {
  fake.me.mockImplementation(async () => meOf({ user: 'u2' }));
  fake.list.mockImplementation(async () => page(rows));
  fake.get.mockImplementation(async () => rows[0] ?? null);
}

/** What the cache holds beside `me`. */
const held = () =>
  JSON.stringify(
    client
      .getQueryCache()
      .getAll()
      .filter((q) => q.queryKey[0] !== 'me')
      .map((q) => q.state.data ?? null),
  );

/** Every state of the cache from now on that holds `word`, however short. */
function holding(word: string): string[] {
  const states: string[] = [];
  client.getQueryCache().subscribe(() => {
    const state = held();
    if (state.includes(word)) states.push(state);
  });
  return states;
}

/** `me` names the second user, and what React does in the same task is done: no timer has run. */
async function learnInThisTask(): Promise<void> {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  client.setQueryData(['me'], meOf({ user: 'u2' }));
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}
const learn = () =>
  act(async () => {
    client.setQueryData(['me'], meOf({ user: 'u2' }));
  });

describe('another user of the same role', () => {
  it('empties the cache in the tick in which me names them', async () => {
    const fake = fakeApi(FIRST);
    await mount(
      fake,
      <>
        <Probe recordId="a" />
        <TotalsProbe />
      </>,
    );
    client.setQueryData(['records', 't1', 'invoice', 'list', {}], { pages: [] });
    client.setQueryData(['people', 't1', 'person', 'u9'], 'Known to the first');
    expect(held()).toContain('Of the first');
    // Anybody who hears of the new `me` finds the cache empty: this listener is the last.
    const heard: string[] = [];
    client.getQueryCache().subscribe(({ type, query }) => {
      if (type === 'updated' && query.queryKey[0] === 'me') heard.push(held());
    });
    await act(async () => {
      client.setQueryData(['me'], meOf({ user: 'u2' }));
      expect(held()).toBe('[]');
    });
    expect(heard[0]).toBe('[]');
  });

  it('draws nothing of the first any more before the browser can paint', async () => {
    const fake = fakeApi(FIRST);
    await mount(fake, <Probe recordId="a" />);
    expect(titles()).toEqual(['Of the first']);
    const answer = deferred<ReturnType<typeof page>>();
    fake.list.mockImplementation(() => answer.promise);
    await learnInThisTask();
    expect(host.textContent).not.toContain('Of the first');
    expect(seen.records?.status).toBe('pending');
    expect(seen.record?.row).toBeNull();
  });

  it('shows the second their own rows after the poll of me.get', async () => {
    const fake = fakeApi(FIRST);
    await mount(fake, <Probe />);
    secondSignsIn(fake);
    await tick(30_500);
    expect(titles()).toEqual(['Of the second']);
    expect(held()).not.toContain('Of the first');
  });

  it('drops an answer to the first that comes late', async () => {
    const fake = fakeApi(FIRST);
    const late = deferred<ReturnType<typeof page>>();
    fake.list.mockImplementationOnce(() => late.promise);
    await mount(fake, <Probe />);
    secondSignsIn(fake);
    await learn();
    await act(async () => late.resolve(page(FIRST)));
    await tick(1);
    expect(titles()).toEqual(['Of the second']);
    expect(held()).not.toContain('Of the first');
  });

  it('drops what was read ahead for the first, also when its answer comes after the change', async () => {
    const ahead = deferred<unknown>();
    client.setQueryData(ME_KEY, meOf());
    // Entries nobody shows: read ahead of a click, with keys the runtime does not know.
    await client.prefetchQuery({ queryKey: ['ahead', 'a'], queryFn: async () => 'Of the first' });
    const late = client.prefetchQuery({ queryKey: ['ahead', 'b'], queryFn: () => ahead.promise });
    client.setQueryData(ME_KEY, { ...meOf(), user: { ...meOf().user, id: 'u2' } });
    expect(
      client
        .getQueryCache()
        .getAll()
        .map((q) => q.queryKey),
    ).toEqual([ME_KEY]);
    ahead.resolve('Of the first, late');
    await late;
    expect(
      client
        .getQueryCache()
        .getAll()
        .map((q) => q.queryKey),
    ).toEqual([ME_KEY]);
  });

  it('tells the page once, with the emptied client, so that others can read me again', async () => {
    const heard: unknown[] = [];
    const stop = onOtherUser((now) =>
      heard.push([now.user.id, client.getQueryCache().getAll().length]),
    );
    const second = { ...meOf(), user: { ...meOf().user, id: 'u2' } };
    client.setQueryData(ME_KEY, meOf());
    client.setQueryData(['records'], FIRST);
    client.setQueryData(ME_KEY, { ...meOf() });
    expect(heard).toEqual([]);
    client.setQueryData(ME_KEY, second);
    client.setQueryData(ME_KEY, { ...second });
    expect(heard).toEqual([['u2', 1]]);
    stop();
    client.setQueryData(ME_KEY, meOf());
    expect(heard).toHaveLength(1);
  });

  it('goes in the tick in which another client of the page learns it, and reads me itself', async () => {
    const fake = fakeApi(FIRST);
    await mount(fake, <Probe recordId="a" />);
    expect(titles()).toEqual(['Of the first']);
    secondSignsIn(fake);
    const asked = fake.me.mock.calls.length;
    const shell = createRuntimeQueryClient();
    shell.setQueryData(ME_KEY, meOf());
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
    shell.setQueryData(ME_KEY, meOf({ user: 'u2' }));
    expect(held()).not.toContain('Of the first');
    expect(client.getQueryData(ME_KEY)).toBeUndefined();
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    expect(host.textContent).not.toContain('Of the first');
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await tick(1);
    expect(fake.me.mock.calls.length).toBe(asked + 1);
    expect(titles()).toEqual(['Of the second']);
  });

  it('drops the answer to a me asked for the first once another client learned of the second', async () => {
    const fake = fakeApi(FIRST);
    await mount(fake, <Probe />);
    const late = deferred<ReturnType<typeof meOf>>();
    fake.me.mockImplementationOnce(() => late.promise);
    void client.refetchQueries({ queryKey: ME_KEY });
    secondSignsIn(fake);
    const shell = createRuntimeQueryClient();
    shell.setQueryData(ME_KEY, meOf());
    await act(async () => {
      shell.setQueryData(ME_KEY, meOf({ user: 'u2' }));
    });
    await act(async () => late.resolve(meOf()));
    await tick(1);
    expect(client.getQueryData(ME_KEY)).toMatchObject({ user: { id: 'u2' } });
    expect(titles()).toEqual(['Of the second']);
  });

  it('leaves no half-written text of the first on screen', async () => {
    function Draft() {
      const [text, setText] = useState('');
      return (
        <button type="button" onClick={() => setText('typed by the first')}>
          {text}
        </button>
      );
    }
    await mount(fakeApi(FIRST), <Draft />);
    await act(async () => host.querySelector('button')?.click());
    expect(host.textContent).toBe('typed by the first');
    await learnInThisTask();
    expect(host.textContent).toBe('');
  });

  it('leaves the page alone when me names the same user again', async () => {
    const fake = fakeApi(FIRST);
    await mount(fake, <Probe />);
    client.setQueryData(['records', 't1', 'invoice', 'list', {}], { pages: [] });
    const calls = fake.list.mock.calls.length;
    await act(async () => {
      client.setQueryData(['me'], meOf());
    });
    expect(client.getQueryData(['records', 't1', 'invoice', 'list', {}])).toBeDefined();
    expect(fake.list.mock.calls.length).toBe(calls);
  });

  it('empties a client that was read into for the first before me was known', async () => {
    client = createRuntimeQueryClient({ owner: meOf() });
    client.setQueryData(['records', 't1', 'invoice', 'list', {}], { pages: [page(FIRST)] });
    const fake = fakeApi(SECOND);
    secondSignsIn(fake);
    await mount(fake, <Probe />);
    expect(titles()).toEqual(['Of the second']);
    expect(held()).not.toContain('Of the first');
  });
});

describe('a write of the first that ends after the second is known', () => {
  /** Starts the change, lets the second in, ends the call as `end` says. */
  // Who called is told the same of every end: an action goes on with an answer, in the second's name.
  async function lateWrite(end: 'answer' | 'conflict' | 'refusal'): Promise<string> {
    const fake = fakeApi(FIRST);
    await mount(fake, <Probe recordId="a" />);
    const call = deferred<RecordRow>();
    fake.update.mockImplementationOnce(() => call.promise);
    let outcome = 'open';
    await act(async () => {
      actions()
        .updateRecord('task', 'a', 1, { title: 'Written by the first' })
        .then(
          () => (outcome = 'applied'),
          (error: { code: string }) => (outcome = error.code),
        );
    });
    await tick(1);
    expect(titles()).toEqual(['Written by the first']);
    secondSignsIn(fake);
    await learn();
    const states = holding('first');
    const current = row('a', { title: 'Of the first, newer' }, 3);
    await act(async () => {
      if (end === 'answer') call.resolve(row('a', { title: 'Written by the first' }, 2));
      else if (end === 'conflict') call.reject(new FakeApiError('CONFLICT', { current }));
      else call.reject(new FakeApiError('FORBIDDEN'));
    });
    await tick(1);
    expect(titles()).toEqual(['Of the second']);
    expect(states).toEqual([]);
    return outcome;
  }

  it('puts the server’s row nowhere', async () => {
    expect(await lateWrite('answer')).toBe('UNAUTHENTICATED');
  });
  it('puts the current row of a conflict nowhere', async () => {
    expect(await lateWrite('conflict')).toBe('UNAUTHENTICATED');
  });
  it('takes nothing back into the second’s cache', async () => {
    expect(await lateWrite('refusal')).toBe('UNAUTHENTICATED');
  });

  it('is not sent again in the name of the second', async () => {
    const fake = fakeApi(FIRST);
    await mount(fake, <Probe />);
    fake.update.mockImplementation(async () => {
      throw new TypeError('Failed to fetch');
    });
    const ended = vi.fn();
    await act(async () => {
      actions().updateRecord('task', 'a', 1, { title: 'x' }).catch(ended);
    });
    expect(fake.update).toHaveBeenCalledTimes(1);
    secondSignsIn(fake);
    await learn();
    await tick(10_000);
    expect(fake.update).toHaveBeenCalledTimes(1);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('is not begun either, by an action of the first that goes on', async () => {
    const fake = fakeApi(FIRST);
    await mount(fake, <Probe />);
    const first = actions();
    secondSignsIn(fake);
    await learn();
    let code = '';
    await act(async () => {
      await first.updateRecord('task', 'a', 1, { title: 'x' }).catch((e) => (code = e.code));
    });
    expect(code).toBe('UNAUTHENTICATED');
    expect(fake.update).not.toHaveBeenCalled();
  });

  it('takes no timeline of the first back into the second’s cache', async () => {
    const fake = fakeApi(FIRST);
    const fakes = fakeComments([
      comment('c1', '2026-01-01T00:00:00.000000Z', { body: 'A word of the first', mine: true }),
    ]);
    Object.assign(fake.api, { comments: fakes.comments });
    const features = ['core', 'records.comments'];
    fake.me.mockImplementation(async () => ({ ...meOf(), features }));
    let timeline: ReturnType<typeof useTimeline> | undefined;
    function Timeline() {
      timeline = useTimeline('task', 'a');
      return null;
    }
    await mount(fake, <Timeline />);
    expect(held()).toContain('A word of the first');
    const call = deferred<never>();
    fakes.edit.mockImplementationOnce(() => call.promise);
    const ended = vi.fn();
    await act(async () => {
      timeline?.edit('c1', 'Another word of the first').catch(ended);
    });
    fakes.list.mockImplementation(async () => ({ entries: [], nextCursor: null }));
    await act(async () => {
      client.setQueryData(['me'], { ...meOf({ user: 'u2' }), features });
    });
    const states = holding('word of the first');
    await act(async () => call.reject(new FakeApiError('FORBIDDEN')));
    await tick(1);
    expect(ended.mock.calls).toMatchObject([[{ code: 'UNAUTHENTICATED' }]]);
    expect(states).toEqual([]);
  });

  it('sends no change of a comment in the name of the second', async () => {
    const fake = fakeApi(FIRST);
    const fakes = fakeComments([comment('c1', '2026-01-01T00:00:00.000000Z', { mine: true })]);
    Object.assign(fake.api, { comments: fakes.comments });
    const features = ['core', 'records.comments'];
    fake.me.mockImplementation(async () => ({ ...meOf(), features }));
    let timeline: ReturnType<typeof useTimeline> | undefined;
    function Timeline() {
      timeline = useTimeline('task', 'a');
      return null;
    }
    await mount(fake, <Timeline />);
    const first = timeline as ReturnType<typeof useTimeline>;
    await act(async () => {
      client.setQueryData(['me'], { ...meOf({ user: 'u2' }), features });
    });
    const codes: string[] = [];
    await act(async () => {
      for (const change of [first.edit('c1', 'x'), first.remove('c1')]) {
        await change.catch((error) => codes.push(error.code));
      }
    });
    expect(codes).toEqual(['UNAUTHENTICATED', 'UNAUTHENTICATED']);
    expect(fakes.edit).not.toHaveBeenCalled();
    expect(fakes.remove).not.toHaveBeenCalled();
  });
});

describe('a save without a connection', () => {
  it('fails at once, and is not sent when the connection returns', async () => {
    const fake = fakeApi(FIRST);
    await mount(fake, <Probe />);
    onlineManager.setOnline(false);
    fake.update.mockImplementation(async () => {
      throw new TypeError('Failed to fetch');
    });
    const ended = vi.fn();
    await act(async () => {
      actions().updateRecord('task', 'a', 1, { title: 'Not saved' }).catch(ended);
    });
    expect(ended).toHaveBeenCalledTimes(1);
    expect(titles()).toEqual(['Of the first']);
    expect(
      client
        .getMutationCache()
        .getAll()
        .filter((m) => m.state.isPaused),
    ).toEqual([]);
    const sent = fake.update.mock.calls.length;
    await act(async () => onlineManager.setOnline(true));
    await tick(60_000);
    expect(fake.update).toHaveBeenCalledTimes(sent);
  });
});

describe('offline use of the first', () => {
  function fakeOffline(owner?: OfflineRuntime['owner']) {
    let state: ConnectionState = 'online';
    const connection: Connection = {
      state: () => state,
      subscribe: () => () => {},
      reportFailure: () => {},
      reportAnswer: () => {},
      stop: () => {},
    };
    const nothing = pendingView([]);
    const workingSet = vi.fn(async () => FIRST);
    const submit = vi.fn(async () => ({ kind: 'queued' as const, item: null }));
    const runtime: OfflineRuntime = {
      ...(owner ? { owner } : {}),
      connection,
      pending: () => nothing,
      subscribe: () => () => {},
      source: {
        open: () => true,
        stored: async () => undefined,
        workingSet,
        labelFieldId: () => null,
        type: (id) => ({ id, key: id, storage: 'json', fields: [] }),
        scope: () => ({ user: { id: 'u1' }, now: '2026-01-01T00:00:00.000Z' }),
      },
      writes: { active: () => true, submit },
    };
    return { runtime, workingSet, submit, go: (next: ConnectionState) => (state = next) };
  }

  it('answers and takes nothing for the second', async () => {
    const offline = fakeOffline({ tenant: { id: 't1' }, user: { id: 'u1' } });
    const fake = fakeApi(FIRST);
    await mount(fake, <Probe />, offline.runtime);
    secondSignsIn(fake);
    // The server names the second, then gives no answer to a read.
    fake.list.mockImplementation(async () => {
      throw new TypeError('Failed to fetch');
    });
    await learn();
    await tick(1);
    expect(offline.workingSet).not.toHaveBeenCalled();
    expect(titles()).toEqual([]);
    await act(async () => {
      await actions().updateRecord('task', 'b', 1, { title: 'x' });
    });
    expect(offline.submit).not.toHaveBeenCalled();
    expect(fake.update).toHaveBeenCalledTimes(1);
  });

  it('takes no change of an action of the first that goes on, and gives it no late answer', async () => {
    const offline = fakeOffline({ tenant: { id: 't1' }, user: { id: 'u1' } });
    const fake = fakeApi(FIRST);
    await mount(fake, <Probe />, offline.runtime);
    const first = actions();
    const held = deferred<Awaited<ReturnType<typeof offline.submit>>>();
    offline.submit.mockImplementationOnce(() => held.promise);
    const codes: unknown[] = [];
    const change = () =>
      first.updateRecord('task', 'a', 1, { title: 'x' }).then(
        () => codes.push('applied'),
        (error) => codes.push(error.code),
      );
    await act(async () => void change());
    secondSignsIn(fake);
    await learn();
    await act(async () => held.resolve({ kind: 'queued', item: null }));
    await act(async () => void (await change()));
    expect(codes).toEqual(['UNAUTHENTICATED', 'UNAUTHENTICATED']);
    expect(offline.submit).toHaveBeenCalledTimes(1);
    expect(fake.update).not.toHaveBeenCalled();
  });

  it('still answers for the first', async () => {
    const offline = fakeOffline({ tenant: { id: 't1' }, user: { id: 'u1' } });
    const fake = fakeApi(FIRST);
    fake.list.mockImplementation(async () => {
      throw new TypeError('Failed to fetch');
    });
    await mount(fake, <Probe />, offline.runtime);
    expect(offline.workingSet).toHaveBeenCalled();
    expect(titles()).toEqual(['Of the first']);
  });
});
