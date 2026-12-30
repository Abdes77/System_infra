// Write first (T21CS05a, docs/design/part-21.md 2.10; Q21.37): while offline use is active, a
// record change goes into the device's queue through `offline.writes.submit`; without it the path
// is the one it always was. `submit`, the queue and the connection are fakes; the overlay, the
// cache and TanStack Query are the real ones.
import type { RecordRow } from '@erp/records/model';
import type { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listKey, recordKey, typeKey } from '../../src/data/keys.ts';
import {
  type Connection,
  type ConnectionState,
  createRuntimeQueryClient,
  OFFLINE_QUEUE_TEXT,
  type OfflineRuntime,
  pendingView,
  type QueueChange,
  QueueFullError,
  type QueueItem,
  QueueRecordGoneError,
  RuntimeDataError,
  RuntimeDataProvider,
  type SubmitAnswer,
} from '../../src/index.ts';
import { actions, FakeApiError, fakeApi, Probe, row, seen, tick } from './helpers.tsx';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LIST_KEY = listKey('t1', { typeId: 'task' });
const RECORD_KEY = recordKey('t1', 'task', 'a');

// ---------- fakes ----------

/** Offline use with an empty queue, whose `submit` each test decides. */
function fakeOffline() {
  let state: ConnectionState = 'online';
  const listeners = new Set<() => void>();
  const items: QueueItem[] = [];
  let view = pendingView(items);
  const connection: Connection = {
    state: () => state,
    subscribe: () => () => {},
    reportFailure: () => {},
    reportAnswer: () => {},
    stop: () => {},
  };
  /** Puts `change` into the queue as one command, as the real `enqueue` does without a merge. */
  const enqueue = (change: QueueChange): QueueItem => {
    const item: QueueItem = {
      seq: items.length + 1,
      commandId: `c${items.length + 1}`,
      kind: change.kind,
      typeId: change.typeId,
      recordId: change.recordId,
      base: change.kind === 'create' ? null : change.base,
      after: null,
      values: change.kind === 'remove' ? null : change.values,
      madeAt: '2026-01-02T00:00:00.000Z',
      tenantId: 't1',
      userId: 'u1',
      state: 'pending',
      attempts: 0,
      nextAttemptAt: null,
      problem: null,
    };
    items.push(item);
    view = pendingView(items);
    for (const listener of [...listeners]) listener();
    return item;
  };
  const submit = vi.fn<(change: QueueChange) => Promise<SubmitAnswer>>(async (change) => ({
    kind: 'queued',
    item: enqueue(change),
  }));
  const grant = { active: true };
  return {
    grant,
    submit,
    enqueue,
    goOffline() {
      state = 'offline';
    },
    runtime: {
      connection,
      pending: () => view,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
      source: {
        open: () => true,
        stored: async () => undefined,
        workingSet: async () => null,
        labelFieldId: () => 'title',
        type: () => null,
        scope: () => ({ user: { id: 'u1' }, now: '2026-01-02T00:00:00.000Z' }),
      },
      writes: { active: () => grant.active, submit },
    } satisfies OfflineRuntime,
  };
}

// ---------- the screen ----------

const undo: (() => unknown)[] = [];

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
});
afterEach(async () => {
  for (const back of undo.splice(0).reverse()) await back();
  vi.useRealTimers();
});

/** Mounts a list and the record `a`, read from the server. */
async function mount(offline: OfflineRuntime | undefined) {
  const api = fakeApi([row('a', { title: 'A' }), row('b', { title: 'B' })]);
  const client = createRuntimeQueryClient();
  const root = createRoot(document.createElement('div'));
  undo.push(() => act(async () => root.unmount()));
  await act(async () => {
    root.render(
      <RuntimeDataProvider api={api.api} queryClient={client} {...(offline ? { offline } : {})}>
        <Probe recordId="a" />
      </RuntimeDataProvider>,
    );
  });
  await tick(1);
  return { api, client };
}

/** From here on no list is answered, so the cache holds only what a change wrote into it. */
function holdReads(api: ReturnType<typeof fakeApi>): void {
  api.list.mockImplementation(() => new Promise(() => {}));
  api.get.mockImplementation(() => new Promise(() => {}));
}

/** Runs a change to its end and lets the screen follow. */
async function run(change: () => Promise<unknown>): Promise<{ value?: unknown; error?: unknown }> {
  const out: { value?: unknown; error?: unknown } = {};
  await act(async () => {
    await change().then(
      (value) => {
        out.value = value;
      },
      (error: unknown) => {
        out.error = error;
      },
    );
  });
  await tick(1);
  return out;
}

/** Every cached query of the type, as it is now. */
const cacheOf = (client: QueryClient) => client.getQueriesData({ queryKey: typeKey('t1', 'task') });
const listed = (client: QueryClient): RecordRow[] =>
  client.getQueryData<{ pages: { rows: RecordRow[] }[] }>(LIST_KEY)?.pages.flatMap((p) => p.rows) ??
  [];
const shownTitles = () => seen.records?.rows.map((r) => r.values.title);
const submitted = (fake: ReturnType<typeof fakeOffline>): QueueChange => {
  expect(fake.submit).toHaveBeenCalledTimes(1);
  return fake.submit.mock.calls[0]?.[0] as QueueChange;
};

const CHANGES = {
  create: () => actions().createRecord('task', { title: 'New' }),
  update: () => actions().updateRecord('task', 'a', 1, { title: 'Mine' }),
  remove: () => actions().removeRecord('task', 'a', 1),
};
const NAMES = ['create', 'update', 'remove'] as const;

// ---------- applied ----------

describe('a change the server took', () => {
  it('create resolves with the server row and caches only it', async () => {
    const fake = fakeOffline();
    const { api, client } = await mount(fake.runtime);
    holdReads(api);
    const before = listed(client);
    let server: RecordRow | undefined;
    fake.submit.mockImplementation(async (change) => {
      server = row(change.recordId, { title: 'New', number: 'T-1' });
      return { kind: 'applied', row: server };
    });
    const out = await run(CHANGES.create);
    const change = submitted(fake);
    expect(change).toStrictEqual({
      kind: 'create',
      typeId: 'task',
      recordId: expect.stringMatching(UUID),
      values: { title: 'New' },
    });
    expect(out.value).toBe(server);
    expect(client.getQueryData(recordKey('t1', 'task', change.recordId))).toEqual(server);
    expect(listed(client)).toEqual(before);
    // Settled: the lists of the type are read again.
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(api.create).not.toHaveBeenCalled();
  });

  it('update resolves with the server row and caches only it', async () => {
    const fake = fakeOffline();
    const { api, client } = await mount(fake.runtime);
    holdReads(api);
    const server = row('a', { title: 'Mine', total: 3 }, 7);
    fake.submit.mockResolvedValue({ kind: 'applied', row: server });
    const out = await run(CHANGES.update);
    expect(submitted(fake)).toStrictEqual({
      kind: 'update',
      typeId: 'task',
      recordId: 'a',
      base: 1,
      values: { title: 'Mine' },
    });
    expect(out.value).toBe(server);
    expect(client.getQueryData(RECORD_KEY)).toEqual(server);
    expect(listed(client)).toEqual([server, row('b', { title: 'B' })]);
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(api.update).not.toHaveBeenCalled();
  });

  it('remove resolves and takes the row out of the cache', async () => {
    const fake = fakeOffline();
    const { api, client } = await mount(fake.runtime);
    holdReads(api);
    fake.submit.mockResolvedValue({ kind: 'applied', row: null });
    const out = await run(CHANGES.remove);
    expect(submitted(fake)).toStrictEqual({
      kind: 'remove',
      typeId: 'task',
      recordId: 'a',
      base: 1,
    });
    expect(out).toEqual({ value: undefined });
    expect(client.getQueryData(RECORD_KEY)).toBeNull();
    expect(listed(client)).toEqual([row('b', { title: 'B' })]);
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(api.remove).not.toHaveBeenCalled();
  });
});

// ---------- refused ----------

describe.each(NAMES)('%s: a change the server refused', (name) => {
  it("rejects with the server's VALIDATION issues and leaves the cache", async () => {
    const fake = fakeOffline();
    const { api, client } = await mount(fake.runtime);
    holdReads(api);
    const before = cacheOf(client);
    const issues = [{ path: 'values.title', code: 'required' }];
    fake.submit.mockRejectedValue(new FakeApiError('VALIDATION', { issues }));
    const out = await run(CHANGES[name]);
    expect(out.error).toBeInstanceOf(RuntimeDataError);
    expect(out.error).toMatchObject({ code: 'VALIDATION', issues });
    expect(cacheOf(client)).toEqual(before);
    expect(api[name]).not.toHaveBeenCalled();
  });

  it('rejects with a CONFLICT whose current row goes into the cache', async () => {
    const fake = fakeOffline();
    const { api, client } = await mount(fake.runtime);
    holdReads(api);
    let current: RecordRow | undefined;
    fake.submit.mockImplementation(async (change) => {
      current = row(change.recordId, { title: 'Theirs' }, 5);
      throw new FakeApiError('CONFLICT', { current });
    });
    const out = await run(CHANGES[name]);
    expect(out.error).toMatchObject({ code: 'CONFLICT', current });
    expect(client.getQueryData(recordKey('t1', 'task', current?.id as string))).toEqual(current);
    if (name !== 'create') expect(listed(client)[0]).toEqual(current);
    expect(api[name]).not.toHaveBeenCalled();
  });
});

// ---------- queued ----------

describe('a change that waits in the queue', () => {
  it('create resolves with the local row; the cache is unchanged and the overlay shows it', async () => {
    const fake = fakeOffline();
    const { api, client } = await mount(fake.runtime);
    fake.goOffline();
    const before = cacheOf(client);
    const out = await run(CHANGES.create);
    const change = submitted(fake);
    expect(out.value).toEqual({
      id: change.recordId,
      typeId: 'task',
      ownerId: 'u1',
      createdAt: expect.any(String),
      createdBy: 'u1',
      updatedAt: expect.any(String),
      updatedBy: 'u1',
      version: 1,
      values: { title: 'New' },
    });
    expect(cacheOf(client)).toEqual(before);
    expect(shownTitles()).toEqual(['A', 'B', 'New']);
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.create).not.toHaveBeenCalled();
  });

  it('create hands a cleared field to the queue as `null`; the local row leaves it empty', async () => {
    const fake = fakeOffline();
    await mount(fake.runtime);
    fake.goOffline();
    const out = await run(() => actions().createRecord('task', { title: 'New', note: null }));
    expect(submitted(fake)).toMatchObject({ kind: 'create', values: { title: 'New', note: null } });
    expect((out.value as RecordRow).values).toStrictEqual({ title: 'New' });
    expect(seen.records?.rows.at(-1)?.values).toStrictEqual({ title: 'New' });
  });

  it('update resolves with the patched row at base + 1; only the overlay shows it', async () => {
    const fake = fakeOffline();
    const { api, client } = await mount(fake.runtime);
    fake.goOffline();
    const before = cacheOf(client);
    const out = await run(CHANGES.update);
    expect(out.value).toEqual({
      ...row('a', { title: 'Mine' }, 2),
      updatedAt: expect.any(String),
    });
    expect(cacheOf(client)).toEqual(before);
    expect(shownTitles()).toEqual(['Mine', 'B']);
    expect(seen.record?.row?.values).toEqual({ title: 'Mine' });
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.update).not.toHaveBeenCalled();
  });

  it.each([
    [true, 'the queue'],
    [false, 'the API'],
  ])(
    'a save of a form opened while the create still waited is made on version 1 (offline use %s: %s)',
    async (active) => {
      // The overlay shows such a record with version 0; the store refuses that as `out_of_range`.
      const fake = fakeOffline();
      fake.grant.active = active;
      const { api } = await mount(fake.runtime);
      await run(() => actions().updateRecord('task', 'a', 0, { title: 'Mine' }));
      await run(() => actions().removeRecord('task', 'a', 0));
      if (active) {
        expect(fake.submit.mock.calls.map(([change]) => change)).toMatchObject([
          { kind: 'update', base: 1 },
          { kind: 'remove', base: 1 },
        ]);
      } else {
        expect(api.update.mock.calls).toMatchObject([[{ expectedVersion: 1 }]]);
        expect(api.remove.mock.calls).toMatchObject([[{ expectedVersion: 1 }]]);
      }
    },
  );

  it('update keeps the earlier queued changes of the row and clears a field set to null', async () => {
    const fake = fakeOffline();
    await mount(fake.runtime);
    fake.goOffline();
    await run(() => actions().updateRecord('task', 'a', 1, { note: 'first' }));
    const out = await run(() => actions().updateRecord('task', 'a', 2, { title: null }));
    expect(out.value).toMatchObject({ version: 3, values: { note: 'first' } });
    expect((out.value as RecordRow).values).not.toHaveProperty('title');
  });

  it('update of a record this device never read resolves with the change alone', async () => {
    const fake = fakeOffline();
    await mount(fake.runtime);
    fake.goOffline();
    const out = await run(() => actions().updateRecord('task', 'z', 4, { title: 'Far' }));
    expect(out.value).toMatchObject({
      id: 'z',
      ownerId: null,
      version: 5,
      values: { title: 'Far' },
    });
  });

  it('remove resolves; the cache is unchanged and the overlay hides the row', async () => {
    const fake = fakeOffline();
    const { api, client } = await mount(fake.runtime);
    fake.goOffline();
    const before = cacheOf(client);
    const out = await run(CHANGES.remove);
    expect(out).toEqual({ value: undefined });
    expect(cacheOf(client)).toEqual(before);
    expect(shownTitles()).toEqual(['B']);
    expect(seen.record?.row).toBeNull();
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.remove).not.toHaveBeenCalled();
  });

  it('is read again while there is a connection, with the change still on top', async () => {
    const fake = fakeOffline();
    const { api } = await mount(fake.runtime);
    await run(CHANGES.update);
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(shownTitles()).toEqual(['Mine', 'B']);
  });

  it('a create answered applied without a row resolves with the local row', async () => {
    const fake = fakeOffline();
    const { api, client } = await mount(fake.runtime);
    holdReads(api);
    fake.submit.mockResolvedValue({ kind: 'applied', row: null });
    const out = await run(CHANGES.create);
    const { recordId } = submitted(fake);
    expect(out.value).toMatchObject({ id: recordId, version: 1 });
    expect(client.getQueryData(recordKey('t1', 'task', recordId))).toBeUndefined();
  });
});

// ---------- refused on the device ----------

describe.each(NAMES)('%s: a change the queue does not take', (name) => {
  it.each([
    ['a full queue', new QueueFullError(1000), OFFLINE_QUEUE_TEXT.full],
    ['a record gone on the device', new QueueRecordGoneError(), OFFLINE_QUEUE_TEXT.recordGone],
  ])('rejects for %s with its catalog key; nothing else happens', async (_, error, textKey) => {
    const fake = fakeOffline();
    const { api, client } = await mount(fake.runtime);
    const before = cacheOf(client);
    fake.submit.mockRejectedValue(error);
    const out = await run(CHANGES[name]);
    expect(out.error).toBe(error);
    expect(out.error).toMatchObject({ textKey });
    if (error instanceof QueueFullError) expect(out.error).toMatchObject({ count: 1000 });
    expect(cacheOf(client)).toEqual(before);
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api[name]).not.toHaveBeenCalled();
  });
});

// ---------- without offline use ----------

const uuid = () => expect.stringMatching(UUID);
const SENT = {
  create: () => ({ typeId: 'task', id: uuid(), values: { title: 'New' }, commandId: uuid() }),
  update: () => ({
    typeId: 'task',
    id: 'a',
    expectedVersion: 1,
    values: { title: 'Mine' },
    commandId: uuid(),
  }),
  remove: () => ({ typeId: 'task', id: 'a', expectedVersion: 1, commandId: uuid() }),
};

describe.each(NAMES)('%s: without an active grant', (name) => {
  it('calls the API as before when offline use is not active', async () => {
    const fake = fakeOffline();
    fake.grant.active = false;
    const { api } = await mount(fake.runtime);
    const out = await run(CHANGES[name]);
    expect(out.error).toBeUndefined();
    expect(api[name].mock.calls).toStrictEqual([[SENT[name]()]]);
    expect(fake.submit).not.toHaveBeenCalled();
  });

  it('calls the API as before without the option', async () => {
    const { api } = await mount(undefined);
    const out = await run(CHANGES[name]);
    expect(out.error).toBeUndefined();
    expect(api[name].mock.calls).toStrictEqual([[SENT[name]()]]);
  });

  it('asks whether offline use is active at each call', async () => {
    const fake = fakeOffline();
    fake.grant.active = false;
    const { api } = await mount(fake.runtime);
    await run(CHANGES[name]);
    fake.grant.active = true;
    await run(CHANGES[name]);
    expect(api[name]).toHaveBeenCalledTimes(1);
    expect(fake.submit).toHaveBeenCalledTimes(1);
  });
});
