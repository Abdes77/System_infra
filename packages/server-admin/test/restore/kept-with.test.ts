// What stays deleted with a kept deletion (docs/DECISIONS.md F12-6, F12-18; findings L4-6): the
// records its delete rules deleted, over several levels; and what a restored record that still points
// at a kept deletion becomes: its pointer is emptied by the job of the delete rules, it is never
// deleted for it. One capture (tag `admin-restore-with`), one dry run, one real run, then the
// worker's turn.
import { commitVersion } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { testRecordPlacement } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { applyDeleteRules, createRecordStore, type RecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { sampleSchema } from '@erp/records/testing';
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

const kit = restoreKit('admin-restore-with');
const HOOK_MS = 120_000;
const CASE_MS = 180_000;
const FIELDS = { cascade: newId(), clear: newId(), block: newId() };
const base = sampleSchema();
const JSON_TYPE = base.types.find((t) => t.key === 'sample_json') as (typeof base.types)[number];
const model = JSON_TYPE.fields.find(
  (f) => f.key === 'reference',
) as (typeof JSON_TYPE.fields)[number];
/** The sample type with one reference to itself per delete rule, its text in the value index. */
const schema = {
  ...base,
  types: base.types.map((t) =>
    t.id !== JSON_TYPE.id
      ? t
      : {
          ...t,
          fields: [
            ...t.fields.map((f) => (f.key === 'text' ? { ...f, indexed: true } : f)),
            ...(['cascade', 'clear', 'block'] as const).map((onDelete) => ({
              ...model,
              id: FIELDS[onDelete],
              key: `ref_${onDelete}`,
              targetTypeId: t.id,
              onDelete,
            })),
          ],
        },
  ),
} as typeof base;
const TYPE = JSON_TYPE.id;
const TEXT = JSON_TYPE.fields.find((f) => f.key === 'text')?.id as string;

let staff: RestoreStaff;
let t: RestoreTestTenant;
let store: RecordStore;
let at: Date;
let id: Record<string, string>;
let talk: RestoreTestTenant;
const RECORD = newId();
const comment = { kept: newId(), back: newId(), later: newId(), before: newId() };
const file = { taken: newId(), stays: newId() };
const comments = () =>
  onTenant(talk.tenantId, async (q) => {
    const rows = await q(
      `select id::text as id, body, deleted_at is not null as deleted from tenant.comments
        where tenant_id = $1::uuid`,
      [talk.tenantId],
    );
    return new Map(rows.map((r) => [r.id, [r.body, r.deleted]]));
  });
/** As `deleteComment` leaves it. */
const deleteComments = (...ids: string[]) =>
  onTenant(talk.tenantId, (q) =>
    q(
      `update tenant.comments set deleted_at = now(), body = '', mentions = '{}'
        where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [talk.tenantId, ids],
    ),
  );

let ahead = 0;
async function runToEnd(runId: string) {
  for (let n = 0; n < 20; n++) {
    ahead += 61_000;
    const offset = ahead;
    const res = await advanceRun(runId, {
      leaseOwner: newId(),
      now: () => new Date(Date.now() + offset),
      source: kit.source,
      objectStore: null,
      budgetMs: 20_000,
    });
    if (res.done || res.state === 'needs_command') break;
  }
  const run = await loadRestoreRun(runId);
  expect([run?.state, run?.errorCode]).toEqual(['done', null]);
  return run as NonNullable<typeof run>;
}
const make = async (text: string, refs: Record<string, string> = {}): Promise<string> =>
  (await store.create(TYPE, { values: { [TEXT]: text, ...refs } })).id;
const versionOf = async (record: string) => (await store.get(TYPE, record))?.version as number;
const remove = async (record: string) =>
  store.remove(TYPE, record, { expectedVersion: await versionOf(record) });
const point = async (record: string, field: string, to: string) =>
  store.update(TYPE, record, {
    expectedVersion: await versionOf(record),
    values: { [field]: to },
  });
/** What the job does for one deleted record. */
const rules = (record: string) =>
  applyDeleteRules(
    { db: getTenantDb(t.tenantId), schema },
    { typeId: TYPE, recordId: record, limit: 100 },
  );
const fieldOf = async (record: string, field: string) => {
  const row = await store.get(TYPE, record);
  return row === null ? 'deleted' : (row.values[field] ?? null);
};

beforeAll(async () => {
  await kit.cleanUp();
  [staff, t, talk] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('kw'),
    seedRestoreTenant('kt'),
  ]);
  await onTenant(talk.tenantId, async (q) => {
    for (const [name, one] of Object.entries(comment)) {
      await q(
        `insert into tenant.comments (tenant_id, id, type_id, record_id, author_id, body, mentions)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, array[$5::uuid])`,
        [talk.tenantId, one, TYPE, RECORD, talk.ownerId, name],
      );
    }
    for (const one of Object.values(file)) {
      await q(
        `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status,
           type_id, record_id, field_id, attached_at)
         values ($1::uuid, $2::uuid, 'upload', 'a.txt', 'text/plain', 1, 'clean', $3::uuid,
           $4::uuid, $5::uuid, now())`,
        [talk.tenantId, one, TYPE, RECORD, TEXT],
      );
    }
  });
  await deleteComments(comment.before);
  store = createRecordStore({
    db: getTenantDb(t.tenantId),
    schema,
    policy: systemPolicy(),
    actor: { userId: t.ownerId, staffId: null, requestId: newId() },
  });
  // The same type and links as the tenant's published configuration, which the swap reads.
  const en = (text: string) => ({ en: text });
  const objects = [
    {
      id: TYPE,
      kind: 'record_type',
      key: 'x_sample',
      rev: 1,
      body: { name: en('Sample'), pluralName: en('Samples'), storage: 'json' },
    },
    ...Object.entries(FIELDS).map(([onDelete, field]) => ({
      id: field,
      kind: 'field',
      key: `x_${onDelete}`,
      rev: 1,
      body: {
        typeId: TYPE,
        type: 'reference',
        name: en(onDelete),
        order: 1,
        targetTypeId: TYPE,
        onDelete,
      },
    })),
  ];
  await commitVersion(
    getTenantDb(t.tenantId),
    { userId: t.ownerId, staffId: null, requestId: newId() },
    {
      source: 'provision',
      expectedVersion: null,
      pins: [],
      doc: { schemaVersion: 1, objects },
    } as unknown as Parameters<typeof commitVersion>[2],
  );
  const { cascade, clear, block } = FIELDS;
  const kept = await make('kept');
  const back = await make('back');
  const later = await make('later');
  const child = await make('child', { [cascade]: kept });
  const backChild = await make('back child', { [cascade]: back });
  id = {
    kept,
    back,
    later,
    child,
    backChild,
    grandchild: await make('grandchild', { [cascade]: child }),
    alone: await make('alone', { [cascade]: kept }),
    moved: await make('moved', { [cascade]: kept }),
    cleared: await make('cleared', { [clear]: kept }),
    blocked: await make('blocked', { [block]: kept }),
    elsewhere: await make('elsewhere', { [clear]: back }),
    laterChild: await make('later child', { [cascade]: later }),
    laterMoved: await make('later moved', { [cascade]: later }),
  };
  const now = Date.now();
  at = new Date(now - 150_000);
  await kit.capture(new Date(now - 180_000));

  await deleteComments(comment.kept, comment.back);
  await onTenant(talk.tenantId, (q) =>
    q(
      `update tenant.file_objects set detached_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [talk.tenantId, file.taken],
    ),
  );

  // Deleted by itself, and two that point elsewhere since: none of them went with the kept record.
  await remove(id.alone as string);
  await point(id.moved as string, cascade, back);
  await point(id.moved as string, cascade, id.cleared as string);
  await point(id.blocked as string, block, id.cleared as string);
  await point(id.laterMoved as string, cascade, id.cleared as string);
  await remove(kept);
  await rules(kept);
  await rules(child);
  await remove(back);
  await rules(back);
  expect(await fieldOf(id.grandchild as string, TEXT)).toBe('deleted');
  expect(await fieldOf(id.cleared as string, clear)).toBeNull();
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('a record that stays deleted', () => {
  it(
    'keeps deleted what went with it, and nothing points at it afterwards',
    async () => {
      const dryId = await requestRun(
        { tenantId: t.tenantId, at: at.toISOString(), reason: 'kept with test' },
        staff.actor(),
        { source: kit.source },
      );
      const dry = await runToEnd(dryId.runId);
      expect((dry.report.deleted as { ids: string[] }).ids).toEqual(
        [id.kept, id.child, id.grandchild, id.alone, id.back, id.backChild].sort(),
      );
      const { runId } = await requestRun(
        {
          previewRunId: dry.id,
          confirmSubdomain: t.subdomain,
          keepDeleted: [id.kept as string],
          confirmDeleted: true,
        },
        staff.actor(),
        { source: kit.source },
      );
      // Deleted after the preview, and its delete rules did not have their turn yet.
      await remove(id.later as string);
      const run = await runToEnd(runId);
      // The kept one, its child and grandchild, and the later one.
      expect(run.report).toMatchObject({ keptDeleted: 4, keptAlong: 2 });

      for (const name of ['kept', 'child', 'grandchild', 'later']) {
        expect([name, await fieldOf(id[name] as string, TEXT)]).toEqual([name, 'deleted']);
      }
      expect(await fieldOf(id.backChild as string, FIELDS.cascade)).toBe(id.back);
      expect(await fieldOf(id.elsewhere as string, FIELDS.clear)).toBe(id.back);

      const index = await getTenantDb(t.tenantId).read(async (tx) =>
        tx.storage.records === 'split' ? 'record_index_v2' : 'record_index',
      );
      const indexed = await onTenant(t.tenantId, (q) =>
        q(
          `select distinct record_id::text as id from tenant.${index}
            where tenant_id = $1::uuid and record_id = any($2::uuid[])`,
          [t.tenantId, [id.kept, id.child, id.back]],
        ),
      );
      // A type with a table of its own has no entries there (`pnpm test:moved`): its columns answer.
      expect(indexed.map((r) => r.id)).toEqual(testRecordPlacement() === 'moved' ? [] : [id.back]);
      // Wherever its values are looked up, only the one that came back is found.
      const found = await store.list({
        typeId: TYPE,
        filter: {
          v: 1,
          root: {
            op: 'in',
            left: { field: TEXT },
            right: ['kept', 'child', 'back'].map((value) => ({ value })),
          },
        },
      });
      expect(found.rows.map((r) => r.id)).toEqual([id.back]);

      registerRecordJobs({ links: { schemaOf: async () => schema } });
      await runJobsUntilIdle({ tenantIds: [t.tenantId] });
      // Restored records that pointed at it stay, without the pointer.
      expect(await fieldOf(id.alone as string, FIELDS.cascade)).toBeNull();
      expect(await fieldOf(id.moved as string, FIELDS.cascade)).toBeNull();
      expect(await fieldOf(id.cleared as string, FIELDS.clear)).toBeNull();
      expect(await fieldOf(id.blocked as string, FIELDS.block)).toBeNull();
      // The later delete ends as it would have: what still pointed at it goes, the other does not.
      expect(await fieldOf(id.laterChild as string, TEXT)).toBe('deleted');
      expect(await fieldOf(id.laterMoved as string, FIELDS.cascade)).toBeNull();
      const links = await onTenant(t.tenantId, (q) =>
        q(
          `select from_record_id::text as id from tenant.record_links
            where tenant_id = $1::uuid and to_record_id = any($2::uuid[])`,
          [t.tenantId, [id.kept, id.child, id.later]],
        ),
      );
      expect(links).toEqual([]);
    },
    CASE_MS,
  );
});

describe('a deleted comment and a file taken off a record', () => {
  it(
    'are named by the preview; a comment stays deleted when the start or nobody says otherwise',
    async () => {
      const asked = await requestRun(
        { tenantId: talk.tenantId, at: at.toISOString(), reason: 'kept with test' },
        staff.actor(),
        { source: kit.source },
      );
      const dry = await runToEnd(asked.runId);
      expect(dry.report.deleted).toMatchObject({
        total: 0,
        comments: { total: 2, ids: [comment.kept, comment.back].sort(), complete: true },
        files: { total: 1, ids: [file.taken], complete: true },
      });
      const start = (choice: object) =>
        requestRun(
          { previewRunId: dry.id, confirmSubdomain: talk.subdomain, ...choice },
          staff.actor(),
          { source: kit.source },
        );
      // A file cannot be kept off its record, so `all` does not answer for it.
      for (const choice of [{}, { keepDeleted: [comment.kept] }, { keepDeleted: 'all' }]) {
        await expect(start(choice)).rejects.toMatchObject({ code: 'deleted_review_required' });
      }
      await expect(
        start({ keepDeleted: [file.taken], confirmDeleted: true }),
      ).rejects.toMatchObject({ code: 'keep_deleted_unknown' });
      const { runId } = await start({ keepDeleted: [comment.kept], confirmDeleted: true });
      await deleteComments(comment.later);
      const run = await runToEnd(runId);
      expect(run.report).toMatchObject({ keptDeleted: 0, keptComments: 2 });
      expect(await comments()).toEqual(
        new Map([
          [comment.kept, ['', true]],
          [comment.later, ['', true]],
          [comment.before, ['', true]],
          [comment.back, ['back', false]],
        ]),
      );
    },
    CASE_MS,
  );
});
