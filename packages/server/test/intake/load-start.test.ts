// `startLoad` (TIMPSS08a; docs/design/part-40-core.md 5.4, C7, C14; autobuild/SPEC.md Q40.135, Q40.139,
// Q40.145): each refusal and its order, what the person has to name, the quota, and the run it makes.
// Projects come from the procedures and the real jobs, on the workspace of the attack cases
// (`isolation/intake-cases/preview.ts`). The procedure over it, and with it the previews and the real
// support session, is TIMPSS09b's.
import { ForbiddenError, type UsageNow, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import { createRoleCache } from '@erp/permissions/server';
import { NotFoundError } from '@erp/records';
import { ORPCError } from '@orpc/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessFor } from '../../src/context.ts';
import { LOAD_MARK } from '../../src/intake/known.ts';
import { type LoadConfirm, startLoad, UnconfirmedError } from '../../src/intake/load-start.ts';
import { IntakeConflictError } from '../../src/intake/store.ts';
import { EXACT_RECORDS_MAX, quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { liveRecordsOf } from '../../src/limits/record-count.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { testApp } from '../../src/testing.ts';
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
import { logOf } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
const usageBefore = setQuotaUsage(quotaUsageCache());
afterAll(async () => {
  setQuotaUsage(usageBefore);
  await closeConnections();
  vi.resetModules();
});
useJobs();

let d: Desk;
beforeAll(async () => {
  const app = testApp();
  d = await openDesk(() => ({ app }));
  for (const feature of ['intake.core', 'records.csv']) {
    await grantTenantFeature(d.tenantId, feature);
  }
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = '{"intake.projects": 1000}'
        where tenant_id = $1::uuid`,
      [d.tenantId],
    ),
  );
}, 120_000);
beforeEach(async () => {
  await d.publish('me', {});
  recordsUsed(0);
});

/** The workspace holds `records` records; `then` runs once, when the quota asks for them. */
function recordsUsed(records: number, then: () => Promise<unknown> = async () => {}): void {
  const latestDay = new Date().toISOString().slice(0, 10);
  const rows: UsageNow[] = [{ metric: 'records', latest: records, latestDay, monthSum: 0 }];
  let isAsked = false;
  const read = async () => {
    if (!isAsked) {
      isAsked = true;
      await then();
    }
    return rows;
  };
  setQuotaUsage(quotaUsageCache({ read }));
}

// ---------- a call ----------

type Around = Partial<Record<keyof TenantContext, unknown>>;
/** The context of a request of `who`, with the access of now; `around` replaces parts of it. */
async function contextOf(who: Who, around: Around = {}): Promise<TenantContext> {
  const { tenantId, db } = d;
  const user = { id: d.users[who] };
  const actor = { userId: user.id, staffId: null, requestId: 'load-start' };
  const features = ['intake.core', 'records.csv'];
  const access = await accessFor(
    { tenantId, user, features, db, actor },
    { roles: createRoleCache({ ttlMs: 0 }) },
  );
  return {
    ...access,
    ...{ tenant: { id: tenantId }, session: { supportStaffId: null }, limits: {} },
    ...{ user, db, actor, features },
    ...around,
  } as unknown as TenantContext;
}

interface Previewed extends Project {
  previewRunId: string;
}
interface Asked {
  confirm?: Partial<LoadConfirm>;
  who?: Who;
  around?: Around;
}
const load = async (
  { projectId, previewRunId }: Omit<Previewed, 'planVersion'>,
  { confirm = {}, who = 'me', around = {} }: Asked = {},
): Promise<string> => {
  const input = { projectId, previewRunId, confirm: { ...NOTHING, ...confirm } };
  return (await startLoad(await contextOf(who, around), input)).runId;
};
/** An error as one line, with the keys a `confirm_…` names. */
function lineOf(error: unknown): string {
  if (error instanceof UnconfirmedError) {
    const { updates, unusedColumns, unusedTables } = error.missing;
    const columns = unusedColumns.map(({ object, column }) => `${object}.${column}`);
    return [error.reason, ...updates, ...unusedTables, ...columns].join(' ');
  }
  if (error instanceof IntakeConflictError) return error.reason;
  if (error instanceof NotFoundError) return 'NOT_FOUND';
  if (error instanceof ForbiddenError) return 'FORBIDDEN';
  if (error instanceof ValidationError) {
    return ['VALIDATION', ...error.issues.map(({ path, code }) => `${path}:${code}`)].join(' ');
  }
  if (error instanceof ORPCError) return error.code;
  throw error;
}
const refused = (...of: Parameters<typeof load>): Promise<string> =>
  load(...of).then(() => 'started', lineOf);

// ---------- a project ----------

const FIRM = [['1', 'A firm', '']];
const TWO: Tables = { firms: FIRM, people: [['1', 'Ann', 'told', '', '', '']] };
/** A project of `me` with its preview; `updates` of its firms are records already. */
async function previewed(tables: Tables, updates = 0): Promise<Previewed> {
  const project = await d.project('me', tables);
  for (let id = 1; id <= updates; id++) {
    const record = await d.create('me', 'firm', { x_name: `Stored ${id}` });
    await d.link(project, 'firms', String(id), 'firm', record);
  }
  return { ...project, previewRunId: await d.previewed('me', project) };
}
const table = (source: string, typeKey: string, fields: object[]) => ({
  ...{ source, target: { typeKey }, sourceId: 'Id', match: { by: 'link' }, fields },
});
const NAME = planned('x_name', 'Name');
const save = async (
  { projectId, planVersion }: Project,
  objects: object[],
  checked: object[] = [],
): Promise<Project> => {
  const plan = { version: 1, objects };
  const input = { projectId, expectedVersion: planVersion, plan, checked };
  const saved = okOf<{ planVersion: number }>(
    await d.call('me', 'intake.plan.save', input),
    'intake.plan.save',
  );
  return { projectId, planVersion: saved.planVersion };
};
/** Saves a plan of which nobody settled anything, as one the rules proposed, and previews it. */
async function proposed(project: Project, objects: object[]): Promise<Previewed> {
  const saved = await save(project, objects);
  await set(project.projectId, `plan_settled = '[]'`);
  return { ...saved, previewRunId: await d.previewed('me', saved) };
}
const set = (projectId: string, what: string) =>
  d.sql(`update tenant.intake_projects set ${what} where tenant_id = $1::uuid and id = $2::uuid`, [
    d.tenantId,
    projectId,
  ]);
const point = ({ projectId, previewRunId }: Previewed) =>
  set(projectId, `preview_run_id = '${previewRunId}'`);
/** Brings a run to an end, or back, without its job. */
const setRun = (runId: string, state: string, code: string | null = null) =>
  d.sql(
    `update tenant.intake_runs
        set state = $3, error_code = $4, finished_at = case when $3 <> 'queued' then now() end
      where tenant_id = $1::uuid and id = $2::uuid`,
    [d.tenantId, runId, state, code],
  );
const loadsOf = async ({ projectId }: Project) =>
  (
    await d.sql<{ id: string }>(
      `select id::text as id from tenant.intake_runs
        where tenant_id = $1::uuid and project_id = $2::uuid and kind = 'load'`,
      [d.tenantId, projectId],
    )
  ).map(({ id }) => id);

/** Above what is counted at each question: held against the last measure, which `recordsUsed` sets. */
const FULL = EXACT_RECORDS_MAX + 10;
const ENFORCED = { 'limits.enforce': 1, 'records.count': FULL };

// ---------- the run ----------

describe('a load that starts', () => {
  it('keeps its own copy of what it writes with, uses the preview up and queues its job', async () => {
    const made = await d.project('me', { firms: [['1', 'A firm', 'C1']], people: [] });
    await d.call('me', 'intake.projects.update', {
      projectId: made.projectId,
      options: { setsOff: ['workflows', 'ai'], defaultCountry: 'SE', zone: 'Europe/Stockholm' },
    });
    const isNew = { newField: { key: 'x_new', type: 'text', label: 'New' } };
    const code = { ...planned('x_code', 'Code'), to: isNew };
    const project = await proposed(made, [
      table('firms', 'x_firm', [NAME, code]),
      table('people', 'x_person', [NAME]),
    ]);
    const { projectId, previewRunId, planVersion } = project;
    const runId = await load(project, { confirm: { leaveOut: true } });

    const of = async () =>
      (
        await d.sql(
          `select r.kind, r.state, r.plan = p.plan as "isPlan", r.plan_version as version,
                  r.sets_off as "setsOff", r.leave_out as "leaveOut", r.cursor, r.counts,
                  p.preview_run_id as preview
             from tenant.intake_runs r
             join tenant.intake_projects p on p.tenant_id = r.tenant_id and p.id = r.project_id
            where r.tenant_id = $1::uuid and r.id = $2::uuid`,
          [d.tenantId, runId],
        )
      )[0];
    const [collect] = (await d.sql<{ id: string }>(
      `select id::text as id from tenant.intake_runs
        where tenant_id = $1::uuid and project_id = $2::uuid and kind = 'collect'`,
      [d.tenantId, projectId],
    )) as [{ id: string }];
    const row = await of();
    expect(row).toEqual({
      ...{ kind: 'load', state: 'queued', isPlan: true, version: planVersion, leaveOut: true },
      setsOff: ['workflows', 'ai'],
      cursor: {
        [LOAD_MARK]: {
          options: { defaultCountry: 'SE', zone: 'Europe/Stockholm' },
          collectRunId: collect.id,
        },
      },
      counts: {
        noHome: {
          objects: [],
          columns: [{ object: 'firms', column: 'Code', filled: 1, reason: 'needs_new' }],
          options: [],
        },
      },
      preview: null,
    });
    expect((await logOf(d, runId)).map(({ log, name, detail }) => [log, name, detail])).toEqual(
      expect.arrayContaining([
        [
          ...['audit', 'intake.load.start'],
          expect.objectContaining({ projectId, runId, previewRunId, planVersion, leaveOut: true }),
        ],
        ['event', 'intake.run.changed', expect.objectContaining({ runId, state: 'queued' })],
        ['event', 'job.intake.load', expect.objectContaining({ runId })],
      ]),
    );

    // What the project says later is not what the run does.
    await setRun(runId, 'done');
    okOf(
      await d.call('me', 'intake.projects.update', { projectId, options: { setsOff: [] } }),
      'intake.projects.update',
    );
    expect(await of()).toMatchObject({ setsOff: ['workflows', 'ai'] });
  });

  it('uses a preview once, however the load ended', async () => {
    const project = await previewed({ firms: FIRM, people: [] });
    let previewRunId = project.previewRunId;
    for (const [state, code] of [
      ['done', null],
      ['cancelled', null],
      ['failed', 'outdated'],
    ] as const) {
      const now = { ...project, previewRunId };
      const runId = await load(now);
      expect(await refused(now), 'while it runs').toBe('run_active');
      await setRun(runId, state, code);
      expect(await refused(now), `after ${state} ${code}`).toBe('preview_outdated');
      // A new preview decides again; the used one stays used.
      previewRunId = await d.previewed('me', project);
      expect(await refused(now), 'the older preview').toBe('preview_outdated');
    }
    expect(await refused({ ...project, previewRunId })).toBe('started');
  }, 60_000);

  it('makes one run of two starts at once', async () => {
    const project = await previewed({ firms: FIRM, people: [] });
    const answers = await Promise.all([refused(project), refused(project)]);
    expect(answers.sort()).toEqual(['run_active', 'started']);
    expect(await loadsOf(project)).toHaveLength(1);
  });

  it('asks again with the project locked what may have changed since it was judged', async () => {
    const between = async (then: (project: Previewed) => Promise<unknown>) => {
      const project = await previewed({ firms: FIRM, people: [] });
      recordsUsed(0, () => then(project));
      const limits = ENFORCED;
      const answer = await refused(project, { around: { limits } });
      return [answer, (await loadsOf(project)).length];
    };
    // The one that comes between has no limit, so it does not ask the quota.
    expect(await between((project) => load(project))).toEqual(['run_active', 1]);
    expect(await between((project) => save(project, [table('firms', 'x_firm', [NAME])]))).toEqual([
      'preview_outdated',
      0,
    ]);
    expect(
      await between(({ projectId }) =>
        d.call('me', 'intake.projects.update', { projectId, state: 'closed' }),
      ),
    ).toEqual(['project_closed', 0]);
  }, 60_000);

  it('takes what the project sets off as it is at the write, and the consent as it was given', async () => {
    const copyOf = async (runId: string) =>
      (
        await d.sql(
          `select sets_off as "setsOff", leave_out as "leaveOut" from tenant.intake_runs
            where tenant_id = $1::uuid and id = $2::uuid`,
          [d.tenantId, runId],
        )
      )[0];
    const project = await previewed({ firms: FIRM, people: [] });
    const { projectId } = project;
    await d.call('me', 'intake.projects.update', { projectId, options: { setsOff: ['ai'] } });
    // Switched off after everything was judged: that leaves the preview, so the load still starts.
    recordsUsed(0, async () =>
      okOf(
        await d.call('me', 'intake.projects.update', { projectId, options: { setsOff: [] } }),
        'intake.projects.update',
      ),
    );
    const runId = await load(project, { around: { limits: ENFORCED } });
    // Nobody agreed to leave anything out, so the run does not say so.
    expect(await copyOf(runId)).toEqual({ setsOff: [], leaveOut: false });
  });
});

// ---------- the refusals ----------

describe('the refusals', () => {
  it('come in their order: each while everything after it is wrong too', async () => {
    const made = await d.project('me', {
      firms: [
        ['1', 'Changes a record', 'C1'],
        ['2', 'New', ''],
      ],
      people: [['1', 'Ann', 'told', '', '', '']],
    });
    const record = await d.create('me', 'firm', { x_name: 'Stored' });
    await d.link(made, 'firms', '1', 'firm', record);
    const isNew = { newField: { key: 'x_new', type: 'text', label: 'New' } };
    const project = await proposed(made, [
      table('firms', 'x_firm', [NAME]),
      table('people', 'x_person', [
        NAME,
        planned('x_note', 'Note'),
        { ...planned('x_new', 'Pay'), to: isNew },
      ]),
    ]);
    const { projectId, previewRunId } = project;

    // Everything is wrong at once, and is put right one after the other.
    recordsUsed(FULL);
    await d.publish('me', { person: { ...ALL, fields: { x_note: 'hidden' } } });
    await set(projectId, `preview_run_id = null, state = 'closed'`);
    await setRun(previewRunId, 'queued');
    const around: Around = { limits: ENFORCED, features: ['intake.core'] };
    const session = { supportStaffId: newId() };
    const ask = (confirm: Partial<LoadConfirm> = {}, more: Around = {}) =>
      refused(project, { confirm, around: { ...around, ...more } });

    const nobodys = { projectId: newId(), previewRunId };
    expect(await refused(nobodys, { around: { ...around, session } })).toBe('FORBIDDEN');
    expect(await ask({}, { session })).toBe('FORBIDDEN');
    for (const one of [nobodys, { projectId: 'no id', previewRunId }]) {
      expect(await refused(one, { around })).toBe('NOT_FOUND');
    }
    for (const who of ['other', 'boss'] as const) {
      expect(await refused(project, { around, who })).toBe('NOT_FOUND');
    }
    for (const id of [newId(), 'no id']) {
      expect(await refused({ projectId, previewRunId: id }, { around })).toBe('NOT_FOUND');
    }
    expect(await ask()).toBe('project_closed');
    await set(projectId, `state = 'open'`);
    expect(await ask()).toBe('run_active');
    await setRun(previewRunId, 'done');
    expect(await ask()).toBe('preview_outdated');
    await point(project);
    expect(await ask()).toBe('imports_off');
    around.features = ['intake.core', 'records.csv'];
    expect(await ask()).toBe('VALIDATION objects.1.fields.1.to.fieldKey:unknown_field');
    await d.publish('me', {});
    expect(await ask()).toBe('configuration_needed');
    const confirm: Partial<LoadConfirm> = { leaveOut: true };
    expect(await ask(confirm)).toBe('confirm_updates firms');
    // A name that is no such table settles nothing.
    expect(await ask({ ...confirm, updates: ['people'] })).toBe('confirm_updates firms');
    confirm.updates = ['firms'];
    expect(await ask(confirm)).toBe('confirm_columns firms.Code');
    confirm.unusedColumns = [{ object: 'firms', column: 'Code' }];
    expect(await ask(confirm)).toBe('QUOTA_EXCEEDED');

    expect(await loadsOf(project), 'a refusal made a run').toEqual([]);
    recordsUsed(0);
    expect(await ask(confirm)).toBe('started');
  }, 60_000);

  it('a preview of another project is as unknown as none, and another run is no preview', async () => {
    const [one, two] = [
      await previewed({ firms: FIRM, people: [] }),
      await previewed({ firms: FIRM, people: [] }),
    ];
    expect(await refused({ ...one, previewRunId: two.previewRunId })).toBe('NOT_FOUND');
    const [collect] = await d.sql<{ id: string }>(
      `select id::text as id from tenant.intake_runs
        where tenant_id = $1::uuid and project_id = $2::uuid and kind = 'collect'`,
      [d.tenantId, one.projectId],
    );
    expect(await refused({ ...one, previewRunId: String(collect?.id) })).toBe('preview_outdated');
  });

  it('an option only the file holds needs the person to leave it out', async () => {
    const project = await previewed({ firms: FIRM, people: [] });
    // As the preview counts the texts of a choice the plan makes options of.
    const options = [{ object: 'firms', column: 'Name', distinct: 1, count: 1 }];
    await d.sql(
      `update tenant.intake_runs set counts = jsonb_set(counts, '{noHome,options}', $3::jsonb)
        where tenant_id = $1::uuid and id = $2::uuid`,
      [d.tenantId, project.previewRunId, JSON.stringify(options)],
    );
    expect(await refused(project)).toBe('configuration_needed');
    expect(await refused(project, { confirm: { leaveOut: true } })).toBe('started');
  });
});

// ---------- what stays behind ----------

describe('what the plan leaves behind', () => {
  /** A column nobody reads, and a table that is not in the plan. */
  const left = async (): Promise<Previewed> => {
    const made = await d.project('me', { ...TWO, firms: [['1', 'A firm', 'C1']] });
    return proposed(made, [table('firms', 'x_firm', [NAME])]);
  };
  const column = { object: 'firms', column: 'Code' };

  it('is named by the refusal, then by the person: each table and each column', async () => {
    const project = await left();
    const ask = (confirm: Partial<LoadConfirm>) => refused(project, { confirm });
    expect(await ask({})).toBe('confirm_columns people firms.Code');
    expect(await ask({ unusedColumns: [column] })).toBe('confirm_columns people');
    expect(await ask({ unusedTables: ['people'] })).toBe('confirm_columns firms.Code');
    // The same column of another table, a table as a column and the other way round say nothing.
    const others = [
      { object: 'people', column: 'Code' },
      { object: 'firms', column: 'Name' },
    ];
    expect(await ask({ unusedColumns: others, unusedTables: ['firms', 'Code'] })).toBe(
      'confirm_columns people firms.Code',
    );
    expect(await ask({ unusedColumns: [column], unusedTables: ['people'] })).toBe('started');
  });

  it('is not asked again once it was settled', async () => {
    let now: Project = await left();
    now = await save(now, [table('firms', 'x_firm', [NAME])], [{ table: 'firms', column: 'Code' }]);
    // Who puts a table in and takes it out again has settled it.
    now = await save(now, [table('firms', 'x_firm', [NAME]), table('people', 'x_person', [NAME])]);
    now = await save(now, [table('firms', 'x_firm', [NAME])]);
    expect(await refused({ ...now, previewRunId: await d.previewed('me', now) })).toBe('started');
  });

  it('is what is left now, not what the preview counted', async () => {
    const project = await left();
    await d.sql(
      `update tenant.intake_runs
          set counts = jsonb_set(counts, '{noHome}', '{"objects": [], "columns": [], "options": []}')
        where tenant_id = $1::uuid and id = $2::uuid`,
      [d.tenantId, project.previewRunId],
    );
    expect(await refused(project)).toBe('confirm_columns people firms.Code');
  });
});

// ---------- the quota ----------

describe('the quota of records', () => {
  const firms = (n: number) => Array.from({ length: n }, (_, i) => [`${i + 1}`, `Firm ${i}`, '']);
  const confirm = { updates: ['firms'] };
  const around = { limits: ENFORCED };

  it('lets a full workspace, and one over its limit, change records but add none', async () => {
    const adds = await previewed({ firms: firms(2), people: [] }, 1);
    for (const used of [FULL, FULL + 2]) {
      recordsUsed(used);
      expect(await refused(adds, { confirm, around }), `${used} of ${FULL}`).toBe('QUOTA_EXCEEDED');
      const unknown = { projectId: newId(), previewRunId: newId() };
      expect(await refused(unknown, { around })).toBe('NOT_FOUND');
      const changes = await previewed({ firms: firms(1), people: [] }, 1);
      expect(await refused(changes, { confirm, around }), `${used} of ${FULL}`).toBe('started');
    }
    expect(await loadsOf(adds)).toEqual([]);
    // Where the limits are only watched nothing is refused.
    const limits = { ...ENFORCED, 'limits.enforce': 0 };
    expect(await refused(adds, { confirm, around: { limits } })).toBe('started');
  }, 60_000);

  it('counts the new records of all tables, and no update', async () => {
    const project = await previewed({ ...TWO, firms: firms(3) }, 2);
    // One firm and one person are new, two firms are not.
    recordsUsed(FULL - 1);
    const error = await load(project, { confirm, around }).catch((e: unknown) => e);
    expect(error).toMatchObject({
      ...{ code: 'QUOTA_EXCEEDED', status: 402 },
      data: { key: 'records.count', used: FULL - 1, limit: FULL },
    });
    recordsUsed(FULL - 2);
    expect(await refused(project, { confirm, around })).toBe('started');
  });

  it('holds a small limit against the records there are now, whatever was measured last', async () => {
    const project = await previewed({ firms: firms(2), people: [] });
    const live = await liveRecordsOf(d.tenantId)(EXACT_RECORDS_MAX);
    const room = (rows: number) => ({
      limits: { 'limits.enforce': 1, 'records.count': live + rows },
    });
    recordsUsed(0);
    const error = await load(project, { around: room(1) }).catch((e: unknown) => e);
    expect(error).toMatchObject({
      code: 'QUOTA_EXCEEDED',
      data: { key: 'records.count', used: live, limit: live + 1 },
    });
    recordsUsed(FULL);
    expect(await refused(project, { around: room(2) })).toBe('started');
  });
});
