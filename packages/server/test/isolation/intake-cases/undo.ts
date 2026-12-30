// Cases 1, 5, 12 and 13 of docs/design/part-40-core.md section 6 for the undo of a load, written
// before its code (TIMPS2S01; autobuild/SPEC.md Q40.160 to Q40.167): what the undo must refuse and
// leave alone. Everything is seen from outside: the procedures `intake.undo.start` and
// `intake.undo.kept`, the event `job.intake.undo`, and the rows. The finished loads are made by
// `../../intake/loaded-run.ts`. (Cases 1 and 16 of every procedure are `every-procedure.ts`; case 18,
// a restore, stands in packages/server-admin/test/restore/intake-undo.test.ts.)
//
// Every test lets the owner take back an import of theirs first and sees its records go: were
// nothing ever removed, a record that stays would prove nothing. The records a case is about are
// made in a load of their own.
import {
  applyDraftOps,
  getDraft,
  listVersions,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  getTenantDb,
  OUTBOX_SOURCE,
  type Row,
  registerPreCommitCheck,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { IntakePlan } from '@erp/intake';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import {
  createRecordStore,
  type FieldDef,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { recordTablesOf } from '@erp/records/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import { SLICE_MS } from '../../../src/limits/bulk.ts';
import type { TestSession } from '../../../src/testing.ts';
import { type LoadedRun, type LoadOf, type LoadRow, loadedRun } from '../../intake/loaded-run.ts';
import type { TenantIds } from '../../isolation-inputs/types.ts';
import { changed, seedWorkflowRows } from '../world.ts';
import {
  type At,
  call,
  colleagues,
  expectAsUnknown,
  forgetEvents,
  type IntakeWorld,
  okOf,
  resetIntake,
  rowsOf,
  runJobs,
  runRow,
  sendEvent,
  sqlOf,
  TEST_MS,
} from './support.ts';

const START = 'intake.undo.start';
const KEPT = 'intake.undo.kept';
const JOB = 'intake.undo';
const seedActor: Actor = { userId: null, staffId: null, requestId: 'k1-intake-undo' };

/** Published in A: a field whose record cannot go while it is pointed at, and what a role may lose. */
const BLOCK_FIELD = newId();
const ROLES = { keeper: newId(), blind: newId(), ownOnly: newId() };

// ---------- records and loads ----------

type Values = LoadRow['values'];
type Home = Pick<TenantIds, 'tenantId' | 'ownerId' | 'sharedTypeId'>;

/** The shared type as a store needs it here, in a workspace without a configuration too. */
function typeOf(s: IntakeWorld): RecordTypeDef {
  const { shared } = s.w;
  const reference = { type: 'reference', targetTypeId: shared.sharedTypeId } as const;
  return {
    id: shared.sharedTypeId,
    key: 'x_item',
    storage: 'json',
    labelFieldId: shared.nameFieldId,
    fields: [
      { id: shared.nameFieldId, key: 'x_name', type: 'text' },
      { id: shared.refFieldId, key: 'x_link', ...reference },
      { id: shared.multiRefFieldId, key: 'x_links', ...reference, type: 'multiReference' },
      { id: shared.cascadeFieldId, key: 'x_parent', ...reference },
      { id: BLOCK_FIELD, key: 'x_undo_block', ...reference },
    ] as FieldDef[],
  };
}
/** A store that may do everything, whose writes are those of `userId`. */
const storeAs = (s: IntakeWorld, tenantId: string, userId: string): RecordStore =>
  createRecordStore({
    db: getTenantDb(tenantId),
    schema: { types: [typeOf(s)] },
    policy: systemPolicy(),
    actor: { ...seedActor, userId },
  });

const PLAN: IntakePlan = {
  version: 1,
  objects: [
    {
      source: 'People',
      target: { typeKey: 'x_item' },
      sourceId: 'Id',
      match: { by: 'link' },
      fields: [
        {
          to: { fieldKey: 'x_name' },
          from: { column: 'Name' },
          transform: { kind: 'text' },
          onError: 'skip_value',
        },
      ],
    },
  ],
};

/** A finished load of `home`'s owner with these people; a project of its own unless `more` says. */
const loadOf = (
  s: IntakeWorld,
  home: Home,
  people: (Partial<LoadRow> & { name?: string })[],
  more: Partial<LoadOf> = {},
): Promise<LoadedRun> =>
  loadedRun({
    tenantId: home.tenantId,
    store: storeAs(s, home.tenantId, more.ownerId ?? home.ownerId),
    ownerId: home.ownerId,
    plan: PLAN,
    rows: people.map(({ name, ...row }, i) => ({
      object: 'People',
      key: `person-${i}`,
      typeId: home.sharedTypeId,
      values: { [s.w.shared.nameFieldId]: name ?? `Imported ${i}` } as Values,
      ...row,
    })),
    ...more,
  });
/** A finished load of the owner that made `n` records. */
export const loadedPeople = (s: IntakeWorld, home: Home, n: number): Promise<LoadedRun> =>
  loadOf(
    s,
    home,
    Array.from({ length: n }, () => ({})),
  );
const idsIn = (load: LoadedRun): string[] => load.rows.map((row) => row.recordId);

/** The records of A that are there, whole, whoever may see them, in the order of `ids`. */
const recordsOf = (s: IntakeWorld, ids: string[]): Promise<RecordRow[]> =>
  storeAs(s, s.w.a.ids.tenantId, s.w.a.ids.ownerId).getMany(s.w.a.ids.sharedTypeId, ids);
const idsLeft = async (s: IntakeWorld, load: LoadedRun): Promise<string[]> =>
  (await recordsOf(s, idsIn(load))).map((r) => r.id);

/** What a person writes in A, through the API. */
async function createAs(s: IntakeWorld, who: TestSession, values: object): Promise<string> {
  const id = newId();
  const { nameFieldId, sharedTypeId: typeId } = s.w.a.ids;
  const answer = await call(s, who, 'records.create', {
    ...{ typeId, id },
    values: { [nameFieldId]: `Made by hand ${id.slice(-6)}`, ...values },
  });
  expect(okOf(answer, 'records.create')).toMatchObject({ id, version: 1, values });
  return id;
}
async function changeAs(s: IntakeWorld, who: TestSession, id: string, from: number) {
  const { nameFieldId, sharedTypeId: typeId } = s.w.a.ids;
  const answer = await call(s, who, 'records.update', {
    ...{ typeId, id, expectedVersion: from },
    values: { [nameFieldId]: `Changed by hand ${id.slice(-6)}` },
  });
  expect(okOf(answer, 'records.update')).toMatchObject({ version: from + 1 });
}

// ---------- the undo ----------

const at = ({ projectId, runId }: LoadedRun) => ({ projectId, runId });

/** The owner starts the undo of `load`: the valid call without which a refusal proves nothing. */
async function startUndo(s: IntakeWorld, load: LoadedRun): Promise<string> {
  const { runId } = okOf<{ runId: string }>(
    await call(s, s.owner, START, at(load)),
    `the owner's own ${START}`,
  );
  expect(runId, 'the undo is a run of its own').not.toBe(load.runId);
  const [run] = await sqlOf(
    s.w.a.ids.tenantId,
    `select kind, state, undoes_run_id::text as undoes from tenant.intake_runs
      where id = $1::uuid and project_id = $2::uuid`,
    [runId, load.projectId],
  );
  expect(run).toEqual({ kind: 'undo', state: 'queued', undoes: load.runId });
  return runId;
}
/** Starts the undo and lets its job come to the end. */
async function undo(s: IntakeWorld, load: LoadedRun): Promise<string> {
  const runId = await startUndo(s, load);
  await runJobs(s);
  expect(await runRow(s.w.a.ids.tenantId, runId)).toMatchObject({
    state: 'done',
    error_code: null,
  });
  return runId;
}

interface Kept {
  kept: { typeId: string; recordId: string; reason: string }[];
  hidden: number;
  nextCursor: string | null;
}
const keptBy = async (s: IntakeWorld, load: LoadedRun): Promise<Kept> =>
  okOf<Kept>(await call(s, s.owner, KEPT, at(load)), `the owner's own ${KEPT}`);
/** What `intake.undo.kept` answers when it names these records and `hidden` more. */
const keptAs = (
  s: IntakeWorld,
  reasons: [recordId: string, reason: string][],
  hidden = 0,
): Kept => ({
  kept: reasons.map(([recordId, reason]) => ({
    typeId: s.w.a.ids.sharedTypeId,
    recordId,
    reason,
  })),
  hidden,
  nextCursor: null,
});

/** The control: the owner's undo takes back what their import made, and keeps nothing. */
async function ownUndo(s: IntakeWorld): Promise<void> {
  const load = await loadedPeople(s, s.w.a.ids, 1);
  expect(await idsLeft(s, load), 'what the import made').toEqual(idsIn(load));
  await undo(s, load);
  expect(await idsLeft(s, load), "what the owner's own undo leaves").toEqual([]);
  expect(await keptBy(s, load)).toEqual(keptAs(s, []));
  await forgetEvents(s);
}

/** What the ledger says became of each record of the load: its state and the reason it was kept. */
const ends = async (s: IntakeWorld, load: LoadedRun): Promise<unknown[]> =>
  (
    await sqlOf(
      s.w.a.ids.tenantId,
      `select state, kept_reason from tenant.intake_writes where run_id = $1::uuid order by seq`,
      [load.runId],
    )
  ).map((row) => [row.state, row.kept_reason]);

/** Gives A's owner this one role. What keeps the roles of a person for 30 s still has the ones before. */
const roleOfOwner = (s: IntakeWorld, roleId: string) =>
  setUserRoles(s.w.a.db, seedActor, s.w.a.ids.ownerId, [roleId]);
/** The same, seen by a request a minute later. */
async function roleOfOwnerLater(s: IntakeWorld, roleId: string): Promise<void> {
  await roleOfOwner(s, roleId);
  resetLoaderCaches();
}

/** The field and the roles published in A, and a draft open again, as the world has one. */
async function publishFor(s: IntakeWorld): Promise<void> {
  const { db, ids } = s.w.a;
  const en = (text: string) => ({ en: text });
  const yes = { allow: true };
  const own = {
    allow: true,
    when: { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } },
  };
  const role = (id: string, rule: object) => ({
    op: 'add' as const,
    object: {
      ...{ id, kind: 'role', key: `x_undo_${id.slice(-8)}` },
      body: { name: en('Undo'), grants: {}, rules: { [ids.sharedTypeId]: rule } },
    },
  });
  const add = async (ops: unknown[]) =>
    applyDraftOps(db, seedActor, {
      expectedRev: (await getDraft(db))?.rev ?? 0,
      ops: ops as never,
    });
  const { sharedTypeId: typeId } = ids;
  const view = await add([
    {
      op: 'add',
      object: {
        ...{ id: BLOCK_FIELD, kind: 'field', key: 'x_undo_block' },
        body: {
          ...{ typeId, type: 'reference', name: en('Holds'), order: 90 },
          ...{ targetTypeId: typeId, onDelete: 'block' },
        },
      },
    },
    role(ROLES.keeper, { read: yes, create: yes, update: yes }),
    role(ROLES.blind, { create: yes, update: yes, delete: yes }),
    role(ROLES.ownOnly, { read: own, create: yes, update: yes, delete: yes }),
  ]);
  const versions = await listVersions(db);
  await publish(db, seedActor, {
    baseVersion: Math.max(...versions.map((v) => v.version)),
    expectedRev: view.rev,
  });
  await add([role(newId(), {})]);
  resetLoaderCaches();
}

export function cases(world: At): void {
  beforeAll(async () => {
    resetJobs();
    registerServerJobs();
    await publishFor(world());
  }, 60_000);
  afterAll(async () => {
    await closeJobsHarness();
    await roleOfOwnerLater(world(), world().w.shared.roleId);
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.failures where tenant_id = $1::uuid', [world().w.a.ids.tenantId]),
    );
    resetJobs();
  }, 30_000);

  const start = async (): Promise<IntakeWorld> => {
    const s = world();
    await roleOfOwnerLater(s, s.w.shared.roleId);
    await resetIntake(s);
    await forgetEvents(s);
    await ownUndo(s);
    return s;
  };

  // ---------- case 1 ----------

  it(
    `TIMPS2 case 1: ${START} by a colleague and an administrator with the owner's ids answers as for unknown ones`,
    async () => {
      const s = await start();
      const load = await loadedPeople(s, s.w.a.ids, 2);
      const before = await rowsOf(s.w.a);
      const unknown = { projectId: newId(), runId: newId() };
      for (const [who, session] of colleagues(s)) {
        await expectAsUnknown(s, session, START, at(load), unknown, who);
      }
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
      // There was something to take back.
      await undo(s, load);
      expect(await idsLeft(s, load)).toEqual([]);
    },
    TEST_MS,
  );

  it(
    `TIMPS2 case 1: ${KEPT} by a colleague and an administrator with the owner's ids answers as for unknown ones`,
    async () => {
      const s = await start();
      const load = await loadedPeople(s, s.w.a.ids, 1);
      const [id] = idsIn(load) as [string];
      await changeAs(s, s.admin, id, 1);
      const undoRun = await undo(s, load);
      expect(await keptBy(s, load), 'the owner reads it').toEqual(keptAs(s, [[id, 'changed']]));
      const before = await rowsOf(s.w.a);
      for (const [who, session] of colleagues(s)) {
        for (const runId of [load.runId, undoRun]) {
          const input = { projectId: load.projectId, runId };
          const unknown = { projectId: newId(), runId: newId() };
          await expectAsUnknown(s, session, KEPT, input, unknown, who);
        }
      }
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
    },
    TEST_MS,
  );

  it(
    "TIMPS2 case 1: the right project with another project's run, and that run's project with the first one's, are unknown",
    async () => {
      const s = await start();
      const { ids } = s.w.a;
      const mine = await loadedPeople(s, ids, 1);
      const second = await loadedPeople(s, ids, 1);
      const theirs = await loadedPeople(s, { ...ids, ownerId: s.admin.userId }, 1);
      const before = await rowsOf(s.w.a);
      const mixed: [string, TestSession, LoadedRun, LoadedRun][] = [
        ["the owner with a colleague's run", s.owner, mine, theirs],
        ["the owner with a colleague's project", s.owner, theirs, mine],
        ['the owner with a run of their second project', s.owner, mine, second],
        ["an administrator with the owner's run", s.admin, theirs, mine],
        ["an administrator with the owner's project", s.admin, mine, theirs],
      ];
      for (const [what, who, { projectId }, { runId }] of mixed) {
        for (const path of [START, KEPT]) {
          const unknown = { projectId, runId: newId() };
          await expectAsUnknown(s, who, path, { projectId, runId }, unknown, `${path}: ${what}`);
        }
      }
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
    },
    TEST_MS,
  );

  /** A run of kind `undo` of `load`, as a start leaves it; `state` says how far it came. */
  async function undoRunOf(home: Home, load: LoadedRun, state: string): Promise<string> {
    const id = newId();
    const ended = state === 'queued' ? null : new Date().toISOString();
    await seedWorkflowRows(home.tenantId, [
      {
        table: 'intake_runs',
        values: {
          ...{ id, project_id: load.projectId, kind: 'undo', state, undoes_run_id: load.runId },
          ...{ started_at: ended, finished_at: ended },
        },
      },
    ]);
    return id;
  }
  type Payload = Parameters<typeof sendEvent>[2];
  /** What the runner itself writes for every event, whatever the job does. */
  const RUNNER = ['outbox', 'jobs_done'];
  /** A's events with these payloads run the job once each: no row of A, B or C moves. */
  async function expectNothing(s: IntakeWorld, payloads: Payload[]) {
    const tenants = [s.w.a, s.w.b, s.c] as const;
    const { tenantId } = s.w.a.ids;
    await forgetEvents(s);
    for (const payload of payloads) await sendEvent(tenantId, `job.${JOB}`, payload);
    const before = await Promise.all(tenants.map((t) => rowsOf(t, RUNNER)));
    const ran = (await runJobs(s)).filter((r) => r.job === JOB);
    expect(ran.map((r) => [r.tenantId, r.outcome])).toEqual(payloads.map(() => [tenantId, 'done']));
    for (const [i, t] of tenants.entries()) {
      const now = await rowsOf(t, RUNNER);
      expect(changed(before[i] ?? {}, now), `what of ${'ABC'[i]} changed`).toEqual([]);
    }
  }

  it(
    'TIMPS2 case 1: an event of A that names a waiting undo of B or C removes nothing',
    async () => {
      const s = await start();
      const homes: [Home, LoadedRun, string][] = [];
      for (const home of [s.w.b.ids, s.c]) {
        const load = await loadedPeople(s, home, 1);
        homes.push([home, load, await undoRunOf(home, load, 'queued')]);
      }
      await expectNothing(
        s,
        homes.flatMap(([{ tenantId, ownerId }, { projectId }, runId]): Payload[] => [
          { runId },
          { runId, tenantId, projectId, userId: ownerId },
        ]),
      );
      for (const [{ tenantId, ownerId, sharedTypeId }, load, runId] of homes) {
        expect((await runRow(tenantId, runId))?.state).toBe('queued');
        const left = await storeAs(s, tenantId, ownerId).getMany(sharedTypeId, idsIn(load));
        expect(left.map((r) => [r.id, r.version])).toEqual(idsIn(load).map((id) => [id, 1]));
      }
    },
    TEST_MS,
  );

  it(
    'TIMPS2 case 1: an event that names an undo that is over, a load or no run removes nothing',
    async () => {
      const s = await start();
      const { ids } = s.w.a;
      const loads: LoadedRun[] = [];
      const named: string[] = [];
      for (const state of ['done', 'failed', 'cancelled']) {
        const load = await loadedPeople(s, ids, 1);
        loads.push(load);
        named.push(await undoRunOf(ids, load, state));
      }
      // A load that is over, and one that is at work.
      const [over, atWork] = [await loadedPeople(s, ids, 1), await loadedPeople(s, ids, 1)];
      await sqlOf(
        ids.tenantId,
        `update tenant.intake_runs set state = 'running', finished_at = null where id = $1::uuid`,
        [atWork.runId],
      );
      loads.push(over, atWork);
      await expectNothing(s, [
        ...[...named, over.runId, atWork.runId, newId(), 'no run', null].map((runId) => ({
          runId,
        })),
        {},
        { projectId: over.projectId, undoesRunId: over.runId },
      ]);
      for (const load of loads) expect(await idsLeft(s, load)).toEqual(idsIn(load));
    },
    TEST_MS,
  );

  // ---------- case 5 ----------

  it(
    'TIMPS2 case 5: the owner leaves the workspace after the start, and no record is removed',
    async () => {
      const s = await start();
      const { tenantId, ownerId } = s.w.a.ids;
      const load = await loadedPeople(s, s.w.a.ids, 2);
      const runId = await startUndo(s, load);
      const onPlatform = (text: string, params: unknown[]) =>
        withConn('migrator', 'platform', (c) => c.query<{ row: unknown }>(text, params));
      const [member] = await onPlatform(
        `delete from auth.member m where organization_id = $1::uuid and user_id = $2::uuid
          returning to_jsonb(m) as row`,
        [tenantId, ownerId],
      );
      expect(member, 'the owner was a member').toBeDefined();
      try {
        await runJobs(s);
      } finally {
        await onPlatform(
          `insert into auth.member select * from jsonb_populate_record(null::auth.member, $1::jsonb)`,
          [JSON.stringify(member?.row)],
        );
      }
      expect(await runRow(tenantId, runId)).toMatchObject({
        state: 'failed',
        error_code: 'no_access',
      });
      expect((await recordsOf(s, idsIn(load))).map((r) => r.version)).toEqual([1, 1]);
      expect(await ends(s, load)).toEqual([
        ['written', null],
        ['written', null],
      ]);
      // Nothing but the leaving kept them: an hour later the undo is started again. (Right after an
      // undo that broke off, its last write may still be under way, and a new one may wait for it.)
      await sqlOf(
        tenantId,
        `update tenant.intake_runs set finished_at = finished_at - interval '1 hour'
          where id = $1::uuid`,
        [runId],
      );
      await undo(s, load);
      expect(await idsLeft(s, load)).toEqual([]);
    },
    TEST_MS,
  );

  it(
    'TIMPS2 case 5: the owner loses the right to delete between two slices, and what is left is kept as forbidden',
    async () => {
      const s = await start();
      const load = await loadedPeople(s, s.w.a.ids, 4);
      const { tenantId } = s.w.a.ids;
      const [first, second, third, last] = idsIn(load) as [string, string, string, string];
      // The slice is over at once after its first delete, and by then the owner has the lesser role.
      const now = Date.now.bind(Date);
      let later = 0;
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => now() + later);
      const off = registerPreCommitCheck(async ({ action, object }) => {
        if (action !== 'record.delete' || object.id !== last) return;
        await roleOfOwner(s, ROLES.keeper);
        later += SLICE_MS + 1;
      });
      let slices = 0;
      try {
        // Defined under this clock, for a job that takes the clock when it is defined.
        resetJobs();
        registerServerJobs();
        const runId = await startUndo(s, load);
        slices = (await runJobs(s)).filter((r) => r.job === JOB).length;
        expect(await runRow(tenantId, runId)).toMatchObject({ state: 'done', error_code: null });
      } finally {
        off();
        clock.mockRestore();
        // The tests after this one get jobs that know the clock itself.
        resetJobs();
        registerServerJobs();
      }
      expect(later, 'the role changed during the undo').toBeGreaterThan(0);
      expect(slices, 'the slices of the undo').toBeGreaterThan(1);
      expect(await idsLeft(s, load), 'newest first').toEqual([first, second, third]);
      expect((await recordsOf(s, idsIn(load))).map((r) => r.version)).toEqual([1, 1, 1]);
      expect(await ends(s, load)).toEqual([
        ['kept', 'forbidden'],
        ['kept', 'forbidden'],
        ['kept', 'forbidden'],
        ['undone', null],
      ]);
    },
    TEST_MS,
  );

  // ---------- case 12 ----------

  it(
    'TIMPS2 case 12: without the right to delete every created record is kept as forbidden, one something points at too',
    async () => {
      const s = await start();
      const load = await loadedPeople(s, s.w.a.ids, 3);
      const [plain, pointedAt, changedSince] = idsIn(load) as [string, string, string];
      await createAs(s, s.admin, { [s.w.shared.refFieldId]: pointedAt });
      await changeAs(s, s.admin, changedSince, 1);
      const before = await recordsOf(s, idsIn(load));
      await roleOfOwner(s, ROLES.keeper);
      await undo(s, load);
      expect(await recordsOf(s, idsIn(load))).toEqual(before);
      resetLoaderCaches();
      expect(await keptBy(s, load)).toEqual(
        keptAs(s, [
          [plain, 'forbidden'],
          [pointedAt, 'forbidden'],
          [changedSince, 'forbidden'],
        ]),
      );
    },
    TEST_MS,
  );

  const POINTERS: [rule: string, field: (s: IntakeWorld) => string, list: boolean][] = [
    ['block', () => BLOCK_FIELD, false],
    ['clear', (s) => s.w.shared.refFieldId, false],
    ['cascade', (s) => s.w.shared.cascadeFieldId, false],
    ['clear in a list of references', (s) => s.w.shared.multiRefFieldId, true],
  ];
  for (const [rule, field, list] of POINTERS) {
    it(
      `TIMPS2 case 12: a pointer with ${rule} from a record outside the run keeps the record and stays as it is`,
      async () => {
        const s = await start();
        const load = await loadedPeople(s, s.w.a.ids, 3);
        const [free, pointedAt, freeToo] = idsIn(load) as [string, string, string];
        const value = list ? [pointedAt] : pointedAt;
        const pointer = await createAs(s, s.admin, { [field(s)]: value });
        const before = await recordsOf(s, [pointer, pointedAt]);
        expect(before).toMatchObject([
          { id: pointer, version: 1, values: { [field(s)]: value } },
          { id: pointedAt, version: 1 },
        ]);
        await undo(s, load);
        expect(await recordsOf(s, [pointer, pointedAt])).toEqual(before);
        expect(await recordsOf(s, [free, freeToo]), 'those nothing points at').toEqual([]);
        expect(await keptBy(s, load)).toEqual(keptAs(s, [[pointedAt, 'in_use']]));
      },
      TEST_MS,
    );
  }

  it(
    'TIMPS2 case 12: a record a person changed since the import stays as they left it',
    async () => {
      const s = await start();
      const load = await loadedPeople(s, s.w.a.ids, 3);
      const [byColleague, untouched, byOwner] = idsIn(load) as [string, string, string];
      await changeAs(s, s.admin, byColleague, 1);
      await changeAs(s, s.owner, byOwner, 1);
      const before = await recordsOf(s, [byColleague, byOwner]);
      await undo(s, load);
      expect(await recordsOf(s, [byColleague, byOwner])).toEqual(before);
      expect(await recordsOf(s, [untouched])).toEqual([]);
      expect(await keptBy(s, load)).toEqual(
        keptAs(s, [
          [byColleague, 'changed'],
          [byOwner, 'changed'],
        ]),
      );
    },
    TEST_MS,
  );

  it(
    'TIMPS2 case 12: a record the ledger of the run does not name as written is never removed, also when a link names it',
    async () => {
      const s = await start();
      const { tenantId, sharedTypeId } = s.w.a.ids;
      const load = await loadedPeople(s, s.w.a.ids, 1);
      const other = await loadedPeople(s, s.w.a.ids, 1);
      const linked = await createAs(s, s.owner, {});
      const refused = await createAs(s, s.owner, {});
      const row = { source_object: 'People', type_id: sharedTypeId, run_id: load.runId };
      await seedWorkflowRows(tenantId, [
        {
          table: 'intake_links',
          values: {
            ...{ ...row, project_id: load.projectId, source_key: 'linked' },
            ...{ record_id: linked, record_version: 1 },
          },
        },
        {
          // The import's write was refused; a person made a record with its id.
          table: 'intake_writes',
          values: {
            ...{ ...row, command_id: newId(), seq: 2, source_key: 'refused', record_id: refused },
            ...{ state: 'refused', action: null, written_version: null },
          },
        },
      ]);
      const bystanders = [linked, refused, ...idsIn(other)];
      const before = await recordsOf(s, bystanders);
      expect(before).toHaveLength(bystanders.length);
      await undo(s, load);
      expect(await idsLeft(s, load)).toEqual([]);
      expect(await recordsOf(s, bystanders)).toEqual(before);
      // What was refused is no work of the undo: it is neither taken back nor kept.
      expect(await ends(s, load)).toEqual([
        ['undone', null],
        ['refused', null],
      ]);
      expect(await keptBy(s, load)).toEqual(keptAs(s, []));
    },
    TEST_MS,
  );

  it(
    'TIMPS2 case 12: a record that was there before the import is not removed, it gets its old value back',
    async () => {
      const s = await start();
      const there = await createAs(s, s.admin, {});
      const [was] = await recordsOf(s, [there]);
      const load = await loadOf(s, s.w.a.ids, [{}, { recordId: there, name: 'From the source' }]);
      expect(load.rows.map((r) => r.action)).toEqual(['create', 'update']);
      const [imported] = await recordsOf(s, [there]);
      expect(imported?.values).not.toEqual(was?.values);
      await undo(s, load);
      expect(await recordsOf(s, idsIn(load))).toMatchObject([{ id: there, values: was?.values }]);
    },
    TEST_MS,
  );

  // ---------- case 13 ----------

  it(
    `TIMPS2 case 13: ${KEPT} names no record once the person may not read them any more, only their number`,
    async () => {
      const s = await start();
      const load = await loadedPeople(s, s.w.a.ids, 3);
      const [one, two] = idsIn(load) as [string, string];
      await changeAs(s, s.admin, one, 1);
      await changeAs(s, s.admin, two, 1);
      await undo(s, load);
      const both: [string, string][] = [
        [one, 'changed'],
        [two, 'changed'],
      ];
      expect(await keptBy(s, load), 'while they may read them').toEqual(keptAs(s, both));
      await roleOfOwnerLater(s, ROLES.blind);
      expect(await keptBy(s, load)).toEqual(keptAs(s, [], 2));
    },
    TEST_MS,
  );

  it(
    `TIMPS2 case 13: ${KEPT} names a person who may read their own records only no record of somebody else`,
    async () => {
      const s = await start();
      const load = await loadedPeople(s, s.w.a.ids, 2);
      const [own, given] = idsIn(load) as [string, string];
      for (const id of [own, given]) await changeAs(s, s.admin, id, 1);
      await undo(s, load);
      const { records } = await recordTablesOf(s.w.a.db);
      await sqlOf(
        s.w.a.ids.tenantId,
        `update ${records} set owner_id = $2::uuid where id = $1::uuid`,
        [given, s.admin.userId],
      );
      expect(await keptBy(s, load), 'while they may read all').toEqual(
        keptAs(s, [
          [own, 'changed'],
          [given, 'changed'],
        ]),
      );
      await roleOfOwnerLater(s, ROLES.ownOnly);
      expect(await keptBy(s, load)).toEqual(keptAs(s, [[own, 'changed']], 1));
    },
    TEST_MS,
  );

  it(
    'TIMPS2 case 13: the answers, the audit log and the events of an undo hold no value and no key of the source',
    async () => {
      const s = await start();
      const { ids } = s.w.a;
      const { tenantId } = ids;
      const mark = newId().slice(-12);
      const secret = (what: string) => `${what}-${mark}`;
      const there = await createAs(s, s.admin, { [ids.nameFieldId]: secret('old') });
      const load = await loadOf(s, ids, [
        { key: secret('key-0'), name: secret('new-0') },
        { key: secret('key-1'), name: secret('new-1') },
        { key: secret('key-2'), name: secret('new-2'), recordId: there },
      ]);
      const [, kept] = idsIn(load) as [string, string, string];
      await changeAs(s, s.admin, kept, 1);
      const said: unknown[] = [];
      const answered = okOf<{ runId: string }>(
        await call(s, s.owner, START, at(load)),
        `the owner's own ${START}`,
      );
      await runJobs(s);
      said.push(answered, await keptBy(s, load));
      expect(said[1]).toEqual(keptAs(s, [[kept, 'changed']]));
      const log = await sqlOf(
        tenantId,
        `select 'audit' as log, action as name, object_id as object, detail
           from ${AUDIT_LOG_SOURCE} where tenant_id = $1::uuid
         union all
         select 'event', topic, null, payload from ${OUTBOX_SOURCE} where tenant_id = $1::uuid`,
        [tenantId],
      );
      for (const kind of ['audit', 'event']) {
        const mine = log.filter(
          (l) => l.log === kind && JSON.stringify(l).includes(answered.runId),
        );
        expect(mine.length, `${kind} entries of the undo`).toBeGreaterThan(0);
      }
      const [run] = await sqlOf(
        tenantId,
        'select to_jsonb(r) as row from tenant.intake_runs r where id = $1::uuid',
        [answered.runId],
      );
      // The values of a record stand in the audit entries of its own writes, as ever; a key of the
      // source stands in none.
      const isOfRecord = (l: Row) => l.log === 'audit' && String(l.name).startsWith('record.');
      expect(JSON.stringify([said, log.filter((l) => !isOfRecord(l)), run])).not.toContain(mark);
      const ofRecords = JSON.stringify(log.filter(isOfRecord));
      expect(ofRecords, 'the entries of the writes are among them').toContain(secret('new-0'));
      for (const key of ['key-0', 'key-1', 'key-2']) expect(ofRecords).not.toContain(secret(key));
    },
    TEST_MS,
  );
}
