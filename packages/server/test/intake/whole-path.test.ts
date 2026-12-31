// The whole path of an import before its load (TIMPS1S10c; docs/design/part-40-core.md sections 4.3
// and 5; autobuild/SPEC.md Q40.103 to Q40.111): from three files on a person's desk to a checked plan,
// a corrected file, a cancelled and a repeated collect, and the removal, after which nothing of the
// project is left. Only through the API and the real jobs, as a salesperson of a workspace on the CRM
// template; the model alone is a stand-in. Each test goes on where the one before ended.

import { closeConnections } from '@erp/db/testing';
import type { IntakePlan, PlanField } from '@erp/intake';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { askModel, setMockFixtures } from '../../src/adapters/model.ts';
import { objectStore } from '../../src/adapters/object-store.ts';
import { intakeAiHooks } from '../../src/intake/ai-map.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';
import type { Workspace } from '../procedures/support.ts';
import {
  about,
  answer,
  book,
  call,
  intakeWorkspace,
  item,
  okOf,
  refusalOf,
  sql,
  upload,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const PEOPLE = ['First name', 'Last name', 'Email', 'Joined', 'Company', 'Weight'];
const people = [
  ['Ada', 'Ek', 'ada@example.com', '01/02/2024', 'Acme', '1,234'],
  ['Bo', 'Lund', 'bo@example.com', '03/04/2024', 'Acme', '2,345'],
  ['Cy', 'Berg', 'cy@example.com', '05/06/2024', 'Bolt', '3,456'],
];
const DEALS = ['Name', 'Stage', 'Amount', 'Currency'];
const deals = [
  ['Roof', 'New', '1.50', 'SEK'],
  ['Wall', 'Won', '2.75', 'EUR'],
];
const FIRMS = ['Name', 'Website'];
const firms = [
  ['Acme', 'https://acme.example'],
  ['Bolt', 'https://bolt.example'],
];
/** The same table with a name put right and a firm more. */
const corrected = [
  ['Acme Ltd', 'https://acme.example'],
  ['Bolt', 'https://bolt.example'],
  ['Cog', 'https://cog.example'],
];
const csv = (rows: string[][]) => bytesOf(rows.map((row) => `${row.join(',')}\n`).join(''));

const defaults = { ...intakeAiHooks };
let ws: Workspace;
let projectId: string;
/** The plan as the last step left it. */
let plan: IntakePlan;

beforeAll(async () => {
  useLocalStore();
  ws = await intakeWorkspace(['intake.ai']);
  resetJobs();
  registerServerJobs();
}, 120_000);
afterAll(async () => {
  Object.assign(intakeAiHooks, defaults);
  setMockFixtures([]);
  await closeJobsHarness();
  resetJobs();
  vi.unstubAllEnvs();
}, 30_000);

const me = () => ws.members.sales.session;
const as = (path: string, input: object = {}) =>
  call(ws, me(), `intake.${path}`, { projectId, ...input });
const ok = async (path: string, input: object = {}) => okOf(await as(path, input));
const jobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
/** Starts a run by `path`, runs the jobs, and answers the run as its owner sees it. */
async function ran(path: 'collect.start' | 'plan.propose', input: object = {}) {
  const { runId } = await ok(path, input);
  expect(await ok('runs.get', { runId })).toMatchObject({ state: 'queued', done: 0 });
  await jobs();
  return ok('runs.get', { runId });
}
async function send(name: string, bytes: Uint8Array): Promise<void> {
  const { completed } = await upload(ws, me(), projectId, name, bytes);
  expect(completed).toEqual({ status: 200, data: { state: 'uploaded' } });
}
const tableRows = async (object: string) => (await ok('tables.get', { object, rows: 20 })).rows;
/** The sources and tables of the project, as `name state` and `key state rows`. */
async function held() {
  const { sources, objects } = await ok('projects.get');
  return {
    sources: sources.map((s: Record<string, unknown>) => `${s.name} ${s.errorCode ?? s.state}`),
    tables: objects.map((o: Record<string, unknown>) => `${o.key} ${o.state} ${o.rows}`),
  };
}
const errorsOf = (issues: { level: string }[]) => issues.filter(({ level }) => level === 'error');
const fieldOf = (of: IntakePlan, table: string, column: string): PlanField | undefined =>
  of.objects
    .find(({ source }) => source === table)
    ?.fields.find(({ from }) => 'column' in from && from.column === column);

describe('from three files to a clean workspace', () => {
  it('a person makes a project and sends a workbook, a text file and a broken one', async () => {
    ({ projectId } = okOf(await call(ws, me(), 'intake.projects.create', { name: 'Old system' })));
    const workbook = book(['People', PEOPLE, ...people], ['Deals', DEALS, ...deals]);
    await send('crm.xlsx', workbook);
    await send('firms.csv', csv([FIRMS, ...firms]));
    await send('broken.xlsx', workbook.slice(0, workbook.length / 2));
    expect(refusalOf(await as('plan.propose', { expectedVersion: 0 }))).toBe(
      'CONFLICT nothing_staged',
    );
  });

  it('the collect reads the two that can be read, and says why not the third', async () => {
    const run = await ran('collect.start');
    expect(run).toMatchObject({ kind: 'collect', state: 'done', errorCode: null, done: 7 });
    expect(await held()).toEqual({
      sources: ['crm.xlsx staged', 'firms.csv staged', 'broken.xlsx corrupt'],
      tables: ['People ready 3', 'Deals ready 2', 'firms ready 2'],
    });
    expect(await tableRows('People')).toEqual(people);
    expect(await tableRows('Deals')).toEqual(deals);
    const seen = await ok('tables.get', { object: 'firms', rows: 1 });
    expect(seen).toMatchObject({ columns: FIRMS, rows: [firms[0]] });
    expect(seen.profiles).toHaveLength(FIRMS.length);
  });

  it('the rules propose a plan for the three tables, which has no error', async () => {
    expect((await ok('plan.get')).plan).toBeNull();
    expect(await ran('plan.propose', { expectedVersion: 0 })).toMatchObject({
      kind: 'propose',
      state: 'done',
    });
    const proposed = await ok('plan.get');
    expect(proposed.planVersion).toBe(1);
    expect(proposed.tables).toEqual([
      { table: 'People', target: { typeKey: 'contact' } },
      { table: 'Deals', target: { typeKey: 'deal' } },
      { table: 'firms', target: { typeKey: 'company' } },
    ]);
    expect(errorsOf(proposed.issues)).toEqual([]);
    expect(proposed.open).toContainEqual(
      expect.objectContaining({ kind: 'date_order', table: 'People', column: 'Joined' }),
    );
    ({ plan } = proposed);
  });

  it('a correction is saved; one that does not fit is refused and changes nothing', async () => {
    const wrong = structuredClone(plan);
    Object.assign(fieldOf(wrong, 'firms', 'Website') ?? {}, { to: { fieldKey: 'x_nothing' } });
    expect(refusalOf(await as('plan.save', { expectedVersion: 1, plan: wrong }))).toMatch(
      /^VALIDATION objects\.2\.fields\.1\S*:unknown_field$/,
    );
    expect(await ok('plan.get')).toMatchObject({ plan, planVersion: 1 });

    const mine = structuredClone(plan);
    Object.assign(fieldOf(mine, 'People', 'Joined')?.transform ?? {}, { format: 'MM/dd/yyyy' });
    expect(mine, 'the correction').not.toEqual(plan);
    const saved = await ok('plan.save', { expectedVersion: 1, plan: mine });
    expect(saved).toMatchObject({ plan: mine, planVersion: 2 });
    expect(await ok('plan.get')).toMatchObject({ plan: mine, planVersion: 2 });
    plan = mine;
  });

  it('a turn of the model fills what is open, and says that a person settled the date', async () => {
    const joined = item('Joined', 'last_contacted', { transform: 'dateTime' });
    const said = answer(about('People', [joined, item('Weight', 'job_title')]));
    Object.assign(intakeAiHooks, {
      ready: () => true,
      ask: (input: Parameters<typeof askModel>[0]) => {
        setMockFixtures([{ match: '', steps: [said] }]);
        return askModel(input);
      },
    });
    const turn = await ok('plan.propose', { expectedVersion: 2, goOn: true, useAi: true });
    expect(turn).toMatchObject({
      source: 'rules+ai',
      planVersion: 3,
      taken: [{ table: 'People', column: 'Weight' }],
      dropped: [{ table: 'People', column: 'Joined', code: 'settled_by_person' }],
    });
    expect(fieldOf(turn.plan, 'People', 'Joined')).toEqual(fieldOf(plan, 'People', 'Joined'));
    expect(fieldOf(turn.plan, 'People', 'Weight')?.to).toEqual({ fieldKey: 'job_title' });
    const kept = await ok('plan.get');
    expect(kept).toMatchObject({ plan: turn.plan, planVersion: 3 });
    expect(errorsOf(kept.issues)).toEqual([]);
    ({ plan } = kept);
  });

  it('a corrected file under a new name: cancelled it changes nothing, collected again it takes the place of the old table', async () => {
    await send('companies december.csv', csv([FIRMS, ...corrected]));
    const before = await held();
    const { runId } = await ok('collect.start');
    expect(refusalOf(await as('plan.save', { expectedVersion: 3, plan }))).toBe(
      'CONFLICT run_active',
    );
    expect(await ok('runs.cancel', { runId })).toMatchObject({ state: 'queued' });
    await jobs();
    expect(await ok('runs.get', { runId })).toMatchObject({ state: 'cancelled', errorCode: null });
    expect(await held()).toEqual(before);
    expect(await tableRows('firms')).toEqual(firms);

    const run = await ran('collect.start');
    expect(run).toMatchObject({
      state: 'done',
      replaced: {
        count: 1,
        tables: [{ table: 'firms', by: 'signature', rowsBefore: 2, rowsAfter: 3 }],
      },
    });
    expect((await held()).tables).toEqual(['People ready 3', 'Deals ready 2', 'firms ready 3']);
    expect(await tableRows('firms')).toEqual(corrected);
    expect(await tableRows('People')).toEqual(people);
    // The plan names the table by its key, which stayed.
    const now = await ok('plan.get');
    expect(now).toMatchObject({ plan, planVersion: 3 });
    expect(errorsOf(now.issues)).toEqual([]);
    expect(await ok('plan.save', { expectedVersion: 3, plan })).toMatchObject({ planVersion: 4 });
  });

  it('removed and swept, nothing of the project is left but ids in the logs', async () => {
    const mine = 'tenant_id = $1::uuid and project_id = $2::uuid';
    const files = await sql<{ id: string }>(
      ws,
      `select file_id::text as id from tenant.intake_sources where ${mine}`,
      [projectId],
    );
    const runs = await sql<{ id: string }>(
      ws,
      `select id::text as id from tenant.intake_runs where ${mine}`,
      [projectId],
    );
    expect([files.length, runs.length]).toEqual([4, 4]);
    const store = objectStore();
    const stored = () =>
      Promise.all(files.map(({ id }) => store?.stat({ tenantId: ws.tenantId, fileId: id })));
    expect((await stored()).filter(Boolean)).toHaveLength(3);

    expect(await ok('projects.remove')).toEqual({ state: 'removing' });
    await jobs();
    expect(refusalOf(await as('projects.get'))).toBe('NOT_FOUND');
    expect(okOf(await call(ws, me(), 'intake.projects.list'))).toEqual({
      projects: [],
      nextCursor: null,
    });
    expect(await stored()).toEqual(files.map(() => null));
    const ids = [projectId, ...files.map(({ id }) => id), ...runs.map(({ id }) => id)];
    const tables = await sql<{ name: string }>(
      ws,
      `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p') and $1::uuid is not null
        order by 1`,
    );
    const holding: string[] = [];
    for (const { name } of tables) {
      const found = await sql(
        ws,
        `select 1 from tenant."${name}" x
          where x.tenant_id = $1::uuid and to_jsonb(x)::text like any($2::text[]) limit 1`,
        [ids.map((id) => `%${id}%`)],
      );
      if (found.length > 0) holding.push(name);
    }
    // Of a file its row stays, out of use; it names neither the file nor the project.
    expect(holding.filter((name) => !/^(audit_log|outbox)(_v2)?$/.test(name))).toEqual([
      'file_objects',
    ]);
    const left = await sql(
      ws,
      `select distinct name, status from tenant.file_objects
        where tenant_id = $1::uuid and kind = 'intake_source'`,
    );
    expect(left).toEqual([{ name: 'intake_source', status: 'failed' }]);
  });
});
