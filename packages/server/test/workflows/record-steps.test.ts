// The record steps of the workflow engine (docs/design/part-08.md 2.30, 2.36, 2.42, 4.5 "Step
// runners", section 5 procedure cases 7 and 8; step T08ES04), with their own runners: a condition
// takes `then` or `else` (an empty result takes `else`); `createRecord` with `saveAs` names the
// record a later `updateRecord` writes; an update of the trigger record writes one version, an
// update whose values already hold writes none; a `trigger` principal who may not update the
// record fails `forbidden` and nothing is written; a role run creates a record with no creator
// and no owner; a record the principal cannot read is `not_found`; a refused value is
// `invalid_value`. Each code has its text in the catalog.
import type { ConfigObject } from '@erp/config';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordRow, RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import en from '../../../i18n/locales/en.json' with { type: 'json' };
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { RUN_ERROR_CODES } from '../../src/workflows/codes.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { startRun } from '../../src/workflows/runs.ts';
import { runnerOf } from '../../src/workflows/steps/index.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  COMPANY,
  crmWorkspace,
  DEAL,
  NAME,
  objectOf,
  PROBABILITY,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

const DESCRIPTION = objectOf('field', 'description', DEAL).id;
const COMPANY_FIELD = objectOf('field', 'company', DEAL).id;
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const ADDRESS = objectOf('field', 'address', COMPANY).id;

/** A service role that reads, creates and updates deals. */
const BOT_ROLE = '0190f300-0000-7000-8000-00000000e401';
/** A service role that reads only won deals (and may update deals). */
const WON_ROLE = '0190f300-0000-7000-8000-00000000e402';
const roles: ConfigObject[] = [
  {
    id: BOT_ROLE,
    kind: 'role',
    key: 'x_wf_bot',
    rev: 1,
    body: {
      name: { en: 'Workflow bot' },
      grants: {},
      rules: {
        [DEAL]: { read: { allow: true }, create: { allow: true }, update: { allow: true } },
        [COMPANY]: { read: { allow: true }, update: { allow: true } },
      },
    },
  } as ConfigObject,
  {
    id: WON_ROLE,
    kind: 'role',
    key: 'x_wf_won',
    rev: 1,
    body: {
      name: { en: 'Won deals only' },
      grants: {},
      rules: {
        [DEAL]: {
          read: {
            allow: true,
            when: { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } } },
          },
          update: { allow: true },
        },
      },
    },
  } as ConfigObject,
];

const f = (formula: string) => ({ formula });
const S = Object.fromEntries(
  [
    'cond',
    'then',
    'else',
    'create',
    'updateChild',
    'updateTrigger',
    'noop',
    'touch',
    'botCreate',
    'botUpdate',
    'wonUpdate',
    'badCreate',
  ].map((k) => [k, newId()]),
) as Record<string, string>;
const W = {
  branch: newId(),
  chain: newId(),
  noop: newId(),
  touch: newId(),
  bot: newId(),
  won: newId(),
  bad: newId(),
};
type RunAs = { kind: 'trigger' } | { kind: 'role'; roleId: string };
const bodyOf = (name: string, start: string, steps: unknown[], runAs: RunAs) => ({
  name: { en: name },
  enabled: true,
  start,
  trigger: { kind: 'button', typeId: DEAL },
  runAs,
  steps,
});
const condition = (id: string, formula: string, then: string, otherwise: string) => ({
  id,
  type: 'condition',
  when: { formula },
  then,
  else: otherwise,
});
const asTrigger: RunAs = { kind: 'trigger' };
const BODIES: Record<keyof typeof W, ReturnType<typeof bodyOf>> = {
  branch: bodyOf(
    'Likely deals',
    S.cond as string,
    [
      condition(S.cond as string, 'probability > 50', S.then as string, S.else as string),
      {
        id: S.then,
        type: 'updateRecord',
        target: { kind: 'trigger' },
        values: { [DESCRIPTION]: f('"likely"') },
      },
      {
        id: S.else,
        type: 'updateRecord',
        target: { kind: 'trigger' },
        values: { [DESCRIPTION]: f('"unlikely"') },
      },
    ],
    asTrigger,
  ),
  chain: bodyOf(
    'Follow-up deal',
    S.create as string,
    [
      {
        id: S.create,
        type: 'createRecord',
        typeId: DEAL,
        values: { [NAME]: f('"Follow-up of " & name'), [STAGE]: f('stage') },
        saveAs: 'follow_up',
        next: S.updateChild,
      },
      {
        id: S.updateChild,
        type: 'updateRecord',
        target: { kind: 'var', name: 'follow_up' },
        values: { [DESCRIPTION]: f('"Started from " & name'), [PROBABILITY]: f('probability') },
        next: S.updateTrigger,
      },
      {
        id: S.updateTrigger,
        type: 'updateRecord',
        target: { kind: 'trigger' },
        values: { [PROBABILITY]: f('probability + 1') },
      },
    ],
    asTrigger,
  ),
  noop: bodyOf(
    'Nothing to change',
    S.noop as string,
    [
      {
        id: S.noop,
        type: 'updateRecord',
        target: { kind: 'trigger' },
        values: { [NAME]: f('name'), [STAGE]: f('stage'), [PROBABILITY]: f('probability') },
      },
    ],
    asTrigger,
  ),
  touch: bodyOf(
    'Touch',
    S.touch as string,
    [
      {
        id: S.touch,
        type: 'updateRecord',
        target: { kind: 'trigger' },
        values: { [DESCRIPTION]: f('"touched"') },
      },
    ],
    asTrigger,
  ),
  bot: bodyOf(
    'Bot copy',
    S.botCreate as string,
    [
      {
        id: S.botCreate,
        type: 'createRecord',
        typeId: DEAL,
        values: { [NAME]: f('"Bot copy of " & name'), [STAGE]: f('stage') },
        saveAs: 'copy',
        next: S.botUpdate,
      },
      {
        id: S.botUpdate,
        type: 'updateRecord',
        target: { kind: 'formula', typeId: COMPANY, id: f('company') },
        values: { [ADDRESS]: f('"Copied to " & copy.name') },
      },
    ],
    { kind: 'role', roleId: BOT_ROLE },
  ),
  won: bodyOf(
    'Won only',
    S.wonUpdate as string,
    [
      {
        id: S.wonUpdate,
        type: 'updateRecord',
        target: { kind: 'trigger' },
        values: { [DESCRIPTION]: f('"won"') },
      },
    ],
    { kind: 'role', roleId: WON_ROLE },
  ),
  bad: bodyOf(
    'No name',
    S.badCreate as string,
    [{ id: S.badCreate, type: 'createRecord', typeId: DEAL, values: { [STAGE]: f('stage') } }],
    asTrigger,
  ),
};
const workflowObjects = (Object.keys(W) as (keyof typeof W)[]).map(
  (k) =>
    ({ id: W[k], kind: 'workflow', key: `x_wf_rs_${k}`, rev: 1, body: BODIES[k] }) as ConfigObject,
);

let ws: Workspace;
let admin: RecordStore;
let sales: RecordStore;

beforeAll(async () => {
  ws = await crmWorkspace('standard', [...roles, ...workflowObjects]);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true });
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  const storeOf = async (userId: string) =>
    (await principalOf(ws.db, { kind: 'user', userId, roleId: null }, 'wf-record-steps-test'))
      .store;
  admin = await storeOf(ws.members.admin.userId);
  sales = await storeOf(ws.members.sales.userId);
}, 120_000);

afterAll(async () => {
  setStepRuntime(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
}, 30_000);

/** A deal of the sales member (who may update it), or of `store`'s user. */
const deal = async (
  name: string,
  values: Record<string, unknown> = {},
  store: RecordStore = sales,
): Promise<RecordRow> =>
  store.create(DEAL, {
    values: { [NAME]: name, [STAGE]: 'lead', ...values } as Parameters<
      RecordStore['create']
    >[1]['values'],
  });

/** Starts workflow `workflowId` on `recordId` as clicked by `startedBy` (the sales member). */
async function start(
  workflowId: string,
  recordId: string,
  startedBy: string = ws.members.sales.userId,
): Promise<string> {
  const result = await startRun(
    ws.db,
    null,
    { workflowId, trigger: { kind: 'button', recordId, commandId: newId() }, startedBy, depth: 1 },
    { runtime: runtimeReader() },
  );
  if (!('runId' in result)) throw new Error(`skipped: ${result.skipped}`);
  return result.runId;
}

const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });

const asOwner = <T>(fn: (tx: SqlRunner & { tenantId: string }) => Promise<T>): Promise<T> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn({ tenantId: ws.tenantId, query: (sql, params) => c.query(sql, params) });
    await c.query('commit');
    return out;
  });

type Row = Record<string, unknown>;
const state = (runId: string) =>
  asOwner(async (tx) => {
    const [run] = await tx.query(
      'select * from tenant.workflow_runs where tenant_id = $1 and id = $2',
      [tx.tenantId, runId],
    );
    const steps = await tx.query(
      'select * from tenant.workflow_step_runs where tenant_id = $1 and run_id = $2 order by seq',
      [tx.tenantId, runId],
    );
    return { run: run as Row, steps: steps as Row[] };
  });

const read = async (id: string): Promise<RecordRow> => {
  const row = await admin.get(DEAL, id);
  if (!row) throw new Error('the deal is gone');
  return row;
};

describe('record steps', () => {
  it('each runner is defined', () => {
    for (const type of ['condition', 'createRecord', 'updateRecord']) {
      expect(typeof runnerOf(type), type).toBe('function');
    }
  });

  it('a condition takes then for a true result, else for false and for an empty one', async () => {
    const likely = await deal('Likely', { [PROBABILITY]: 80 });
    const unlikely = await deal('Unlikely', { [PROBABILITY]: 10 });
    const unknown = await deal('Unknown');
    const runs = {
      likely: await start(W.branch, likely.id),
      unlikely: await start(W.branch, unlikely.id),
      unknown: await start(W.branch, unknown.id),
    };
    await runJobs();
    const taken = async (runId: string) => {
      const { run, steps } = await state(runId);
      expect(run.status).toBe('done');
      expect(steps[0]?.output).toEqual({ branch: expect.stringMatching(/^(then|else)$/) });
      return [(steps[0]?.output as { branch?: string } | undefined)?.branch, steps[1]?.step_id];
    };
    expect(await taken(runs.likely)).toEqual(['then', S.then]);
    expect(await taken(runs.unlikely)).toEqual(['else', S.else]);
    expect(await taken(runs.unknown)).toEqual(['else', S.else]);
    expect((await read(likely.id)).values[DESCRIPTION]).toBe('likely');
    expect((await read(unlikely.id)).values[DESCRIPTION]).toBe('unlikely');
    expect((await read(unknown.id)).values[DESCRIPTION]).toBe('unlikely');
  }, 40_000);

  it('a created record saved as a variable is updated by a later step; the trigger record gets one version', async () => {
    const parent = await deal('Parent', { [PROBABILITY]: 40 });
    const runId = await start(W.chain, parent.id);
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run).toMatchObject({ status: 'done', steps_done: 3, error_code: null });
    const childId = (run.vars as { follow_up: { id: string } }).follow_up.id;
    expect(steps[0]?.output).toEqual({ recordId: childId });
    expect(steps[1]?.output).toEqual({ recordId: childId });
    expect(steps[2]?.output).toEqual({ recordId: parent.id });
    const child = await read(childId);
    expect(child.values).toMatchObject({
      [NAME]: 'Follow-up of Parent',
      [STAGE]: 'lead',
      [DESCRIPTION]: 'Started from Parent',
      [PROBABILITY]: 40,
    });
    // Created by the person the run acts as, and updated once.
    expect(child.createdBy).toBe(ws.members.sales.userId);
    expect(child.version).toBe(2);
    const after = await read(parent.id);
    expect(after.version).toBe(parent.version + 1);
    expect(after.values[PROBABILITY]).toBe(41);
    // The create was a command of the step run: its id is in the command log.
    const logged = await asOwner((tx) =>
      tx.query('select 1 from tenant.command_log where tenant_id = $1 and command_id = $2', [
        tx.tenantId,
        steps[0]?.command_id,
      ]),
    );
    expect(logged).toHaveLength(1);
  }, 40_000);

  it('an update whose values already hold writes no version', async () => {
    const same = await deal('Steady', { [PROBABILITY]: 5 });
    const runId = await start(W.noop, same.id);
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run.status).toBe('done');
    expect(steps[0]?.output).toEqual({ recordId: same.id, skipped: true });
    const after = await read(same.id);
    expect(after.version).toBe(same.version);
    expect(after.updatedAt).toBe(same.updatedAt);
  }, 40_000);

  it('a trigger principal who may not update the record fails forbidden, and nothing is written', async () => {
    // The admin's deal: the sales member reads it but updates only their own deals.
    const theirs = await deal('Not yours', {}, admin);
    const runId = await start(W.touch, theirs.id, ws.members.sales.userId);
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run).toMatchObject({
      status: 'failed',
      error_code: 'forbidden',
      error_step_id: S.touch,
    });
    expect(steps[0]).toMatchObject({ status: 'failed', error_code: 'forbidden' });
    const after = await read(theirs.id);
    expect(after.version).toBe(theirs.version);
    expect(after.values[DESCRIPTION]).toBeUndefined();
    const logged = await asOwner((tx) =>
      tx.query('select 1 from tenant.command_log where tenant_id = $1 and command_id = $2', [
        tx.tenantId,
        steps[0]?.command_id,
      ]),
    );
    expect(logged).toHaveLength(0);
  }, 40_000);

  it("a role run's created record has no creator and no owner; a formula names the record to update", async () => {
    const company = await admin.create(COMPANY, { values: { [COMPANY_NAME]: 'Acme' } });
    const source = await deal('Source', { [COMPANY_FIELD]: company.id });
    const runId = await start(W.bot, source.id);
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run).toMatchObject({ status: 'done', principal_kind: 'role', principal_user_id: null });
    const copyId = (run.vars as { copy: { id: string } }).copy.id;
    expect(steps[0]?.output).toEqual({ recordId: copyId });
    expect(steps[1]?.output).toEqual({ recordId: company.id });
    const copy = await read(copyId);
    expect(copy.createdBy).toBeNull();
    expect(copy.ownerId).toBeNull();
    expect(copy.values[NAME]).toBe('Bot copy of Source');
    const updated = await admin.get(COMPANY, company.id);
    expect(updated?.values[ADDRESS]).toBe('Copied to Bot copy of Source');
    expect(updated?.version).toBe(company.version + 1);
  }, 40_000);

  it('a record the principal cannot read is not_found', async () => {
    const lead = await deal('Still a lead');
    const runId = await start(W.won, lead.id);
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run).toMatchObject({ status: 'failed', error_code: 'not_found' });
    expect(steps[0]).toMatchObject({ status: 'failed', error_code: 'not_found' });
    expect((await read(lead.id)).version).toBe(lead.version);
  }, 40_000);

  it('a value the record refuses is invalid_value, its detail the field and the code only', async () => {
    const source = await deal('Nameless copy');
    const runId = await start(W.bad, source.id);
    await runJobs();
    const { run, steps } = await state(runId);
    expect(run).toMatchObject({ status: 'failed', error_code: 'invalid_value' });
    expect(steps[0]?.error_detail).toBe(`${NAME}:required`);
  }, 40_000);

  it('every code a run fails with has its text in the catalog', () => {
    const texts = (en as { workflows: { errors: Record<string, string> } }).workflows.errors;
    for (const code of RUN_ERROR_CODES) {
      expect(texts[code], code).toMatch(/\S/);
    }
    expect(RUN_ERROR_CODES).toContain('invalid_value');
  });
});
