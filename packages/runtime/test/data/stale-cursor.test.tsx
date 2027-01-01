// "Load more" with a cursor the server does not take any more, as after a release that changed what
// a cursor holds (keeper's repairs 7, order 634): the list starts over once, with its rows on
// screen, and never in a loop.
import { type TimelineState, useRecordHistory, useRecords, useTimeline } from '@erp/blocks';
import type { QueryClient } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listKey, recordKey } from '../../src/data/keys.ts';
import type { RuntimeApi } from '../../src/index.ts';
import {
  comment,
  deferred,
  FakeApiError,
  fakeApi,
  flush,
  type Mounted,
  meOf,
  mountRuntime,
  row,
  tick,
  version,
} from './helpers.tsx';

const SIZE = 2;
const LIST = listKey('t1', { typeId: 'task', limit: SIZE });
const invalidCursor = () =>
  new FakeApiError('VALIDATION', { issues: [{ path: 'cursor', code: 'invalid_cursor' }] });

/** A list of the server: its rows, and the release that reads and writes its cursors. */
let ids: string[];
let release: number;
/** What is asked instead of the pages, when set. */
let instead: ((cursor: string | undefined) => unknown) | undefined;

function pageOf(cursor: string | undefined): { from: number; next: string | null } {
  const [of, at] = cursor?.split(':') ?? [String(release), '0'];
  if (of !== String(release)) throw invalidCursor();
  const from = Number(at);
  return { from, next: from + SIZE < ids.length ? `${release}:${from + SIZE}` : null };
}
const answerRows = (cursor: string | undefined) => {
  const { from, next } = pageOf(cursor);
  return { rows: ids.slice(from, from + SIZE).map((id) => row(id)), nextCursor: next };
};
/** Comments of a timeline and versions of a record in one: `a` is version 1, `b` version 2. */
const answerEntries = (cursor: string | undefined) => {
  const { from, next } = pageOf(cursor);
  const entries = ids.slice(from, from + SIZE).map((id) => ({
    ...version(id.charCodeAt(0) - 96),
    ...comment(id, '2026-01-01T00:00:00.000Z'),
  }));
  return { entries, nextCursor: next };
};

/** A page for any reader. */
const both = (cursor: string | undefined) => ({
  ...answerRows(cursor),
  ...answerEntries(cursor),
});
/** A page of the history: its last one has no `nextCursor`. */
const answerVersions = (cursor: string | undefined) => {
  const { entries, nextCursor } = answerEntries(cursor);
  return { entries, ...(nextCursor ? { nextCursor } : {}) };
};

/** What the reader shows, and every state it drew since `drawn` was emptied. */
let shown: { ids: string[]; status: string; code?: string; hasMore: boolean; loadMore(): void };
let drawn: { status: string; ids: string }[];
const draw = (
  s: Pick<TimelineState, 'status' | 'error' | 'hasMore' | 'loadMore'>,
  found: { id: string }[],
) => {
  shown = {
    ids: found.map((r) => r.id),
    status: s.status,
    hasMore: s.hasMore,
    loadMore: s.loadMore,
    ...(s.error ? { code: s.error.code } : {}),
  };
  drawn.push({ status: s.status, ids: shown.ids.join('') });
  return null;
};
function List() {
  const s = useRecords({ typeId: 'task', limit: SIZE });
  return draw(s, s.rows);
}
function Timeline() {
  const s = useTimeline('task', 'a', { limit: 5 });
  return draw(s, s.entries);
}
function History() {
  const s = useRecordHistory('task', 'a');
  if (!s) throw new Error('the runtime offers no history');
  const status = s.isLoading ? 'pending' : s.error ? 'error' : 'success';
  const found = s.entries.map((e) => ({ id: String.fromCharCode(96 + e.version) }));
  return draw({ ...s, status }, found);
}

let asked: (string | undefined)[];
let me: ReturnType<typeof meOf>;
let get: () => unknown;
let mounted: Mounted | undefined;
let client: QueryClient;

async function mount(node: ReactNode): Promise<void> {
  const fake = fakeApi();
  const ask =
    (answer: (cursor: string | undefined) => unknown) =>
    async ({ cursor }: { cursor?: string }) => {
      asked.push(cursor);
      // A list that never stops asking fails its test instead of hanging it.
      if (asked.length > 40) return new Promise(() => undefined);
      return (instead ?? answer)(cursor);
    };
  const api = {
    ...fake.api,
    me: { get: async () => me },
    records: {
      ...fake.api.records,
      list: ask(answerRows),
      get: async () => get(),
      history: ask(answerVersions),
    },
    comments: { list: ask(answerEntries) },
  } as unknown as RuntimeApi;
  mounted = await mountRuntime(api, node);
  client = mounted.client;
}
const more = async () => {
  await act(async () => shown.loadMore());
  await flush();
  await flush();
};

beforeEach(() => {
  vi.useFakeTimers();
  ids = [...'abcdefgh'];
  release = 1;
  instead = undefined;
  asked = [];
  drawn = [];
  get = () => row('a');
  me = { ...meOf(), features: ['core', 'records.comments', 'records.history'] } as never;
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

describe.each([
  ['a list', <List key="l" />],
  ['a timeline', <Timeline key="t" />],
  ['the history of a record', <History key="h" />],
])('%s whose cursor is not taken any more', (_name, node) => {
  it('is read from its first page and goes on, with no row twice and no failure in between', async () => {
    await mount(node);
    await more();
    expect(shown.ids.join('')).toBe('abcd');
    // A row came in front meanwhile, and one left.
    ids = [...'zabdefgh'];
    release = 2;
    asked = [];
    drawn = [];
    await more();
    expect(shown).toMatchObject({ status: 'success', ids: [...'zabdef'], hasMore: true });
    expect(asked).toEqual(['1:4', undefined, '2:2', '2:4']);
    expect(new Set(drawn.map((d) => d.status))).toEqual(new Set(['success']));
    expect(drawn.map((d) => d.ids).filter((d) => !['abcd', 'zabd', 'zabdef'].includes(d))).toEqual(
      [],
    );
    await more();
    expect(shown.ids.join('')).toBe('zabdefgh');
    expect(shown.hasMore).toBe(false);
  });

  it('a second invalid_cursor in a row is an error: nothing is asked again by itself', async () => {
    await mount(node);
    // The server takes no cursor at all, not even its own.
    instead = (cursor) => {
      if (cursor) throw invalidCursor();
      return both(cursor);
    };
    asked = [];
    await more();
    expect(asked).toEqual(['1:2', undefined, '1:2']);
    expect(shown).toMatchObject({ status: 'error', code: 'VALIDATION', ids: ['a', 'b'] });
    await flush();
    await flush();
    expect(asked).toHaveLength(3);
    // By hand again: one request, no new start.
    await more();
    expect(asked).toHaveLength(4);
    expect(shown.status).toBe('error');
  });

  it('"load more" while it starts over asks nothing on top', async () => {
    await mount(node);
    release = 2;
    asked = [];
    const slow = deferred<unknown>();
    instead = (cursor) => (cursor ? both(cursor) : slow.promise);
    await more();
    await more();
    await more();
    expect(asked).toEqual(['1:2', undefined]);
    expect(shown).toMatchObject({ status: 'success', ids: ['a', 'b'] });
    slow.resolve(both(undefined));
    await flush();
    await flush();
    expect(asked).toEqual(['1:2', undefined, '2:2']);
    expect(shown.ids.join('')).toBe('abcd');
  });
});

it('a list of several pages starts over once as well when no cursor is taken any more', async () => {
  await mount(<List />);
  await more();
  instead = (cursor) => {
    if (cursor) throw invalidCursor();
    return answerRows(cursor);
  };
  asked = [];
  await more();
  expect(asked).toEqual(['1:4', undefined, '1:2']);
  expect(shown).toMatchObject({ status: 'error', code: 'VALIDATION', ids: [...'abcd'] });
  await more();
  expect(asked).toHaveLength(4);
});

it('starts over again at a later release, once pages were answered in between', async () => {
  await mount(<List />);
  release = 2;
  await more();
  expect(shown.ids.join('')).toBe('abcd');
  release = 3;
  await more();
  expect(shown).toMatchObject({ status: 'success', ids: [...'abcdef'] });
});

it('after a second refusal the next answer of the whole list makes a new start possible', async () => {
  await mount(<List />);
  instead = (cursor) => {
    if (cursor) throw invalidCursor();
    return answerRows(cursor);
  };
  await more();
  expect(shown.status).toBe('error');
  await tick(30_000);
  expect(shown.status).toBe('success');
  instead = undefined;
  release = 2;
  await more();
  expect(shown).toMatchObject({ status: 'success', ids: [...'abcd'] });
});

it('goes on when another read of the whole list takes the place of the new start', async () => {
  await mount(<List />);
  release = 2;
  const slow = deferred<unknown>();
  instead = (cursor) => (cursor ? answerRows(cursor) : slow.promise);
  await more();
  instead = undefined;
  await act(async () => void client.invalidateQueries({ queryKey: LIST }));
  await flush();
  await flush();
  expect(shown).toMatchObject({ status: 'success', ids: [...'abcd'] });
});

it('a failure of the new start is shown with the rows, and the next "load more" starts over', async () => {
  await mount(<List />);
  release = 2;
  instead = (cursor) => {
    if (cursor) return answerRows(cursor);
    throw new FakeApiError('INTERNAL_SERVER_ERROR');
  };
  await more();
  expect(shown).toMatchObject({ status: 'error', code: 'INTERNAL_SERVER_ERROR', ids: ['a', 'b'] });
  instead = undefined;
  await more();
  expect(shown).toMatchObject({ status: 'success', ids: [...'abcd'] });
});

it('a refusal of the new start takes the rows', async () => {
  await mount(<List />);
  release = 2;
  instead = (cursor) => {
    if (cursor) return answerRows(cursor);
    throw new FakeApiError('FORBIDDEN');
  };
  await more();
  expect(shown).toMatchObject({ status: 'error', code: 'FORBIDDEN', ids: [] });
});

it('another refused input (VALIDATION) of a page still takes the rows', async () => {
  await mount(<List />);
  instead = () => {
    throw new FakeApiError('VALIDATION', { issues: [{ path: 'filter', code: 'unknown_field' }] });
  };
  asked = [];
  await more();
  expect(asked).toHaveLength(1);
  expect(shown).toMatchObject({ status: 'error', code: 'VALIDATION', ids: [] });
});

it('a list that left the screen meanwhile is not read on', async () => {
  await mount(<List />);
  release = 2;
  asked = [];
  const slow = deferred<unknown>();
  instead = (cursor) => (cursor ? answerRows(cursor) : slow.promise);
  await more();
  await mounted?.unmount();
  mounted = undefined;
  slow.resolve(answerRows(undefined));
  await flush();
  await flush();
  expect(asked).toEqual(['1:2', undefined]);
});

it('somebody else signs in while it starts over: nothing of the first user is shown or read on', async () => {
  await mount(<List />);
  release = 2;
  const slow = deferred<unknown>();
  instead = (cursor) => (cursor ? answerRows(cursor) : slow.promise);
  await more();
  const first = answerRows(undefined);
  ids = [...'xy'];
  instead = undefined;
  asked = [];
  me = { ...me, user: { ...me.user, id: 'u2' } };
  await act(async () => void client.refetchQueries({ queryKey: ['me'] }));
  await flush();
  drawn = [];
  slow.resolve(first);
  await flush();
  await flush();
  expect(shown).toMatchObject({ status: 'success', ids: ['x', 'y'] });
  expect(drawn.filter((d) => d.ids !== 'xy')).toEqual([]);
  expect(asked).toEqual([undefined]);
});

it('one more page does not vouch for the rows a related refusal left in doubt', async () => {
  await mount(<List />);
  // The key of a record of the type, read beside the list and then refused.
  const read = () =>
    client
      .fetchQuery({ queryKey: recordKey('t1', 'task', 'a'), queryFn: async () => get() })
      .catch(() => undefined);
  await read();
  const slow = deferred<unknown>();
  instead = (cursor) => (cursor ? answerRows(cursor) : slow.promise);
  get = () => {
    throw new FakeApiError('FORBIDDEN');
  };
  await act(read);
  // The list is being read again; "load more" takes the place of that read.
  ids = [...'bcdefgh'];
  instead = undefined;
  await more();
  await flush();
  expect(shown.ids).not.toContain('a');
});
