// The deleted records of a type with a table of its own, in a restore (TS10BS28b; docs/DECISIONS.md F12-6,
// F12-18 to F12-25; docs/design/part-33.md 2.12): named by the preview, decided at the start, deleted again
// in the table they live in. Each tenant has two published types: deals, which moved, and notes, which
// did not, with `cascade` links both ways. The moves are the product's own and the restores the real engine
// with its swap, in a scratch layout of this file, as in `moved-types.test.ts`. One capture, `at`.
import { toSchemaView } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import {
  applyDeleteRules,
  createRecordStore,
  type FieldValue,
  type RecordTypeDef,
  requestFields,
  type Values,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { insertRawRecords } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerRecordJobs } from '../../../server/src/jobs/record-jobs.ts';
import { deletedToKeep, knownDeletions } from '../../src/restore/deleted.ts';
import {
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import {
  dealType,
  fieldId,
  inChange,
  type Mover,
  moverOf,
  moveWhole,
  moving,
  placementOf,
  rawRows,
  runPhase,
  SHARED,
} from './moved-support.ts';
import {
  createScratchLayout,
  databasesStartingWith,
  SCRATCH_LAYOUT_TIMEOUT_MS,
  type ScratchLayout,
  TRST1_DB_PREFIX,
} from './scratch.ts';
import { type RestoreKit, type RestoreStaff, restoreKit, restoreStaffOwner } from './support.ts';
import { appliedEntries, onTenant } from './swap-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const LABEL = `md${(process.env.ERP_TEST_ENV ?? 'one').replaceAll(/[^a-z]/g, '').slice(0, 8)}`;
const HOOK_MS = 3 * SCRATCH_LAYOUT_TIMEOUT_MS;
const CASE_MS = 120_000;
/** The index of the shared table, which a moved type no longer uses. */
const INDEX = 'record_index_v2';

let layout: ScratchLayout | undefined;
let kit: RestoreKit;
let staff: RestoreStaff;
let at: Date;

// ---------- a tenant with deals that moved and notes that did not ----------

/** Field ids: `deal`, `twin` and `note` of a deal, `of` of a note are links whose rule is `cascade`. */
interface Ids {
  deal: string;
  note: string;
  name: string;
  code: string;
  toDeal: string;
  toTwin: string;
  toNote: string;
  text: string;
  ofDeal: string;
}
const en = (word: string) => ({ en: word });

class Place {
  constructor(
    readonly m: Mover,
    readonly f: Ids,
  ) {}

  static async make(label: string): Promise<Place> {
    const f = {} as Ids;
    for (const key of [
      'deal',
      'note',
      'name',
      'code',
      'toDeal',
      'toTwin',
      'toNote',
      'text',
    ] as const) {
      f[key] = newId();
    }
    f.ofDeal = newId();
    const type = (id: string, key: string) => ({
      ...{ id, kind: 'record_type', key: `x_${key}`, rev: 1 },
      body: { name: en(key), pluralName: en(`${key}s`), storage: 'json' },
    });
    const field = (typeId: string, id: string, key: string, kind: string, more: object = {}) => ({
      ...{ id, kind: 'field', key: `x_${key}`, rev: 1 },
      body: { typeId, type: kind, name: en(key), order: 1, ...more },
    });
    const link = (typeId: string, id: string, key: string, targetTypeId: string) =>
      field(typeId, id, key, 'reference', { targetTypeId, onDelete: 'cascade' });
    const objects = [
      type(f.deal, 'deal'),
      type(f.note, 'note'),
      field(f.deal, f.name, 'name', 'text', { indexed: true }),
      field(f.deal, f.code, 'code', 'text', { unique: true }),
      link(f.deal, f.toDeal, 'to_deal', f.deal),
      link(f.deal, f.toTwin, 'to_twin', f.deal),
      link(f.deal, f.toNote, 'to_note', f.note),
      field(f.note, f.text, 'text', 'text', { indexed: true }),
      link(f.note, f.ofDeal, 'of_deal', f.deal),
    ];
    const { types } = toSchemaView({ objects } as unknown as Parameters<typeof toSchemaView>[0]);
    const m = await moverOf(label, async (db) => {
      await commitVersion(db, { userId: null, staffId: null, requestId: 'test.moved' }, {
        ...{ source: 'provision', expectedVersion: null, pins: [] },
        doc: { schemaVersion: 1, objects },
      } as unknown as Parameters<typeof commitVersion>[2]);
      return types.find((t) => t.id === f.deal) as RecordTypeDef;
    });
    m.schema = { types };
    m.store = storeOf(m);
    const place = new Place(m, f);
    // A unique field takes keys once its state row is there.
    await place.sql(
      `insert into tenant.record_unique_fields (tenant_id, field_id, type_id, state)
       values ($1::uuid, $2::uuid, $3::uuid, 'active')`,
      ...[f.code, f.deal],
    );
    return place;
  }

  sql = (text: string, ...more: unknown[]) =>
    onTenant(this.m.tenantId, (q) => q(text, [this.m.tenantId, ...more]));
  deal = async (name: string, values: Values = {}) =>
    (await this.m.store.create(this.f.deal, { values: { [this.f.name]: name, ...values } })).id;
  note = async (text: string, values: Values = {}) =>
    (await this.m.store.create(this.f.note, { values: { [this.f.text]: text, ...values } })).id;
  private row = async (id: string) =>
    (await this.m.store.get(this.f.deal, id)) ?? (await this.m.store.get(this.f.note, id));
  private found = async (id: string) => {
    const row = await this.row(id);
    if (row === null) throw new Error('the record is gone');
    return row;
  };
  remove = async (id: string) => {
    const { typeId, version } = await this.found(id);
    await this.m.store.remove(typeId, id, { expectedVersion: version });
  };
  save = async (id: string, values: Record<string, FieldValue | null>) => {
    const { typeId, version } = await this.found(id);
    await this.m.store.update(typeId, id, { expectedVersion: version, values });
  };
  /** The value of a field, or `deleted`. */
  field = async (id: string, field: string) => {
    const row = await this.row(id);
    return row === null ? 'deleted' : (row.values[field] ?? null);
  };
  /** The names of the live ones. */
  live = async (ids: Record<string, string>) => {
    const out: string[] = [];
    for (const [name, id] of Object.entries(ids)) if ((await this.row(id)) !== null) out.push(name);
    return out.sort();
  };
  /** What the job does for one deleted record. */
  rules = (typeId: string, recordId: string) =>
    applyDeleteRules({ db: this.m.db, schema: this.m.schema }, { typeId, recordId, limit: 100 });
  jobs = () => runJobsUntilIdle({ tenantIds: [this.m.tenantId] });
  attach = async (recordId: string) => {
    const id = newId();
    await this.sql(
      `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status,
         type_id, record_id, field_id, attached_at)
       values ($1::uuid, $2::uuid, 'upload', 'a.txt', 'text/plain', 1, 'clean', $3::uuid, $4::uuid,
         $5::uuid, now())`,
      ...[id, this.f.deal, recordId, this.f.name],
    );
    return id;
  };
  takeOff = (fileId: string) =>
    this.sql(
      `update tenant.file_objects set detached_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      fileId,
    );
  /** Changes a row the move left behind: only the swap of a restore may, and says so. */
  changeLeft = (id: string, set: string) =>
    onTenant(this.m.tenantId, async (q) => {
      await q(`select set_config('erp.type_move_restore', '1', true)`);
      const rows = await q(
        `update tenant.${SHARED} set ${set} where tenant_id = $1::uuid and id = $2::uuid
         returning 1 as one`,
        [this.m.tenantId, id],
      );
      expect(rows).toHaveLength(1);
    });
  /** How many rows of each kind a record has, beside its own. */
  sides = async (id: string) => {
    const [row] = await this.sql(
      `select (select count(*)::int from tenant.record_links
                where tenant_id = $1::uuid and from_record_id = $2::uuid) as links,
              (select count(*)::int from tenant.record_unique_keys
                where tenant_id = $1::uuid and record_id = $2::uuid) as keys,
              (select count(*)::int from tenant.search_index
                where tenant_id = $1::uuid and record_id = $2::uuid) as search,
              (select count(*)::int from tenant.file_objects
                where tenant_id = $1::uuid and record_id = $2::uuid
                  and detached_at is null) as files`,
      id,
    );
    return row;
  };
  /** The records with an entry in the index of the shared table. */
  indexed = async (ids: string[]) =>
    (
      await this.sql(
        `select distinct record_id::text as id from tenant.${INDEX}
          where tenant_id = $1::uuid and record_id = any($2::uuid[]) order by id`,
        ids,
      )
    ).map((r) => r.id);
}

const storeOf = (m: Mover) =>
  createRecordStore({
    db: m.db,
    schema: m.schema,
    policy: systemPolicy(),
    actor: { userId: m.tenant.ownerId, staffId: null, requestId: 'test.moved' },
  });

// ---------- runs ----------

let ahead = 0;
const advance = (runId: string, budgetMs: number, countPageKeys?: number) => {
  ahead += 61_000;
  const offset = ahead;
  return advanceRun(runId, {
    leaseOwner: newId(),
    now: () => new Date(Date.now() + offset),
    source: kit.source,
    objectStore: null,
    budgetMs,
    ...(countPageKeys === undefined ? {} : { countPageKeys }),
  });
};
const loaded = async (runId: string) => (await loadRestoreRun(runId)) as RestoreRun;
async function toEnd(runId: string): Promise<RestoreRun> {
  for (let i = 0; i < 20; i++) {
    const res = await advance(runId, 20_000);
    if (res.done || res.state === 'needs_command') break;
  }
  return loaded(runId);
}
/** Step by step until `there` holds of the run. */
async function stepTo(runId: string, there: (run: RestoreRun) => boolean, pageKeys?: number) {
  for (let i = 0; i < 3_000; i++) {
    const { done } = await advance(runId, 0, pageKeys);
    const run = await loaded(runId);
    if (there(run)) return run;
    if (done) break;
  }
  throw new Error('the run does not come there');
}
const ask = async (p: Place) =>
  (
    await requestRun(
      { tenantId: p.m.tenantId, at: at.toISOString(), reason: 'moved deletions test' },
      staff.actor(),
      { source: kit.source },
    )
  ).runId;
async function preview(p: Place): Promise<RestoreRun> {
  const run = await toEnd(await ask(p));
  expect([run.state, run.errorCode]).toEqual(['done', null]);
  return run;
}
const start = async (p: Place, dry: RestoreRun, choice: object) =>
  (
    await requestRun(
      { previewRunId: dry.id, confirmSubdomain: p.m.tenant.subdomain, ...choice },
      staff.actor(),
      { source: kit.source },
    )
  ).runId;
async function done(runId: string): Promise<RestoreRun> {
  const run = await toEnd(runId);
  expect([run.state, run.errorCode]).toEqual(['done', null]);
  return run;
}
const deletedOf = (run: RestoreRun) => run.report.deleted as JsonObject;
const idsOf = (of: Record<string, string>, ...names: string[]) =>
  names.map((name) => of[name] as string).sort();

// ---------- the tenants ----------

/** The one the preview looks at; nothing is restored there. */
let shown: Place;
const show: Record<string, string> = {};
const showFile: Record<string, string> = {};
/** The one that is restored, once. */
let kept: Place;
const keep: Record<string, string> = {};
const keepFile: Record<string, string> = {};
/** Links from deals to notes and back. */
let chain: Place;
const link: Record<string, string> = {};
let waiting: Place;
const wait: Record<string, string> = {};

beforeAll(async () => {
  layout = createScratchLayout(LABEL);
  Object.assign(process.env, layout.env);
  kit = restoreKit(`admin-restore-gone-${LABEL}`, layout.env);
  await kit.cleanUp();
  resetJobs();
  registerRecordJobs();
  staff = await restoreStaffOwner();
  shown = await Place.make('ds');
  kept = await Place.make('dk');
  chain = await Place.make('dc');
  waiting = await Place.make('dw');

  for (const name of ['gone', 'goneToo', 'changed', 'calm', 'left']) {
    show[name] = await shown.deal(name);
  }
  show.note = await shown.note('note');
  await moveWhole(shown.m);
  // Only its own table has this one.
  show.after = await shown.deal('made after the move');
  showFile.live = await shown.attach(show.calm as string);
  showFile.left = await shown.attach(show.left as string);
  showFile.gone = await shown.attach(show.gone as string);

  keep.top = await kept.deal('top');
  keep.stays = await kept.deal('stays', { [kept.f.code]: 'S-1', [kept.f.toDeal]: keep.top });
  keep.back = await kept.deal('back', { [kept.f.code]: 'B-1', [kept.f.toDeal]: keep.top });
  keep.later = await kept.deal('later', { [kept.f.code]: 'L-1' });
  keep.last = await kept.deal('last');
  keep.note = await kept.note('note');
  // Deleted before the move, so that the row left behind is a deleted one.
  keep.old = await kept.deal('old');
  await kept.remove(keep.old);
  await moveWhole(kept.m);
  for (const name of ['stays', 'back', 'later', 'last']) {
    keepFile[name] = await kept.attach(keep[name] as string);
  }
  // An entry in the old index is the cleaning's, whatever became of its record.
  await kept.sql(
    `insert into tenant.${INDEX}
     select (jsonb_populate_record(i, jsonb_build_object('record_id', $2::text))).*
       from tenant.${INDEX} i where i.tenant_id = $1::uuid and i.record_id = $3::uuid`,
    keep.old,
    keep.back,
  );
  expect(await kept.indexed([keep.old])).toEqual([keep.old]);

  await moveWhole(chain.m);
  const { toDeal, toTwin, toNote, ofDeal } = chain.f;
  link.deal = await chain.deal('deal');
  link.note = await chain.note('its note', { [ofDeal]: link.deal });
  link.second = await chain.deal('deal of the note', { [toNote]: link.note });
  link.last = await chain.note('note of that', { [ofDeal]: link.second });
  link.back = await chain.deal('comes back');
  // Deleted for the other one, and pointing at the kept one only later than the restore point.
  link.both = await chain.deal('of both', { [toDeal]: link.back });
  // It points at the kept one only at the restore point.
  link.once = await chain.deal('of both then', { [toDeal]: link.back, [toTwin]: link.deal });
  link.alone = await chain.note('deleted by itself', { [ofDeal]: link.deal });
  link.ends = await chain.deal('deleted after the preview');
  link.endsNote = await chain.note('note of that', { [ofDeal]: link.ends });
  link.endsDeal = await chain.deal('deal of that', { [toNote]: link.endsNote });
  link.leaves = await chain.deal('had moved away', { [toDeal]: link.ends });

  await moveWhole(waiting.m);
  wait.top = await waiting.deal('top');
  wait.child = await waiting.deal('child', { [waiting.f.toDeal]: wait.top });
  wait.away = await waiting.deal('away', { [waiting.f.toDeal]: wait.child });

  const takenAt = new Date(Date.now() - 180_000);
  await kit.capture(takenAt);
  at = new Date(takenAt.getTime() + 30_000);
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  try {
    await closeJobsHarness();
    await kit.cleanUp();
    expect(await kit.leftovers()).toEqual([]);
  } finally {
    const mine = layout?.databases ?? [];
    await closeConnections();
    layout?.drop();
    expect(databasesStartingWith(TRST1_DB_PREFIX).filter((d) => mine.includes(d))).toEqual([]);
  }
}, HOOK_MS);

// ---------- the cases ----------

describe('the preview of a tenant with a moved type', () => {
  let dry: RestoreRun;
  const report = () => ({ deleted: dry.report.deleted, changed: dry.report.changedRecords });

  it(
    'a record of a moved type deleted since the moment is counted and named, a changed one is counted, and the start asks for a decision',
    async () => {
      const { deal, note, name } = shown.f;
      await shown.save(show.changed as string, { [name]: 'changed since' });
      for (const one of ['gone', 'goneToo', 'after', 'note'])
        await shown.remove(show[one] as string);
      await shown.takeOff(showFile.live as string);
      dry = await preview(shown);
      expect(deletedOf(dry)).toMatchObject({
        total: 4,
        byType: { [deal]: 3, [note]: 1 },
        ids: idsOf(show, 'gone', 'goneToo', 'after', 'note'),
        complete: true,
      });
      expect(dry.report.changedRecords).toEqual({ [deal]: 1 });
      const some = [show.gone as string];
      for (const choice of [{}, { keepDeleted: some }]) {
        await expect(start(shown, dry, choice)).rejects.toMatchObject({
          code: 'deleted_review_required',
        });
      }
      await expect(
        start(shown, dry, { keepDeleted: [show.calm as string], confirmDeleted: true }),
      ).rejects.toMatchObject({ code: 'keep_deleted_unknown' });
    },
    CASE_MS,
  );

  it('a file taken off a live record of a moved type is named, one of its deleted record is not', async () => {
    const [off] = await shown.sql(
      `select detached_at is not null as off from tenant.file_objects
        where tenant_id = $1::uuid and id = $2::uuid`,
      showFile.gone,
    );
    expect(off).toEqual({ off: true });
    expect(deletedOf(dry).files).toEqual({ total: 1, ids: [showFile.live], complete: true });
  });

  it(
    'the preview of a moved type is resumed after a stop between two tables',
    async () => {
      const runId = await ask(shown);
      const own = `tenant."${shown.m.table}"`;
      // A page of one key, and a stop after every step.
      const between = await stepTo(
        runId,
        ({ phaseCursor: c }) => c.step === 'deleted' && c.table === own,
        1,
      );
      expect(between.phaseCursor).toMatchObject({ step: 'deleted', table: own, after: null });
      expect(deletedOf(between)).toMatchObject({ total: 1, ids: [show.note] });
      // Within the second table too.
      const within = await stepTo(runId, ({ phaseCursor: c }) => c.after !== null, 1);
      expect(within.phaseCursor).toMatchObject({ step: 'deleted', table: own });
      expect(deletedOf(within)).toMatchObject({ total: 2 });
      const run = await done(runId);
      expect({ deleted: run.report.deleted, changed: run.report.changedRecords }).toEqual(report());
    },
    2 * CASE_MS,
  );

  it(
    'the rows a move left behind are neither counted nor written: one that differs is no deletion and no change',
    async () => {
      // As no code leaves them; the records themselves are live and as they were.
      await shown.changeLeft(show.left as string, 'deleted_at = now()');
      await shown.changeLeft(show.calm as string, 'version = version + 1');
      await shown.takeOff(showFile.left as string);
      const run = await preview(shown);
      expect(run.report.changedRecords).toEqual(dry.report.changedRecords);
      const { files, ...records } = deletedOf(run);
      const { files: _before, ...before } = deletedOf(dry);
      expect(records).toEqual(before);
      // Its record is live, whatever the row left behind says.
      expect(files).toEqual({
        total: 2,
        ids: idsOf(showFile, 'live', 'left'),
        complete: true,
      });
    },
    CASE_MS,
  );
});

describe('the restore of a tenant with a moved type', () => {
  let run: RestoreRun;
  let own: Map<string, Record<string, unknown>>;
  let leftBefore: Record<string, unknown>[];

  it(
    'a deleted record of a moved type that stays deleted is deleted again in its own table, without links, unique keys, search row and files',
    async () => {
      leftBefore = await rawRows(kept.m, SHARED);
      expect(leftBefore).toHaveLength(6);
      const whole = { links: 1, keys: 1, search: 1, files: 1 };
      expect(await kept.sides(keep.stays as string)).toEqual(whole);
      for (const one of ['stays', 'back', 'note']) await kept.remove(keep[one] as string);
      const dry = await preview(kept);
      const runId = await start(kept, dry, {
        keepDeleted: idsOf(keep, 'stays', 'note'),
        confirmDeleted: true,
      });
      // Before the run counts, and when only the swap is left.
      await kept.remove(keep.later as string);
      await stepTo(runId, ({ state }) => state === 'swapping');
      await kept.remove(keep.last as string);
      // The rows left behind have other values than at the moment, so the swap has to bring them back.
      await kept.changeLeft(keep.top as string, 'deleted_at = now()');
      // What the swap reads of the deletions: the one of the ordinary type in the shared table, no row
      // left behind there.
      const known = await knownDeletions(
        getTenantDb(kept.m.tenantId, 'admin'),
        { tenantId: kept.m.tenantId, at, options: { keepDeleted: 'all' } },
        {},
        [],
      );
      const inShared = [...known.details.keys()].filter((key) => key.includes(SHARED));
      expect(inShared.map((key) => key.split('/').at(-1))).toEqual([keep.note]);
      run = await done(runId);
      expect(run.report).toMatchObject({ keptDeleted: 4, keptAlong: 0 });

      own = new Map((await rawRows(kept.m, kept.m.table)).map((r) => [String(r.id), r]));
      const [entry] = (await appliedEntries(kept.m.tenantId, runId)) as JsonObject[];
      const version = (entry?.versions as JsonObject | undefined)?.[kept.m.table];
      expect(own.get(keep.stays as string)).toMatchObject({
        deleted_at: expect.any(String),
        version,
      });
      expect(await kept.field(keep.stays as string, kept.f.name)).toBe('deleted');
      expect(await kept.sides(keep.stays as string)).toEqual({
        ...{ links: 0, keys: 0, search: 0, files: 0 },
      });
      // Its history still says that it was deleted.
      const deletes = await kept.sql(
        `select record_id::text as id from tenant.record_versions
          where tenant_id = $1::uuid and action = 'delete' and record_id <> $2::uuid order by id`,
        keep.old,
      );
      expect(deletes.map((r) => r.id)).toEqual(idsOf(keep, 'stays', 'note', 'later', 'last'));
      // Its key is free again.
      await kept.deal('new one', { [kept.f.code]: 'S-1' });
      // The ordinary type beside it, in the shared table and its index.
      expect(await kept.field(keep.note as string, kept.f.text)).toBe('deleted');
      expect(await kept.indexed([keep.note as string])).toEqual([]);
    },
    CASE_MS,
  );

  it('one that comes back is live in its own table, with its links, unique keys, search row and files', async () => {
    const id = keep.back as string;
    expect(own.get(id)).toMatchObject({ deleted_at: null });
    expect(await kept.field(id, kept.f.name)).toBe('back');
    expect(await kept.field(id, kept.f.toDeal)).toBe(keep.top);
    expect(await kept.sides(id)).toEqual({ links: 1, keys: 1, search: 1, files: 1 });
  });

  it('a record of a moved type deleted after the preview stays deleted without a question', async () => {
    for (const one of ['later', 'last']) {
      expect(own.get(keep[one] as string)).toMatchObject({ deleted_at: expect.any(String) });
      expect(await kept.field(keep[one] as string, kept.f.name)).toBe('deleted');
      expect(await kept.sides(keep[one] as string)).toMatchObject({ keys: 0, search: 0, files: 0 });
    }
  });

  it('the rows a move left behind are neither counted nor written: a restore leaves them and their index as they were', async () => {
    expect(await rawRows(kept.m, SHARED)).toEqual(leftBefore);
    expect(await kept.indexed([keep.old as string])).toEqual([keep.old]);
  });
});

describe('the delete rules between a moved type and an ordinary one', () => {
  it(
    'a delete rule is followed from a moved type to an ordinary one and back',
    async () => {
      const { deal, note, toDeal, toTwin, ofDeal } = chain.f;
      await chain.save(link.both as string, { [toTwin]: link.deal as string });
      await chain.save(link.once as string, { [toTwin]: null });
      await chain.save(link.leaves as string, { [toDeal]: null });
      await chain.remove(link.alone as string);
      // The rules of the other deal come first, so its name is on what both would delete.
      await chain.remove(link.back as string);
      await chain.rules(deal, link.back as string);
      await chain.remove(link.deal as string);
      await chain.rules(deal, link.deal as string);
      await chain.rules(note, link.note as string);
      await chain.rules(deal, link.second as string);
      await chain.jobs();
      expect(await chain.live(link)).toEqual(['ends', 'endsDeal', 'endsNote', 'leaves']);

      const dry = await preview(chain);
      const runId = await start(chain, dry, {
        keepDeleted: [link.deal as string],
        confirmDeleted: true,
      });
      // Its rules have not had their turn at the swap.
      await chain.remove(link.ends as string);
      const run = await done(runId);
      // The deal, its note, the deal of that, the note of that; the two of both; and the later one.
      expect(run.report).toMatchObject({ keptDeleted: 7, keptAlong: 5 });
      expect(await chain.live(link)).toEqual(['alone', 'back', 'endsDeal', 'endsNote', 'leaves']);

      await chain.jobs();
      // The rules end as they would have: over both types, and not the one that had moved away.
      expect(await chain.live(link)).toEqual(['alone', 'back', 'leaves']);
      expect(await chain.field(link.leaves as string, toDeal)).toBeNull();
      expect(await chain.field(link.alone as string, ofDeal)).toBeNull();
    },
    2 * CASE_MS,
  );

  it(
    'a later level of the rules that would reach a restored record of a moved type ends the run',
    async () => {
      await waiting.save(wait.away as string, { [waiting.f.toDeal]: null });
      const dry = await preview(waiting);
      await waiting.remove(wait.top as string);
      const run = await toEnd(await start(waiting, dry, {}));
      expect([run.state, run.errorCode, run.swappedAt]).toEqual([
        'failed',
        'delete_rules_waiting',
        null,
      ]);
      expect(run.report.notConfirmed).toEqual([`record:${wait.top}`]);
      expect(await waiting.live(wait)).toEqual(['away', 'child']);
    },
    CASE_MS,
  );
});

describe('the links of a deleted record of a moved type', () => {
  it(
    'are read as the store reads them: from the column, from the rest of the row, and from both',
    async () => {
      const base = dealType([{ key: 'was', type: 'text' }]);
      const m = await moverOf('dv', async () => base);
      await moveWhole(m);
      const target = newId();
      const reference = (key: string) => ({
        ...{ id: newId(), key, type: 'reference' as const, targetTypeId: base.id },
      });
      const [filling, bare] = [reference('filling'), reference('bare')];
      const was = { ...reference('was'), id: fieldId(base, 'was') };
      const fields = base.fields.map((f) => (f.id === was.id ? was : f));
      const make = async (type: RecordTypeDef, field: string) => {
        m.schema = { types: [type] };
        m.store = storeOf(m);
        return (await m.store.create(type.id, { values: { [field]: target } })).id;
      };
      const parent = fieldId(base, 'parent');
      // Before `filling` has a column, and after.
      const withFilling = { ...base, fields: [...fields, filling] };
      const first = await make(withFilling, filling.id);
      m.type = withFilling;
      await requestFields(moving(m), { types: [withFilling] });
      await withConn('migrator', 'platform', (c) =>
        c.query(
          'update platform.record_type_moves set ddl_pending = true where tenant_id = $1::uuid',
          [m.tenantId],
        ),
      );
      await runPhase(m);
      // Its backfill has begun and passed no record yet.
      await inChange(m, (tx) =>
        tx.query(
          `update tenant.record_type_columns set state = 'filling'
            where tenant_id = $1::uuid and type_id = $2::uuid and field_id = $3::uuid`,
          [m.tenantId, base.id, filling.id],
        ),
      );
      const whole = { ...withFilling, fields: [...withFilling.fields, bare] };
      const ids = {
        column: await make(whole, parent),
        before: first,
        after: await make(whole, filling.id),
        otherKind: await make(whole, was.id),
        noColumn: await make(whole, bare.id),
      };
      expect(await placementOf(m)).toMatchObject({ state: 'moved' });
      const rows = new Map((await rawRows(m, m.table)).map((r) => [r.id, r]));
      const extra = (id: string) => Object.keys(rows.get(id)?.extra as object);
      expect(Object.values(ids).map(extra)).toEqual([
        [],
        [filling.id],
        [filling.id],
        [was.id],
        [bare.id],
      ]);
      // The other half of a field that is being filled: a value that only its column has.
      await onTenant(m.tenantId, (q) =>
        q(
          `update tenant."${m.table}" set extra = '{}'
            where tenant_id = $1::uuid and id = $2::uuid`,
          [m.tenantId, ids.after],
        ),
      );
      for (const [name, id] of Object.entries(ids)) {
        const field = { column: parent, otherKind: was.id, noColumn: bare.id }[name] ?? filling.id;
        expect((await m.store.get(base.id, id))?.values[field], name).toBe(target);
        await m.store.remove(base.id, id, { expectedVersion: 1 });
      }
      const known = await knownDeletions(
        getTenantDb(m.tenantId, 'admin'),
        {
          tenantId: m.tenantId,
          at: new Date(Date.now() - 60_000),
          options: { keepDeleted: 'all' },
        },
        {},
        [parent, filling.id, was.id, bare.id],
      );
      const held = [...known.details].map(([key, { held }]) => [key.split('/').at(-1), held]);
      expect(Object.fromEntries(held)).toEqual(
        Object.fromEntries(Object.values(ids).map((id) => [id, [target]])),
      );
    },
    CASE_MS,
  );
});

describe('the work under the lock of the swap', () => {
  /** Rows every step of the plan looked at, those it threw away too. */
  const looked = (node: Record<string, unknown>): number => {
    const n = (key: string) => Number(node[key]) || 0;
    const own =
      n('Actual Loops') *
      (n('Actual Rows') + n('Rows Removed by Filter') + n('Rows Removed by Join Filter'));
    return ((node.Plans ?? []) as Record<string, unknown>[]).reduce(
      (sum, p) => sum + looked(p),
      own,
    );
  };

  it(
    'goes from the deletions of a moved type: only the statement that finds them looks through its table',
    async () => {
      const COUNT = 4_000;
      const p = await Place.make('dl');
      const { deal, name, toDeal } = p.f;
      const rows = Array.from({ length: COUNT }, (_, i) => ({ values: { [name]: `record ${i}` } }));
      await insertRawRecords(p.m.db, deal, rows, p.m.schema);
      const top = await p.deal('top');
      const child = await p.deal('child', { [toDeal]: top });
      const pointing = await p.deal('pointing', { [toDeal]: top });
      await moveWhole(p.m);
      await p.remove(child);
      await p.remove(top);
      const texts: [boolean, number][] = [];
      const kept = await getTenantDb(p.m.tenantId, 'admin').read((tx) =>
        deletedToKeep(
          {
            tenantId: tx.tenantId,
            query: async (text: string, params?: readonly unknown[]) => {
              const [plan] = await tx.query(
                `explain (analyze, timing off, format json) ${text}`,
                params,
              );
              const [root] = (plan?.['QUERY PLAN'] ?? []) as { Plan: Record<string, unknown> }[];
              texts.push([text.includes('r.xmin'), looked(root?.Plan ?? {})]);
              return tx.query(text, params);
            },
          } as never,
          {
            tenantId: tx.tenantId,
            at: new Date(Date.now() - 60_000),
            options: { keepDeleted: 'all' },
          },
          SHARED,
          {},
          [toDeal],
          null,
        ),
      );
      expect([...kept.ids].sort()).toEqual([top, child].sort());
      expect(kept.pending).toEqual(new Map([[top, [pointing]]]));
      // One a table finds them; the details, the history, the jobs under way and the links follow.
      expect(texts.filter(([finds]) => finds)).toHaveLength(2);
      const others = texts.filter(([finds]) => !finds).map(([, n]) => n);
      expect(others.length).toBeGreaterThanOrEqual(4);
      expect(Math.max(...others)).toBeLessThan(COUNT / 10);
    },
    CASE_MS,
  );
});
