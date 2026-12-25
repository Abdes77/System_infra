// What stays deleted over several restores and whatever the order of the jobs (docs/DECISIONS.md F12-18,
// F12-20, F12-23, F12-24; findings L4-6): the reason of a deletion is carried over each swap, a record that two rules
// deleted stays with the one that stays, and a file taken off after the preview stops the run. Three
// captures (tag `admin-restore-again`): two before the deletions, one after them.
import { toSchemaView } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { applyDeleteRules, createRecordStore, type RecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerRecordJobs } from '../../../server/src/jobs/record-jobs.ts';
import { advanceRun, loadRestoreRun, requestRun } from '../../src/restore/engine.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { onTenant } from './swap-support.ts';

const kit = restoreKit('admin-restore-again');
const HOOK_MS = 180_000;
const CASE_MS = 240_000;
const TYPE = newId();
const TEXT = newId();
/** Two links to the same type with the rule `cascade`, one with `clear`. */
const [ONE, TWO, CLEAR] = [newId(), newId(), newId()] as [string, string, string];
const en = (text: string) => ({ en: text });
const link = (id: string, key: string, onDelete: string) => ({
  id,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId: TYPE, type: 'reference', name: en(key), order: 2, targetTypeId: TYPE, onDelete },
});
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
  link(ONE, 'x_one', 'cascade'),
  link(TWO, 'x_two', 'cascade'),
  link(CLEAR, 'x_clear', 'clear'),
];
const schema = toSchemaView({ objects } as unknown as Parameters<typeof toSchemaView>[0]);

/** A tenant with the configuration and what a member does in it. */
class Place {
  readonly store: RecordStore;
  constructor(readonly t: RestoreTestTenant) {
    this.store = createRecordStore({
      db: getTenantDb(t.tenantId),
      schema,
      policy: systemPolicy(),
      actor: { userId: t.ownerId, staffId: null, requestId: newId() },
    });
  }
  static async make(label: string): Promise<Place> {
    const place = new Place(await seedRestoreTenant(label));
    const { tenantId, ownerId } = place.t;
    await commitVersion(
      getTenantDb(tenantId),
      { userId: ownerId, staffId: null, requestId: newId() },
      {
        source: 'provision',
        expectedVersion: null,
        pins: [],
        doc: { schemaVersion: 1, objects },
      } as unknown as Parameters<typeof commitVersion>[2],
    );
    return place;
  }
  sql = (text: string, ...more: unknown[]) =>
    onTenant(this.t.tenantId, (q) => q(text, [this.t.tenantId, ...more]));
  make = async (text: string, links: Record<string, string> = {}) =>
    (await this.store.create(TYPE, { values: { [TEXT]: text, ...links } })).id;
  version = async (id: string) => (await this.store.get(TYPE, id))?.version as number;
  remove = async (id: string) =>
    this.store.remove(TYPE, id, { expectedVersion: await this.version(id) });
  link = async (id: string, field: string, to: string | null) =>
    this.store.update(TYPE, id, {
      expectedVersion: await this.version(id),
      values: { [field]: to },
    });
  /** What the job does for one deleted record. */
  rules = (recordId: string) =>
    applyDeleteRules(
      { db: getTenantDb(this.t.tenantId), schema },
      { typeId: TYPE, recordId, limit: 100 },
    );
  field = async (id: string, field: string) => {
    const row = await this.store.get(TYPE, id);
    return row === null ? 'deleted' : (row.values[field] ?? null);
  };
  live = async (ids: Record<string, string>) => {
    const out: string[] = [];
    for (const [name, id] of Object.entries(ids)) {
      if ((await this.store.get(TYPE, id)) !== null) out.push(name);
    }
    return out.sort();
  };
  /** The delete rows of the history: record, version, time and the record it followed. */
  deletes = () =>
    this.sql(
      `select record_id::text as id, version, at::text as at, cause ->> 'recordId' as after
         from tenant.record_versions where tenant_id = $1::uuid and action = 'delete'
        order by record_id, version`,
    );
  jobs = () => runJobsUntilIdle({ tenantIds: [this.t.tenantId] });
}

let staff: RestoreStaff;
let main: Place;
let paper: Place;
let deep: Place;
let many: Place;
const at: Date[] = [];
const id: Record<string, string> = {};
const level: Record<string, string> = {};
const file = { first: newId(), second: newId(), third: newId(), ofRecord: newId() };
let holder = '';
let whole = '';

let ahead = 0;
async function runOn(runId: string, until?: string) {
  for (let n = 0; n < 400; n++) {
    ahead += 61_000;
    const offset = ahead;
    const res = await advanceRun(runId, {
      leaseOwner: newId(),
      now: () => new Date(Date.now() + offset),
      source: kit.source,
      objectStore: null,
      budgetMs: until === undefined ? 20_000 : 0,
    });
    if (res.done || res.state === 'needs_command' || res.state === until) break;
  }
  const run = await loadRestoreRun(runId);
  return run as NonNullable<typeof run>;
}
const preview = async (place: Place, moment: Date) => {
  const { runId } = await requestRun(
    { tenantId: place.t.tenantId, at: moment.toISOString(), reason: 'kept again test' },
    staff.actor(),
    { source: kit.source },
  );
  const run = await runOn(runId);
  expect([run.state, run.errorCode]).toEqual(['done', null]);
  return run;
};
const start = async (place: Place, previewRunId: string, choice: object = {}) =>
  (
    await requestRun(
      { previewRunId, confirmSubdomain: place.t.subdomain, ...choice },
      staff.actor(),
      { source: kit.source },
    )
  ).runId;
const restored = async (place: Place, moment: Date, keep: string[]) => {
  const dry = await preview(place, moment);
  const run = await runOn(await start(place, dry.id, { keepDeleted: keep, confirmDeleted: true }));
  expect([run.state, run.errorCode]).toEqual(['done', null]);
  return run;
};
const attach = (place: Place, fileId: string, recordId: string) =>
  place.sql(
    `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status,
       type_id, record_id, field_id, attached_at)
     values ($1::uuid, $2::uuid, 'upload', 'a.txt', 'text/plain', 1, 'clean', $3::uuid, $4::uuid,
       $5::uuid, now())`,
    fileId,
    TYPE,
    recordId,
    TEXT,
  );
const takeOff = (fileId: string) =>
  paper.sql(
    `update tenant.file_objects set detached_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    fileId,
  );
const capture = async (minutesAgo: number) => {
  const takenAt = new Date(Date.now() - minutesAgo * 60_000);
  await kit.capture(takenAt);
  at.push(new Date(takenAt.getTime() + 30_000));
};

beforeAll(async () => {
  await kit.cleanUp();
  registerRecordJobs();
  staff = await restoreStaffOwner();
  [main, paper, deep, many] = (await Promise.all(
    ['ka', 'kf', 'kd', 'km'].map((label) => Place.make(label)),
  )) as [Place, Place, Place, Place];

  id.kept = await main.make('kept');
  id.child = await main.make('child', { [ONE]: id.kept });
  id.grandchild = await main.make('grandchild', { [ONE]: id.child });
  id.back = await main.make('back');
  // Deleted by two rules: which job came first differs between the two.
  id.backFirst = await main.make('back first', { [ONE]: id.back, [TWO]: id.kept });
  id.underBoth = await main.make('under both', { [ONE]: id.backFirst });
  id.keptFirst = await main.make('kept first', { [ONE]: id.back, [TWO]: id.kept });
  id.backOnly = await main.make('back only', { [ONE]: id.back, [CLEAR]: id.kept });
  // Its second link is gone before it is deleted: the restored one leads to the kept record.
  id.linkedThen = await main.make('linked then', { [ONE]: id.back, [TWO]: id.kept });
  // Its second link is made after the restore point.
  id.linkedLater = await main.make('linked later', { [ONE]: id.back });

  holder = await paper.make('holder');
  await attach(paper, file.first, holder);
  await attach(paper, file.second, holder);
  await attach(paper, file.third, holder);
  const gone = await paper.make('gone');
  await attach(paper, file.ofRecord, gone);
  id.paperGone = gone;

  level.top = await deep.make('top');
  level.child = await deep.make('child', { [ONE]: level.top });
  level.still = await deep.make('still there', { [ONE]: level.child });
  level.moved = await deep.make('moved', { [ONE]: level.child });
  level.calm = await deep.make('calm');
  level.calmChild = await deep.make('calm child', { [ONE]: level.calm });
  level.calmStill = await deep.make('calm still', { [ONE]: level.calmChild });

  whole = await many.make('whole');

  await capture(9);
  await main.make('something else');
  await capture(6);

  await takeOff(file.first);
  await main.link(id.linkedLater, TWO, id.kept);
  await main.link(id.linkedThen, TWO, null);
  await main.remove(id.kept);
  await main.remove(id.back);
  // The rules of the first deletion reach one of the two, those of the second the other.
  await main.sql(
    `delete from tenant.record_links where tenant_id = $1::uuid and from_record_id = any($2::uuid[])
        and to_record_id = $3::uuid`,
    [id.backFirst, id.linkedLater],
    id.kept,
  );
  await main.rules(id.kept);
  await main.rules(id.back);
  await main.rules(id.child);
  await main.rules(id.backFirst);
  const { paperGone: _other, ...ofMain } = id;
  expect(await main.live(ofMain)).toEqual([]);
  await main.jobs();
  await capture(3);
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('a deletion kept over several restores', () => {
  it(
    'keeps what went with it each time, with the reason its history had',
    async () => {
      const { paperGone: _other, ...ofMain } = id;
      const before = await main.deletes();
      expect(before).toHaveLength(10);
      const reasons = new Map(before.map((r) => [r.id, r.after]));
      expect(reasons.get(id.backFirst)).toBe(id.back);
      expect(reasons.get(id.linkedLater)).toBe(id.back);
      expect(reasons.get(id.keptFirst)).toBe(id.kept);
      const stay = [
        'backFirst',
        'child',
        'grandchild',
        'kept',
        'keptFirst',
        'linkedLater',
        'linkedThen',
        'underBoth',
      ];
      const kept = before.filter((r) => stay.some((name) => id[name] === r.id));

      // The same point twice, then another one, then the first again.
      for (const moment of [at[0], at[0], at[1], at[0]] as Date[]) {
        const run = await restored(main, moment, [id.kept as string]);
        expect(run.report).toMatchObject({ keptDeleted: stay.length, keptAlong: stay.length - 1 });
        // At once, not only when a job had its turn.
        expect(await main.live(ofMain)).toEqual(['back', 'backOnly']);
        expect(await main.deletes()).toEqual(kept);
        await main.jobs();
        expect(await main.live(ofMain)).toEqual(['back', 'backOnly']);
        expect(await main.field(id.backOnly as string, ONE)).toBe(id.back);
        expect(await main.field(id.backOnly as string, CLEAR)).toBeNull();
        expect(await main.deletes()).toEqual(kept);
      }

      // The copy that holds the deletions and their history already: nothing twice.
      const after = await restored(main, at[2] as Date, []);
      expect(after.report).toMatchObject({ keptDeleted: 0 });
      expect(await main.live(ofMain)).toEqual([]);
      expect(await main.deletes()).toEqual(before);
    },
    CASE_MS,
  );
});

describe('delete rules that had not run at the swap', () => {
  it(
    'delete what still pointed there over every level, and nothing else',
    async () => {
      const dry = await preview(deep, at[0] as Date);
      await deep.remove(level.calm as string);
      const run = await runOn(await start(deep, dry.id));
      expect([run.state, run.errorCode]).toEqual(['done', null]);
      await deep.jobs();
      expect(await deep.live(level)).toEqual(['child', 'moved', 'still', 'top']);
    },
    CASE_MS,
  );

  it(
    'end the run when a later level would reach a record that had moved away',
    async () => {
      await deep.link(level.moved as string, ONE, null);
      const keepDeleted = [level.calm as string];
      const dry = await preview(deep, at[0] as Date);
      await deep.remove(level.top as string);
      const run = await runOn(await start(deep, dry.id, { keepDeleted, confirmDeleted: true }));
      expect([run.state, run.errorCode, run.swappedAt]).toEqual([
        'failed',
        'delete_rules_waiting',
        null,
      ]);
      // Once the rules have run the restore can be made, and the record stays.
      await deep.jobs();
      expect(await deep.live(level)).toEqual(['moved']);
      await restored(deep, at[0] as Date, [level.top as string, ...keepDeleted]);
      await deep.jobs();
      expect(await deep.live(level)).toEqual(['moved']);
      expect(await deep.field(level.moved as string, ONE)).toBeNull();
    },
    CASE_MS,
  );

  it(
    'with too many records to name end the run, and nothing is changed',
    async () => {
      const dry = await preview(many, at[0] as Date);
      const records = await getTenantDb(many.t.tenantId).read(async (tx) =>
        tx.storage.records === 'split' ? 'records_v2' : 'records',
      );
      await many.sql(
        `with made as (
           insert into tenant.${records} (tenant_id, id, type_id, data)
           select $1::uuid, gen_random_uuid(), $2::uuid, jsonb_build_object($3::text, $4::text)
             from generate_series(1, 1001)
           returning id)
         insert into tenant.record_links
           (tenant_id, from_type_id, from_record_id, field_id, to_record_id)
         select $1::uuid, $2::uuid, m.id, $3::uuid, $4::uuid from made m`,
        TYPE,
        ONE,
        whole,
      );
      await many.remove(whole);
      const run = await runOn(await start(many, dry.id));
      expect([run.state, run.errorCode, run.swappedAt]).toEqual([
        'failed',
        'delete_rules_waiting',
        null,
      ]);
      const [left] = await many.sql(
        'select count(*)::int as n from tenant.record_links where tenant_id = $1::uuid',
      );
      expect(left?.n).toBe(1_001);
    },
    CASE_MS,
  );
});

describe('a file taken off a record', () => {
  it(
    'has to be confirmed, and one taken off after the preview ends the run',
    async () => {
      await paper.remove(id.paperGone as string);
      expect(
        await paper.sql(
          `select detached_at is not null as off from tenant.file_objects
            where tenant_id = $1::uuid and id = $2::uuid`,
          file.ofRecord,
        ),
      ).toEqual([{ off: true }]);
      const keepDeleted = [id.paperGone as string];
      const first = await preview(paper, at[0] as Date);
      // The file of the deleted record goes with the record, whose choice is asked.
      expect(first.report.deleted).toMatchObject({
        total: 1,
        files: { total: 1, ids: [file.first] },
      });
      await expect(start(paper, first.id, { keepDeleted })).rejects.toMatchObject({
        code: 'deleted_review_required',
      });

      // Before the run counts.
      const counted = await start(paper, first.id, { keepDeleted, confirmDeleted: true });
      await takeOff(file.second);
      const early = await runOn(counted);
      expect([early.state, early.errorCode, early.swappedAt]).toEqual([
        'failed',
        'deleted_review_required',
        null,
      ]);
      expect(early.report.notConfirmed).toEqual([`file:${file.second}`]);
      // At the count already, before a row was staged.
      expect(early.report.durations).toHaveProperty('counting');
      expect(early.report.durations).not.toHaveProperty('staging');

      // After it counted, before the swap.
      const second = await preview(paper, at[0] as Date);
      const waiting = await start(paper, second.id, { keepDeleted, confirmDeleted: true });
      await runOn(waiting, 'swapping');
      await takeOff(file.third);
      const late = await runOn(waiting);
      expect([late.state, late.errorCode, late.swappedAt]).toEqual([
        'failed',
        'deleted_review_required',
        null,
      ]);
      expect(late.report.notConfirmed).toEqual([`file:${file.third}`]);

      const run = await restored(paper, at[0] as Date, keepDeleted);
      expect(run.report).toMatchObject({ keptDeleted: 1 });
    },
    CASE_MS,
  );
});
