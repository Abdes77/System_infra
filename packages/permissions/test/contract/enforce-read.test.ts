// Frozen contract test: docs/contracts/permissions.md §3 and §5.1 (R9, R10). What a policy changes
// for every reader of the record store, on both storage settings: the read condition on `list`,
// `get`, `totals`, `labels` and `getMany`, hidden fields absent from rows, requests on a hidden
// field refused like requests on an unknown field, cursors and relation labels.
import {
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import {
  type AccessPolicy,
  createRecordStore,
  type ExprNode,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  actorOf,
  DENY,
  eq,
  errorOf,
  expr,
  fieldId,
  idsOf,
  issuesIn,
  OTHER,
  OWN,
  policyOf,
  STORAGES,
  sampleType,
  UNKNOWN,
  USER,
  valuesById,
  when,
  without,
} from './support.ts';

const COUNT = [{ fn: 'count' as const }];
// Short key of the row, owner, values by short key. Ids ascend in this order.
const SEED: [string, string, object][] = [
  ['a', USER, { text: 'Alpha', number: 1, choice: 'todo', long_text: 'SECRET-A' }],
  ['b', USER, { text: 'Bravo', number: 2, choice: 'done', long_text: 'SECRET-B' }],
  ['c', OTHER, { text: 'Charlie', number: 3, choice: 'todo', long_text: 'SECRET-C' }],
  ['d', OTHER, { text: 'Delta', number: 4, choice: 'doing', long_text: 'SECRET-D' }],
];
const empty = (field: string): ExprNode => ({ op: 'empty', arg: { field } });
type Ask = (store: RecordStore, typeId: string, field: string) => Promise<unknown>;
// Where a request names a field: the path of its issue and the request (§3.5).
const PLACES: [string, string, Ask][] = [
  ['a filter', 'filter', (s, typeId, field) => s.list({ typeId, filter: expr(empty(field)) })],
  [
    'a filter branch that is never reached',
    'filter',
    (s, typeId, field) =>
      s.list({ typeId, filter: expr({ op: 'and', args: [{ op: 'or', args: [] }, empty(field)] }) }),
  ],
  [
    'the filter of totals',
    'filter',
    (s, typeId, field) => s.totals({ typeId, filter: expr(empty(field)), measures: COUNT }),
  ],
  ['a sort', 'sort', (s, typeId, field) => s.list({ typeId, sort: [{ field, dir: 'asc' }] })],
  [
    'a group',
    'groupBy',
    (s, typeId, field) => s.totals({ typeId, groupBy: { field }, measures: COUNT }),
  ],
  [
    'a measure',
    'measures',
    (s, typeId, field) => s.totals({ typeId, measures: [{ fn: 'sum', field }] }),
  ],
];

describe.each(STORAGES)('read enforcement on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let type: RecordTypeDef;
  let typeId: string;
  const rows: Record<string, RecordRow> = {};
  const id = (key: string) => (rows[key] as RecordRow).id;
  const f = (key: string) => fieldId(type, key);
  const as = (policy: AccessPolicy, userId = USER): RecordStore =>
    createRecordStore({ db, schema: sampleSchema(), policy, actor: actorOf(userId) });
  const insert = (t: RecordTypeDef, values: object, ownerId: string, more: object = {}) =>
    insertRawRecord(db, t.id, valuesById(t, values), { ownerId, ...more });
  const forbidden = async (fn: () => Promise<unknown>) =>
    expect(await errorOf(fn)).toBeInstanceOf(ForbiddenError);

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    type = sampleType(storage);
    typeId = type.id;
    for (const [n, [key, ownerId, values]] of SEED.entries()) {
      const money = { amount: 9182736450 + n, currency: 'EUR' };
      const rowId = `0190b000-0000-7000-8000-00000000000${n + 1}`;
      rows[key] = await insert(type, { ...values, money }, ownerId, { id: rowId });
    }
    rows.gone = await insert(type, { text: 'Gone' }, USER, { deletedAt: '2026-01-01T00:00:00Z' });
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  const UNREADABLE: [string, () => AccessPolicy][] = [
    ['a type without an entry', () => ({ types: {} })],
    ['read not allowed', () => policyOf(type, { read: DENY })],
    [
      'a read condition that does not compile',
      () => policyOf(type, { read: when(eq(UNKNOWN, { value: 'x' })) }),
    ],
  ];
  it.each(UNREADABLE)(
    '%s: list, get and totals are forbidden, labels and getMany empty (§3.1, R9)',
    async (_name, policy) => {
      const store = as(policy());
      await forbidden(() => store.list({ typeId }));
      // Before anything of the query is validated.
      await forbidden(() =>
        store.list({ typeId, limit: 0, sort: [{ field: 'nope', dir: 'asc' }] }),
      );
      await forbidden(() => store.get(typeId, id('a')));
      await forbidden(() => store.totals({ typeId, measures: COUNT }));
      await forbidden(() => store.totals({ typeId, measures: [] }));
      expect(await store.labels(typeId, [id('a')])).toEqual({});
      expect(await store.getMany(typeId, [id('a')])).toEqual([]);
      expect(await errorOf(() => store.list({ typeId: UNKNOWN }))).toBeInstanceOf(NotFoundError);
    },
  );

  it('a read condition hides the other records from every read (§3.2, R9)', async () => {
    const policy = policyOf(type, { read: OWN });
    const store = as(policy);
    const all = ['a', 'b', 'c', 'd'].map(id);
    expect(idsOf((await store.list({ typeId })).rows)).toEqual([id('a'), id('b')]);
    expect(await store.get(typeId, id('a'))).toEqual(rows.a);
    expect(await store.get(typeId, id('c'))).toBeNull();
    const measures = [...COUNT, { fn: 'sum' as const, field: f('number') }];
    expect(await store.totals({ typeId, measures })).toEqual({
      groups: [{ key: null, values: [2, 3] }],
      truncated: false,
    });
    expect(
      (await store.totals({ typeId, groupBy: { field: f('choice') }, measures })).groups,
    ).toEqual([
      { key: 'todo', values: [1, 1] },
      { key: 'done', values: [1, 2] },
    ]);
    expect(await store.labels(typeId, all)).toEqual({ [id('a')]: 'Alpha', [id('b')]: 'Bravo' });
    expect(idsOf(await store.getMany(typeId, all))).toEqual([id('a'), id('b')]);
    // The same policy for the other user: `user.id` comes from the actor (§1.5).
    expect(idsOf((await as(policy, OTHER).list({ typeId })).rows)).toEqual([id('c'), id('d')]);
  });

  it('pages hold visible records only and end with the last of them (§3.2)', async () => {
    const store = as(policyOf(type, { read: when(eq(f('choice'), { value: 'todo' })) }));
    const first = await store.list({ typeId, limit: 1 });
    expect(idsOf(first.rows)).toEqual([id('a')]);
    const second = await store.list({ typeId, limit: 1, cursor: String(first.nextCursor) });
    // Record d follows c by id and is not visible: no row follows this page.
    expect(second).toMatchObject({ rows: [{ id: id('c') }], nextCursor: null });
  });

  it('the scope of a query reaches its filter, never the read condition (§3.3, §1.5)', async () => {
    const pass: ExprNode = eq(f('text'), { var: 'vars.pass' });
    const scope = { vars: { pass: 'Alpha' } };
    const open = await as(policyOf(type)).list({ typeId, filter: expr(pass), scope });
    expect(idsOf(open.rows)).toEqual([id('a')]);
    const store = as(policyOf(type, { read: when(pass) }));
    expect((await store.list({ typeId, scope })).rows).toEqual([]);
    expect(await store.get(typeId, id('a'))).toBeNull();
    expect((await store.totals({ typeId, measures: COUNT, scope })).groups).toEqual([
      { key: null, values: [0] },
    ]);
  });

  it('hidden fields are absent from every row, nothing else changes (§3.4, R10)', async () => {
    // An entry that is no field of the type is ignored (§3).
    const hidden = [f('money'), f('long_text'), UNKNOWN, 'ownerId'];
    const store = as(policyOf(type, { hidden }));
    const seen = (key: string) => without(rows[key] as RecordRow, hidden);
    expect(Object.keys(seen('a').values)).toHaveLength(3);
    expect((await store.list({ typeId })).rows).toEqual(['a', 'b', 'c', 'd'].map(seen));
    expect(await store.get(typeId, id('a'))).toEqual(seen('a'));
    expect(await store.getMany(typeId, [id('d'), id('a')])).toEqual([seen('d'), seen('a')]);
  });

  it.each(PLACES)(
    '%s on a hidden field is refused like an unknown field (§3.5, R10)',
    async (_place, path, ask) => {
      // Hidden fields of three kinds: totalable, groupable, sortable; none may answer otherwise.
      const hidden = [f('money'), f('text'), f('date')];
      const store = as(policyOf(type, { hidden }));
      // The whole refusal, messages included, with the field id taken out.
      const refusal = async (field: string): Promise<unknown> => {
        const e = await errorOf(() => ask(store, typeId, field));
        if (!(e instanceof ValidationError)) return e;
        return JSON.parse(JSON.stringify([e.message, e.issues]).replaceAll(field, '<field>'));
      };
      const unknown = await errorOf(() => ask(store, typeId, UNKNOWN));
      expect(issuesIn(unknown)).toEqual([{ path, code: 'unknown_field' }]);
      for (const field of hidden)
        expect(await refusal(field), field).toEqual(await refusal(UNKNOWN));
    },
  );

  it('a cursor carries no hidden value (§3.6, R10)', async () => {
    const hidden = [f('money'), f('long_text')];
    const store = as(policyOf(type, { hidden }));
    const page = await store.list({
      typeId,
      sort: [{ field: f('number'), dir: 'desc' }],
      limit: 2,
    });
    const cursor = JSON.parse(Buffer.from(String(page.nextCursor), 'base64url').toString('utf8'));
    expect(cursor).toMatchObject({ v: 1, k: [3], id: id('c') });
    expect(Object.keys(cursor).sort()).toEqual(['id', 'k', 'q', 'v']);
    expect(JSON.stringify(cursor)).not.toMatch(/SECRET|918273645/);
    // A cursor made while the sort field was visible: the sort is refused first.
    const sort = [{ field: f('money'), dir: 'asc' as const }];
    const old = await as(policyOf(type)).list({ typeId, sort, limit: 1 });
    expect(old.nextCursor).not.toBeNull();
    const again = () => store.list({ typeId, sort, cursor: String(old.nextCursor) });
    expect(issuesIn(await errorOf(again))).toEqual([{ path: 'sort', code: 'unknown_field' }]);
  });

  it('getMany returns the readable records among the ids, in their order (§5.1, §3.4)', async () => {
    const hidden = [f('money')];
    const store = as(policyOf(type, { read: OWN, hidden }));
    const asked = [id('b'), 'not-a-uuid', id('c'), UNKNOWN, id('gone'), id('a'), id('b')];
    expect(await store.getMany(typeId, asked)).toEqual([
      without(rows.b as RecordRow, hidden),
      without(rows.a as RecordRow, hidden),
    ]);
    expect(await as(systemPolicy()).getMany(typeId, [id('d'), id('gone'), id('a')])).toEqual([
      rows.d,
      rows.a,
    ]);
    const many = Array.from({ length: 201 }, () => newId());
    expect(issuesIn(await errorOf(() => store.getMany(typeId, many)))).toEqual([
      { path: 'ids', code: 'out_of_range' },
    ]);
    expect(await store.getMany(typeId, many.slice(1))).toEqual([]);
    expect(await errorOf(() => store.getMany(UNKNOWN, []))).toBeInstanceOf(NotFoundError);
  });

  // Last: it adds records.
  it('relation labels follow the policy of the target type (§3.7, R10)', async () => {
    const target = sampleType('json');
    const mine = await insert(target, { text: 'Mine' }, USER);
    const theirs = await insert(target, { text: 'Theirs' }, OTHER);
    const holder = await insert(type, { text: 'Holder', reference: theirs.id }, USER);
    const both = [theirs.id, mine.id];
    const own = policyOf(target, { read: OWN });
    const store = as({ types: { ...policyOf(type).types, ...own.types } });
    expect(await store.labels(target.id, both)).toEqual({ [mine.id]: 'Mine' });
    // The stored id of a visible reference is given as it is; its label is not.
    expect((await store.get(typeId, holder.id))?.values[f('reference')]).toBe(theirs.id);
    const blind = as(policyOf(target, { read: OWN, hidden: [fieldId(target, 'text')] }));
    expect(await blind.labels(target.id, both)).toEqual({ [mine.id]: '' });
    expect(await as(policyOf(target, { read: DENY })).labels(target.id, both)).toEqual({});
  });
});
