// The permission matrix of an undo of a load (docs/design/part-40-core.md section 6; autobuild/
// SPEC.md Q40.167; KPI K2 beside the frozen `../contract/matrix.test.ts`): the outcome of
// an undone row equals what `records.remove` and `records.update` give the role the person has when
// the undo runs, whatever they could do when they imported. `part-40-undo-oracle.ts` says what that
// is, and is held against the two sides on its own:
//
//   the record store: a role removes and updates the very records an import would leave;
//   the undo, through the whole client app and its job: a person with full rights makes a load, gets
//   the role of the case, and takes the load back.
//
// The undo is not built yet (TIMPS2S01): its cases run with `INTAKE_CASES=all` until it is.

import { type Actor, ForbiddenError, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, grantTenantFeature, purgeTenant, withConn } from '@erp/db/testing';
import {
  type AccessRule,
  ConflictError,
  createRecordStore,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  type ValuesPatch,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { recordTablesOf } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigDoc, ConfigObject } from '../../../config/src/index.ts';
import { commitVersion } from '../../../config/src/server/index.ts';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '../../../jobs/src/testing.ts';
import { registerServerJobs } from '../../../server/src/index.ts';
import { seedTenant, signInAs, testApp } from '../../../server/src/testing.ts';
import { type LoadedRun, type LoadRow, loadedRun } from '../../../server/test/intake/loaded-run.ts';
import { asMigrator } from '../../../server/test/settings-module/rows.ts';
import { buildAccessPolicy, type RoleDef } from '../../src/index.ts';
import { setUserRoles } from '../../src/server/index.ts';
import { ALLOW, actorOf, errorOf, OTHER, OWN, STORAGES, USER } from '../contract/support.ts';
import {
  expectedOutcome,
  type Outcome,
  REASONS,
  ROW_NAMES,
  ROWS,
  type RowName,
  type UndoCase,
  type UndoRow,
  undoCases,
} from './part-40-undo-oracle.ts';

// ---------- the types, one of each storage ----------

type Storage = (typeof STORAGES)[number];
const KEYS = ['title', 'mail', 'target', 'holds'] as const;
type Key = (typeof KEYS)[number];

/** `mail` is the field the role marks; `target` and `holds` point at records of the type itself. */
const TYPES = Object.fromEntries(
  STORAGES.map((storage) => {
    const id = newId();
    const reference = { type: 'reference', targetTypeId: id };
    const fields = [
      { id: newId(), key: 'x_title', type: 'text', column: 'c_text' },
      { id: newId(), key: 'x_mail', type: 'email' },
      { id: newId(), key: 'x_target', ...reference, column: 'c_uuid' },
      { id: newId(), key: 'x_holds', ...reference },
    ].map(({ column, ...field }) => ({
      ...field,
      ...(storage === 'table' && column ? { column } : {}),
    }));
    const table = storage === 'table' ? { table: 'rt_sample' } : {};
    const type = { id, key: `x_undo_${storage}`, storage, ...table, labelFieldId: fields[0]?.id };
    return [storage, { ...type, fields } as unknown as RecordTypeDef];
  }),
) as Record<Storage, RecordTypeDef>;
const SCHEMA = { types: Object.values(TYPES) };
const fieldOf = (type: RecordTypeDef, key: Key): string =>
  String(type.fields.find((f) => f.key === `x_${key}`)?.id);
const byField = (type: RecordTypeDef, values: Partial<Record<Key, string>>): ValuesPatch =>
  Object.fromEntries(Object.entries(values).map(([key, v]) => [fieldOf(type, key as Key), v]));

const FULL = { read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW };
const RIGHTS: Record<UndoCase['delete'], AccessRule | undefined> = {
  'every record': ALLOW,
  'own records': OWN,
  none: undefined,
};
const MARK = { plain: undefined, hidden: 'hidden', 'read-only': 'readonly' } as const;
/** The role of a case, over both types. */
const roleOf = (c: UndoCase, id = newId()): RoleDef => ({
  id,
  grants: {},
  rules: Object.fromEntries(
    SCHEMA.types.map((type) => {
      const [read, update, del, mark] = [
        ...[RIGHTS[c.read], RIGHTS[c.update], RIGHTS[c.delete]],
        MARK[c.field],
      ] as [AccessRule, AccessRule | undefined, AccessRule | undefined, 'hidden' | undefined];
      return [
        type.id,
        {
          ...{ read, create: ALLOW },
          ...(update && { update }),
          ...(del && { delete: del }),
          ...(mark && { fields: { [fieldOf(type, 'mail')]: mark } }),
        },
      ];
    }),
  ),
});
const storeAs = (db: TenantDb, userId: string, policy = systemPolicy()): RecordStore =>
  createRecordStore({ db, schema: SCHEMA, policy, actor: actorOf(userId) });

const OLD = 'old@example.com';
const IMPORTED = 'imported@example.com';
const LATER = 'later@example.com';
const nameOf = (c: UndoCase) =>
  `deletes ${c.delete}, updates ${c.update}, reads ${c.read}, a field that is ${c.field}`;

// ---------- the oracle ----------

it('the matrix of the undo has 54 roles and at least 400 rows, with every outcome among them', () => {
  expect(new Set(undoCases.map(nameOf)).size).toBe(54);
  expect(undoCases.length * ROW_NAMES.length).toBeGreaterThanOrEqual(400);
  const outcomes = undoCases.flatMap((c) =>
    ROW_NAMES.map((name) => expectedOutcome(c, ROWS[name])),
  );
  expect(new Set(outcomes)).toEqual(new Set<Outcome>(['removed', 'restored', ...REASONS]));
  // Who may do everything meets the reasons of the records alone; the order of the reasons shows.
  const all = { delete: 'every record', update: 'every record', read: 'every record' } as const;
  expect(ROW_NAMES.map((name) => expectedOutcome({ ...all, field: 'plain' }, ROWS[name]))).toEqual([
    ...['removed', 'removed', 'in_use', 'changed'],
    ...['restored', 'restored', 'cannot_restore', 'changed'],
  ]);
  const unable = { delete: 'none', update: 'none', read: 'own records', field: 'hidden' } as const;
  for (const name of ROW_NAMES) {
    const reason = ROWS[name].owner === 'own' ? 'forbidden' : 'gone';
    expect(expectedOutcome(unable, ROWS[name]), name).toBe(reason);
  }
});

describe('the oracle says what `remove` and `update` of the record store give the role', () => {
  let tenantId: string;
  let db: TenantDb;
  beforeAll(async () => {
    ({ tenantId } = await createTestTenant());
    db = getTenantDb(tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenantId);
  });

  /** Takes a write of `row` back by hand, as the person with `store`; what became of it. */
  async function byHand(store: RecordStore, type: RecordTypeDef, row: UndoRow): Promise<Outcome> {
    const system = storeAs(db, row.owner === 'own' ? USER : OTHER);
    const made = await system.create(type.id, { values: byField(type, { mail: IMPORTED }) });
    const { id, version: expectedVersion } = made;
    if (row.changed) {
      await system.update(type.id, id, { expectedVersion, values: byField(type, { mail: LATER }) });
    }
    const outcome = await errorOf(() =>
      row.action === 'create'
        ? store.remove(type.id, id, { expectedVersion })
        : store.update(type.id, id, { expectedVersion, values: byField(type, { mail: OLD }) }),
    );
    const now = await system.get(type.id, id);
    if (outcome instanceof NotFoundError) return 'gone';
    if (outcome instanceof ForbiddenError) return 'forbidden';
    if (outcome instanceof ConflictError) return 'changed';
    expect(outcome).toBe('no error was thrown');
    if (row.action === 'create') {
      expect(now).toBeNull();
      return 'removed';
    }
    return now?.values[fieldOf(type, 'mail')] === OLD ? 'restored' : 'rights_changed';
  }
  // What the store does not ask by itself (who points at a record for any delete rule, whether an old
  // target is there) has no counterpart in a call by hand.
  const PLAIN: UndoRow[] = (['create', 'update'] as const).flatMap((action) => [
    { action, owner: 'own' },
    { action, owner: 'other' },
    { action, owner: 'own', changed: true },
  ]);

  describe.each(STORAGES)('on %s storage', (storage) => {
    it.each(undoCases.map((c) => [nameOf(c), c] as const))('%s', async (_name, c) => {
      const store = storeAs(db, USER, buildAccessPolicy([roleOf(c)], { id: USER }));
      for (const row of PLAIN) {
        expect(await byHand(store, TYPES[storage], row), JSON.stringify(row)).toBe(
          expectedOutcome(c, row),
        );
      }
    });
  });
});

// ---------- the undo ----------

const objectsOfType = (type: RecordTypeDef): ConfigObject[] =>
  [
    {
      ...{ id: type.id, kind: 'record_type', key: type.key, rev: 1 },
      body: {
        ...{ name: { en: type.key }, pluralName: { en: type.key }, storage: type.storage },
        ...(type.table ? { table: type.table } : {}),
        labelFieldId: type.labelFieldId,
      },
    },
    ...type.fields.map(({ id, key, ...field }, i) => ({
      ...{ id, kind: 'field', key, rev: 1 },
      body: { ...field, typeId: type.id, name: { en: key }, order: i + 1 },
    })),
  ] as ConfigObject[];
const roleObject = (role: RoleDef, key: string): ConfigObject =>
  ({
    ...{ id: role.id, kind: 'role', key, rev: 1 },
    body: { name: { en: key }, grants: role.grants, rules: role.rules },
  }) as ConfigObject;

/** Everything the import wrote into: both fields of both types. */
const PLAN = {
  version: 1 as const,
  objects: STORAGES.map((storage) => ({
    source: storage,
    target: { typeKey: TYPES[storage].key },
    sourceId: 'Id',
    match: { by: 'link' as const },
    fields: [
      {
        ...{ to: { fieldKey: 'x_mail' }, from: { column: 'Mail' } },
        ...{ transform: { kind: 'email' as const }, onError: 'skip_value' as const },
      },
      {
        ...{ to: { fieldKey: 'x_target' }, from: { column: 'Target' } },
        transform: { kind: 'reference' as const, object: storage, by: 'sourceId' as const },
        onError: 'skip_value' as const,
      },
    ],
  })),
};

function undoMatrix(): void {
  const actor: Actor = { userId: null, staffId: null, requestId: 'k2-undo' };
  const app = testApp();
  const full: RoleDef = {
    ...{ id: newId(), grants: {} },
    rules: Object.fromEntries(SCHEMA.types.map((type) => [type.id, FULL])),
  };
  const roles = undoCases.map((c) => roleOf(c));
  const emails = undoCases.map((_, i) => `k2undo-${i}-${newId().slice(-12)}@example.test`);
  let tenant: Awaited<ReturnType<typeof seedTenant>>;
  let db: TenantDb;

  beforeAll(async () => {
    const colleague = `k2undo-owner-${newId().slice(-12)}@example.test`;
    tenant = await seedTenant({
      subdomain: `k2undo${newId().replaceAll('-', '').slice(-10)}`,
      plan: 'standard',
      users: [colleague, ...emails],
    });
    db = getTenantDb(tenant.tenantId);
    const objects = [
      ...SCHEMA.types.flatMap(objectsOfType),
      roleObject(full, 'x_full'),
      ...roles.map((role, i) => roleObject(role, `x_case_${i}`)),
    ];
    await commitVersion(db, actor, {
      ...{ source: 'provision', expectedVersion: null, pins: [] },
      doc: { schemaVersion: 1, objects } as ConfigDoc,
    });
    await grantTenantFeature(tenant.tenantId, 'intake.core');
    resetJobs();
    registerServerJobs();
  }, 60_000);
  afterAll(async () => {
    await closeJobsHarness();
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.failures where tenant_id = $1::uuid', [tenant.tenantId]),
    );
    resetJobs();
  }, 30_000);

  /** A record of a row; `old`: what it pointed at before the import. */
  type Records = Record<RowName, { type: RecordTypeDef; id: string; old: string | null }>;

  /** The load of a case as `userId` makes it with full rights, and what other people did since. */
  async function loaded(userId: string): Promise<{ load: LoadedRun; records: Records[] }> {
    const mine = storeAs(db, userId, buildAccessPolicy([full], { id: userId }));
    const theirs = storeAs(db, OTHER);
    const rows: LoadRow[] = [];
    const records: Records[] = [];
    const targets: [type: RecordTypeDef, id: string][] = [];
    for (const storage of STORAGES) {
      const type = TYPES[storage];
      const make = async (store: RecordStore, values: Partial<Record<Key, string>>) =>
        (await store.create(type.id, { values: byField(type, values) })).id;
      // What every imported record points at, and what the old ones did.
      const target = await make(theirs, { title: 'target' });
      const of = {} as Records;
      for (const name of ROW_NAMES) {
        const row: UndoRow = ROWS[name];
        let id = newId();
        let old: string | null = null;
        if (row.action === 'update') {
          old = await make(theirs, { title: 'old target' });
          if (row.targetGone) targets.push([type, old]);
          id = await make(row.owner === 'own' ? mine : theirs, { mail: OLD, target: old });
        }
        of[name] = { type, id, old };
        rows.push({
          ...{ object: storage, key: name, typeId: type.id, recordId: id },
          values: byField(type, { mail: IMPORTED, target }),
        });
      }
      records.push(of);
    }
    const load = await loadedRun({
      ...{ tenantId: tenant.tenantId, store: mine, ownerId: userId, plan: PLAN, rows },
    });
    for (const [type, id] of targets) await theirs.remove(type.id, id, { expectedVersion: 1 });
    const { records: jsonTable } = await recordTablesOf(db);
    for (const of of records) {
      for (const name of ROW_NAMES) {
        const row: UndoRow = ROWS[name];
        const { type, id } = of[name];
        if (row.action === 'create' && row.owner === 'other') {
          // Behind the store's back: a hand-over is a write, after which the record is `changed`.
          await asMigrator(
            tenant.tenantId,
            `update ${type.table ? `tenant.${type.table}` : jsonTable} set owner_id = $3::uuid
              where tenant_id = $1::uuid and id = $2::uuid`,
            [tenant.tenantId, id, OTHER],
          );
        }
        if (row.pointedAt) await theirs.create(type.id, { values: byField(type, { holds: id }) });
        if (row.changed) {
          const now = await theirs.get(type.id, id);
          await theirs.update(type.id, id, {
            expectedVersion: now?.version ?? 0,
            values: byField(type, { mail: LATER }),
          });
        }
      }
    }
    return { load, records };
  }

  it.each(undoCases.map((c, i) => [nameOf(c), c, i] as const))(
    'TIMPS2 matrix: %s',
    async (_name, c, i) => {
      const { tenantId, host, users } = tenant;
      const email = String(emails[i]);
      const userId = String(users[email]);
      const member = app.as(await signInAs(email, host), host);
      await setUserRoles(db, actor, userId, [full.id]);
      const { load, records } = await loaded(userId);
      const every = records.flatMap((of) => ROW_NAMES.map((name) => ({ name, ...of[name] })));
      const system = storeAs(db, OTHER);
      const present = () =>
        Promise.all(every.map(({ type, id }) => system.get(type.id, id))) as Promise<
          (RecordRow | null)[]
        >;
      const before = await present();
      expect(before).not.toContain(null);

      await setUserRoles(db, actor, userId, [String(roles[i]?.id)]);
      // Only the undo's own job: what the writes above queued is not of this case.
      await withConn('dispatch', 'tenant', (conn) =>
        conn.query('delete from jobs.due where tenant_id = $1::uuid', [tenantId]),
      );
      const run = { projectId: load.projectId, runId: load.runId };
      const started = await member.call('intake.undo.start', run);
      const said = JSON.stringify(started.data);
      expect(started.status, `the owner's own intake.undo.start: ${said}`).toBe(200);
      await runJobsUntilIdle({ tenantIds: [tenantId], maxPasses: 500 });
      const [ended] = await asMigrator(
        tenantId,
        `select state, error_code from tenant.intake_runs
          where tenant_id = $1::uuid and undoes_run_id = $2::uuid`,
        [tenantId, load.runId],
      );
      expect(ended).toEqual({ state: 'done', error_code: null });

      // What the ledger says of each row is the oracle's, and what became of the record is that.
      const ledger = await asMigrator<{ id: string; state: string; reason: string | null }>(
        tenantId,
        `select record_id::text as id, state, kept_reason as reason from tenant.intake_writes
          where tenant_id = $1::uuid and run_id = $2::uuid order by seq`,
        [tenantId, load.runId],
      );
      const expected = every.map(({ name }) => expectedOutcome(c, ROWS[name]));
      const undone = (outcome: Outcome) => outcome === 'removed' || outcome === 'restored';
      expect(ledger).toEqual(
        every.map(({ id }, n) => {
          const outcome = expected[n] as Outcome;
          return undone(outcome)
            ? { id, state: 'undone', reason: null }
            : { id, state: 'kept', reason: outcome };
        }),
      );
      const after = await present();
      for (const [n, { name, type, old }] of every.entries()) {
        const what = `${name} on ${type.storage} storage`;
        if (expected[n] === 'removed') expect(after[n], what).toBeNull();
        else if (expected[n] === 'restored') {
          const values = after[n]?.values ?? {};
          expect(values[fieldOf(type, 'mail')], what).toBe(OLD);
          expect(old, what).not.toBeNull();
          expect(values[fieldOf(type, 'target')], what).toBe(old);
          expect(after[n]?.version, what).toBe((before[n]?.version ?? 0) + 1);
        } else expect(after[n], what).toEqual(before[n]);
      }

      // The person is told of the kept records they may read, and how many others there are.
      const kept = await member.call('intake.undo.kept', run);
      expect(kept.status, `the owner's own intake.undo.kept: ${JSON.stringify(kept.data)}`).toBe(
        200,
      );
      const told = every.flatMap(({ type, id }, n) => {
        const reason = expected[n] as Outcome;
        return undone(reason) || reason === 'gone'
          ? []
          : [{ typeId: type.id, recordId: id, reason }];
      });
      expect(kept.data).toEqual({
        kept: told,
        hidden: expected.filter((outcome) => outcome === 'gone').length,
        nextCursor: null,
      });
    },
    30_000,
  );
}

if (process.env.INTAKE_CASES === 'all')
  describe('the undo gives each row the same end', undoMatrix);
