// What outlives a run (TADAS10a; autobuild/SPEC.md Q41.1401): the version of what staff set, two
// writers at once on either half of the row and on the row and a run, and the limits of each
// column as the tables measure them.
import {
  type Actor,
  commitChange,
  ForbiddenError,
  getTenantDb,
  type Json,
  type JsonObject,
  type TenantDb,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { endRun, lastRun, openRun, takeRun } from '../../../src/advertising/planner/runs.ts';
import {
  MAX_CLAIMS_BYTES,
  MAX_ENTRY_BYTES,
  MAX_LAST_BYTES,
  MAX_MEDIA,
  MAX_PENDING,
  MAX_REFRESHED_BYTES,
  MAX_VALUES_BYTES,
  type PlannerPatch,
  type PlannerState,
  patchPlannerState,
  readPlannerState,
  saveStaffValues,
} from '../../../src/advertising/planner/state.ts';

const NOW = '2026-12-10T08:00:00.000Z';
const staffId = newId();
/** Staff act without a user of the tenant. */
const actor: Actor = { userId: null, staffId, requestId: 'planner-state-test' };
const DEFAULTS: PlannerState = {
  ...{ values: {}, media: [], version: 0, setBy: null },
  ...{ pending: [], last: {}, claims: {}, refreshed: [] },
  ...{ splitOpen: false, monthDone: null, lookedAt: null },
};

const newDb = async () => getTenantDb((await createTestTenant()).tenantId);
const save = (db: TenantDb, expectedVersion: number, values: JsonObject, media: Json[] = []) =>
  saveStaffValues(db, actor, { values, media, expectedVersion, now: NOW });
/** A patch in a change of its own, as a caller makes one. */
const patch = (db: TenantDb, change: (old: PlannerState) => PlannerPatch) =>
  commitChange(db, {
    actor,
    action: 'test.patch',
    object: { kind: 'test', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => patchPlannerState(tx, change, NOW),
    audit: () => ({}),
    events: () => [{ topic: 'plannertest.noise', payload: {} }],
  });

/** What this tenant's rows hold; `from` ends where its condition may stand. */
const storedOf = (db: TenantDb, from: string) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [db.tenantId]);
    const found = await c.query(`${from} where tenant_id = $1::uuid`, [db.tenantId]);
    await c.query('commit');
    return found;
  });
const auditOf = (db: TenantDb) =>
  storedOf(
    db,
    `select action, object_id, detail from (
       select tenant_id, action, object_id, detail from tenant.audit_log
       union all select tenant_id, action, object_id, detail from tenant.audit_log_v2) a`,
  );

describe('saveStaffValues', () => {
  it('stores values, media, who and the next version', async () => {
    const db = await newDb();
    expect(await readPlannerState(db)).toEqual(DEFAULTS);
    const media = [{ fileId: newId(), use: 'logo' }];
    expect(await save(db, 0, { radius: 10 }, media)).toEqual({ version: 1 });
    const first = { ...DEFAULTS, values: { radius: 10 }, media, version: 1, setBy: staffId };
    expect(await readPlannerState(db)).toEqual(first);
    expect(await save(db, 1, { radius: 20 })).toEqual({ version: 2 });
    const second = { ...first, values: { radius: 20 }, media: [], version: 2 };
    expect(await readPlannerState(db)).toEqual(second);
  });

  it('names the staff member, also one who acts as a user of the tenant', async () => {
    const db = await newDb();
    const input = { values: { radius: 10 }, media: [], expectedVersion: 0, now: NOW };
    const both: Actor = { ...actor, userId: newId() };
    expect(await saveStaffValues(db, both, input)).toEqual({ version: 1 });
    expect((await readPlannerState(db)).setBy).toBe(staffId);
  });

  it.each([
    ['a user of the tenant', newId()],
    ['nobody', null],
  ])('refuses %s and writes nothing, no row and no audit row either', async (_who, userId) => {
    const db = await newDb();
    let isAsked = false;
    const saving = saveStaffValues(
      db,
      { ...actor, userId, staffId: null },
      {
        ...{ values: { radius: 10 }, media: [], expectedVersion: 0, now: NOW },
        also: async () => {
          isAsked = true;
        },
      },
    );
    await expect(saving).rejects.toThrow(ForbiddenError);
    expect(isAsked).toBe(false);
    expect(await storedOf(db, 'select version from tenant.ads_planner_state')).toEqual([]);
    expect(await auditOf(db)).toEqual([]);
  });

  it('refuses a stale version and writes nothing, no audit row either', async () => {
    const db = await newDb();
    expect(await save(db, 1, { a: 1 })).toBe('stale_version');
    await save(db, 0, { secret: 'Family plumber' });
    const before = await readPlannerState(db);
    expect(await save(db, 0, { a: 2 })).toBe('stale_version');
    expect(await save(db, 2, { a: 2 })).toBe('stale_version');
    expect(await readPlannerState(db)).toEqual(before);
    const row = { action: 'advertising.planner.values', object_id: db.tenantId };
    expect(await auditOf(db)).toEqual([{ ...row, detail: { version: 1 } }]);
  });

  it.each([0, 1])('two saves at once from version %i: one wins', async (version) => {
    const db = await newDb();
    if (version === 1) await save(db, 0, {});
    const answers = await Promise.all([save(db, version, { n: 0 }), save(db, version, { n: 1 })]);
    const winner = answers.findIndex((answer) => answer !== 'stale_version');
    expect(answers[winner]).toEqual({ version: version + 1 });
    expect(answers[1 - winner]).toBe('stale_version');
    const state = { values: { n: winner }, version: version + 1 };
    expect(await readPlannerState(db)).toMatchObject(state);
  });

  it('`also` is in the same commit: it sees the new row, and a throw writes nothing', async () => {
    const db = await newDb();
    const input = { values: { a: 1 }, media: [], now: NOW };
    const first = await saveStaffValues(db, actor, {
      ...{ ...input, expectedVersion: 0 },
      also: async (tx, state) => {
        await patchPlannerState(tx, () => ({ pending: [state.version] }), NOW);
      },
    });
    expect(first).toEqual({ version: 1 });
    const before = await readPlannerState(db);
    expect(before).toMatchObject({ values: { a: 1 }, pending: [1] });
    const failing = saveStaffValues(db, actor, {
      ...{ ...input, values: { a: 2 }, expectedVersion: 1 },
      also: async (tx) => {
        await patchPlannerState(tx, () => ({ pending: [] }), NOW);
        throw new Error('boom');
      },
    });
    await expect(failing).rejects.toThrow('boom');
    expect(await readPlannerState(db)).toEqual(before);
  });
});

describe('patchPlannerState', () => {
  it('writes the columns it names and no other, and answers the row', async () => {
    const db = await newDb();
    const all = {
      ...{ pending: [{ id: newId() }], last: { a: 1 }, claims: { b: 2 }, refreshed: ['c'] },
      ...{ splitOpen: true, monthDone: '2026-12', lookedAt: NOW },
    };
    expect(await patch(db, () => all)).toEqual({ ...DEFAULTS, ...all });
    await patch(db, () => ({ monthDone: null, lookedAt: null }));
    await patch(db, () => ({}));
    const now = { ...DEFAULTS, ...all, monthDone: null, lookedAt: null };
    expect(await readPlannerState(db)).toEqual(now);
  });

  it('makes no version, so what staff saw before is not stale, and writes nothing of staff', async () => {
    const db = await newDb();
    await patch(db, (old) => ({ ...old, splitOpen: true, values: { a: 1 }, version: 7 }));
    expect(await readPlannerState(db)).toEqual({ ...DEFAULTS, splitOpen: true });
    expect(await save(db, 0, { b: 1 })).toEqual({ version: 1 });
  });

  it('two at once: both are in, also in a row that is not there yet', async () => {
    const db = await newDb();
    const add = (n: number) => patch(db, (old) => ({ pending: [...old.pending, n] }));
    await Promise.all([add(1), add(2)]);
    await Promise.all([add(3), add(4)]);
    expect([...(await readPlannerState(db)).pending].sort()).toEqual([1, 2, 3, 4]);
  });
});

describe('a save of staff and the end of a run at once', () => {
  it('no deadlock, both are kept', async () => {
    const db = await newDb();
    for (let i = 0; i < 5; i++) {
      await openRun(db, actor, { cause: 'staff', causeMark: null, stage: 'x', now: NOW });
      const got = await takeRun(db, actor, { now: NOW });
      if (got === null) throw new Error('the run was not given');
      const end = { status: 'done', error: null, summary: { i }, now: NOW } as const;
      const mark = (what: string) => (old: PlannerState) => ({ pending: [...old.pending, what] });
      const answers = await Promise.all([
        saveStaffValues(db, actor, {
          ...{ values: { i }, media: [], expectedVersion: i, now: NOW },
          also: async (tx) => {
            await patchPlannerState(tx, mark('brief'), NOW);
          },
        }),
        endRun(db, actor, {
          ...{ ...end, runId: got.run.id, leaseId: got.leaseId },
          also: async (tx) => {
            await patchPlannerState(tx, (old) => ({ ...mark('end')(old), last: { i } }), NOW);
          },
        }),
      ]);
      expect(answers).toEqual([{ version: i + 1 }, 'stored']);
      const state = await readPlannerState(db);
      expect(state).toMatchObject({ values: { i }, last: { i }, version: i + 1 });
      expect(state.pending).toHaveLength(2 * (i + 1));
      expect(await lastRun(db)).toMatchObject({ status: 'done', work: { i } });
    }
  });
});

describe('the limits', () => {
  // A list of `n` ones is 3n bytes as `jsonb::text`, but only 2n + 1 as `JSON.stringify`.
  const FILL = Array.from({ length: 300 }, () => 1);
  const object = (bytes: number): JsonObject => ({ l: FILL, t: 'x'.repeat(bytes - 916) });
  const list = (bytes: number): Json[] => [...FILL, 'x'.repeat(bytes - 904)];
  const times = (n: number, entry: Json): Json[] => Array.from({ length: n }, () => entry);

  type Store = (db: TenantDb, value: never) => Promise<unknown>;
  const patching =
    (name: keyof PlannerPatch): Store =>
    (db, value) =>
      patch(db, () => ({ [name]: value }));
  const values: Store = (db, value) => save(db, 0, value);
  const media: Store = (db, value) => save(db, 0, {}, value);
  const cases: [string, string, Store, Json, Json][] = [
    ['values', 'too_large', values, object(MAX_VALUES_BYTES), object(MAX_VALUES_BYTES + 1)],
    ['media', 'too_many', media, times(MAX_MEDIA, {}), times(MAX_MEDIA + 1, {})],
    [
      ...(['media', 'entry_too_large', media] as const),
      times(MAX_MEDIA, object(MAX_ENTRY_BYTES)),
      [{}, object(MAX_ENTRY_BYTES + 1)],
    ],
    [
      ...(['pending', 'too_many', patching('pending')] as const),
      times(MAX_PENDING, {}),
      times(MAX_PENDING + 1, {}),
    ],
    [
      ...(['pending', 'entry_too_large', patching('pending')] as const),
      times(MAX_PENDING, object(MAX_ENTRY_BYTES)),
      [{}, object(MAX_ENTRY_BYTES + 1)],
    ],
    [
      ...(['last', 'too_large', patching('last')] as const),
      object(MAX_LAST_BYTES),
      object(MAX_LAST_BYTES + 1),
    ],
    [
      ...(['claims', 'too_large', patching('claims')] as const),
      object(MAX_CLAIMS_BYTES),
      object(MAX_CLAIMS_BYTES + 1),
    ],
    [
      ...(['refreshed', 'too_large', patching('refreshed')] as const),
      list(MAX_REFRESHED_BYTES),
      list(MAX_REFRESHED_BYTES + 1),
    ],
    ['last', 'wrong_type', patching('last'), {}, []],
    ['pending', 'wrong_type', patching('pending'), [], {}],
    ['claims', 'not_storable', patching('claims'), { t: 'a' }, { t: 'a\u0000' }],
    ['monthDone', 'wrong_type', patching('monthDone'), '2026-12', '2026-13'],
  ];
  it.each(cases)('%s, %s: the last that fits, the first that does not', async (...row) => {
    const [path, code, store, fits, over] = row;
    const db = await newDb();
    await expect(store(db, over as never)).rejects.toMatchObject({ issues: [{ path, code }] });
    expect(await readPlannerState(db)).toEqual(DEFAULTS);
    await store(db, fits as never);
    expect(await readPlannerState(db)).toMatchObject({ [path]: fits });
  });
  it('the values one byte over are under the limit as `JSON.stringify` writes them', () => {
    expect(JSON.stringify(object(MAX_VALUES_BYTES + 1)).length).toBeLessThan(MAX_VALUES_BYTES);
    expect(JSON.stringify(list(MAX_REFRESHED_BYTES + 1)).length).toBeLessThan(MAX_REFRESHED_BYTES);
  });
});
