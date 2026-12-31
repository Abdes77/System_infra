// The overlay of pending changes (T21AS06a, docs/design/part-21.md 2.13, 4.1, Q21.9): a
// `PendingView` from the queue's items, laid over a record, a list and labels. Created rows enter
// a list exactly where `insertRow` would place them (checked against a real `QueryClient`); every
// queue state stays visible; no input is changed, and the input itself is answered when nothing
// applies.
import type { RecordsQuery } from '@erp/blocks';
import type { Expr, Scope } from '@erp/records/expr';
import type { RecordRow, RecordTypeDef } from '@erp/records/model';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { listKey } from '../../src/data/keys.ts';
import { insertRow, type ListData, placeRow } from '../../src/data/optimistic.ts';
import {
  createOfflineQueue,
  memoryQueueStorage,
  overlayLabels,
  overlayList,
  overlayRecord,
  type PendingView,
  pendingView,
  type QueueItem,
  type QueueState,
} from '../../src/index.ts';

const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const RECENT = new Date(NOW - DAY).toISOString();
const STALE = new Date(NOW - 20 * DAY).toISOString();
/** User ids are UUIDs (`user.id` is of class `id`). */
const USER = '00000000-0000-4000-8000-000000000001';
const COLLEAGUE = '00000000-0000-4000-8000-000000000002';
const SERVER_TIME = '2026-12-01T09:00:00.000Z';

const TITLE = 'f-title';
const STATUS = 'f-status';
const REGION = 'f-region';
const TYPE: RecordTypeDef = {
  id: 'deal',
  key: 'deal',
  storage: 'json',
  labelFieldId: TITLE,
  fields: [
    { id: TITLE, key: 'title', type: 'text' },
    { id: STATUS, key: 'status', type: 'text' },
    { id: REGION, key: 'region', type: 'text' },
  ],
};
const SCOPE: Scope = {
  user: { id: USER },
  now: new Date(NOW).toISOString(),
  page: { region: 'north' },
};

/** Open deals of the signed-in user in the page's region. */
const FILTER: Expr = {
  v: 1,
  root: {
    op: 'and',
    args: [
      { op: 'eq', left: { field: STATUS }, right: { value: 'open' } },
      { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
      { op: 'eq', left: { field: REGION }, right: { var: 'page.region' } },
    ],
  },
};

function item(seq: number, extra: Partial<QueueItem> = {}): QueueItem {
  return {
    seq,
    commandId: `c${seq}`,
    kind: 'update',
    typeId: 'deal',
    recordId: 'r',
    base: 4,
    after: null,
    values: { [TITLE]: 'changed' },
    madeAt: RECENT,
    tenantId: 'ten',
    userId: USER,
    state: 'pending',
    attempts: 0,
    nextAttemptAt: null,
    problem: null,
    ...extra,
  };
}

function create(seq: number, recordId: string, values: QueueItem['values'], extra = {}) {
  return item(seq, { kind: 'create', recordId, base: null, values, ...extra });
}
function update(seq: number, recordId: string, values: QueueItem['values'], extra = {}) {
  return item(seq, { kind: 'update', recordId, values, ...extra });
}
function remove(seq: number, recordId: string, extra = {}) {
  return item(seq, { kind: 'remove', recordId, values: null, ...extra });
}

function row(id: string, values: RecordRow['values'] = { [TITLE]: `title ${id}` }): RecordRow {
  return {
    id,
    typeId: 'deal',
    ownerId: USER,
    createdAt: SERVER_TIME,
    createdBy: USER,
    updatedAt: SERVER_TIME,
    updatedBy: USER,
    version: 3,
    values,
  };
}

function list(pages: { ids: string[]; next: string | null }[]): ListData {
  return {
    pages: pages.map((p) => ({ rows: p.ids.map((id) => row(id)), nextCursor: p.next })),
    pageParams: pages.map((_, i) => (i === 0 ? undefined : `cursor${i}`)),
  };
}

const ids = (data: ListData) => data.pages.map((p) => p.rows.map((r) => r.id));

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

const OPEN_NORTH = { [TITLE]: 'New deal', [STATUS]: 'open', [REGION]: 'north' };

/** What `insertRow` leaves in the cache for this list after inserting `created` in order. */
function viaInsertRow(data: ListData, query: RecordsQuery, created: RecordRow[]): ListData {
  const client = new QueryClient();
  const key = listKey('ten', query);
  client.setQueryData(key, data);
  for (const r of created) insertRow(client, 'ten', r);
  return client.getQueryData<ListData>(key) as ListData;
}

describe('pendingView', () => {
  it('builds created rows, merged patches and removed ids in seq order', () => {
    const items = [
      update(4, 'a', { [STATUS]: 'won' }),
      create(2, 'n', { [TITLE]: 'New', [STATUS]: 'open' }, { userId: 'me', madeAt: RECENT }),
      update(1, 'a', { [TITLE]: 'A1', [STATUS]: 'lost' }),
      update(3, 'n', { [STATUS]: null }),
      remove(5, 'gone'),
      create(6, 'tmp', { [TITLE]: 'Temp' }),
      remove(7, 'tmp'),
      create(8, 'x', { [TITLE]: 'Other type' }, { typeId: 'task' }),
    ];
    const view = pendingView(items);
    const deal = view.get('deal');
    expect(deal?.created.get('n')).toEqual({
      id: 'n',
      typeId: 'deal',
      ownerId: 'me',
      createdAt: RECENT,
      createdBy: 'me',
      updatedAt: RECENT,
      updatedBy: 'me',
      version: 0,
      values: { [TITLE]: 'New' },
    });
    expect(deal?.patches.get('a')).toEqual({ [TITLE]: 'A1', [STATUS]: 'won' });
    expect([...(deal?.removed ?? [])].sort()).toEqual(['gone', 'tmp']);
    expect(deal?.created.has('tmp')).toBe(false);
    expect([...(view.get('task')?.created.keys() ?? [])]).toEqual(['x']);
  });

  it('shows a field a create names as `null` as empty, as the server row will', () => {
    const items = [create(1, 'n', { [TITLE]: 'New', [STATUS]: null, [REGION]: null })];
    const made = () => pendingView(items).get('deal')?.created.get('n')?.values;
    expect(made()).toStrictEqual({ [TITLE]: 'New' });
    items.push(update(2, 'n', { [REGION]: 'north' }));
    expect(made()).toStrictEqual({ [TITLE]: 'New', [REGION]: 'north' });
  });

  it('shares no object with the items and leaves them as they were', () => {
    const tagsA = ['a'];
    const tagsB = ['b'];
    const items = deepFreeze([
      create(1, 'n', { [TITLE]: 'New', tags: tagsA }),
      update(2, 'a', { tags: tagsB }),
    ]);
    const before = structuredClone(items);
    const view = pendingView(items);
    expect(items).toEqual(before);
    expect(view.get('deal')?.created.get('n')?.values.tags).toEqual(['a']);
    expect(view.get('deal')?.created.get('n')?.values.tags).not.toBe(tagsA);
    expect(view.get('deal')?.patches.get('a')?.tags).toEqual(['b']);
    expect(view.get('deal')?.patches.get('a')?.tags).not.toBe(tagsB);
  });
});

describe('overlayRecord', () => {
  const server = row('a', { [TITLE]: 'Server', [STATUS]: 'open' });

  it('shows the patch, the created row, null for a removed record and null when neither', () => {
    const view = pendingView([
      update(1, 'a', { [TITLE]: 'Mine', [STATUS]: null }),
      create(2, 'n', { [TITLE]: 'New' }),
      remove(3, 'gone'),
    ]);
    expect(overlayRecord(server, 'deal', 'a', view)).toEqual({
      ...server,
      values: { [TITLE]: 'Mine' },
    });
    expect(overlayRecord(null, 'deal', 'n', view)?.values).toEqual({ [TITLE]: 'New' });
    expect(overlayRecord(null, 'deal', 'n', view)?.version).toBe(0);
    expect(overlayRecord(row('gone'), 'deal', 'gone', view)).toBeNull();
    expect(overlayRecord(null, 'deal', 'gone', view)).toBeNull();
    expect(overlayRecord(null, 'deal', 'unknown', view)).toBeNull();
  });

  it('answers the row itself when nothing applies', () => {
    const view = pendingView([update(1, 'a', { [TITLE]: 'Mine' })]);
    expect(overlayRecord(server, 'deal', 'b', view)).toBe(server);
    expect(overlayRecord(server, 'task', 'a', view)).toBe(server);
    expect(overlayRecord(server, 'deal', 'a', pendingView([]))).toBe(server);
    expect(overlayRecord(null, 'deal', 'a', pendingView([]))).toBeNull();
  });

  it('keeps the server row of a sent create and lays the later update over it', () => {
    const view = pendingView([
      create(1, 'n', { [TITLE]: 'New' }, { state: 'sending' }),
      update(2, 'n', { [STATUS]: 'won' }, { after: 1 }),
    ]);
    const landed = row('n', { [TITLE]: 'New', auto: 'D-0001' });
    expect(overlayRecord(landed, 'deal', 'n', view)?.values).toEqual({
      [TITLE]: 'New',
      auto: 'D-0001',
      [STATUS]: 'won',
    });
    expect(overlayRecord(null, 'deal', 'n', view)?.values).toEqual({
      [TITLE]: 'New',
      [STATUS]: 'won',
    });
  });

  it.each<QueueState>(['pending', 'sending', 'held', 'conflict', 'refused', 'old'])(
    'shows an item in state %s',
    (state) => {
      const problem =
        state === 'conflict' || state === 'refused' ? { code: 'X', message: 'x' } : null;
      const view = pendingView([
        update(1, 'a', { [TITLE]: 'Mine' }, { state, problem }),
        remove(2, 'b', { state, problem }),
        create(3, 'n', { [TITLE]: 'New' }, { state, problem }),
      ]);
      expect(overlayRecord(server, 'deal', 'a', view)?.values[TITLE]).toBe('Mine');
      expect(overlayRecord(row('b'), 'deal', 'b', view)).toBeNull();
      expect(overlayRecord(null, 'deal', 'n', view)?.values[TITLE]).toBe('New');
    },
  );
});

describe('placeRow', () => {
  it('places as insertRow does and answers null where a list does not show the row', () => {
    const r = row('n');
    const two = list([
      { ids: ['a'], next: 'c1' },
      { ids: ['b'], next: null },
    ]);
    expect(ids(placeRow(two, r, [{ dir: 'desc' }]) as ListData)).toEqual([['n', 'a'], ['b']]);
    expect(ids(placeRow(two, r, [{ dir: 'asc' }]) as ListData)).toEqual([['a'], ['b', 'n']]);
    expect(ids(placeRow(two, r, null) as ListData)).toEqual([['a'], ['b', 'n']]);
    const more = list([{ ids: ['a'], next: 'c1' }]);
    expect(placeRow(more, r, [{ dir: 'asc' }])).toBeNull();
    expect(placeRow(more, r, undefined)).toBeNull();
    expect(placeRow({ pages: [], pageParams: [] }, r, [{ dir: 'desc' }])).toBeNull();
  });
});

describe('overlayList', () => {
  const created = [create(1, 'n1', OPEN_NORTH), create(2, 'n2', { ...OPEN_NORTH, [TITLE]: 'Two' })];

  it('enters created rows of an unfiltered descending list at the top of the first page', () => {
    const query: RecordsQuery = { typeId: 'deal', sort: [{ field: 'createdAt', dir: 'desc' }] };
    const data = list([
      { ids: ['a', 'b'], next: 'c1' },
      { ids: ['c'], next: 'c2' },
    ]);
    const view = pendingView(created);
    const out = overlayList(data, query, view, SCOPE, TYPE);
    expect(ids(out)).toEqual([['n2', 'n1', 'a', 'b'], ['c']]);
    const rows = [...(view.get('deal')?.created.values() ?? [])];
    expect(out).toEqual(viaInsertRow(data, query, rows));
  });

  it('enters created rows of an ascending list at the end of the last page', () => {
    const query: RecordsQuery = { typeId: 'deal', sort: [{ field: TITLE, dir: 'asc' }] };
    const data = list([
      { ids: ['a'], next: 'c1' },
      { ids: ['b'], next: null },
    ]);
    const view = pendingView(created);
    const out = overlayList(data, query, view, SCOPE, TYPE);
    expect(ids(out)).toEqual([['a'], ['b', 'n1', 'n2']]);
    const rows = [...(view.get('deal')?.created.values() ?? [])];
    expect(out).toEqual(viaInsertRow(data, query, rows));
  });

  it('does not enter created rows of an ascending list with more pages to load', () => {
    const query: RecordsQuery = { typeId: 'deal' };
    const data = list([{ ids: ['a'], next: 'c1' }]);
    const out = overlayList(data, query, pendingView(created), SCOPE, TYPE);
    expect(out).toBe(data);
    expect(viaInsertRow(data, query, [row('n1')])).toEqual(data);
  });

  it('enters a created row of a filtered list only when the filter holds', () => {
    const query: RecordsQuery = {
      typeId: 'deal',
      filter: FILTER,
      sort: [{ field: 'createdAt', dir: 'desc' }],
    };
    const data = list([{ ids: ['a'], next: null }]);
    const view = pendingView([
      create(1, 'yes', OPEN_NORTH),
      create(2, 'closed', { ...OPEN_NORTH, [STATUS]: 'won' }),
      create(3, 'south', { ...OPEN_NORTH, [REGION]: 'south' }),
      create(4, 'theirs', OPEN_NORTH, { userId: COLLEAGUE }),
    ]);
    expect(ids(overlayList(data, query, view, SCOPE, TYPE))).toEqual([['yes', 'a']]);
    // `user.id` decides whose rows hold; another page (`page.region`) shows none of them.
    expect(
      ids(overlayList(data, query, view, { ...SCOPE, user: { id: COLLEAGUE } }, TYPE)),
    ).toEqual([['theirs', 'a']]);
    expect(overlayList(data, query, view, { ...SCOPE, user: { id: null } }, TYPE)).toBe(data);
    expect(overlayList(data, query, view, { ...SCOPE, page: { region: 'east' } }, TYPE)).toBe(data);
    expect(overlayList(data, query, view, { ...SCOPE, page: {} }, TYPE)).toBe(data);
  });

  it('counts a filter that cannot be evaluated as not holding', () => {
    const broken: Expr = {
      v: 1,
      root: { op: 'eq', left: { field: 'no-such-field' }, right: { value: 'x' } },
    };
    const data = list([{ ids: ['a'], next: null }]);
    const out = overlayList(
      data,
      { typeId: 'deal', filter: broken },
      pendingView([create(1, 'n', OPEN_NORTH)]),
      SCOPE,
      TYPE,
    );
    expect(out).toBe(data);
  });

  it('takes removed rows out of every page and shows patched rows in place', () => {
    const data = list([
      { ids: ['a', 'gone1', 'b'], next: 'c1' },
      { ids: ['gone2', 'c'], next: null },
    ]);
    const view = pendingView([
      remove(1, 'gone1'),
      remove(2, 'gone2', { state: 'refused', problem: { code: 'X', message: 'x' } }),
      update(
        3,
        'b',
        { [TITLE]: 'Mine' },
        { state: 'conflict', problem: { code: 'C', message: 'c' } },
      ),
      update(4, 'c', { [TITLE]: null }, { state: 'old', madeAt: STALE }),
    ]);
    const out = overlayList(data, { typeId: 'deal' }, view, SCOPE, TYPE);
    expect(ids(out)).toEqual([['a', 'b'], ['c']]);
    expect(out.pages[0]?.rows[1]?.values).toEqual({ [TITLE]: 'Mine' });
    expect(out.pages[1]?.rows[0]?.values).toEqual({});
    expect(out.pages[0]?.rows[0]).toBe(data.pages[0]?.rows[0]);
    expect(out.pageParams).toBe(data.pageParams);
  });

  it('does not list a created row twice once the server lists it', () => {
    const data = list([{ ids: ['a', 'n'], next: null }]);
    const view = pendingView([
      create(1, 'n', OPEN_NORTH, { state: 'sending' }),
      update(2, 'n', { [TITLE]: 'Later' }, { after: 1 }),
    ]);
    const out = overlayList(data, { typeId: 'deal' }, view, SCOPE, TYPE);
    expect(ids(out)).toEqual([['a', 'n']]);
    expect(out.pages[0]?.rows[1]?.values[TITLE]).toBe('Later');
  });

  it('answers the list itself when nothing applies', () => {
    const data = list([{ ids: ['a'], next: 'c1' }]);
    const query: RecordsQuery = { typeId: 'deal' };
    expect(overlayList(data, query, pendingView([]), SCOPE, TYPE)).toBe(data);
    expect(overlayList(data, query, pendingView([update(1, 'x', {})]), SCOPE, TYPE)).toBe(data);
    expect(
      overlayList(data, query, pendingView([create(1, 'n', {}, { typeId: 'task' })]), SCOPE, TYPE),
    ).toBe(data);
  });

  it('changes none of its inputs', () => {
    const data = deepFreeze(
      list([
        { ids: ['a', 'gone'], next: 'c1' },
        { ids: ['b'], next: null },
      ]),
    );
    const query = deepFreeze<RecordsQuery>({
      typeId: 'deal',
      filter: FILTER,
      sort: [{ field: 'createdAt', dir: 'desc' }],
    });
    const scope = deepFreeze(structuredClone(SCOPE));
    const type = deepFreeze(structuredClone(TYPE));
    const items = deepFreeze([
      remove(1, 'gone'),
      update(2, 'a', { [TITLE]: 'Mine' }),
      create(3, 'n', OPEN_NORTH),
    ]);
    const before = structuredClone({ data, query, scope, type, items });
    const view = pendingView(items);
    const out = overlayList(data, query, view, scope, type);
    expect(ids(out)).toEqual([['n', 'a'], ['b']]);
    expect({ data, query, scope, type, items }).toEqual(before);
  });
});

describe('overlayLabels', () => {
  const view: PendingView = pendingView([
    create(1, 'n', { [TITLE]: 'New one' }),
    create(2, 'blank', { [STATUS]: 'open' }),
    update(3, 'a', { [TITLE]: 'Renamed' }),
    update(4, 'b', { [TITLE]: null }),
    update(5, 'c', { [STATUS]: 'won' }),
    remove(6, 'gone'),
  ]);
  const labels = deepFreeze({ a: 'A', b: 'B', c: 'C', gone: 'Gone', other: 'Other' });

  it('lays created, patched and removed records over the labels', () => {
    const before = structuredClone(labels);
    const out = overlayLabels(labels, 'deal', ['a', 'b', 'c', 'n', 'blank', 'gone'], view, TITLE);
    expect(out).toEqual({ a: 'Renamed', c: 'C', n: 'New one', other: 'Other' });
    expect(labels).toEqual(before);
  });

  it('leaves out created records that were not asked and removes removed ids anyway', () => {
    expect(overlayLabels(labels, 'deal', ['a'], view, TITLE)).toEqual({
      a: 'Renamed',
      b: 'B',
      c: 'C',
      other: 'Other',
    });
  });

  it('without a label field only removes', () => {
    expect(overlayLabels(labels, 'deal', ['a', 'b', 'n', 'gone'], view)).toEqual({
      a: 'A',
      b: 'B',
      c: 'C',
      other: 'Other',
    });
  });

  it('answers the labels themselves when nothing applies', () => {
    expect(overlayLabels(labels, 'task', ['a', 'n'], view, TITLE)).toBe(labels);
    const quiet = { c: 'C' };
    expect(overlayLabels(quiet, 'deal', ['c'], view, TITLE)).toBe(quiet);
    expect(overlayLabels(quiet, 'deal', ['c'], pendingView([]), TITLE)).toBe(quiet);
  });
});

describe('queue.pending()', () => {
  it('equals pendingView of the queue items, every state included', async () => {
    const problem = { code: 'X', message: 'x' };
    const queue = await createOfflineQueue({
      storage: memoryQueueStorage([
        create(1, 'n', OPEN_NORTH),
        update(2, 'a', { [TITLE]: 'Mine' }, { state: 'conflict', problem }),
        update(3, 'a', { [STATUS]: 'won' }, { state: 'held', after: 2 }),
        remove(4, 'b', { state: 'refused', problem }),
        update(5, 'c', { [TITLE]: 'Old' }, { madeAt: STALE }),
        create(6, 'm', { [TITLE]: 'Task' }, { typeId: 'task' }),
      ]),
      profile: { tenantId: 'ten', userId: USER },
      newId: () => 'id',
      now: () => NOW,
    });
    const pending = queue.pending();
    expect(pending).toEqual(pendingView(queue.items()));
    expect(queue.items().find((i) => i.seq === 5)?.state).toBe('old');
    const deal = pending.get('deal');
    expect(deal?.patches.get('a')).toEqual({ [TITLE]: 'Mine', [STATUS]: 'won' });
    expect(deal?.patches.get('c')).toEqual({ [TITLE]: 'Old' });
    expect(deal?.removed.has('b')).toBe(true);
    expect(deal?.created.has('n')).toBe(true);
    await queue.enqueue({
      kind: 'update',
      typeId: 'deal',
      recordId: 'n',
      base: 0,
      values: { [TITLE]: 'X' },
    });
    expect(queue.pending()).toEqual(pendingView(queue.items()));
    expect(queue.pending().get('deal')?.created.get('n')?.values[TITLE]).toBe('X');
  });
});
