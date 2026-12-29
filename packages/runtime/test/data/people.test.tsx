// The people lookup of the data layer (step T07AS03): `BlockRuntime.people` exists when the client
// can call `people.list`; `usePeople` searches with `limit: 10` and asks nothing for an empty
// query; `usePeopleNames` asks once for the ids it does not know yet; without the member both
// wrappers answer empty and `hasPeople()` is false.
import {
  type BlockRuntime,
  BlockRuntimeContext,
  hasPeople,
  type PeopleState,
  useBlockRuntime,
  usePeople,
  usePeopleNames,
  usePeopleNamesState,
} from '@erp/blocks';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRuntimeQueryClient, RuntimeDataProvider } from '../../src/index.ts';
import { deferred, fakeApi, flush, type Mounted, meOf, mountRuntime, tick } from './helpers.tsx';

const PEOPLE = [
  { id: 'u1', name: 'Ann Lee' },
  { id: 'u2', name: 'Mary Annabel' },
  { id: 'u3', name: 'Bob Stone' },
];

let mounted: Mounted | undefined;
const seen: {
  runtime?: BlockRuntime;
  people?: PeopleState;
  names?: Record<string, string>;
  has?: boolean;
} = {};

beforeEach(() => {
  vi.useFakeTimers();
  for (const key of Object.keys(seen)) delete seen[key as keyof typeof seen];
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

function Probe({ query, ids }: { query: string; ids: readonly string[] }) {
  seen.runtime = useBlockRuntime();
  seen.people = usePeople(query);
  seen.names = usePeopleNames(ids);
  seen.has = hasPeople();
  return null;
}

function peopleList() {
  return vi.fn(async (input: { query?: string; ids?: string[]; limit?: number }) => {
    if (input.ids) {
      return { people: input.ids.flatMap((id) => PEOPLE.filter((p) => p.id === id)) };
    }
    const q = (input.query ?? '').toLowerCase();
    return {
      people: PEOPLE.filter((p) =>
        p.name
          .toLowerCase()
          .split(' ')
          .some((w) => w.startsWith(q)),
      ).slice(0, input.limit ?? 10),
    };
  });
}

function withPeople(list = peopleList()) {
  const fake = fakeApi();
  return { api: { ...fake.api, people: { list } }, list };
}

describe('BlockRuntime.people', () => {
  it('exists when the client has people.list', async () => {
    const { api } = withPeople();
    mounted = await mountRuntime(api, <Probe query="" ids={[]} />);
    expect(seen.runtime?.people).toBeDefined();
    expect(seen.has).toBe(true);
  });

  it('is absent without people.list, and the wrappers answer empty', async () => {
    const fake = fakeApi();
    mounted = await mountRuntime(fake.api, <Probe query="ann" ids={['u1']} />);
    expect(seen.runtime?.people).toBeUndefined();
    expect(seen.has).toBe(false);
    expect(seen.people).toEqual({ status: 'success', people: [] });
    expect(seen.names).toEqual({});
  });
});

describe('usePeople', () => {
  it('searches with limit 10 and gives back the people', async () => {
    const { api, list } = withPeople();
    mounted = await mountRuntime(api, <Probe query=" ann " ids={[]} />);
    await flush();
    expect(list).toHaveBeenCalledWith({ query: 'ann', limit: 10 });
    expect(seen.people).toEqual({
      status: 'success',
      people: [
        { id: 'u1', name: 'Ann Lee' },
        { id: 'u2', name: 'Mary Annabel' },
      ],
    });
  });

  it('asks nothing for an empty query', async () => {
    const { api, list } = withPeople();
    mounted = await mountRuntime(api, <Probe query="   " ids={[]} />);
    await flush();
    expect(list).not.toHaveBeenCalled();
    expect(seen.people).toEqual({ status: 'success', people: [] });
  });

  it('reports a failed search as error', async () => {
    const list = vi.fn(async () => {
      throw new Error('down');
    });
    const { api } = withPeople(list as unknown as ReturnType<typeof peopleList>);
    mounted = await mountRuntime(api, <Probe query="ann" ids={[]} />);
    await flush();
    expect(seen.people?.status).toBe('error');
    expect(seen.people?.people).toEqual([]);
  });
});

describe('usePeopleNames', () => {
  it('asks once, with every unknown id, and leaves out ids of non-members', async () => {
    const { api, list } = withPeople();
    mounted = await mountRuntime(api, <Probe query="" ids={['u3', 'gone', 'u1', 'u3']} />);
    await flush();
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith({ ids: ['gone', 'u1', 'u3'] });
    expect(seen.names).toEqual({ u1: 'Ann Lee', u3: 'Bob Stone' });
    // Thirty seconds on, nothing is asked again.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31_000);
    });
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('asks only for the ids it does not know yet, from a search or an earlier call', async () => {
    const { api, list } = withPeople();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const client = createRuntimeQueryClient();
    const render = (query: string, ids: string[]) =>
      act(async () => {
        root.render(
          <RuntimeDataProvider api={api} queryClient={client}>
            <Probe query={query} ids={ids} />
          </RuntimeDataProvider>,
        );
      });
    await render('ann', []);
    await flush();
    expect(list).toHaveBeenCalledWith({ query: 'ann', limit: 10 });
    list.mockClear();
    await render('ann', ['u1', 'u2']);
    await flush();
    expect(list).not.toHaveBeenCalled();
    expect(seen.names).toEqual({ u1: 'Ann Lee', u2: 'Mary Annabel' });
    await render('ann', ['u1', 'u2', 'u3']);
    await flush();
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith({ ids: ['u3'] });
    expect(seen.names).toEqual({ u1: 'Ann Lee', u2: 'Mary Annabel', u3: 'Bob Stone' });
    await act(async () => root.unmount());
    host.remove();
  });

  it('keeps the names per tenant', async () => {
    const { api, list } = withPeople();
    mounted = await mountRuntime(api, <Probe query="" ids={['u1']} />);
    await flush();
    const keys = mounted.client
      .getQueryCache()
      .findAll({ queryKey: ['people'] })
      .map((q) => q.queryKey);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) expect(key[1]).toBe(meOf().tenant.id);
    expect(list).toHaveBeenCalledTimes(1);
  });
});

describe('usePeopleNamesState', () => {
  const states: { status: string; names: Record<string, string> }[] = [];
  function StateProbe({ ids }: { ids: readonly string[] }) {
    states.push(usePeopleNamesState(ids));
    return null;
  }
  const last = () => states.at(-1);
  beforeEach(() => {
    states.length = 0;
  });

  it('is pending until the names are here, then success, also for an id without a member', async () => {
    const { api, list } = withPeople();
    const answer = deferred<Awaited<ReturnType<typeof list>>>();
    list.mockImplementationOnce(() => answer.promise);
    mounted = await mountRuntime(api, <StateProbe ids={['u1', 'gone']} />);
    await flush();
    expect(last()).toEqual({ status: 'pending', names: {} });
    answer.resolve({ people: PEOPLE.slice(0, 1) });
    await flush();
    expect(last()).toEqual({ status: 'success', names: { u1: 'Ann Lee' } });
  });

  it('asks nothing for no ids, and says when the names could not be read', async () => {
    const { api, list } = withPeople();
    list.mockRejectedValue(new Error('down'));
    mounted = await mountRuntime(api, <StateProbe ids={[]} />);
    expect(last()).toEqual({ status: 'success', names: {} });
    expect(list).not.toHaveBeenCalled();
    await mounted.unmount();
    mounted = await mountRuntime(api, <StateProbe ids={['u1']} />);
    await flush();
    expect(last()).toEqual({ status: 'error', names: {} });
  });
});

describe('usePeopleNames over time', () => {
  /** Mounts with a client of its own and gives the way to render again. */
  function manual(api: ReturnType<typeof withPeople>['api']) {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const client = createRuntimeQueryClient();
    const render = (ids: string[]) =>
      act(async () => {
        root.render(
          <RuntimeDataProvider api={api} queryClient={client}>
            <Probe query="" ids={ids} />
          </RuntimeDataProvider>,
        );
      });
    const unmount = async () => {
      await act(async () => root.unmount());
      host.remove();
    };
    return { render, unmount };
  }

  it('keeps showing a name while it is asked again, then shows the new answer', async () => {
    const answers = { u1: 'Ann Lee' } as Record<string, string | undefined>;
    let gate: Promise<void> = Promise.resolve();
    const list = vi.fn(async (input: { ids?: string[] }) => {
      await gate;
      return {
        people: (input.ids ?? []).flatMap((id) => {
          const name = answers[id];
          return name === undefined ? [] : [{ id, name }];
        }),
      };
    });
    const { api } = withPeople(list as unknown as ReturnType<typeof peopleList>);
    const { render, unmount } = manual(api);
    await render(['u1', 'u2']);
    await flush();
    expect(seen.names).toEqual({ u1: 'Ann Lee' });
    expect(list).toHaveBeenCalledTimes(1);

    // The remembered names leave the cache after five minutes; the next render asks again.
    await tick(6 * 60_000);
    let open = () => {};
    gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    answers.u1 = 'Ann Li';
    answers.u2 = 'Mary Annabel';
    await render(['u1', 'u2']);
    await flush();
    expect(list).toHaveBeenCalledTimes(2);
    // Not answered yet: the name shown before stays, it does not blink away.
    expect(seen.names).toEqual({ u1: 'Ann Lee' });
    open();
    await flush();
    expect(seen.names).toEqual({ u1: 'Ann Li', u2: 'Mary Annabel' });
    await unmount();
  });

  it('drops the name of someone who is no longer a member once that is known', async () => {
    const answers = { u1: 'Ann Lee' } as Record<string, string | undefined>;
    const list = vi.fn(async (input: { ids?: string[] }) => ({
      people: (input.ids ?? []).flatMap((id) => {
        const name = answers[id];
        return name === undefined ? [] : [{ id, name }];
      }),
    }));
    const { api } = withPeople(list as unknown as ReturnType<typeof peopleList>);
    const { render, unmount } = manual(api);
    await render(['u1']);
    await flush();
    expect(seen.names).toEqual({ u1: 'Ann Lee' });
    await tick(6 * 60_000);
    delete answers.u1;
    await render(['u1']);
    await flush();
    await flush();
    expect(list).toHaveBeenCalledTimes(2);
    expect(seen.names).toEqual({});
    await unmount();
  });

  it('never shows the names of the tenant left while the new tenant is asked', async () => {
    const fake = fakeApi();
    let tenant = 't1';
    fake.me.mockImplementation(async () => meOf({ tenant }));
    let gate: Promise<void> = Promise.resolve();
    const list = vi.fn(async (input: { ids?: string[] }) => {
      const name = tenant === 't1' ? 'Ann Lee' : 'Ann of T2';
      await gate;
      return { people: (input.ids ?? []).map((id) => ({ id, name })) };
    });
    const api = { ...fake.api, people: { list } } as unknown as ReturnType<
      typeof withPeople
    >['api'];
    mounted = await mountRuntime(api, <Probe query="" ids={['u1']} />);
    await flush();
    expect(seen.names).toEqual({ u1: 'Ann Lee' });

    let open = () => {};
    gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    tenant = 't2';
    await tick(31_000);
    expect(list.mock.calls.length).toBeGreaterThan(1);
    expect(seen.names).toEqual({});
    open();
    await flush();
    expect(seen.names).toEqual({ u1: 'Ann of T2' });
  });

  it('asks again after a failed call, without a new render', async () => {
    const good = peopleList();
    let down = true;
    const list = vi.fn(async (input: { query?: string; ids?: string[]; limit?: number }) => {
      if (down) throw new Error('down');
      return good(input);
    });
    const { api } = withPeople(list as unknown as ReturnType<typeof peopleList>);
    mounted = await mountRuntime(api, <Probe query="" ids={['u1']} />);
    await flush();
    expect(list).toHaveBeenCalledTimes(1);
    expect(seen.names).toEqual({});
    down = false;
    await tick(31_000);
    expect(seen.names).toEqual({ u1: 'Ann Lee' });
    // Known now: nothing more is asked.
    const calls = list.mock.calls.length;
    await tick(61_000);
    expect(list).toHaveBeenCalledTimes(calls);
  });
});

describe('the wrappers outside the data layer', () => {
  it('answer empty for a runtime without people', async () => {
    const host = document.createElement('div');
    const root = createRoot(host);
    const runtime = { features: ['core'] } as unknown as BlockRuntime;
    await act(async () => {
      root.render(
        <BlockRuntimeContext.Provider value={runtime}>
          <Probe query="ann" ids={['u1']} />
        </BlockRuntimeContext.Provider>,
      );
    });
    expect(seen.people).toEqual({ status: 'success', people: [] });
    expect(seen.names).toEqual({});
    expect(seen.has).toBe(false);
    await act(async () => root.unmount());
  });
});
