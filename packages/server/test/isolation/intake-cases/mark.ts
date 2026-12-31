// Cases 8 and 9 of docs/design/part-40-core.md section 6 (decision C5), seen from outside: a
// published workflow on the creation and the change of a record, the ledger of an import, and
// records written through `records.create` and `records.update`. The import's own write is quiet;
// every other write starts the workflow, whatever command id it carries and wherever it is from.
//
// The ledger rows are plain SQL, what the load of TIMPS will write. Each test makes the
// import's own write too and looks at it first: were nothing quiet, a loud write would prove
// nothing. The person who writes is the owner of the project, who knows its ids best.
import { applyDraftOps, getDraft, listVersions, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import { runtimeReader } from '../../../src/middleware/tenant-state.ts';
import { setStepRuntime, setTriggerRuntime } from '../../../src/workflows/testing.ts';
import { seedWorkflowRows } from '../world.ts';
import {
  type At,
  call,
  forgetEvents,
  type IntakeWorld,
  okOf,
  resetIntake,
  runJobs,
  sqlOf,
  TEST_MS,
} from './support.ts';

const seedActor = { userId: null, staffId: null, requestId: 'k1-intake-mark' };
const WORKFLOW = newId();

const workflowOp = (id: string, typeId: string, enabled: boolean) => {
  const step = newId();
  return {
    op: 'add' as const,
    object: {
      id,
      kind: 'workflow' as const,
      key: `x_intake_${id.slice(-8)}`,
      body: {
        name: { en: 'Intake noise' },
        enabled,
        trigger: { kind: 'record', typeId, on: ['created', 'updated'] },
        runAs: { kind: 'trigger' },
        start: step,
        steps: [{ id: step, type: 'condition', when: { formula: '1 = 1' } }],
      },
    },
  };
};

/** The workflow published in A, and a draft open again, as the world has one. */
async function publishWorkflow(s: IntakeWorld): Promise<void> {
  const { db, ids } = s.w.a;
  const add = async (id: string, enabled: boolean) =>
    applyDraftOps(db, seedActor, {
      expectedRev: (await getDraft(db))?.rev ?? 0,
      ops: [workflowOp(id, ids.sharedTypeId, enabled)] as never,
    });
  const view = await add(WORKFLOW, true);
  const versions = await listVersions(db);
  await publish(db, seedActor, {
    baseVersion: Math.max(...versions.map((v) => v.version)),
    expectedRev: view.rev,
  });
  await add(newId(), false);
}

/** A row of the ledger; `state` and `version` as the load, then the settling, leave them. */
interface Handed {
  recordId: string;
  commandId?: string;
  typeId?: string;
  state?: string;
  version?: number | null;
  action?: string | null;
}
let seq = 0;

/** What the load writes before it hands a row over; answers the command id. */
async function hand(s: IntakeWorld, row: Handed, tenant = s.w.a.ids): Promise<string> {
  const commandId = row.commandId ?? newId();
  seq += 1;
  await seedWorkflowRows(tenant.tenantId, [
    {
      table: 'intake_writes',
      values: {
        command_id: commandId,
        run_id: tenant.intakeRunId,
        seq: seq + 100,
        type_id: row.typeId ?? tenant.sharedTypeId,
        record_id: row.recordId,
        source_object: tenant.intakeObjectKey,
        source_key: `i:${seq}`,
        state: row.state ?? 'handed',
        action: row.action ?? null,
        written_version: row.version ?? null,
      },
    },
  ]);
  return commandId;
}

/** What the settling writes after the record is written. */
const settle = (s: IntakeWorld, commandId: string, action: string, version: number) =>
  sqlOf(
    s.w.a.ids.tenantId,
    `update tenant.intake_writes set state = 'written', action = $2, written_version = $3
      where command_id = $1::uuid`,
    [commandId, action, version],
  );

const createCall = (s: IntakeWorld, id: string, commandId?: string) =>
  call(s, s.owner, 'records.create', {
    typeId: s.w.a.ids.sharedTypeId,
    id,
    values: { [s.w.a.ids.nameFieldId]: `Person ${id.slice(-6)}` },
    ...(commandId ? { commandId } : {}),
  });
/** Creates record `id`; its version, 1. */
const create = async (s: IntakeWorld, id: string, commandId?: string): Promise<string> => {
  const row = okOf<{ id: string; version: number }>(await createCall(s, id, commandId), 'create');
  expect(row).toMatchObject({ id, version: 1 });
  return id;
};
/** Changes record `id` from version `from` to the next. */
const update = async (s: IntakeWorld, id: string, from: number, commandId?: string) => {
  const row = okOf(
    await call(s, s.owner, 'records.update', {
      typeId: s.w.a.ids.sharedTypeId,
      id,
      expectedVersion: from,
      values: { [s.w.a.ids.nameFieldId]: `Changed ${newId().slice(-8)}` },
      ...(commandId ? { commandId } : {}),
    }),
    'update',
  );
  expect(row).toMatchObject({ id, version: from + 1 });
};

/** The versions of a record whose write started the workflow. */
const loud = async (s: IntakeWorld, recordId: string): Promise<number[]> =>
  (
    await sqlOf(
      s.w.a.ids.tenantId,
      `select record_version from tenant.workflow_runs
        where workflow_id = $1::uuid and record_id = $2::uuid order by record_version`,
      [WORKFLOW, recordId],
    )
  ).map((r) => Number(r.record_version));

/** The control: a record the import creates, with the id it handed over for it. */
async function importCreates(s: IntakeWorld): Promise<{ id: string; commandId: string }> {
  const id = newId();
  const commandId = await hand(s, { recordId: id });
  await create(s, id, commandId);
  return { id, commandId };
}

export function cases(at: At): void {
  beforeAll(async () => {
    resetJobs();
    registerServerJobs();
    // Readers of this file's own: the shared ones may know the configuration of before.
    setStepRuntime(runtimeReader());
    setTriggerRuntime(runtimeReader());
    await publishWorkflow(at());
  }, 60_000);
  afterAll(async () => {
    setStepRuntime(null);
    setTriggerRuntime(null);
    await closeJobsHarness();
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.failures where tenant_id = $1::uuid', [at().w.a.ids.tenantId]),
    );
    resetJobs();
  }, 30_000);

  const start = async (): Promise<IntakeWorld> => {
    const s = at();
    await resetIntake(s);
    await forgetEvents(s);
    return s;
  };

  it(
    "TIMPS1 case 8: only the import's own writes are quiet, not those of a person with or without a command id",
    async () => {
      const s = await start();
      const imported = await importCreates(s);
      await settle(s, imported.commandId, 'create', 1);
      await update(s, imported.id, 1, await hand(s, { recordId: imported.id }));
      const bare = await create(s, newId());
      await update(s, bare, 1);
      const own = await create(s, newId(), newId());
      await update(s, own, 1, newId());
      await runJobs(s);
      expect(await loud(s, imported.id), "the import's writes").toEqual([]);
      expect(await loud(s, bare), 'without a command id').toEqual([1, 2]);
      expect(await loud(s, own), 'with an id no ledger holds').toEqual([1, 2]);
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 8: an id the import refused, or has not handed over, hides nothing',
    async () => {
      const s = await start();
      const imported = await importCreates(s);
      const people: [string, string][] = [];
      for (const state of ['open', 'refused']) {
        const id = newId();
        await create(s, id, await hand(s, { recordId: id, state }));
        await update(s, id, 1, await hand(s, { recordId: id, state }));
        people.push([state, id]);
      }
      await runJobs(s);
      expect(await loud(s, imported.id), "the import's write").toEqual([]);
      for (const [state, id] of people) expect(await loud(s, id), state).toEqual([1, 2]);
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 8: an id handed over for another record, another type or another workspace hides nothing',
    async () => {
      const s = await start();
      const imported = await importCreates(s);
      const { ids } = s.w.a;
      const other = newId();
      await create(s, other, await hand(s, { recordId: newId() }));
      await update(s, other, 1, await hand(s, { recordId: imported.id }));
      const type = newId();
      await create(s, type, await hand(s, { recordId: type, typeId: ids.typeId }));
      await update(s, type, 1, await hand(s, { recordId: type, typeId: ids.typeId }));
      const elsewhere = newId();
      await create(s, elsewhere, await hand(s, { recordId: elsewhere }, s.w.b.ids));
      await runJobs(s);
      expect(await loud(s, imported.id), "the import's write").toEqual([]);
      expect(await loud(s, other), 'another record').toEqual([1, 2]);
      expect(await loud(s, type), 'another type').toEqual([1, 2]);
      expect(await loud(s, elsewhere), 'another workspace').toEqual([1]);
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 8: an id the import used writes nothing more while the command log knows it',
    async () => {
      const s = await start();
      const imported = await importCreates(s);
      await settle(s, imported.commandId, 'create', 1);
      const { sharedTypeId: typeId } = s.w.a.ids;
      const again = newId();
      // Sent again it is the first call repeated: the answer is the record that is there.
      const repeated = okOf(await createCall(s, again, imported.commandId), 'the id again');
      expect(repeated).toMatchObject({ id: imported.id, version: 1 });
      const changing = await call(s, s.owner, 'records.update', {
        typeId,
        id: imported.id,
        expectedVersion: 1,
        values: { [s.w.a.ids.nameFieldId]: 'Hidden change' },
        commandId: imported.commandId,
      });
      expect(changing.status, JSON.stringify(changing.data)).toBe(422);
      const written = await sqlOf(
        s.w.a.ids.tenantId,
        `select record_id::text as id, version from tenant.record_versions
          where record_id = any($1::uuid[])`,
        [[again, imported.id]],
      );
      expect(written).toEqual([{ id: imported.id, version: 1 }]);
      await runJobs(s);
      expect(await loud(s, imported.id), "the import's write").toEqual([]);
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 8: an id the import used hides nothing once the command log has forgotten it',
    async () => {
      const s = await start();
      const imported = await importCreates(s);
      await settle(s, imported.commandId, 'create', 1);
      const forget = async () => {
        const gone = await sqlOf(
          s.w.a.ids.tenantId,
          'delete from tenant.command_log where command_id = $1::uuid returning 1 as gone',
          [imported.commandId],
        );
        expect(gone, 'the id was in the command log').toHaveLength(1);
      };
      await forget();
      const other = await create(s, newId(), imported.commandId);
      await forget();
      // The hardest one: the very record of the ledger row, at a version the import did not write.
      await update(s, imported.id, 1, imported.commandId);
      await runJobs(s);
      expect(await loud(s, imported.id), "the import's version 1, the person's 2").toEqual([2]);
      expect(await loud(s, other), 'another record').toEqual([1]);
    },
    TEST_MS,
  );

  it(
    "TIMPS1 case 9: a person's later edit of an imported record starts workflows, the import's version does not",
    async () => {
      const s = await start();
      const settled = await importCreates(s);
      await settle(s, settled.commandId, 'create', 1);
      const unsettled = await importCreates(s);
      for (const { id } of [settled, unsettled]) {
        await update(s, id, 1);
        await update(s, id, 2, newId());
        // The import comes again, and after it the person.
        const commandId = await hand(s, { recordId: id });
        await update(s, id, 3, commandId);
        await settle(s, commandId, 'update', 4);
        await update(s, id, 4);
      }
      await runJobs(s);
      expect(await loud(s, settled.id), 'settled').toEqual([2, 3, 5]);
      expect(await loud(s, unsettled.id), 'not settled yet').toEqual([2, 3, 5]);
    },
    TEST_MS,
  );
}
