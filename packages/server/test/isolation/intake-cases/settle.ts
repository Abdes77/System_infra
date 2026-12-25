// Case 8 of docs/design/part-40-core.md section 6 at the end of a run (section 5.4, "One end for
// every run"): settling asks the history of the records what each row of the ledger became, and a
// person who used the command id of such a row for a write of their own must not make it answer
// "written": the import would then hold a link to a record it never made, and undo would delete it.
//
// No procedure settles, so this file calls `settleRun` itself, the one function of
// `packages/server/src/intake/` a file of cases imports. The person writes through the API and is
// the owner of the project, who knows its ids best. Each test settles a row the import did write
// in the same call: were nothing taken for written, a refused row would prove nothing.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { expect, it } from 'vitest';
import { settleRun } from '../../../src/intake/settle.ts';
import { seedWorkflowRows } from '../world.ts';
import { type At, call, type IntakeWorld, okOf, resetIntake, sqlOf, TEST_MS } from './support.ts';

const actor = { userId: null, staffId: null, requestId: 'k1-intake-settle' };

interface Row {
  key: string;
  commandId: string;
  recordId: string;
}
let seq = 0;

/** A row of the ledger as the load leaves it; `open` is not handed over, `handed` is with an import. */
async function hand(
  s: IntakeWorld,
  row: { recordId?: string; typeId?: string; state?: 'open' | 'handed' },
): Promise<Row> {
  const { ids } = s.w.a;
  seq += 1;
  const made = { key: `i:9${seq}`, commandId: newId(), recordId: row.recordId ?? newId() };
  const state = row.state ?? 'handed';
  await seedWorkflowRows(ids.tenantId, [
    {
      table: 'intake_writes',
      values: {
        command_id: made.commandId,
        run_id: ids.intakeRunId,
        seq: seq + 100,
        // An import that is gone: over, whatever it did.
        import_id: state === 'open' ? null : newId(),
        line: state === 'open' ? null : 0,
        type_id: row.typeId ?? ids.sharedTypeId,
        record_id: made.recordId,
        source_object: ids.intakeObjectKey,
        source_key: made.key,
        state,
        action: null,
        written_version: null,
      },
    },
  ]);
  return made;
}

/** A record of the shared type written through the API with this command id. */
async function create(s: IntakeWorld, id: string, commandId: string): Promise<void> {
  const { sharedTypeId: typeId, nameFieldId } = s.w.a.ids;
  const answer = await call(s, s.owner, 'records.create', {
    typeId,
    id,
    values: { [nameFieldId]: `Person ${id.slice(-6)}` },
    commandId,
  });
  expect(okOf(answer, 'create')).toMatchObject({ id, version: 1 });
}
async function update(s: IntakeWorld, id: string, from: number, commandId: string): Promise<void> {
  const { sharedTypeId: typeId, nameFieldId } = s.w.a.ids;
  const answer = await call(s, s.owner, 'records.update', {
    typeId,
    id,
    expectedVersion: from,
    values: { [nameFieldId]: `Changed ${newId().slice(-8)}` },
    commandId,
  });
  expect(okOf(answer, 'update')).toMatchObject({ id, version: from + 1 });
}
/** The command log forgets an id, as it does after 14 days. */
async function forget(s: IntakeWorld, commandId: string): Promise<void> {
  const gone = await sqlOf(
    s.w.a.ids.tenantId,
    'delete from tenant.command_log where command_id = $1::uuid returning 1 as gone',
    [commandId],
  );
  expect(gone, 'the id was in the command log').toHaveLength(1);
}

/** What the ledger and the links say about a row: `[state, version, linked record]`. */
async function ended(s: IntakeWorld, row: Row): Promise<unknown[]> {
  const [found] = await sqlOf(
    s.w.a.ids.tenantId,
    `select w.state, w.written_version as version, l.record_id::text as linked
       from tenant.intake_writes w
       left join tenant.intake_links l on l.source_object = w.source_object
        and l.source_key = w.source_key
      where w.command_id = $1::uuid`,
    [row.commandId],
  );
  return [found?.state, found?.version, found?.linked];
}
const REFUSED = ['refused', null, null];

async function start(at: At): Promise<{ s: IntakeWorld; imported: Row }> {
  const s = at();
  await resetIntake(s);
  // The row the world is seeded with is not of these cases.
  await sqlOf(
    s.w.a.ids.tenantId,
    'delete from tenant.intake_writes where tenant_id = $1::uuid and run_id = $2::uuid',
    [s.w.a.ids.tenantId, s.w.a.ids.intakeRunId],
  );
  const imported = await hand(s, {});
  await create(s, imported.recordId, imported.commandId);
  return { s, imported };
}
const settle = (s: IntakeWorld) =>
  settleRun(getTenantDb(s.w.a.ids.tenantId), actor, s.w.a.ids.intakeRunId);

export function cases(at: At): void {
  it(
    "TIMPS1 case 8: a person's write with a ledger row's id on another record or type is not the import's, before the hand-over too",
    async () => {
      const { s, imported } = await start(at);
      const rows: Row[] = [];
      for (const state of ['open', 'handed'] as const) {
        // On another record, by a create and by an update of a record of the import.
        const created = await hand(s, { state });
        await create(s, newId(), created.commandId);
        const updated = await hand(s, { state });
        await update(s, imported.recordId, rows.length === 0 ? 1 : 2, updated.commandId);
        // On another type: the very record id of the row, which names a type the record is not of.
        const typed = await hand(s, { state, typeId: s.w.a.ids.typeId });
        await create(s, typed.recordId, typed.commandId);
        rows.push(created, updated, typed);
      }
      expect(await settle(s)).toEqual({ done: true, written: 1, refused: rows.length });
      for (const row of rows) expect(await ended(s, row)).toEqual(REFUSED);
      expect(await ended(s, imported)).toEqual(['written', 1, imported.recordId]);
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 8: nor once the command log has forgotten the id, and a row keeps the version the import wrote',
    async () => {
      const { s, imported } = await start(at);
      const rows = [await hand(s, { state: 'open' }), await hand(s, {})];
      for (const row of rows) {
        await create(s, newId(), row.commandId);
        await forget(s, row.commandId);
      }
      // The hardest one: the import's own record again, with the id the import used for it.
      await forget(s, imported.commandId);
      await update(s, imported.recordId, 1, imported.commandId);
      await forget(s, imported.commandId);
      expect(await settle(s)).toEqual({ done: true, written: 1, refused: rows.length });
      for (const row of rows) expect(await ended(s, row)).toEqual(REFUSED);
      expect(await ended(s, imported)).toEqual(['written', 1, imported.recordId]);
    },
    TEST_MS,
  );

  it(
    "TIMPS1 case 8: a write in another workspace with the same type, record and command id is not the import's",
    async () => {
      const { s, imported } = await start(at);
      const row = await hand(s, {});
      // The other workspace's history holds exactly this write.
      await seedWorkflowRows(s.w.b.ids.tenantId, [
        {
          table: 'record_versions',
          values: {
            type_id: s.w.a.ids.sharedTypeId,
            record_id: row.recordId,
            version: 1,
            action: 'create',
            command_id: row.commandId,
          },
        },
      ]);
      expect(await settle(s)).toEqual({ done: true, written: 1, refused: 1 });
      expect(await ended(s, row)).toEqual(REFUSED);
      expect(await ended(s, imported)).toEqual(['written', 1, imported.recordId]);
    },
    TEST_MS,
  );
}
