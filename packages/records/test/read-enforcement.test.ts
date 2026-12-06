// Read enforcement of the store (step S022) beyond the frozen cases of
// `packages/permissions/test/contract/enforce-read.test.ts`: a read condition over a hidden
// field, `today` inside a read condition, a restricting `policy.all`, the id list of `getMany`,
// and the write side, which must not show or change a record the read condition leaves out
// (docs/contracts/permissions.md §1.5, §3, §4.3, §5.1).
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  ConflictError,
  createRecordStore,
  type ExprNode,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  type TypePolicy,
} from '../src/index.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
const USER = newId();
const OTHER = newId();
const ALLOW: AccessRule = { allow: true };
const when = (root: ExprNode): AccessRule => ({ allow: true, when: { v: 1, root } });
const OWN = when({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } });

const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );
const issuesIn = (e: unknown): unknown =>
  e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e;

describe.each(STORAGES)('read enforcement on %s storage, further cases', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let type: RecordTypeDef;
  let mine: RecordRow;
  let theirs: RecordRow;

  const f = (key: string): string => {
    const field = type.fields.find((x) => x.key === key);
    if (!field) throw new Error(`no field ${key}`);
    return field.id;
  };
  const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
    read: ALLOW,
    create: ALLOW,
    update: ALLOW,
    delete: ALLOW,
    hidden: [],
    readonly: [],
    ...over,
  });
  const as = (policy: AccessPolicy, now?: () => Date): RecordStore =>
    createRecordStore({
      db,
      schema: sampleSchema(),
      policy,
      actor: { userId: USER, staffId: null, requestId: 'test.read-enforcement' },
      ...(now ? { now } : {}),
    });
  const typed = (over: Partial<TypePolicy> = {}): AccessPolicy => ({
    types: { [type.id]: rule(over) },
  });
  const insert = (values: Record<string, unknown>, ownerId: string) =>
    insertRawRecord(
      db,
      type.id,
      Object.fromEntries(Object.entries(values).map(([k, v]) => [f(k), v])) as never,
      { ownerId },
    );
  const ids = (rows: RecordRow[]) => rows.map((r) => r.id);

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const found = sampleSchema().types.find((t) => t.storage === storage);
    if (!found) throw new Error(`no ${storage} sample type`);
    type = found;
    mine = await insert({ text: 'Mine', long_text: 'OPEN', date: '2026-03-01', number: 1 }, USER);
    theirs = await insert(
      { text: 'Theirs', long_text: 'SECRET', date: '2026-03-02', number: 2 },
      OTHER,
    );
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('a read condition may use a field the same policy hides (§1.5, §3.2, §3.5)', async () => {
    const secret = f('long_text');
    const condition = when({
      op: 'startsWith',
      left: { field: secret },
      right: { value: 'OPEN' },
    });
    const store = as(typed({ read: condition, hidden: [secret] }));
    const { rows } = await store.list({ typeId: type.id });
    expect(ids(rows)).toEqual([mine.id]);
    expect(Object.keys(rows[0]?.values ?? {})).not.toContain(secret);
    expect(await store.get(type.id, theirs.id)).toBeNull();
    expect(await store.labels(type.id, [mine.id, theirs.id])).toEqual({ [mine.id]: 'Mine' });
    expect(await store.totals({ typeId: type.id, measures: [{ fn: 'count' }] })).toEqual({
      groups: [{ key: null, values: [1] }],
      truncated: false,
    });
    // The caller itself still cannot name the field.
    const filter = { v: 1 as const, root: { op: 'empty' as const, arg: { field: secret } } };
    expect(issuesIn(await errorOf(() => store.list({ typeId: type.id, filter })))).toEqual([
      { path: 'filter', code: 'unknown_field' },
    ]);
  });

  it('`today` in a read condition is the date of `now`, whatever the query says (§1.5, §3.3)', async () => {
    const condition = when({ op: 'eq', left: { field: f('date') }, right: { var: 'today' } });
    const store = as(typed({ read: condition }), () => new Date('2026-03-01T12:00:00Z'));
    const scope = { today: '2026-03-02' };
    expect(ids((await store.list({ typeId: type.id, scope })).rows)).toEqual([mine.id]);
    expect(await store.totals({ typeId: type.id, measures: [{ fn: 'count' }], scope })).toEqual({
      groups: [{ key: null, values: [1] }],
      truncated: false,
    });
    // The query's own filter does see the query's `today`: no visible record has that date.
    const filter = {
      v: 1 as const,
      root: { op: 'eq' as const, left: { field: f('date') }, right: { var: 'today' as const } },
    };
    expect((await store.list({ typeId: type.id, filter, scope })).rows).toEqual([]);
  });

  it('`policy.all` restricts like an entry of the type; an entry of the type wins (§3)', async () => {
    const hidden = [f('number')];
    const store = as({ types: {}, all: rule({ read: OWN, hidden }) });
    const { rows } = await store.list({ typeId: type.id });
    expect(ids(rows)).toEqual([mine.id]);
    expect(Object.keys(rows[0]?.values ?? {})).not.toContain(f('number'));
    expect(ids(await store.getMany(type.id, [theirs.id, mine.id]))).toEqual([mine.id]);
    const closed = as({
      types: { [type.id]: rule({ read: { allow: false } }) },
      all: rule(),
    });
    expect(await closed.getMany(type.id, [mine.id])).toEqual([]);
    expect(await closed.labels(type.id, [mine.id])).toEqual({});
  });

  it('getMany takes each id once and refuses what is no list of ids (§5.1)', async () => {
    const store = as(typed());
    const asked = [theirs.id, mine.id, theirs.id, mine.id.toUpperCase(), 7 as never];
    expect(ids(await store.getMany(type.id, asked))).toEqual([theirs.id, mine.id]);
    expect(issuesIn(await errorOf(() => store.getMany(type.id, 'x' as never)))).toEqual([
      { path: 'ids', code: 'out_of_range' },
    ]);
  });

  it('a write never shows or changes a record the read condition leaves out (§3.2, §4.3)', async () => {
    const store = as(typed({ read: OWN }));
    const stored = () => as(systemPolicy()).get(type.id, theirs.id);
    const before = await stored();
    expect(before).not.toBeNull();
    const patch = { values: { [f('text')]: 'Taken' } };
    const attempts: (() => Promise<unknown>)[] = [
      () => store.update(type.id, theirs.id, { ...patch, expectedVersion: 1 }),
      // A wrong version must not answer with the stored row either (R23).
      () => store.update(type.id, theirs.id, { ...patch, expectedVersion: 7 }),
      () => store.remove(type.id, theirs.id, { expectedVersion: 1 }),
      () => store.remove(type.id, theirs.id, { expectedVersion: 7 }),
    ];
    for (const attempt of attempts) {
      const e = await errorOf(attempt);
      expect(e).toBeInstanceOf(Error);
      expect(e).not.toBeInstanceOf(ConflictError);
      expect(JSON.stringify(e)).not.toContain('SECRET');
      expect(await stored()).toEqual(before);
    }
  });
});
