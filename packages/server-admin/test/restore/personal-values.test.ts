// The own fields and own values of a member are rows of the workspace (autobuild/SPEC.md Q47.208,
// docs/design/part-47.md section 9): the full export holds them, a deletion takes them, and a
// restore puts them back as they were at the point. What was deleted since for a reason is taken
// away again by a hook of the restore, and a value on a record that stays deleted is no value
// anybody is answered, until the sweep deletes it. One capture (tag `admin-restore-personal`); each
// case has a workspace of its own.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { toSchemaView } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type Json, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import {
  createRecordStore,
  erasePersonalOnRecord,
  erasePersonalOnRecordIn,
  type RecordStore,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { forgetPersonalIn } from '@erp/server';
import { signInAs, testApp } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { removeField } from '../../../server/src/personal/fields.ts';
import { forgetPersonal } from '../../../server/src/personal/forget.ts';
import {
  addField,
  type Desk,
  fieldRows,
  member,
  valueRows,
  valuesOf,
} from '../../../server/test/personal/own-support.ts';
import { dropQueue, openQueue, runSweep } from '../../../server/test/personal/sweep-support.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { advanceRun, loadRestoreRun, requestRun } from '../../src/restore/engine.ts';
import { registerRestoreReplay } from '../../src/restore/replay.ts';
import { APPLIED_ACTION, RUN_OBJECT } from '../../src/restore/swap.ts';
import { exportFile, tableLines, untar } from '../export-delete/archive.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { appliedEntries, targetOf } from './swap-support.ts';

const kit = restoreKit('admin-restore-personal');
const HOOK_MS = 180_000;
const CASE_MS = 240_000;
const DAY = 86_400_000;
const [TYPE, TEXT, ROLE] = [newId(), newId(), newId()];
const SEED = { userId: null, staffId: null, requestId: 'restore-personal' };
const en = (text: string) => ({ en: text });
const objects = [
  {
    id: TYPE,
    kind: 'record_type',
    key: 'x_thing',
    rev: 1,
    body: { name: en('Thing'), pluralName: en('Things'), storage: 'json' },
  },
  {
    id: TEXT,
    kind: 'field',
    key: 'x_text',
    rev: 1,
    body: { typeId: TYPE, type: 'text', name: en('Text'), order: 1 },
  },
  {
    id: ROLE,
    kind: 'role',
    key: 'x_reader',
    rev: 1,
    body: {
      name: en('Reader'),
      grants: { manageMembers: true },
      rules: { [TYPE]: { read: { allow: true } } },
    },
  },
];
const schema = toSchemaView({ objects } as unknown as Parameters<typeof toSchemaView>[0]);

/** A workspace with the type, its one member, who reads it, and what that member keeps there. */
class Place {
  readonly store: RecordStore;
  readonly owner: Desk;
  constructor(readonly t: RestoreTestTenant) {
    this.owner = this.desk(t.ownerId);
    this.store = createRecordStore({
      db: getTenantDb(t.tenantId),
      schema,
      policy: systemPolicy(),
      actor: this.owner.actor,
    });
  }
  static async make(label: string): Promise<Place> {
    const place = new Place(await seedRestoreTenant(label));
    const db = getTenantDb(place.t.tenantId);
    await commitVersion(db, SEED, {
      ...{ source: 'provision', expectedVersion: null, pins: [] },
      doc: { schemaVersion: 1, objects },
    } as unknown as Parameters<typeof commitVersion>[2]);
    await setUserRoles(db, SEED, place.t.ownerId, [ROLE]);
    return place;
  }
  desk = (userId: string): Desk =>
    member({ tenantId: this.t.tenantId, db: getTenantDb(this.t.tenantId) }, userId);
  record = async (text: string) => (await this.store.create(TYPE, { values: { [TEXT]: text } })).id;
  remove = async (id: string) =>
    this.store.remove(TYPE, id, {
      expectedVersion: (await this.store.get(TYPE, id))?.version as number,
    });
  values = (desk: Desk) => valuesOf(desk, { store: this.store });
  field = async (desk: Desk, label: string) =>
    (await addField(desk, { typeId: TYPE, type: 'text', label })).id;
  /** A field of the person and a value of it on the record. */
  note = async (desk: Desk, recordId: string, text: string) => {
    const field = await this.field(desk, `label of ${text}`);
    await this.values(desk).set(TYPE, recordId, { [field]: text });
    return field;
  };
  /** One sweep of the workspace, as if run `days` days from now. */
  sweep = async (days: number) => {
    const { tenantId, ownerId } = this.t;
    const t = { tenantId, db: getTenantDb(tenantId), member: ownerId };
    const ran = await runSweep(t, { now: new Date(Date.now() + days * DAY) });
    expect(ran.outcome, String(ran.error)).toBe('done');
  };
}

let staff: RestoreStaff;
/** The restore point: after all of `beforeAll`, before what the cases do. */
let point: Date;
const places = {} as Record<'there' | 'deleted' | 'person' | 'record', Place>;
let there: { record: string; field: string };
let deleted: { record: string; field: string };
let person: { record: string; gone: Desk; field: string; stays: string };
let record: { shared: string; other: string; gone: Desk; stays: string };

let ahead = 0;
async function runOn(runId: string) {
  for (let n = 0; n < 400; n++) {
    ahead += 61_000;
    const offset = ahead;
    const { done, state } = await advanceRun(runId, {
      leaseOwner: newId(),
      now: () => new Date(Date.now() + offset),
      source: kit.source,
      objectStore: null,
      budgetMs: 20_000,
    });
    if (done || state === 'needs_command') break;
  }
  const run = await loadRestoreRun(runId);
  expect([run?.state, run?.errorCode]).toEqual(['done', null]);
  return run as NonNullable<typeof run>;
}
/** Restores the workspace to the point, as staff do it: a preview, then the run it starts. */
async function restore({ t }: Place, keepDeleted: string[] = []) {
  const dry = await requestRun(
    { tenantId: t.tenantId, at: point.toISOString(), reason: 'personal values test' },
    staff.actor(),
    { source: kit.source },
  );
  await runOn(dry.runId);
  const real = await requestRun(
    {
      ...{ previewRunId: dry.runId, confirmSubdomain: t.subdomain },
      ...{ keepDeleted, confirmDeleted: true },
    },
    staff.actor(),
    { source: kit.source },
  );
  return runOn(real.runId);
}

let once: ReturnType<typeof restore> | undefined;
/** The restore of `places.there`, after the member changed everything: two cases look at it. */
function restoredThere(): ReturnType<typeof restore> {
  once ??= (async () => {
    const { owner } = places.there;
    const { record: recordId, field } = there;
    const db = getTenantDb(places.there.t.tenantId);
    // The value goes, then the field, and both are made anew under another name.
    await places.there.values(owner).set(TYPE, recordId, { [field]: null });
    await removeField(db, owner.actor, owner.who, { id: field });
    await places.there.note(owner, recordId, 'made since');
    expect((await valueRows(owner)).map((row) => Object.values(row.data))).toEqual([
      ['made since'],
    ]);
    return restore(places.there);
  })();
  return once;
}

/** The rows of both tables of the workspace, whoever they are of. */
const counts = (tenantId: string) =>
  getTenantDb(tenantId).read(async (tx) => {
    const [row] = await tx.query<{ fields: number; values: number }>(
      `select (select count(*)::int from tenant.personal_fields where tenant_id = $1::uuid) as fields,
              (select count(*)::int from tenant.personal_values where tenant_id = $1::uuid) as values`,
      [tenantId],
    );
    return row;
  });

beforeAll(async () => {
  for (const [name, dir] of [
    ['FILES', 'FILES_DIR'],
    ['OPS', 'OPS_DIR'],
  ] as const) {
    vi.stubEnv(`${name}_S3_BUCKET`, '');
    vi.stubEnv(dir, mkdtempSync(join(tmpdir(), 'erp-personal-restore-')));
  }
  await kit.cleanUp();
  resetJobs();
  await openQueue();
  staff = await restoreStaffOwner();
  for (const [name, label] of [
    ['there', 'pt'],
    ['deleted', 'pd'],
    ['person', 'pp'],
    ['record', 'pr'],
  ] as const) {
    places[name] = await Place.make(label);
  }
  {
    const place = places.there;
    const recordId = await place.record('there');
    there = { record: recordId, field: await place.note(place.owner, recordId, 'of the point') };
  }
  {
    const place = places.deleted;
    const recordId = await place.record('deleted since');
    deleted = { record: recordId, field: await place.note(place.owner, recordId, 'on it') };
  }
  {
    const place = places.person;
    const recordId = await place.record('of two people');
    const gone = place.desk(newId());
    person = {
      ...{ record: recordId, gone },
      field: await place.note(gone, recordId, 'of the erased'),
      stays: await place.note(place.owner, recordId, 'of the other'),
    };
  }
  {
    const place = places.record;
    const [shared, other] = [await place.record('of a person'), await place.record('of nobody')];
    const gone = place.desk(newId());
    await place.note(gone, shared, 'about them');
    const stays = await place.note(place.owner, shared, 'about them too');
    await place.values(place.owner).set(TYPE, other, { [stays]: 'about nobody' });
    record = { shared, other, gone, stays };
  }
  const takenAt = new Date(Date.now() - 5 * 60_000);
  await kit.capture(takenAt);
  point = new Date(takenAt.getTime() + 30_000);
}, HOOK_MS);

afterAll(async () => {
  vi.unstubAllEnvs();
  await dropQueue();
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('own values, the export, the deletion and the restore of a workspace', () => {
  it(
    'own values and the workspace 1: the full export holds both tables with label, value and user_id',
    async () => {
      const place = await Place.make('pe');
      const recordId = await place.record('exported');
      const mate = place.desk(newId());
      const notes = [
        [place.owner, await place.note(place.owner, recordId, 'mine')],
        [mate, await place.note(mate, recordId, 'of a mate')],
      ] as const;
      const { tenantId } = place.t;
      const { id } = await createOperation(tenantId, 'export', { notBefore: new Date() });
      const archive = untar(await exportFile(id));
      const byUser = (rows: { user_id?: unknown }[]) =>
        [...rows].sort((x, y) => String(x.user_id).localeCompare(String(y.user_id)));
      const [fields, values] = ['personal_fields', 'personal_values'].map((table) =>
        byUser(tableLines(archive, table)),
      );
      const label = (desk: Desk) => (desk === mate ? 'label of of a mate' : 'label of mine');
      expect(fields).toMatchObject(
        byUser(
          notes.map(([desk, field]) => ({ id: field, user_id: desk.userId, label: label(desk) })),
        ),
      );
      expect(values).toMatchObject(
        byUser(
          notes.map(([desk, field]) => ({
            ...{ record_id: recordId, user_id: desk.userId },
            data: { [field]: desk === mate ? 'of a mate' : 'mine' },
          })),
        ),
      );
    },
    CASE_MS,
  );

  it(
    'own values and the workspace 2: the deletion of the workspace empties both tables',
    async () => {
      const [place, beside] = [await Place.make('px'), await Place.make('pn')];
      for (const p of [place, beside]) await p.note(p.owner, await p.record('deleted'), 'mine');
      const { tenantId } = place.t;
      expect(await counts(tenantId)).toEqual({ fields: 1, values: 1 });
      // Table by table in batches, as the deletion of a workspace goes through them.
      await withConn('admin', await targetOf(tenantId), async (c) => {
        const order = await c.query<{ name: string }>(
          'select purge_order as name from tenant_fn.purge_order()',
        );
        const tables = order.map(({ name }) => name);
        expect(tables).toEqual(expect.arrayContaining(['personal_fields', 'personal_values']));
        for (const table of tables) {
          for (let left = 1; left > 0; ) {
            const [row] = await c.query<{ n: number }>(
              'select tenant_fn.purge_tenant_batch($1::uuid, $2, 1000) as n',
              [tenantId, table],
            );
            left = Number(row?.n);
          }
        }
      });
      expect(await counts(tenantId)).toEqual({ fields: 0, values: 0 });
      // And nobody else's.
      expect(await counts(beside.t.tenantId)).toEqual({ fields: 1, values: 1 });
    },
    CASE_MS,
  );

  it(
    'own values and the workspace 3: a restore brings back a field and a value of the point and takes away those made since',
    async () => {
      await restoredThere();
      const { owner } = places.there;
      expect(await fieldRows(owner)).toEqual([
        expect.objectContaining({
          ...{ id: there.field, label: 'label of of the point', removed_at: null },
        }),
      ]);
      expect(await places.there.values(owner).get(TYPE, [there.record])).toEqual({
        [there.record]: { [there.field]: 'of the point' },
      });
      expect(await counts(places.there.t.tenantId)).toEqual({ fields: 1, values: 1 });
    },
    CASE_MS,
  );

  it(
    "own values and the workspace 4: the restore's row, as the workspace reads it, names no table of the own fields",
    async () => {
      const { id } = await restoredThere();
      const { tenantId, ownerEmail, host } = places.there.t;
      // The control: the row as it is stored counts them.
      const stored = JSON.stringify(await appliedEntries(tenantId, id));
      for (const table of ['personal_fields', 'personal_values']) expect(stored).toContain(table);
      // The workspace's admin reads its log; every entry of the run is looked at.
      await grantTenantFeature(tenantId, 'audit.log');
      const app = testApp();
      const session = await signInAs(ownerEmail, host, app);
      const { status, data } = await app.as(session, host).call('audit.list', { limit: 100 });
      expect(status).toBe(200);
      const { items } = data as { items: { action: string; objectKind: string; detail: Json }[] };
      const ofRun = items.filter((item) => item.objectKind === RUN_OBJECT);
      const applied = ofRun.filter((item) => item.action === APPLIED_ACTION);
      expect(applied.map((item) => item.detail)).toEqual([
        expect.objectContaining({
          tables: expect.objectContaining({ records_v2: expect.anything() }),
        }),
      ]);
      expect(JSON.stringify(ofRun)).not.toMatch(/personal/);
    },
    CASE_MS,
  );

  it(
    'own values and the workspace 5: a value on a record the restore deletes again is answered to nobody, and the sweep deletes it',
    async () => {
      const place = places.deleted;
      const { owner } = place;
      const row = async () => (await valueRows(owner)).map((r) => [r.record_id, r.lost_since]);
      await place.remove(deleted.record);
      // The sweeps before the restore have deleted the value already.
      await place.sweep(1);
      await place.sweep(40);
      expect(await row()).toEqual([]);

      const run = await restore(place, [deleted.record]);
      expect(run.report).toMatchObject({ keptDeleted: 1 });
      expect(await place.store.get(TYPE, deleted.record)).toBeNull();
      // The row is back, and is no answer.
      expect(await row()).toEqual([[deleted.record, null]]);
      expect(await place.values(owner).get(TYPE, [deleted.record])).toEqual({});

      await place.sweep(50);
      expect(await row()).toEqual([[deleted.record, expect.any(Date)]]);
      expect(await place.values(owner).get(TYPE, [deleted.record])).toEqual({});
      await place.sweep(50 + 31);
      expect(await row()).toEqual([]);
      // The field itself is of the point and stays.
      expect((await fieldRows(owner)).map(({ id }) => id)).toEqual([deleted.field]);
    },
    CASE_MS,
  );

  /** Registers `take` for the next restore of the place; `found`: the rows it met. */
  function hookFor(
    place: Place,
    name: string,
    find: { text: string; params: unknown[] },
    take: (tx: TenantWriteTx) => Promise<void>,
  ) {
    const found: number[] = [];
    const unregister = registerRestoreReplay({
      name,
      run: async (tx, ctx) => {
        if (ctx.tenantId !== place.t.tenantId) return;
        found.push((await tx.query(find.text, [ctx.tenantId, ...find.params])).length);
        await take(tx);
      },
    });
    return { found, unregister };
  }

  it(
    'own values and the workspace 6: what a member erased since had at the point is back, and a hook of the restore takes it away again',
    async () => {
      const place = places.person;
      const { tenantId } = place.t;
      const { gone, record: recordId, stays } = person;
      expect(await valueRows(gone)).toHaveLength(1);
      await forgetPersonal(tenantId, gone.userId);
      expect([await valueRows(gone), await fieldRows(gone)]).toEqual([[], []]);

      const { found, unregister } = hookFor(
        place,
        'test.personal-person',
        {
          text: `select 1 from tenant.personal_values
                  where tenant_id = $1::uuid and user_id = $2::uuid and data ? $3`,
          params: [gone.userId, person.field],
        },
        (tx) => forgetPersonalIn(tx, { tenantId, userId: gone.userId }),
      );
      try {
        await restore(place);
      } finally {
        unregister();
      }
      // They were back when the hook ran, and nothing of them is now.
      expect(found).toEqual([1]);
      expect([await valueRows(gone), await fieldRows(gone)]).toEqual([[], []]);
      // The other member's are as they were at the point.
      expect(await place.values(place.owner).get(TYPE, [recordId])).toEqual({
        [recordId]: { [stays]: 'of the other' },
      });
    },
    CASE_MS,
  );

  it(
    'own values and the workspace 7: what was erased on a record since is back, and a hook of the restore takes it away again, whoever wrote it',
    async () => {
      const place = places.record;
      const { tenantId } = place.t;
      const { shared, other, gone, stays } = record;
      const onShared = async () =>
        [...(await valueRows(gone)), ...(await valueRows(place.owner))].filter(
          (row) => row.record_id === shared,
        ).length;
      expect(await onShared()).toBe(2);
      await erasePersonalOnRecord(tenantId, TYPE, shared);
      expect(await onShared()).toBe(0);

      const { found, unregister } = hookFor(
        place,
        'test.personal-record',
        {
          text: `select 1 from tenant.personal_values
                  where tenant_id = $1::uuid and record_id = $2::uuid`,
          params: [shared],
        },
        (tx) => erasePersonalOnRecordIn(tx, { typeId: TYPE, recordId: shared }),
      );
      try {
        await restore(place);
      } finally {
        unregister();
      }
      expect(found).toEqual([2]);
      expect(await onShared()).toBe(0);
      // What is on another record stays, and so do the fields.
      expect(await place.values(place.owner).get(TYPE, [shared, other])).toEqual({
        [other]: { [stays]: 'about nobody' },
      });
      expect(await fieldRows(gone)).toHaveLength(1);
    },
    CASE_MS,
  );
});
