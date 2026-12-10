import type { RecordRow } from '@erp/records/model';
import type { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  actions,
  deferred,
  FakeApiError,
  fakeApi,
  flush,
  type Mounted,
  mountRuntime,
  Probe,
  row,
  seen,
  titles,
} from './helpers.tsx';

let mounted: Mounted | undefined;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

/** The rows of the cached list, read before any refetch can have put them right. */
function cachedTitles(client: QueryClient): unknown[] {
  const [entry] = client.getQueriesData<{ pages: { rows: RecordRow[] }[] }>({
    queryKey: ['records', 't1', 'task', 'list'],
  });
  return (entry?.[1]?.pages ?? []).flatMap((p) => p.rows.map((r) => r.values.title));
}

/** Runs `fn` (a record change), keeping its outcome for later. */
function started<T>(fn: () => Promise<T>) {
  const out: { value?: T; error?: unknown; settled: boolean } = { settled: false };
  const promise = fn().then(
    (v) => {
      out.value = v;
      out.settled = true;
    },
    (e) => {
      out.error = e;
      out.settled = true;
    },
  );
  return { out, promise };
}

describe('optimistic changes', () => {
  it('shows a created record at once with an id from newId(), and keeps it once the server agrees', async () => {
    const server = [row('a', { title: 'A' })];
    const fake = fakeApi();
    fake.list.mockImplementation(async () => ({ rows: [...server], nextCursor: null }));
    const answer = deferred<RecordRow>();
    fake.create.mockImplementation(() => answer.promise);
    mounted = await mountRuntime(fake.api, <Probe />);
    expect(titles()).toEqual(['A']);

    let call!: ReturnType<typeof started<RecordRow>>;
    await act(async () => {
      call = started(() => actions().createRecord('task', { title: 'New' }));
    });
    await flush();
    expect(titles()).toEqual(['A', 'New']);
    expect(call.out.settled).toBe(false);
    const sent = fake.create.mock.calls[0]?.[0] as { id: string; typeId: string };
    expect(sent.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(sent.typeId).toBe('task');

    const saved = { ...row(sent.id, { title: 'New' }), version: 1 };
    server.push(saved);
    await act(async () => {
      answer.resolve(saved);
      await call.promise;
    });
    await flush();
    expect(call.out.value?.id).toBe(sent.id);
    expect(titles()).toEqual(['A', 'New']);
  });

  it('undoes a create the server refuses and rejects with the error code', async () => {
    const fake = fakeApi([row('a', { title: 'A' })]);
    const answer = deferred<RecordRow>();
    fake.create.mockImplementation(() => answer.promise);
    mounted = await mountRuntime(fake.api, <Probe />);
    let call!: ReturnType<typeof started<RecordRow>>;
    await act(async () => {
      call = started(() => actions().createRecord('task', { title: 'New' }));
    });
    await flush();
    expect(titles()).toEqual(['A', 'New']);
    await act(async () => {
      answer.reject(new FakeApiError('FORBIDDEN'));
      await call.promise;
    });
    expect(cachedTitles(mounted.client)).toEqual(['A']);
    expect(call.out.error).toMatchObject({ code: 'FORBIDDEN' });
    await flush();
    expect(titles()).toEqual(['A']);
  });

  it('shows an update at once and undoes it when the server refuses', async () => {
    const fake = fakeApi([row('a', { title: 'A', note: 'x' })]);
    const answer = deferred<RecordRow>();
    fake.update.mockImplementation(() => answer.promise);
    mounted = await mountRuntime(fake.api, <Probe recordId="a" />);
    let call!: ReturnType<typeof started<RecordRow>>;
    await act(async () => {
      call = started(() =>
        actions().updateRecord('task', 'a', 1, { title: 'Changed', note: null }),
      );
    });
    await flush();
    expect(titles()).toEqual(['Changed']);
    expect(seen.record?.row?.values).toEqual({ title: 'Changed' });
    expect(seen.record?.row?.version).toBe(2);
    expect(fake.update).toHaveBeenCalledWith({
      typeId: 'task',
      id: 'a',
      expectedVersion: 1,
      values: { title: 'Changed', note: null },
      commandId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    await act(async () => {
      answer.reject(new FakeApiError('VALIDATION'));
      await call.promise;
    });
    expect(cachedTitles(mounted.client)).toEqual(['A']);
    expect(call.out.error).toMatchObject({ code: 'VALIDATION' });
    await flush();
    expect(titles()).toEqual(['A']);
    expect(seen.record?.row?.values).toEqual({ title: 'A', note: 'x' });
  });

  it('takes the server row in on a successful update', async () => {
    const fake = fakeApi([row('a', { title: 'A' })]);
    fake.update.mockResolvedValue(row('a', { title: 'Server says' }, 2));
    fake.list.mockResolvedValue({
      rows: [row('a', { title: 'Server says' }, 2)],
      nextCursor: null,
    });
    mounted = await mountRuntime(fake.api, <Probe />);
    await act(async () => {
      await actions().updateRecord('task', 'a', 1, { title: 'Mine' });
    });
    await flush();
    expect(titles()).toEqual(['Server says']);
  });

  it('on CONFLICT puts the server row back and passes the conflict on', async () => {
    const current = row('a', { title: 'Theirs' }, 5);
    const fake = fakeApi([row('a', { title: 'A' })]);
    fake.update.mockRejectedValue(new FakeApiError('CONFLICT', { current }));
    mounted = await mountRuntime(fake.api, <Probe />);
    // Hold the refetch that follows, so the cache shows what the conflict handling did.
    fake.list.mockImplementation(() => new Promise(() => {}));
    const call = started(() => actions().updateRecord('task', 'a', 1, { title: 'Mine' }));
    await act(async () => {
      await call.promise;
    });
    expect(cachedTitles(mounted.client)).toEqual(['Theirs']);
    expect(call.out.error).toMatchObject({ code: 'CONFLICT', current: { id: 'a', version: 5 } });
  });

  it('removes a record at once and brings it back when the server refuses', async () => {
    const fake = fakeApi([row('a', { title: 'A' }), row('b', { title: 'B' })]);
    const answer = deferred<{ id: string }>();
    fake.remove.mockImplementation(() => answer.promise);
    mounted = await mountRuntime(fake.api, <Probe />);
    let call!: ReturnType<typeof started<void>>;
    await act(async () => {
      call = started(() => actions().removeRecord('task', 'a', 1));
    });
    await flush();
    expect(titles()).toEqual(['B']);
    await act(async () => {
      answer.reject(new FakeApiError('FORBIDDEN'));
      await call.promise;
    });
    expect(cachedTitles(mounted.client)).toEqual(['A', 'B']);
    expect(call.out.error).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('keeps a removed record out of the list once the server agrees', async () => {
    const server = [row('a', { title: 'A' }), row('b', { title: 'B' })];
    const fake = fakeApi();
    fake.list.mockImplementation(async () => ({ rows: [...server], nextCursor: null }));
    mounted = await mountRuntime(fake.api, <Probe />);
    server.shift();
    await act(async () => {
      await actions().removeRecord('task', 'a', 1);
    });
    await flush();
    expect(titles()).toEqual(['B']);
  });
});
