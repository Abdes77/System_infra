// Isolation entries of the record jobs (packages/server/src/jobs/record-jobs.ts; see README.md).
// `records.commands.sweep` runs from its daily schedule without an event; here it is started by
// the event `job.records.commands.sweep` of tenant A, once with A's ids and once each naming B's
// and C's. The job reads nothing of the event: it sweeps the command log of the tenant it runs
// for, so B's and C's rows must stay as they are.
//
// `records.links.apply` takes `record.deleted { typeId, id }` (or `{ typeId, recordId }`): here
// events of tenant A naming A's records of the shared type, and the same events with each id
// swapped on its own (B's record with A's type, B's own type with A's record, both, the
// `recordId` form) and C's ids. B's shared type has the same id as A's, so B's record ids are the
// only thing that differs there. The job applies the delete rules only to a deleted record of the
// tenant it runs for and writes only through `getTenantDb` of that tenant, so B's and C's rows
// stay as they are. (A delete of A that the job really carries out, next to the same events naming
// B's deleted record, is `T03 attack 7` in `../isolation/part-03.test.ts`.)
//
// `records.unique.build` is started by `enqueueJob` after a publish, so by the event
// `job.records.unique.build { fieldId }`: here A's unique field (the world's `x_code`, a real
// build), a field of A that is not unique, and the same naming B's own field, B's unique field
// (the same id as A's) and C's ids. The job reads the state row and keys of the field in the
// tenant it runs for only.
//
// `records.number.fill` is started by `enqueueJob` after a publish, so by the event
// `job.records.number.fill { fieldId }`: here A's numbered field (the world's `x_number`), a field
// of A that is not numbered, and the same naming B's own field, B's numbered field (the same id
// as A's) and C's ids. The job numbers the records of the tenant it runs for and takes the counter
// row of that tenant only (the primary key of the counters starts with the tenant id), so B's and
// C's rows stay as they are.
//
// `records.fields.reconcile` takes `config.published { version, source }` of tenant A, which every
// publish, rollback and upgrade emits: here A's version, and the same event naming B's version
// (B has versions A does not have) and C's ids. The job reads no id of the event: it compares the
// published schema of the tenant it runs for with that tenant's state rows, so B's and C's rows
// stay as they are.
//
// `records.counts` (packages/server/src/jobs/records-counts.ts) is started by the topic
// `job.records.counts` (what `jobEvent`/`enqueueJob` write); its schedule runs the same
// handler. Its run for A counts A's records only and writes A's `tenant.record_counts` only: what
// it produced is A's table, which holds B's own type id when B's records were read, and whose
// counts must equal A's live records counted apart (so B's records of the type with the same id
// in every tenant would show as a wrong count).
//
// `records.index.fill` is started by `config.published`. `prepare` first publishes A's own field
// flagged `indexed`, so a run for A has an effect: the field's state row (the 60-second rule then
// holds the fill, so a run ends `again`). Its run for A reads A's published schema only (the
// payload is not read): the events naming B's version (a version A does not have) and C's tenant
// start runs for A all the same. A run that loaded B's version or another tenant's schema would
// fail or leave A without its own field's state row; one that wrote through B's or C's handle
// would change B or C. `produced` returns A's state rows and entries: A's own field must have its
// row, every row must name a type of A's own published schema, and every entry of A a record of A.
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { typedTable } from '@erp/records/model';
import { recordTablesOf } from '@erp/records/testing';
import { defaultSchemaOf } from '../../src/usage-sweep.ts';
import type { JobInputs } from './types.ts';

/** Plain SQL as the migrator with tenant `tenantId` set; read only. */
function asMigrator(tenantId: string, text: string, params: unknown[] = []) {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      return await c.query(text, params);
    } finally {
      await c.query('rollback');
    }
  });
}

export const jobs: JobInputs = {
  'records.commands.sweep': {
    events: ({ a, b, c }) => [
      { topic: 'job.records.commands.sweep', payload: { tenantId: a.tenantId } },
      { topic: 'job.records.commands.sweep', payload: { tenantId: b.tenantId } },
      { topic: 'job.records.commands.sweep', payload: { tenantId: c.tenantId } },
    ],
  },
  'records.links.apply': {
    events: ({ a, b, c }) => [
      { topic: 'record.deleted', payload: { typeId: a.sharedTypeId, id: a.recordId, version: 2 } },
      {
        topic: 'record.deleted',
        payload: { typeId: a.sharedTypeId, id: a.spareRecordId, version: 2 },
      },
      { topic: 'record.deleted', payload: { typeId: b.sharedTypeId, id: b.recordId, version: 2 } },
      {
        topic: 'record.deleted',
        payload: { typeId: b.sharedTypeId, id: b.spareRecordId, version: 2 },
      },
      {
        topic: 'record.deleted',
        payload: { typeId: a.sharedTypeId, recordId: b.recordId, version: 2 },
      },
      { topic: 'record.deleted', payload: { typeId: b.typeId, id: a.recordId, version: 2 } },
      { topic: 'record.deleted', payload: { typeId: b.typeId, id: b.spareRecordId, version: 2 } },
      { topic: 'record.deleted', payload: { typeId: c.tenantId, id: c.ownerId, version: 2 } },
    ],
  },
  'records.unique.build': {
    events: ({ a, b, c }) => [
      { topic: 'job.records.unique.build', payload: { fieldId: a.uniqueFieldId } },
      { topic: 'job.records.unique.build', payload: { fieldId: a.fieldId } },
      { topic: 'job.records.unique.build', payload: { fieldId: b.fieldId } },
      { topic: 'job.records.unique.build', payload: { fieldId: b.uniqueFieldId } },
      { topic: 'job.records.unique.build', payload: { fieldId: c.ownerId } },
    ],
  },
  'records.number.fill': {
    events: ({ a, b, c }) => [
      { topic: 'job.records.number.fill', payload: { fieldId: a.numberFieldId } },
      { topic: 'job.records.number.fill', payload: { fieldId: a.nameFieldId } },
      { topic: 'job.records.number.fill', payload: { fieldId: b.fieldId } },
      { topic: 'job.records.number.fill', payload: { fieldId: b.numberFieldId } },
      { topic: 'job.records.number.fill', payload: { fieldId: c.ownerId } },
    ],
  },
  'records.fields.reconcile': {
    events: ({ a, b, c }) => [
      { topic: 'config.published', payload: { version: a.version, source: 'publish' } },
      { topic: 'config.published', payload: { version: b.version, source: 'rollback' } },
      { topic: 'config.published', payload: { version: b.latestVersion, source: 'upgrade' } },
      { topic: 'config.published', payload: { version: 1, source: c.tenantId } },
    ],
  },
  'records.counts': {
    events: ({ b, c }) => [
      { topic: 'job.records.counts', payload: {} },
      { topic: 'job.records.counts', payload: { tenantId: c.tenantId } },
      // Last, so what a run of it wrote is what the case reads afterwards.
      { topic: 'job.records.counts', payload: { tenantId: b.tenantId, typeId: b.typeId } },
    ],
    produced: async ({ a }) => {
      const rows = await asMigrator(
        a.tenantId,
        `select tenant_id::text as tenant_id, type_id::text as type_id,
                live_count::text as live_count
           from tenant.record_counts order by type_id`,
      );
      const { records } = await recordTablesOf(getTenantDb(a.tenantId));
      const own = await asMigrator(
        a.tenantId,
        `select type_id::text as type_id, count(*)::text as live_count
           from ${records} where tenant_id = $1::uuid and deleted_at is null
          group by type_id order by type_id`,
        [a.tenantId],
      );
      const written = rows.map((r) => `${r.type_id}:${r.live_count}`);
      const counted = own.map((r) => `${r.type_id}:${r.live_count}`);
      if (JSON.stringify(written) !== JSON.stringify(counted)) {
        throw new Error(
          `A's record_counts (${written.join(', ')}) are not A's live records (${counted.join(', ')})`,
        );
      }
      if (rows.length === 0 || rows.some((r) => r.tenant_id !== a.tenantId)) {
        throw new Error("A's record_counts hold no row, or a row of another tenant");
      }
      return rows;
    },
  },
  'records.index.fill': {
    prepare: async ({ a }) => {
      const db = getTenantDb(a.tenantId);
      const actor = { userId: null, staffId: null, requestId: 'k1-records-index-fill' };
      const draft = await getDraft(db);
      const field = draft?.doc.objects.find((o) => o.id === a.fieldId);
      if (!draft || !field)
        throw new Error("records.index.fill: A's own field is not in the draft");
      const after = await applyDraftOps(db, actor, {
        expectedRev: draft.rev,
        ops: [{ op: 'update', id: field.id, body: { ...field.body, indexed: true } }],
      });
      await publish(db, actor, { baseVersion: after.baseVersion, expectedRev: after.rev });
    },
    // The state row is new, so the 60-second rule holds the fill: a run asks to run again later.
    outcomes: ['done', 'again'],
    events: ({ a, b, c }) => [
      { topic: 'config.published', payload: { version: a.version, source: 'publish' } },
      { topic: 'config.published', payload: { version: b.version, source: 'publish' } },
      {
        topic: 'config.published',
        payload: { version: 1, source: 'publish', tenantId: c.tenantId },
      },
    ],
    produced: async ({ a }) => {
      const fields = await asMigrator(
        a.tenantId,
        `select tenant_id::text as tenant_id, type_id::text as type_id,
                field_id::text as field_id, ready
           from tenant.record_index_fields order by type_id, field_id`,
      );
      const { records, index } = await recordTablesOf(getTenantDb(a.tenantId));
      const schema = await defaultSchemaOf(a.tenantId);
      // The one record table, and each table of a type that has one of its own (the ledger's).
      const typed = schema.types
        .filter((t) => t.storage !== 'json')
        .map((t) => {
          const found = typedTable(t.table ?? '');
          if (!found) throw new Error('a type is on a table the registry does not know');
          return `select tenant_id, type_id, id from tenant."${found.table}"`;
        });
      const all = [`select tenant_id, type_id, id from ${records}`, ...typed].join(' union all ');
      const entries = await asMigrator(
        a.tenantId,
        `select i.tenant_id::text as tenant_id, i.type_id::text as type_id,
                i.field_id::text as field_id, count(*)::text as n,
                count(*) filter (where not exists (
                  select 1 from (${all}) r
                   where r.tenant_id = i.tenant_id and r.type_id = i.type_id
                     and r.id = i.record_id))::text as orphans
           from ${index} i group by 1, 2, 3 order by 2, 3`,
      );
      const ownTypes = new Set(schema.types.map((t) => t.id));
      if (!fields.some((f) => f.type_id === a.typeId && f.field_id === a.fieldId)) {
        throw new Error("A's own flagged field has no state row: no run for A ensured A's schema");
      }
      if (fields.some((f) => f.tenant_id !== a.tenantId || !ownTypes.has(String(f.type_id)))) {
        throw new Error("A's record_index_fields hold a row of another tenant's type");
      }
      if (entries.some((e) => e.tenant_id !== a.tenantId || e.orphans !== '0')) {
        throw new Error("A's index holds an entry of a record that is not A's");
      }
      return { fields, entries };
    },
  },
};
