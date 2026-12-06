// Write enforcement of the store (step S023) beyond the frozen cases of
// `packages/permissions/test/contract/enforce-write.test.ts`: a restricting `policy.all`, a write
// condition over a field the same policy hides, `today` inside a write condition, a locked field
// named beside a field the type does not have, and two writers of one version
// (docs/contracts/permissions.md §1.5, §4).
import {
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  ConflictError,
  createRecordStore,
  type ExprNode,
  NotFoundError,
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

describe.each(STORAGES)('write enforcement on %s storage, further cases', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let type: RecordTypeDef;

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
      actor: { userId: USER, staffId: null, requestId: 'test.write-enforcement' },
      ...(now ? { now } : {}),
    });
  const typed = (over: Partial<TypePolicy> = {}): AccessPolicy => ({
    types: { [type.id]: rule(over) },
  });
  const byId = (values: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [f(k), v])) as never;
  const insert = (values: Record<string, unknown>, ownerId = USER) =>
    insertRawRecord(db, type.id, byId(values), { ownerId });
  const stored = (id: string) => as(systemPolicy()).get(type.id, id);

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    const found = sampleSchema().types.find((t) => t.storage === storage);
    if (!found) throw new Error(`no ${storage} sample type`);
    type = found;
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('`policy.all` restricts writes like an entry of the type; an entry of the type wins (§3, §4)', async () => {
    const mine = await insert({ text: 'Mine', number: 1, long_text: 'KEPT' });
    const theirs = await insert({ text: 'Theirs', number: 2 }, OTHER);
    const all = rule({
      update: OWN,
      delete: OWN,
      hidden: [f('long_text')],
      readonly: [f('number')],
    });
    const store = as({ types: {}, all });
    const patch = { expectedVersion: 1, values: byId({ text: 'New', number: 9, long_text: 'x' }) };
    expect(await errorOf(() => store.update(type.id, theirs.id, patch))).toBeInstanceOf(
      ForbiddenError,
    );
    expect(
      await errorOf(() => store.remove(type.id, theirs.id, { expectedVersion: 1 })),
    ).toBeInstanceOf(ForbiddenError);
    const saved = await store.update(type.id, mine.id, patch);
    expect(saved.values).toEqual(byId({ text: 'New', number: 1 }));
    expect((await stored(mine.id))?.values).toEqual(
      byId({ text: 'New', number: 1, long_text: 'KEPT' }),
    );
    const made = await store.create(type.id, {
      values: byId({ text: 'Made', number: 3, long_text: 'x' }),
    });
    expect(made.values).toEqual(byId({ text: 'Made' }));
    expect(await stored(theirs.id)).toEqual(theirs);
    // An entry of the type replaces `all` as a whole.
    const closed = as({ types: { [type.id]: rule({ create: { allow: false } }) }, all: rule() });
    expect(
      await errorOf(() => closed.create(type.id, { values: byId({ text: 'No' }) })),
    ).toBeInstanceOf(ForbiddenError);
  });

  it('a write condition may use a field the same policy hides (§1.5, §4.3)', async () => {
    const secret = f('long_text');
    const open = when({ op: 'startsWith', left: { field: secret }, right: { value: 'OPEN' } });
    const store = as(typed({ update: open, delete: open, create: open, hidden: [secret] }));
    const openRow = await insert({ text: 'A', long_text: 'OPEN one' });
    const shut = await insert({ text: 'B', long_text: 'SHUT' });
    const patch = { expectedVersion: 1, values: byId({ text: 'Changed', long_text: 'SHUT' }) };
    const refused = await errorOf(() => store.update(type.id, shut.id, patch));
    expect(refused).toBeInstanceOf(ForbiddenError);
    expect(JSON.stringify(refused)).not.toContain('SHUT');
    // The hidden value cannot be changed by the caller, so the new row still satisfies the rule.
    const saved = await store.update(type.id, openRow.id, patch);
    expect(saved.values).toEqual(byId({ text: 'Changed' }));
    expect((await stored(openRow.id))?.values).toEqual(
      byId({ text: 'Changed', long_text: 'OPEN one' }),
    );
    expect(
      await errorOf(() => store.remove(type.id, shut.id, { expectedVersion: 1 })),
    ).toBeInstanceOf(ForbiddenError);
    // A new row has no value in the hidden field, so the condition is false on it (§4.1, §4.2).
    const create = () => store.create(type.id, { values: byId({ text: 'C', long_text: 'OPEN' }) });
    expect(await errorOf(create)).toBeInstanceOf(ForbiddenError);
  });

  it('`today` in a write condition is the date of `now` (§1.5)', async () => {
    const today = when({ op: 'eq', left: { field: f('date') }, right: { var: 'today' } });
    const store = as(
      typed({ update: today, create: today }),
      () => new Date('2026-03-01T12:00:00Z'),
    );
    const now = await insert({ text: 'Now', date: '2026-03-01' });
    const then = await insert({ text: 'Then', date: '2026-03-02' });
    const patch = (values: Record<string, unknown>) => ({
      expectedVersion: 1,
      values: byId(values),
    });
    expect(
      await errorOf(() => store.update(type.id, then.id, patch({ text: 'X' }))),
    ).toBeInstanceOf(ForbiddenError);
    expect(
      await errorOf(() => store.update(type.id, now.id, patch({ date: '2026-03-02' }))),
    ).toBeInstanceOf(ForbiddenError);
    expect(await stored(now.id)).toEqual(now);
    expect(await store.update(type.id, now.id, patch({ text: 'Y' }))).toMatchObject({ version: 2 });
    expect(
      await errorOf(() => store.create(type.id, { values: byId({ date: '2026-03-02' }) })),
    ).toBeInstanceOf(ForbiddenError);
    expect(await store.create(type.id, { values: byId({ date: '2026-03-01' }) })).toMatchObject({
      version: 1,
    });
  });

  it('a locked key is dropped, the other keys are still validated (§4.1)', async () => {
    const unknown = newId();
    const store = as(typed({ hidden: [f('long_text'), unknown], readonly: [f('number')] }));
    const row = await insert({ text: 'Kept', number: 5 });
    const values = { ...(byId({ long_text: 7, number: 'x' }) as object), [unknown]: 1 };
    expect(
      issuesIn(
        await errorOf(() =>
          store.update(type.id, row.id, { expectedVersion: 1, values: values as never }),
        ),
      ),
    ).toEqual([{ path: unknown, code: 'unknown_field' }]);
    expect(
      issuesIn(await errorOf(() => store.create(type.id, { values: values as never }))),
    ).toEqual([{ path: unknown, code: 'unknown_field' }]);
    expect(await stored(row.id)).toEqual(row);
  });

  it('of two writers of one version one wins; the other gets the current row without hidden fields (§4.4)', async () => {
    const secret = f('long_text');
    const store = as(typed({ hidden: [secret], update: OWN, delete: OWN }));
    const row = await insert({ text: 'Start', long_text: 'SECRET' });
    const attempt = (text: string) =>
      errorOf(() => store.update(type.id, row.id, { expectedVersion: 1, values: byId({ text }) }));
    const results = await Promise.all([
      attempt('A'),
      attempt('B'),
      errorOf(() => store.remove(type.id, row.id, { expectedVersion: 1 })),
    ]);
    const conflicts = results.filter((r) => r instanceof ConflictError) as ConflictError[];
    const missing = results.filter((r) => r instanceof NotFoundError);
    // One write wins. A later one sees the new version (conflict) or, after the remove won, no record.
    expect(conflicts.length + missing.length).toBe(2);
    for (const c of conflicts) {
      expect(c.current.version).toBe(2);
      expect(Object.keys(c.current.values)).not.toContain(secret);
    }
  });
});
