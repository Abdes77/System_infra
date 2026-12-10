// Merging of concurrent saves (step T03S04; docs/contracts/records.md §6.9, §6.11, permissions.md
// §4.3, §4.4; design part 03, D5). An `update` whose `expectedVersion` is older than the stored
// version is applied to the stored row when none of the fields it changes was changed by the
// versions written since, judged from the history rows; otherwise `ConflictError`, with `fields`
// after a clash. Case by case on both storage settings, the pure rule, and 200 generated pairs of
// concurrent saves.
import {
  type Actor,
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  ConflictError,
  createRecordStore,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  type TypePolicy,
} from '../../src/index.ts';
import { MERGE_MAX_VERSIONS, mergePlan } from '../../src/store/merge.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
const USER = newId();
const OTHER = newId();

const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );

describe('mergePlan, the pure rule', () => {
  const stored = { version: 5, values: { a: 'x', b: 1, c: ['red'] } };
  const touched = (fields: string[], rows: number) => ({ fields: new Set(fields), rows });

  it('applies the patch at the stored version and refuses a version ahead', () => {
    expect(mergePlan(stored, 5, { a: 'y' }, null)).toEqual({ apply: { a: 'y' }, merged: false });
    expect(mergePlan(stored, 6, { a: 'y' }, touched([], 0))).toEqual({ stale: true });
  });

  it('merges an older save without a shared field and names the clashing fields, sorted', () => {
    expect(mergePlan(stored, 3, { d: 'new' }, touched(['a', 'b'], 2))).toEqual({
      apply: { d: 'new' },
      merged: true,
    });
    expect(mergePlan(stored, 3, { b: 2, a: 'y', d: 1 }, touched(['b', 'a'], 2))).toEqual({
      clash: ['a', 'b'],
    });
  });

  it('a field sent with the stored value is not a change of this save', () => {
    expect(
      mergePlan(stored, 4, { a: 'x', c: ['red'], z: null }, touched(['a', 'c', 'z'], 1)),
    ).toEqual({ apply: { a: 'x', c: ['red'], z: null }, merged: true });
    expect(mergePlan(stored, 4, { c: ['red', 'blue'] }, touched(['c'], 1))).toEqual({
      clash: ['c'],
    });
  });

  it('refuses as before on incomplete history or more than 50 versions back', () => {
    expect(mergePlan(stored, 3, { d: 1 }, touched([], 1))).toEqual({ stale: true });
    expect(mergePlan(stored, 3, { d: 1 }, touched([], 3))).toEqual({ stale: true });
    expect(mergePlan(stored, 3, { d: 1 }, null)).toEqual({ stale: true });
    const far = { version: MERGE_MAX_VERSIONS + 2, values: {} };
    expect(mergePlan(far, 1, { d: 1 }, touched([], MERGE_MAX_VERSIONS + 1))).toEqual({
      stale: true,
    });
    expect(mergePlan(far, 2, { d: 1 }, touched([], MERGE_MAX_VERSIONS))).toEqual({
      apply: { d: 1 },
      merged: true,
    });
  });
});

interface StoredVersion {
  version: number;
  action: string;
  changes: Record<string, unknown>;
  base_version: number | null;
}

describe.each(STORAGES)('merging concurrent saves on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let type: RecordTypeDef;

  const f = (key: string): string => {
    const field = type.fields.find((x) => x.key === key);
    if (!field) throw new Error(`no field ${key}`);
    return field.id;
  };
  const byId = (values: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [f(k), v])) as never;
  const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
    read: { allow: true },
    create: { allow: true },
    update: { allow: true },
    delete: { allow: true },
    hidden: [],
    readonly: [],
    ...over,
  });
  const typed = (over: Partial<TypePolicy> = {}): AccessPolicy => ({
    types: { [type.id]: rule(over) },
  });
  const store = (policy: AccessPolicy = systemPolicy(), actor: Partial<Actor> = {}): RecordStore =>
    createRecordStore({
      db,
      schema: sampleSchema(),
      policy,
      actor: { userId: USER, staffId: null, requestId: 'test.merge', ...actor },
    });
  const mine = () => store();
  const theirs = () => store(systemPolicy(), { userId: OTHER });

  /** Runs a query as the table owner inside the tenant, rolled back. */
  const asOwner = <T>(sql: string, params: unknown[]): Promise<T[]> =>
    withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const rows = await c.query<T & Record<string, unknown>>(sql, params);
      await c.query('rollback');
      return rows as T[];
    });
  const history = (id: string) =>
    asOwner<StoredVersion>(
      `select version, action, changes, base_version from tenant.record_versions
       where record_id = $1::uuid order by version`,
      [id],
    );
  const audits = async (id: string) =>
    (
      await asOwner<{ n: number }>(
        `select count(*)::int as n from tenant.audit_log where object_id = $1`,
        [id],
      )
    )[0]?.n;
  /** The stored row as the system sees it (every field). */
  const stored = (id: string) => mine().get(type.id, id);
  /** A refusal that leaves the row, its history and its audit rows as they were. */
  const refusedWithoutTrace = async (id: string, fn: () => Promise<unknown>) => {
    const before = [await stored(id), await history(id), await audits(id)];
    const error = await errorOf(fn);
    expect([await stored(id), await history(id), await audits(id)]).toEqual(before);
    return error;
  };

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

  it('equal version: applied as before, no base version recorded', async () => {
    const row = await mine().create(type.id, { values: byId({ text: 'One' }) });
    const saved = await mine().update(type.id, row.id, {
      expectedVersion: 1,
      values: byId({ text: 'Two' }),
    });
    expect(saved).toMatchObject({ version: 2, values: byId({ text: 'Two' }) });
    expect((await history(row.id)).map((h) => h.base_version)).toEqual([null, null]);
  });

  it('a version ahead: ConflictError without fields, nothing written', async () => {
    const row = await mine().create(type.id, { values: byId({ text: 'One' }) });
    const error = await refusedWithoutTrace(row.id, () =>
      mine().update(type.id, row.id, { expectedVersion: 2, values: byId({ number: 3 }) }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).current).toEqual(row);
    expect((error as ConflictError).fields).toBeUndefined();
    expect('fields' in (error as object)).toBe(false);
  });

  it('an older save without a shared field is merged onto the stored row', async () => {
    const row = await mine().create(type.id, { values: byId({ text: 'One', number: 1 }) });
    const their = await theirs().update(type.id, row.id, {
      expectedVersion: 1,
      values: byId({ text: 'Theirs', boolean: true }),
    });
    // `text` is sent with the value it has now: not a change of this save, so no clash.
    const merged = await mine().update(type.id, row.id, {
      expectedVersion: 1,
      values: byId({ number: 2, long_text: 'note', text: 'Theirs' }),
    });
    expect(merged).toEqual({
      ...their,
      version: 3,
      updatedAt: merged.updatedAt,
      updatedBy: USER,
      values: byId({ text: 'Theirs', boolean: true, number: 2, long_text: 'note' }),
    });
    expect(await stored(row.id)).toEqual(merged);
    const rows = await history(row.id);
    expect(rows.map((r) => [r.version, r.action, r.base_version])).toEqual([
      [1, 'create', null],
      [2, 'update', null],
      [3, 'update', 1],
    ]);
    // Only what this save changed is in its history and audit row.
    expect(rows[2]?.changes).toEqual(byId({ number: [1, 2], long_text: [null, 'note'] }));
    expect(await audits(row.id)).toBe(3);
    // Every successful update adds exactly 1: a second merge from the same base goes to 4.
    const again = await mine().update(type.id, row.id, {
      expectedVersion: 2,
      values: byId({ date: '2026-12-09' }),
    });
    expect(again.version).toBe(4);
    expect((await history(row.id)).map((r) => r.base_version)).toEqual([null, null, 1, 2]);
  });

  it('an older save with shared fields: ConflictError with current and the sorted fields', async () => {
    const row = await mine().create(type.id, { values: byId({ text: 'One', number: 1 }) });
    const their = await theirs().update(type.id, row.id, {
      expectedVersion: 1,
      values: byId({ text: 'Theirs', number: 5, boolean: true }),
    });
    const error = await refusedWithoutTrace(row.id, () =>
      mine().update(type.id, row.id, {
        expectedVersion: 1,
        values: byId({ number: 7, text: 'Mine', long_text: 'free', boolean: true }),
      }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).current).toEqual(their);
    expect((error as ConflictError).fields).toEqual([f('number'), f('text')].sort());
  });

  it('incomplete history: refused as before, without fields', async () => {
    // Written without history at version 2; one store update makes version 3 with one row.
    const raw = await insertRawRecord(db, type.id, byId({ text: 'raw' }), { version: 2 });
    const third = await theirs().update(type.id, raw.id, {
      expectedVersion: 2,
      values: byId({ text: 'Theirs' }),
    });
    const error = await refusedWithoutTrace(raw.id, () =>
      mine().update(type.id, raw.id, { expectedVersion: 1, values: byId({ number: 1 }) }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).current).toEqual(third);
    expect((error as ConflictError).fields).toBeUndefined();
    // The part of the range that has history merges.
    const merged = await mine().update(type.id, raw.id, {
      expectedVersion: 2,
      values: byId({ number: 1 }),
    });
    expect(merged).toMatchObject({ version: 4, values: byId({ text: 'Theirs', number: 1 }) });
  });

  it('51 versions back is refused as before; 50 versions back merges', async () => {
    const row = await mine().create(type.id, { values: byId({ text: 'v1' }) });
    let version = 1;
    for (let i = 0; i <= MERGE_MAX_VERSIONS; i += 1) {
      const next = await theirs().update(type.id, row.id, {
        expectedVersion: version,
        values: byId({ text: `v${version + 1}` }),
      });
      version = next.version;
    }
    expect(version).toBe(MERGE_MAX_VERSIONS + 2);
    const far = await refusedWithoutTrace(row.id, () =>
      mine().update(type.id, row.id, { expectedVersion: 1, values: byId({ number: 1 }) }),
    );
    expect(far).toBeInstanceOf(ConflictError);
    expect((far as ConflictError).fields).toBeUndefined();
    const near = await mine().update(type.id, row.id, {
      expectedVersion: 2,
      values: byId({ number: 1 }),
    });
    expect(near).toMatchObject({ version: version + 1, values: byId({ number: 1 }) });
  });

  it('a stale remove stays refused, even when the other save changed another field', async () => {
    const row = await mine().create(type.id, { values: byId({ text: 'One' }) });
    const their = await theirs().update(type.id, row.id, {
      expectedVersion: 1,
      values: byId({ number: 4 }),
    });
    const error = await refusedWithoutTrace(row.id, () =>
      mine().remove(type.id, row.id, { expectedVersion: 1 }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).current).toEqual(their);
    expect((error as ConflictError).fields).toBeUndefined();
  });

  it('a read-only field in the patch is dropped: it neither blocks nor is named', async () => {
    const readonly = store(typed({ readonly: [f('number')] }));
    const row = await mine().create(type.id, { values: byId({ text: 'One', number: 1 }) });
    await theirs().update(type.id, row.id, {
      expectedVersion: 1,
      values: byId({ number: 9, boolean: true }),
    });
    const merged = await readonly.update(type.id, row.id, {
      expectedVersion: 1,
      values: byId({ number: 2, text: 'Mine' }),
    });
    expect(merged).toMatchObject({
      version: 3,
      values: byId({ text: 'Mine', number: 9, boolean: true }),
    });
    // A clash names only the fields the caller may write.
    const error = await refusedWithoutTrace(row.id, () =>
      readonly.update(type.id, row.id, {
        expectedVersion: 2,
        values: byId({ number: 3, text: 'Again' }),
      }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).fields).toEqual([f('text')]);
  });

  it('a hidden field changed by the other side is not named and does not block', async () => {
    const hidden = [f('money')];
    const reader = store(typed({ hidden }));
    const row = await mine().create(type.id, {
      values: byId({ text: 'One', money: { amount: 100, currency: 'EUR' } }),
    });
    const their = await theirs().update(type.id, row.id, {
      expectedVersion: 1,
      values: byId({ money: { amount: 999, currency: 'EUR' }, text: 'Theirs' }),
    });
    // The hidden field is sent too: it is dropped before the rule, so it neither clashes nor
    // is written.
    const merged = await reader.update(type.id, row.id, {
      expectedVersion: 1,
      values: byId({ number: 5, money: { amount: 1, currency: 'EUR' } }),
    });
    expect(merged.values).toEqual(byId({ text: 'Theirs', number: 5 }));
    expect(merged.version).toBe(3);
    expect((await stored(row.id))?.values).toEqual(
      byId({ text: 'Theirs', number: 5, money: { amount: 999, currency: 'EUR' } }),
    );
    // A clash on a visible field: `fields` names it alone and `current` has no hidden field.
    const error = await refusedWithoutTrace(row.id, () =>
      reader.update(type.id, row.id, {
        expectedVersion: 1,
        values: byId({ text: 'Mine', money: { amount: 2, currency: 'EUR' } }),
      }),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).fields).toEqual([f('text')]);
    const current = (error as ConflictError).current;
    expect(current).toEqual(await reader.get(type.id, row.id));
    expect(Object.keys(current.values)).not.toContain(f('money'));
    // The hidden amount appears nowhere: not as a JSON number or string, and no money value at
    // all (a bare '999' also matched ids and times that happen to hold those digits).
    const json = JSON.stringify(error);
    expect(json).not.toMatch(/[:,[]999[,}\]]/);
    expect(json).not.toContain('"999"');
    expect(json).not.toContain('"amount"');
    expect(their.version).toBe(2);
  });

  it('the rule on the new row is checked on the merged row', async () => {
    // update.when: choice is todo, or text is "free".
    const when = {
      v: 1 as const,
      root: {
        op: 'or',
        args: [
          { op: 'eq', left: { field: f('choice') }, right: { value: 'todo' } },
          { op: 'eq', left: { field: f('text') }, right: { value: 'free' } },
        ],
      },
    };
    const ruled = store(typed({ update: { allow: true, when } as TypePolicy['update'] }));
    const row = await mine().create(type.id, { values: byId({ text: 'free', choice: 'todo' }) });
    // The other side moves the choice on; the stored row still passes through "free".
    await theirs().update(type.id, row.id, {
      expectedVersion: 1,
      values: byId({ choice: 'done' }),
    });
    // On the base version this save would pass (choice todo); on the merged row it does not.
    const error = await refusedWithoutTrace(row.id, () =>
      ruled.update(type.id, row.id, { expectedVersion: 1, values: byId({ text: 'busy' }) }),
    );
    expect(error).toBeInstanceOf(ForbiddenError);
    // A merge the rule allows on the merged row is written.
    const merged = await ruled.update(type.id, row.id, {
      expectedVersion: 1,
      values: byId({ number: 1 }),
    });
    expect(merged).toMatchObject({
      version: 3,
      values: byId({ text: 'free', choice: 'done', number: 1 }),
    });
  });

  it('an older save meets the refusals of permissions.md §4.3 in their order, before any merge', async () => {
    // The rule: choice is todo. The other side moves the record out of it and renames it.
    const todo = {
      allow: true,
      when: {
        v: 1 as const,
        root: { op: 'eq', left: { field: f('choice') }, right: { value: 'todo' } },
      },
    } as TypePolicy['update'];
    const row = await mine().create(type.id, { values: byId({ text: 'One', choice: 'todo' }) });
    await theirs().update(type.id, row.id, {
      expectedVersion: 1,
      values: byId({ choice: 'done', text: 'Theirs' }),
    });
    const attempt = (s: RecordStore, values: Record<string, unknown>) =>
      refusedWithoutTrace(row.id, () =>
        s.update(type.id, row.id, { expectedVersion: 1, values: byId(values) }),
      );
    // 1. The rule on the stored row, as it is now: a save that shares no field with the other
    //    side is not merged, and one that shares a field is not answered with a conflict.
    const ruled = store(typed({ update: todo }));
    for (const values of [{ number: 1 }, { text: 'Mine' }]) {
      const error = await attempt(ruled, values);
      expect(error).toBeInstanceOf(ForbiddenError);
      expect(error).not.toHaveProperty('current');
      expect(error).not.toHaveProperty('fields');
    }
    // A record the caller may no longer read does not exist for them.
    const reader = store(typed({ read: todo as TypePolicy['read'] }));
    for (const values of [{ number: 1 }, { text: 'Mine' }]) {
      expect(await attempt(reader, values)).toBeInstanceOf(NotFoundError);
    }
    // 2. Validation comes before the version: a clash is not told to a save that is not valid.
    const invalid = await attempt(mine(), { text: 'Mine', choice: 'nope' });
    expect(invalid).toBeInstanceOf(ValidationError);
    expect((invalid as ValidationError).issues).toEqual([
      { path: f('choice'), code: 'unknown_option' },
    ]);
    // 3. Only then the version: the same save without the invalid value is a clash.
    const clash = await attempt(mine(), { text: 'Mine' });
    expect(clash).toBeInstanceOf(ConflictError);
    expect((clash as ConflictError).fields).toEqual([f('text')]);
  });

  // ---------- 200 generated pairs of concurrent saves ----------

  /** mulberry32: a small seeded generator, so every run makes the same pairs. */
  const generator = (seed: number) => {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  const DOMAINS: Record<string, unknown[]> = {
    text: ['a', 'b', 'c', null],
    long_text: ['x', 'y', null],
    number: [1, 2, 3, null],
    boolean: [true, false, null],
    choice: ['todo', 'doing', 'done', null],
    date: ['2026-01-01', '2026-01-02', null],
  };
  const KEYS = Object.keys(DOMAINS);
  type Patch = Record<string, unknown>;
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  /** A patch applied to values the way the store does: a value sets, `null` clears. */
  const applied = (values: Patch, patch: Patch): Patch => {
    const next = { ...values };
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete next[k];
      else next[k] = v;
    }
    return next;
  };

  it('200 pairs of concurrent saves: no accepted change is lost, each field ends with the last accepted value', async () => {
    const random = generator(storage === 'json' ? 20261209 : 9021262);
    const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)] as T;
    const patchOf = (): Patch => {
      const patch: Patch = {};
      const n = 1 + Math.floor(random() * 3);
      for (let i = 0; i < n; i += 1) {
        const key = pick(KEYS);
        patch[key] = pick(DOMAINS[key] as unknown[]);
      }
      return patch;
    };
    const initialOf = (): Patch => {
      const values: Patch = {};
      for (const key of KEYS) {
        const value = pick(DOMAINS[key] as unknown[]);
        if (value !== null) values[key] = value;
      }
      return values;
    };
    let merges = 0;
    let clashes = 0;
    for (let pair = 0; pair < 200; pair += 1) {
      const initial = initialOf();
      const sides = [patchOf(), patchOf()] as const;
      const row = await mine().create(type.id, { values: byId(initial) });
      const results = await Promise.allSettled(
        sides.map((p, i) =>
          (i === 0 ? mine() : theirs()).update(type.id, row.id, {
            expectedVersion: 1,
            values: byId(p),
          }),
        ),
      );
      const label = JSON.stringify({ pair, initial, sides });
      const won = results.flatMap((r, i) =>
        r.status === 'fulfilled' ? [{ side: i, row: r.value }] : [],
      );
      expect(won.length, label).toBeGreaterThanOrEqual(1);
      // The first accepted save is the one that got version 2.
      const first = won.find((w) => w.row.version === 2);
      expect(first, label).toBeDefined();
      const firstPatch = sides[(first as { side: number }).side];
      const secondSide = 1 - (first as { side: number }).side;
      const secondPatch = sides[secondSide] as Patch;
      const afterFirst = applied(initial, firstPatch);
      // The oracle of D5: the fields the first save changed against what the second changes.
      const firstChanged = Object.keys(firstPatch).filter((k) => !same(firstPatch[k], initial[k]));
      const secondMine = Object.keys(secondPatch).filter(
        (k) => !same(secondPatch[k], afterFirst[k]),
      );
      const clash = secondMine.filter((k) => firstChanged.includes(k));
      const second = results[secondSide] as PromiseSettledResult<RecordRow>;
      let expected = afterFirst;
      if (clash.length === 0) {
        expect(second.status, label).toBe('fulfilled');
        expect((second as PromiseFulfilledResult<RecordRow>).value.version, label).toBe(3);
        expected = applied(afterFirst, secondPatch);
        merges += 1;
      } else {
        expect(second.status, label).toBe('rejected');
        const error = (second as PromiseRejectedResult).reason as ConflictError;
        expect(error, label).toBeInstanceOf(ConflictError);
        expect(error.fields, label).toEqual(clash.map(f).sort());
        expect(error.current, label).toEqual((first as { row: RecordRow }).row);
        clashes += 1;
      }
      const now = await stored(row.id);
      expect(now?.values, label).toEqual(byId(expected));
      // Each field ends with the value of the last accepted save that sent it.
      const accepted = clash.length === 0 ? [firstPatch, secondPatch] : [firstPatch];
      for (const key of KEYS) {
        const last = accepted.filter((p) => key in p).at(-1);
        const want = last ? last[key] : initial[key];
        expect(now?.values[f(key)] ?? null, `${label} ${key}`).toEqual(want ?? null);
      }
      expect(now?.version, label).toBe(clash.length === 0 ? 3 : 2);
    }
    // The generated pairs exercise both outcomes.
    expect(merges).toBeGreaterThan(20);
    expect(clashes).toBeGreaterThan(20);
  }, 30_000);
});
