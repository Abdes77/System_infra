// `intake.load.start` as the API answers it (TIMPSS09b; docs/design/part-40-core.md 4.3, 5.4;
// autobuild/SPEC.md Q40.135, Q40.145): each refusal with its code, reason and data, and where the names
// of a `confirm_…` answer go. The checks behind it are `load-start.test.ts`; the previews and the
// support session are also case 16 of `isolation/intake-cases/load.ts`.
import type { UsageNow } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PREVIEW_HEADER, PREVIEW_VALUES } from '../../src/context.ts';
import { EXACT_RECORDS_MAX, quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { callAs } from '../isolation/api.ts';
import {
  ALL,
  type Desk,
  NOTHING,
  openDesk,
  type Project,
  planned,
  type Tables,
  useJobs,
  type Who,
} from '../isolation/intake-cases/preview.ts';
import { okOf } from '../isolation/intake-cases/support.ts';
import type { Workspace } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { logOf, type Reply, refusalOf } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
const usageBefore = setQuotaUsage(quotaUsageCache());
/** What the reporter of failures was given. */
const reported: unknown[] = [];
const app = testApp({ report: async (error: unknown) => void reported.push(error) });
afterAll(async () => {
  setQuotaUsage(usageBefore);
  await closeConnections();
  vi.resetModules();
});
afterAll(removeSupportStaff);
useJobs();

/** Above what is counted at each question: held against the last measure, which `recordsUsed` sets. */
const FULL = EXACT_RECORDS_MAX + 10;

/** A workspace that holds at most `FULL` records; `imports`: whether it may import any. */
async function open(imports = true): Promise<Desk> {
  const desk = await openDesk(() => ({ app }));
  await grantTenantFeature(desk.tenantId, 'intake.core');
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides
          set features = features || $2::jsonb,
              limits = $3::jsonb
        where tenant_id = $1::uuid`,
      [
        desk.tenantId,
        JSON.stringify({ 'records.csv': imports }),
        JSON.stringify({ 'intake.projects': 1000, 'limits.enforce': 1, 'records.count': FULL }),
      ],
    ),
  );
  return desk;
}
/** The workspace holds `records` records, as far as the quota knows. */
function recordsUsed(records: number): void {
  const latestDay = new Date().toISOString().slice(0, 10);
  const rows: UsageNow[] = [{ metric: 'records', latest: records, latestDay, monthSum: 0 }];
  setQuotaUsage(quotaUsageCache({ read: async () => rows }));
}

let d: Desk;
beforeAll(async () => {
  d = await open();
}, 120_000);
beforeEach(async () => {
  recordsUsed(0);
  reported.length = 0;
  await d.publish('me', {});
});

interface Previewed extends Project {
  previewRunId: string;
}
type Confirm = Partial<Record<keyof typeof NOTHING, unknown>>;
const start = async (
  { projectId, previewRunId }: Omit<Previewed, 'planVersion'>,
  confirm: Confirm = {},
  { who = 'me', headers }: { who?: Who; headers?: Record<string, string> } = {},
  on = d,
): Promise<Reply> =>
  (await on.call(
    who,
    'intake.load.start',
    { projectId, previewRunId, confirm: { ...NOTHING, ...confirm } },
    headers,
  )) as Reply;
const refused = async (...of: Parameters<typeof start>) => refusalOf(await start(...of));

const FIRM = [['1', 'A firm', '']];
const table = (source: string, typeKey: string, fields: object[]) => ({
  ...{ source, target: { typeKey }, sourceId: 'Id', match: { by: 'link' }, fields },
});
const NAME = planned('x_name', 'Name');
async function previewed(tables: Tables, on = d): Promise<Previewed> {
  const project = await on.project('me', tables);
  return { ...project, previewRunId: await on.previewed('me', project) };
}
/** The project with another plan of which nobody settled anything, as the rules propose one. */
async function proposed({ projectId, planVersion }: Project, objects: object[]) {
  const input = { projectId, expectedVersion: planVersion, plan: { version: 1, objects } };
  const saved = okOf<{ planVersion: number }>(
    await d.call('me', 'intake.plan.save', input),
    'intake.plan.save',
  );
  await set(projectId, `plan_settled = '[]'`);
  const project = { projectId, planVersion: saved.planVersion };
  return { ...project, previewRunId: await d.previewed('me', project) };
}
const set = (projectId: string, what: string) =>
  d.sql(`update tenant.intake_projects set ${what} where tenant_id = $1::uuid and id = $2::uuid`, [
    d.tenantId,
    projectId,
  ]);
const loads = async (on = d) => (await on.runs()).filter(({ kind }) => kind === 'load');

/**
 * A project whose load changes a record, leaves a field, a column and a table behind and adds a
 * record. The table and the column are named as nothing else is.
 */
async function everything(): Promise<Previewed> {
  const made = await d.project('me', {
    firms: [
      ['1', 'Changes a record', 'cell-of-code'],
      ['2', 'New', ''],
    ],
    people: [['1', 'Ann', 'told', '', '', '']],
  });
  const record = await d.create('me', 'firm', { x_name: 'Stored' });
  await d.link(made, 'firms', '1', 'firm', record);
  const isNew = { newField: { key: 'x_new', type: 'text', label: 'New' } };
  return proposed(made, [
    table('firms', 'x_firm', [NAME, { ...planned('x_new', 'Name'), to: isNew }]),
  ]);
}

describe('intake.load.start', () => {
  it('answers each refusal with its own code and reason, in the order of the contract', async () => {
    const project = await everything();
    const { projectId, previewRunId } = project;
    recordsUsed(FULL);
    const before = await loads();

    // Everything is wrong at once, and is put right one after the other.
    await d.publish('me', { firm: { ...ALL, fields: { x_name: 'hidden' } } });
    await set(projectId, 'preview_run_id = null');
    // The preview itself, as if it were still at work.
    const setRun = (state: string) =>
      d.sql(
        `update tenant.intake_runs
            set state = $3, finished_at = case when $3 = 'done' then now() end
          where tenant_id = $1::uuid and id = $2::uuid`,
        [d.tenantId, previewRunId, state],
      );
    await setRun('queued');
    const readOnly = { [PREVIEW_HEADER]: PREVIEW_VALUES.readOnly };
    const nobodys = { projectId: newId(), previewRunId };
    for (const one of [project, nobodys]) {
      expect(await refused(one, {}, { headers: readOnly })).toBe('FORBIDDEN');
    }
    for (const one of [
      nobodys,
      { projectId, previewRunId: newId() },
      { ...project, projectId: 'x' },
    ])
      expect(await refused(one)).toBe('NOT_FOUND');
    for (const who of ['other', 'boss'] as const) {
      expect(await refused(project, {}, { who }), who).toBe('NOT_FOUND');
    }
    expect(await refused(project)).toBe('CONFLICT run_active');
    await setRun('done');
    expect(await refused(project)).toBe('CONFLICT preview_outdated');
    await set(projectId, `preview_run_id = '${previewRunId}'`);
    expect(await refused(project)).toBe('VALIDATION objects.0.fields.0.to.fieldKey:unknown_field');
    await d.publish('me', {});
    expect(await refused(project)).toBe('CONFLICT configuration_needed');

    const confirm: Confirm = { leaveOut: true };
    expect(await start(project, confirm)).toMatchObject({
      status: 409,
      data: {
        ...{ code: 'CONFLICT', defined: true },
        data: {
          reason: 'confirm_updates',
          missing: { updates: ['firms'], unusedColumns: [], unusedTables: [] },
        },
      },
    });
    confirm.updates = ['firms'];
    const column = { object: 'firms', column: 'Code' };
    const names = async () => {
      const { status, data } = await start(project, confirm);
      return [status, data.data];
    };
    const missing = (unusedTables: string[], unusedColumns: object[]) => [
      409,
      { reason: 'confirm_columns', missing: { updates: [], unusedColumns, unusedTables } },
    ];
    expect(await names()).toEqual(missing(['people'], [column]));
    confirm.unusedTables = ['people'];
    expect(await names()).toEqual(missing([], [column]));
    confirm.unusedColumns = [column];
    expect(await start(project, confirm)).toMatchObject({
      status: 402,
      data: { code: 'QUOTA_EXCEEDED', data: { key: 'records.count', used: FULL, limit: FULL } },
    });

    expect(await loads(), 'a refusal started a run').toEqual(before);
    expect(reported, 'a refusal is no failure').toEqual([]);
    recordsUsed(FULL - 1);
    const { runId } = okOf<{ runId: string }>(await start(project, confirm), 'intake.load.start');
    await d.runJobs();
    expect(await d.run(runId)).toMatchObject({ kind: 'load', state: 'done', error: null });
    expect(await refused(project, confirm), 'a preview is used once').toBe(
      'CONFLICT preview_outdated',
    );
  }, 120_000);

  it('gives the names to the person alone: no other refusal, log, audit entry or event has them', async () => {
    const said: unknown[] = [];
    const kinds = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const spies = kinds.map((kind) =>
      vi.spyOn(console, kind).mockImplementation((...all) => void said.push(...all)),
    );
    const project = await everything();
    const { projectId } = project;
    const answer = await start(project, { leaveOut: true, updates: ['firms'] });
    for (const spy of spies) spy.mockRestore();
    expect(JSON.stringify(answer.data), 'a cell').not.toContain('cell-of-code');
    expect(answer.data.data.missing.unusedColumns).toEqual([{ object: 'firms', column: 'Code' }]);

    const written = JSON.stringify([said, reported, await logOf(d, projectId)]);
    for (const name of ['Code', 'firms', 'people']) expect(written, name).not.toContain(name);
    // The reasons without names say so by leaving the member out.
    const other = await start(project);
    expect(other.data.data).toEqual({ reason: 'configuration_needed' });
  }, 60_000);

  it('is refused in a support session before it says whether there is such a project', async () => {
    const project = await previewed({ firms: FIRM, people: [] });
    const { cookie } = await supportSession(app, d.users.me, d as unknown as Workspace);
    for (const projectId of [project.projectId, newId()]) {
      const input = { projectId, previewRunId: project.previewRunId, confirm: NOTHING };
      const answer = await callAs(app, { host: d.host, cookie }, 'intake.load.start', input);
      expect(refusalOf(answer as Reply)).toBe('FORBIDDEN');
    }
  }, 60_000);

  it('is refused while the workspace has no import of records, and for a closed project', async () => {
    const without = await open(false);
    const project = await previewed({ firms: FIRM, people: [] }, without);
    expect(await refused(project, {}, {}, without)).toBe('CONFLICT imports_off');
    const other = { ...project, previewRunId: newId() };
    expect(await refused(other, {}, {}, without)).toBe('NOT_FOUND');
    expect(await loads(without)).toEqual([]);

    const closed = await previewed({ firms: FIRM, people: [] });
    const input = { projectId: closed.projectId, state: 'closed' };
    okOf(await d.call('me', 'intake.projects.update', input), 'intake.projects.update');
    expect(await refused(closed)).toBe('CONFLICT project_closed');
  }, 120_000);
});

describe('a load of a role that may create and not read', () => {
  it('writes the new rows, and tells no sum of what the records hold', async () => {
    await d.publish('me', { person: { create: ALL.create } });
    const people = [
      ['1', 'Unread one', 'told', '12.50', '1', ''],
      ['2', 'Unread two', '', '', '', ''],
    ];
    const project = await previewed({ firms: FIRM, people });
    const { runId } = okOf<{ runId: string }>(await start(project), 'intake.load.start');
    await d.runJobs();
    expect(await d.run(runId)).toMatchObject({ state: 'done', error: null });
    const { projectId } = project;
    const report = okOf<{ counts: { objects: object; totals: object[] } }>(
      await d.call('me', 'intake.report.get', { projectId, runId }),
      'intake.report.get',
    );
    expect(report.counts.objects).toMatchObject({ people: { rows: 2, created: 2, skipped: 0 } });
    expect(report.counts.totals).toEqual([
      { object: 'people', fieldKey: 'x_salary', currency: 'EUR', source: 1250, written: null },
    ]);
    const made = (await d.records('person')).filter(({ values }) =>
      String(values.x_name).startsWith('Unread'),
    );
    expect(made.map(({ values }) => values)).toMatchObject([
      { x_name: 'Unread one', x_note: 'told', x_salary: { amount: 1250, currency: 'EUR' } },
      { x_name: 'Unread two' },
    ]);
    // Their next import cannot say of a record they cannot read that it is there.
    const again = okOf<{ counts: { objects: object } }>(
      await d.call('me', 'intake.runs.get', {
        projectId,
        runId: await d.previewed('me', project),
      }),
      'intake.runs.get',
    );
    expect(again.counts.objects).toMatchObject({ people: { create: 0 } });
  }, 60_000);
});
