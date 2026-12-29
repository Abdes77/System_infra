// Case 11 of docs/design/part-40-core.md section 6, and case 1 at what a collect wrote: nothing of a
// file is staged before the scanner called it clean and its bytes are the announced ones, and a
// staged table answers to the maker of its project alone. Written before the collector of files
// (TIMPS1S06d).
//
// Every file of case 11 holds a text that stands nowhere else, in its header and in a row, and lies
// in the project beside the world's own good file. That one is staged by the same run, so the run
// did come to the reading; the bad one's text must then stand in no row of the workspace. The name of
// a file is no part of its content: `intake_sources.name` may hold it.
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { EICAR_TEST_STRING, scanFile } from '../../../src/adapters/scan.ts';
import { registerServerJobs } from '../../../src/index.ts';
import { bytesOf, sha256Hex } from '../../files/support.ts';
import { changed } from '../world.ts';
import {
  type At,
  addProject,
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
  sqlOf,
  storeOf,
  TEST_MS,
} from './support.ts';

const TABLES = 'intake.tables.get';

/** The owner announces `announced` for the world's project; `sent` is what the store then holds. */
async function addFile(
  s: IntakeWorld,
  name: string,
  announced: Uint8Array,
  sent: Uint8Array = announced,
): Promise<{ sourceId: string; fileId: string }> {
  const { ids } = s.w.a;
  const { sourceId } = okOf<{ sourceId: string }>(
    await call(s, s.owner, 'intake.files.start', {
      projectId: ids.intakeProjectId,
      name,
      size: announced.byteLength,
      sha256: sha256Hex(announced),
    }),
    'intake.files.start',
  );
  const [row] = await sqlOf(
    ids.tenantId,
    'select file_id::text as file_id from tenant.intake_sources where id = $1::uuid',
    [sourceId],
  );
  const fileId = String(row?.file_id);
  await storeOf().write({ tenantId: ids.tenantId, fileId, contentType: 'text/csv', bytes: sent });
  return { sourceId, fileId };
}
const complete = (s: IntakeWorld, sourceId: string) =>
  call(s, s.owner, 'intake.files.complete', { projectId: s.w.a.ids.intakeProjectId, sourceId });

const sourceRow = async (s: IntakeWorld, id: string) =>
  (
    await sqlOf(
      s.w.a.ids.tenantId,
      'select state, error_code, notices from tenant.intake_sources where id = $1::uuid',
      [id],
    )
  )[0];

/** The owner collects the world's project; the run once its jobs have run. */
async function collected(s: IntakeWorld) {
  const { ids } = s.w.a;
  await forgetEvents(s);
  const { runId } = okOf<{ runId: string }>(
    await call(s, s.owner, 'intake.collect.start', { projectId: ids.intakeProjectId }),
    'intake.collect.start',
  );
  await runJobs(s);
  return runRow(ids.tenantId, runId);
}

/** The tables of A in which `text` stands anywhere, as the rows are written out. */
async function holding(s: IntakeWorld, text: string): Promise<string[]> {
  const { tenantId } = s.w.a.ids;
  const tables = await sqlOf(
    tenantId,
    `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
        and (c.relname like 'intake%' or c.relname like 'audit_log%' or c.relname like 'outbox%'
             or c.relname = 'file_objects')`,
  );
  expect(tables.length, 'the tables looked at').toBeGreaterThan(9);
  const found: string[] = [];
  for (const { name } of tables) {
    const [row] = await sqlOf(
      tenantId,
      `select count(*)::int as n from tenant.${name} x
        where x.tenant_id = $1::uuid and to_jsonb(x)::text like '%' || $2 || '%'`,
      [tenantId, text],
    );
    if (Number(row?.n) > 0) found.push(String(name));
  }
  return found.toSorted();
}

/** The world's own file was read by the run: its person stands in a staged row of this source. */
async function expectGoodStaged(s: IntakeWorld): Promise<void> {
  const { ids } = s.w.a;
  expect(await sourceRow(s, ids.intakeSourceId)).toMatchObject({
    state: 'staged',
    error_code: null,
  });
  const rows = await sqlOf(
    ids.tenantId,
    `select r.cells from tenant.intake_rows r
       join tenant.intake_objects o on o.project_id = r.project_id and o.object_no = r.object_no
      where o.project_id = $1::uuid and o.source_id = $2::uuid and o.state = 'ready'`,
    [ids.intakeProjectId, ids.intakeSourceId],
  );
  expect(rows).toEqual([{ cells: ['1', `${ids.subdomain} person`] }]);
}

/** A text of the file under test, and the file. */
function secretFile(end = ''): { secret: string; bytes: Uint8Array } {
  const secret = `k1secret${newId().slice(-12)}`;
  return { secret, bytes: bytesOf(`Id,${secret} column\n1,${secret} cell\n${end}`) };
}

export function cases(at: At): void {
  beforeAll(() => {
    resetJobs();
    registerServerJobs();
  });
  afterAll(async () => {
    await closeJobsHarness();
    resetJobs();
  }, 30_000);

  it(
    'TIMPS1 case 11: a clean file is staged, so its text is found where the others are looked for',
    async () => {
      const s = at();
      await resetIntake(s);
      const { secret, bytes } = secretFile();
      const { sourceId } = await addFile(s, 'clean.csv', bytes);
      okOf(await complete(s, sourceId), 'intake.files.complete');
      expect(await holding(s, secret)).toEqual([]);
      expect(await collected(s)).toMatchObject({ state: 'done', error_code: null });
      expect(await sourceRow(s, sourceId)).toMatchObject({ state: 'staged' });
      expect(await holding(s, secret)).toEqual(['intake_objects', 'intake_rows']);
      await expectGoodStaged(s);
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 11: an infected file is not read into staging, and its bytes go',
    async () => {
      const s = at();
      await resetIntake(s);
      const { secret, bytes } = secretFile(`2,${EICAR_TEST_STRING}\n`);
      const { sourceId, fileId } = await addFile(s, 'infected.csv', bytes);
      okOf(await complete(s, sourceId), 'intake.files.complete');
      expect(await collected(s)).toMatchObject({ state: 'done' });
      await expectGoodStaged(s);
      expect(await sourceRow(s, sourceId)).toEqual({
        state: 'failed',
        error_code: 'infected',
        notices: [],
      });
      expect(await holding(s, secret)).toEqual([]);
      expect(await storeOf().stat({ tenantId: s.w.a.ids.tenantId, fileId })).toBeNull();
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 11: a file whose bytes are not the announced ones is not read into staging',
    async () => {
      const s = at();
      await resetIntake(s);
      const { secret, bytes } = secretFile();
      const { sourceId } = await addFile(s, 'other.csv', bytesOf('Id,Name\n1,Someone\n'), bytes);
      expect(await complete(s, sourceId)).toMatchObject({
        status: 422,
        data: { data: { issues: [{ code: 'file_content' }] } },
      });
      expect(await collected(s)).toMatchObject({ state: 'done' });
      await expectGoodStaged(s);
      expect(await sourceRow(s, sourceId)).toMatchObject({ state: 'failed', notices: [] });
      expect(await holding(s, secret)).toEqual([]);
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 11: a file whose upload was never completed is not read into staging',
    async () => {
      const s = at();
      await resetIntake(s);
      const { secret, bytes } = secretFile();
      const { sourceId } = await addFile(s, 'open.csv', bytes);
      expect(await collected(s)).toMatchObject({ state: 'done' });
      await expectGoodStaged(s);
      expect(await sourceRow(s, sourceId)).toMatchObject({ state: 'uploading', notices: [] });
      expect(await holding(s, secret)).toEqual([]);
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 11: a file the scanner has not judged yet is not read into staging, until it is',
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      const { secret, bytes } = secretFile();
      const { sourceId, fileId } = await addFile(s, 'waiting.csv', bytes);
      okOf(await complete(s, sourceId), 'intake.files.complete');
      const scan = vi.mocked(scanFile);
      const real = scan.getMockImplementation() as typeof scanFile;
      let judged = false;
      scan.mockImplementation(async (ref, deps) =>
        ref.fileId === fileId && !judged ? { verdict: 'pending' } : real(ref, deps),
      );
      try {
        expect(await collected(s)).toMatchObject({ state: 'running', error_code: null });
        await expectGoodStaged(s);
        expect(await sourceRow(s, sourceId)).toMatchObject({ state: 'uploaded', notices: [] });
        expect(await holding(s, secret)).toEqual([]);
        // The control: the verdict is all it waited for.
        judged = true;
        const [run] = await sqlOf(
          ids.tenantId,
          `select id::text as id from tenant.intake_runs
            where project_id = $1::uuid and state = 'running'`,
          [ids.intakeProjectId],
        );
        okOf(
          await call(s, s.owner, 'intake.runs.cancel', {
            projectId: ids.intakeProjectId,
            runId: run?.id,
          }),
          'intake.runs.cancel',
        );
        await runJobs(s);
        expect(await collected(s)).toMatchObject({ state: 'done' });
        expect(await holding(s, secret)).toEqual(['intake_objects', 'intake_rows']);
      } finally {
        scan.mockImplementation(real);
        await forgetEvents(s);
      }
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 1: tables.get tells a colleague nothing of a table that exists',
    async () => {
      const s = at();
      const { ids } = s.w.a;
      await resetIntake(s);
      const table = { projectId: ids.intakeProjectId, object: ids.intakeObjectKey, rows: 5 };
      const none = { ...table, object: `none ${newId()}` };
      const seen = okOf<{ rows: unknown[] }>(await call(s, s.owner, TABLES, table), TABLES);
      expect(seen.rows).toEqual([['1', `${ids.subdomain} person`]]);
      const theirs = await addProject(ids, s.admin.userId);
      await sqlOf(
        ids.tenantId,
        `update tenant.intake_objects set object_key = 'theirs' where project_id = $1::uuid`,
        [theirs.projectId],
      );
      const before = await rowsOf(s.w.a);
      const unknown = { ...table, projectId: newId() };
      for (const [who, session] of colleagues(s)) {
        await expectAsUnknown(s, session, TABLES, table, unknown, who);
        await expectAsUnknown(s, session, TABLES, none, unknown, `${who}, no such table`);
      }
      // The table by its name, asked for through a project of their own.
      const own = { ...table, projectId: theirs.projectId };
      await expectAsUnknown(s, s.admin, TABLES, own, { ...own, object: none.object });
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
    },
    TEST_MS,
  );
}
