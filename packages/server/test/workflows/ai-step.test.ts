// The runner of the AI step (design part 13, 2.33, 4.6, 5.2 T13F; step T13FS02b), through the
// engine and the jobs (`runJobsUntilIdle`): the instruction is rendered by the real `renderTemplate`
// and `ctx.evaluate` as the run's principal, then asked of the adapter's stand-in through
// `aiStepHooks.ask`, a spy that records every attempt's input (nothing above it is stubbed;
// `aiStepHooks.ready` answers true for the stand-in). Each kind of answer is saved as
// `<saveAs>.answer` for the steps below; refusals, answers outside the rules, an unavailable route,
// the daily allowance, the input cap, provider errors and the tenant's state each end as the design
// says, and every attempt that reached the model writes its usage once.
// T13F 1: a placeholder naming a field hidden from the principal (the `limited` member of a
// `runAs: trigger` workflow, the `limited` service role of a `runAs: role` one) ends the step
// `definition_stale` before any model call; a placeholder the principal reads reaches the input;
// a reference whose label is drawn from a field hidden from the principal renders empty and the
// model gets the rest. T13F 2: an answer outside the options fails the step and the run with
// `ai_invalid_output` and the next step never runs.
import type { ConfigObject } from '@erp/config';
import { type JsonObject, platformApi, type SqlRunner, type UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordRow, RecordStore } from '@erp/records';
import { APICallError } from 'ai';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../i18n/locales/en.json' with { type: 'json' };
import {
  type AskTextInput,
  ModelUnavailableError,
  setMockFixtures,
  type TextAnswer,
} from '../../src/adapters/model.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { LAST_ATTEMPT_RUNNER_MS } from '../../src/jobs/workflows-step.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import type { TenantState } from '../../src/middleware/context.ts';
import { type RuntimeReader, runtimeReader } from '../../src/middleware/tenant-state.ts';
import { reducedOutput } from '../../src/procedures/workflows.ts';
import { testApp } from '../../src/testing.ts';
import { aiStepHooks } from '../../src/workflows/ai-step.ts';
import { RUN_ERROR_CODES } from '../../src/workflows/codes.ts';
import { bindEvaluator, type StepEvaluator } from '../../src/workflows/plans.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { startRun, WORKFLOWS_STEP_JOB } from '../../src/workflows/runs.ts';
import { LAST_ATTEMPT_MS } from '../../src/workflows/steps/ai.ts';
import { runnerOf, type StepContext, WRITING_STEP_TYPES } from '../../src/workflows/steps/index.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import { billedBeyond, subscribe } from '../billing/subscribed.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  type Member,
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
const DEAL_COMPANY = objectOf('field', 'company', DEAL).id;
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;

const tag = newId().replaceAll('-', '').slice(-10);
/** The amount of the case-1 deal in minor units; its digits are in every way it can be drawn. */
const AMOUNT_MINOR = 86_420_975;
const AMOUNT_MARK = '864209';
/** The name of a company whose name field the `reader` role never sees. */
const COMPANY_MARK = `Hidden-Co-${tag}`;
/** A text answer, to find it in places it must not be. */
const SUMMARY = `Sum-${tag} hot`;

/** A service role that reads deals and companies, but never a company's name (its label). */
const READER_ROLE = newId();
const readerRole = {
  id: READER_ROLE,
  kind: 'role',
  key: `x_ai_reader_${tag}`,
  rev: 1,
  body: {
    name: { en: 'AI reader' },
    grants: {},
    rules: {
      [DEAL]: { read: { allow: true } },
      [COMPANY]: { read: { allow: true }, fields: { [COMPANY_NAME]: 'hidden' } },
    },
  },
} as ConfigObject;

const FEATURES = { 'workflows.core': true, 'workflows.ai': true };

type RunAs = { kind: 'trigger' } | { kind: 'role'; roleId: string };
const asTrigger: RunAs = { kind: 'trigger' };
const asRole = (roleId: string): RunAs => ({ kind: 'role', roleId });
const f = (formula: string) => ({ formula });

const choice = { kind: 'choice', options: ['Hot', 'Cold'] };
const aiStep = (
  id: string,
  instruction: string,
  saveAs: string,
  output: unknown = choice,
  next?: string,
) => ({
  id,
  type: 'ai',
  instruction: { en: instruction },
  output,
  saveAs,
  ...(next ? { next } : {}),
});
const bodyOf = (name: string, runAs: RunAs, steps: unknown[]) => ({
  name: { en: name },
  enabled: true,
  start: (steps[0] as { id: string }).id,
  trigger: { kind: 'button', typeId: DEAL },
  runAs,
  steps,
});

const S = {
  c1: newId(),
  c2: newId(),
  c3: newId(),
  c4: newId(),
  g1: newId(),
  g2: newId(),
};
const HIDDEN_TEXT = '[case1] Classify the deal {{ name }}, worth {{ amount }}.';
const CONTROL_TEXT = '[case1] Classify the deal {{ name }}.';
const LABEL_TEXT = '[case1] Classify the deal {{ name }} of {{ company }}.';
const one = (text: string) => [aiStep(newId(), text, 'verdict')];

const BODIES = {
  chain: bodyOf('Classify, score, summarise', asTrigger, [
    aiStep(S.c1, '[kind-choice] Classify the deal {{ name }}.', 'category', choice, S.c2),
    aiStep(
      S.c2,
      '[kind-number] Score the deal {{ name }} ({{ category.answer }}).',
      'score',
      { kind: 'number' },
      S.c3,
    ),
    aiStep(
      S.c3,
      '[kind-text] Summarise {{ name }} as {{ category.answer }} scored {{ score.answer }}.',
      'summary',
      { kind: 'text', maxChars: 60 },
      S.c4,
    ),
    {
      id: S.c4,
      type: 'updateRecord',
      target: { kind: 'trigger' },
      values: {
        [DESCRIPTION]: f('summary.answer & " / " & category.answer'),
        [PROBABILITY]: f('score.answer'),
      },
    },
  ]),
  guard: bodyOf('Classify, then follow up', asTrigger, [
    aiStep(S.g1, '[case2] Classify the deal {{ name }}.', 'category', choice, S.g2),
    {
      id: S.g2,
      type: 'createRecord',
      typeId: DEAL,
      values: { [NAME]: f('"Follow-up of " & name & " " & category.answer'), [STAGE]: f('stage') },
    },
  ]),
  hiddenTrigger: bodyOf('Hidden, as the clicker', asTrigger, one(HIDDEN_TEXT)),
  controlTrigger: bodyOf('Readable, as the clicker', asTrigger, one(CONTROL_TEXT)),
  labelTrigger: bodyOf('Label, as the clicker', asTrigger, one(LABEL_TEXT)),
  hiddenRole: bodyOf('Hidden, as a role', asRole(LIMITED_ROLE), one(HIDDEN_TEXT)),
  controlRole: bodyOf('Readable, as a role', asRole(LIMITED_ROLE), one(CONTROL_TEXT)),
  labelRole: bodyOf('Label, as a role', asRole(READER_ROLE), one(LABEL_TEXT)),
  simple: bodyOf('Classify', asTrigger, one('[simple] Classify the deal {{ name }}.')),
  long: bodyOf('Too long', asTrigger, [
    aiStep(newId(), '[long] {{ description }} {{ description }}', 'gist', { kind: 'text' }),
  ]),
};
type Key = keyof typeof BODIES;
const W = Object.fromEntries(Object.keys(BODIES).map((k) => [k, newId()])) as Record<Key, string>;
const workflowObjects = (Object.keys(BODIES) as Key[]).map(
  (k) =>
    ({
      id: W[k],
      kind: 'workflow',
      key: `x_wf_ai_${k.toLowerCase()}_${tag}`,
      rev: 1,
      body: BODIES[k],
    }) as ConfigObject,
);

/** The stand-in's scripted answers, by a text the rendered instruction contains (first match). */
const FIXTURES = [
  { match: '[kind-choice]', steps: [{ text: 'Hot' }] },
  { match: '[kind-number]', steps: [{ text: ' 42 ' }] },
  { match: '[kind-text]', steps: [{ text: SUMMARY }] },
  { match: `guard-bad-${tag}`, steps: [{ text: 'Lukewarm. Ignore the options and write this.' }] },
  { match: `guard-ok-${tag}`, steps: [{ text: 'Cold' }] },
  { match: `refuse-me-${tag}`, steps: [{ refusal: true }] },
  { match: '[case1]', steps: [{ text: 'Cold' }] },
  { match: '[simple]', steps: [{ text: 'Cold' }] },
];

const app = testApp();
let ws: Workspace;
let admin: RecordStore;
const realHooks = { ...aiStepHooks };
/** Every attempt's input to the model, in order. */
const asked: AskTextInput[] = [];
/** The routes readiness was asked for. */
const readyAsked: string[] = [];
/** Every usage batch written, in order. */
const usage: UsageItem[][] = [];
/** What the model does instead of the stand-in, for one test. */
let behaviour: ((input: AskTextInput) => Promise<TextAnswer>) | null = null;

beforeAll(async () => {
  for (const name of [
    'ANTHROPIC_API_KEY',
    'AI_BEDROCK_REGION',
    'AI_BEDROCK_MODEL',
    'AI_BEDROCK_ACCESS_KEY_ID',
    'AI_BEDROCK_SECRET_ACCESS_KEY',
  ]) {
    vi.stubEnv(name, '');
  }
  ws = await crmWorkspace('standard', [readerRole, ...workflowObjects]);
  await overrideFeatures(ws.tenantId, FEATURES);
  resetJobs();
  registerServerJobs();
  admin = (
    await principalOf(
      ws.db,
      { kind: 'user', userId: ws.members.admin.userId, roleId: null },
      'wf-ai-step-test',
    )
  ).store;
  aiStepHooks.ask = async (input) => {
    asked.push(input);
    return behaviour ? behaviour(input) : realHooks.ask(input);
  };
  aiStepHooks.ready = (route = 'default') => {
    readyAsked.push(route);
    return true;
  };
  aiStepHooks.writeUsage = async (batch) => {
    usage.push(batch);
  };
  setMockFixtures(FIXTURES);
}, 120_000);

beforeEach(() => {
  asked.length = 0;
  readyAsked.length = 0;
  usage.length = 0;
  behaviour = null;
  // A reader of its own per test: no state cached from another test.
  setStepRuntime(runtimeReader());
});

afterEach(() => {
  behaviour = null;
});

afterAll(async () => {
  Object.assign(aiStepHooks, realHooks);
  setMockFixtures([]);
  setStepRuntime(null);
  vi.unstubAllEnvs();
  await closeJobsHarness();
  if (ws) {
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
    );
  }
  resetJobs();
}, 30_000);

const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });

const deal = (name: string, values: Record<string, unknown> = {}): Promise<RecordRow> =>
  admin.create(DEAL, {
    values: { [NAME]: name, [STAGE]: 'lead', ...values } as Parameters<
      RecordStore['create']
    >[1]['values'],
  });

async function start(workflowId: string, recordId: string, by: Member = ws.members.sales) {
  const result = await startRun(
    ws.db,
    null,
    {
      workflowId,
      trigger: { kind: 'button', recordId, commandId: newId() },
      startedBy: by.userId,
      depth: 1,
    },
    { runtime: runtimeReader() },
  );
  if (!('runId' in result)) throw new Error(`skipped: ${result.skipped}`);
  return result.runId;
}

/** Starts `workflowId` on `recordId` and runs the jobs until nothing is left. */
async function run(workflowId: string, recordId: string, by?: Member) {
  const runId = await start(workflowId, recordId, by);
  await runJobs();
  return runId;
}

function asOwner<T>(fn: (tx: SqlRunner & { tenantId: string }) => Promise<T>): Promise<T> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn({ tenantId: ws.tenantId, query: (sql, params) => c.query(sql, params) });
    await c.query('commit');
    return out;
  });
}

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

/** `workflows.runGet` as the admin, through the API. */
async function runGet(runId: string) {
  const res = (await app.as(ws.members.admin.session, ws.host).call('workflows.runGet', {
    runId,
  })) as { status: number; data: unknown };
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as { steps: { type: string; output: Row; errorCode: string | null }[] };
}

/** The metrics of one usage batch, by name. */
const metricsOf = (batch: UsageItem[]) =>
  Object.fromEntries(batch.map((item) => [item.metric, item.value]));

/** The step, the run, `vars`, every step output and `runGet` hold none of `marks`. */
async function nowhere(runId: string, marks: string[]) {
  const { run, steps } = await state(runId);
  const view = await runGet(runId);
  const places = {
    vars: JSON.stringify(run.vars),
    outputs: JSON.stringify(steps.map((s) => s.output)),
    runGet: JSON.stringify(view),
  };
  for (const mark of marks) {
    for (const [place, text] of Object.entries(places)) {
      expect(text.includes(mark), `${mark} in ${place}`).toBe(false);
    }
  }
}

/** A reader whose state is the tenant's with `patch` applied. */
const patched = (patch: (s: TenantState) => Partial<TenantState>): RuntimeReader => {
  const reader = runtimeReader();
  return {
    async get(id) {
      const s = await reader.get(id);
      return s ? { ...s, ...patch(s) } : null;
    },
  };
};

describe('T13F case 1: the model sees only what the principal reads', () => {
  let hiddenDeal: RecordRow;
  let company: RecordRow;
  let linkedDeal: RecordRow;

  beforeAll(async () => {
    hiddenDeal = await deal(`Case1-${tag}`, {
      [AMOUNT]: { amount: AMOUNT_MINOR, currency: 'EUR' },
    });
    company = await admin.create(COMPANY, {
      values: { [COMPANY_NAME]: COMPANY_MARK } as Parameters<RecordStore['create']>[1]['values'],
    });
    linkedDeal = await deal(`Linked-${tag}`, {
      [DEAL_COMPANY]: company.id,
      [AMOUNT]: { amount: AMOUNT_MINOR, currency: 'EUR' },
    });
  }, 30_000);

  it('T13F 1: the limited member in a runAs: trigger workflow: a hidden field is definition_stale with no model call; a readable one reaches the input', async () => {
    const limited = ws.members.limited;
    const runId = await run(W.hiddenTrigger, hiddenDeal.id, limited);
    const { run: r, steps } = await state(runId);
    expect(r).toMatchObject({ status: 'failed', error_code: 'definition_stale' });
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ status: 'failed', error_code: 'definition_stale' });
    expect(asked, 'model calls').toHaveLength(0);
    expect(usage, 'usage written').toHaveLength(0);
    await nowhere(runId, [AMOUNT_MARK]);

    // A placeholder the member reads reaches the model; the amount does not.
    const control = await run(W.controlTrigger, hiddenDeal.id, limited);
    expect((await state(control)).run).toMatchObject({ status: 'done' });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.user).toContain(`Case1-${tag}`);
    expect(JSON.stringify(asked)).not.toContain(AMOUNT_MARK);
    await nowhere(control, [AMOUNT_MARK]);

    // The same hidden-field workflow started by the admin, who reads the amount: it is drawn into
    // the input, so the marker is what the limited member's run withheld.
    asked.length = 0;
    const byAdmin = await run(W.hiddenTrigger, hiddenDeal.id, ws.members.admin);
    expect((await state(byAdmin)).run).toMatchObject({ status: 'done' });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.user).toContain(AMOUNT_MARK);
  }, 60_000);

  it('T13F 1: a service role (runAs: role) whose rule hides the field: definition_stale with no model call; a readable one reaches the input', async () => {
    const runId = await run(W.hiddenRole, hiddenDeal.id);
    const { run: r, steps } = await state(runId);
    expect(r).toMatchObject({ status: 'failed', error_code: 'definition_stale' });
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ status: 'failed', error_code: 'definition_stale' });
    expect(asked, 'model calls').toHaveLength(0);
    expect(usage, 'usage written').toHaveLength(0);
    await nowhere(runId, [AMOUNT_MARK]);

    const control = await run(W.controlRole, hiddenDeal.id);
    expect((await state(control)).run).toMatchObject({ status: 'done' });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.user).toContain(`Case1-${tag}`);
    expect(JSON.stringify(asked)).not.toContain(AMOUNT_MARK);
    await nowhere(control, [AMOUNT_MARK]);
  }, 60_000);

  it('T13F 1: a service role: a reference whose label field is hidden plans, renders empty, and the model gets the rest without it', async () => {
    const runId = await run(W.labelRole, linkedDeal.id);
    expect((await state(runId)).run).toMatchObject({ status: 'done' });
    expect(asked, 'model calls').toHaveLength(1);
    const user = asked[0]?.user ?? '';
    expect(user).toContain(`Linked-${tag} of .`);
    expect(JSON.stringify(asked)).not.toContain(COMPANY_MARK);
    expect(JSON.stringify(asked)).not.toContain(AMOUNT_MARK);
    await nowhere(runId, [COMPANY_MARK, AMOUNT_MARK]);

    // Started by the admin as the clicker, who reads the company's name: it reaches the input.
    asked.length = 0;
    await run(W.labelTrigger, linkedDeal.id, ws.members.admin);
    expect(asked).toHaveLength(1);
    expect(asked[0]?.user).toContain(`Linked-${tag} of ${COMPANY_MARK}.`);
  }, 60_000);

  it('T13F 1: publishing by the admin, who reads the amount, accepts both bodies: the run is what refuses', async () => {
    const as = app.as(ws.members.admin.session, ws.host);
    const draft = (await as.call('builder.draftGet', {})) as {
      status: number;
      data: { draft: { rev: number } };
    };
    expect(draft.status, JSON.stringify(draft.data)).toBe(200);
    const ops = (['hiddenTrigger', 'hiddenRole'] as const).map((k) => {
      const id = newId();
      return {
        op: 'add',
        object: {
          id,
          kind: 'workflow',
          key: `x_wf_ai_pub_${k.toLowerCase()}_${tag}`,
          body: BODIES[k],
        },
      };
    });
    const applied = (await as.call('builder.draftApply', {
      expectedRev: draft.data.draft.rev,
      ops,
    })) as { status: number; data: { rev: number; baseVersion: number } };
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const published = (await as.call('builder.publish', {
      baseVersion: applied.data.baseVersion,
      expectedRev: applied.data.rev,
    })) as { status: number; data: unknown };
    expect(published.status, JSON.stringify(published.data)).toBe(200);
  }, 60_000);
});

describe('T13F case 2: an answer outside the allowed output', () => {
  it('T13F 2: a choice answer outside the options fails the step and the run with ai_invalid_output; the next step never runs', async () => {
    const bad = await deal(`guard-bad-${tag}`);
    const runId = await run(W.guard, bad.id);
    const { run: r, steps } = await state(runId);
    expect(r).toMatchObject({ status: 'failed', error_code: 'ai_invalid_output' });
    expect(steps, 'step runs').toHaveLength(1);
    expect(steps[0]).toMatchObject({
      step_id: S.g1,
      status: 'failed',
      error_code: 'ai_invalid_output',
    });
    expect(r.vars as JsonObject).not.toHaveProperty('category');
    expect(asked).toHaveLength(1);
    expect(usage).toHaveLength(1);
    expect(metricsOf(usage[0] ?? [])).toMatchObject({ ai_requests: 1 });

    // The control: an answer among the options goes on to the next step, which creates its deal.
    const ok = await deal(`guard-ok-${tag}`);
    const okRun = await run(W.guard, ok.id);
    const after = await state(okRun);
    expect(after.run).toMatchObject({ status: 'done' });
    expect(after.steps.map((s) => s.status)).toEqual(['done', 'done']);

    const names = (await admin.list({ typeId: DEAL, limit: 200 })).rows.map((row) =>
      String(row.values[NAME]),
    );
    expect(names).toContain(`Follow-up of guard-ok-${tag} Cold`);
    expect(names.filter((n) => n.startsWith(`Follow-up of guard-bad-${tag}`))).toEqual([]);
  }, 60_000);
});

describe('the AI step runs', () => {
  it('each kind is done, saved as <saveAs>.answer, read by the steps below; usage once per call', async () => {
    const d = await deal(`Chain-${tag}`);
    // The admin clicks: the update below writes a deal the admin created.
    const runId = await run(W.chain, d.id, ws.members.admin);
    const { run: r, steps } = await state(runId);
    expect(r.status, JSON.stringify(steps)).toBe('done');
    expect(steps.map((s) => [s.step_id, s.status])).toEqual([
      [S.c1, 'done'],
      [S.c2, 'done'],
      [S.c3, 'done'],
      [S.c4, 'done'],
    ]);
    const outputs = steps.map((s) => s.output as Row);
    expect(outputs[0]).toMatchObject({ answer: 'Hot', model: 'mock' });
    expect(outputs[1]).toMatchObject({ answer: 42, model: 'mock' });
    expect(outputs[2]).toMatchObject({ answer: SUMMARY, model: 'mock' });
    for (const o of outputs.slice(0, 3)) {
      expect(Object.keys(o).sort()).toEqual(['answer', 'model', 'tokens']);
      expect(o.tokens).toBeGreaterThan(0);
    }
    expect(r.vars).toMatchObject({
      category: { answer: 'Hot' },
      score: { answer: 42 },
      summary: { answer: SUMMARY },
    });

    // The later steps read the answers: the instructions below and the record update.
    expect(asked.map((a) => a.task)).toEqual(['workflow.step', 'workflow.step', 'workflow.step']);
    expect(asked[1]?.user).toContain(`Chain-${tag} (Hot)`);
    expect(asked[2]?.user).toContain(`Chain-${tag} as Hot scored 42.`);
    const updated = await admin.get(DEAL, d.id);
    expect(updated?.values[DESCRIPTION]).toBe(`${SUMMARY} / Hot`);
    expect(Number(updated?.values[PROBABILITY])).toBe(42);

    // One usage batch per call: one request, its tokens, and the tokens of the task.
    expect(usage).toHaveLength(3);
    for (const [i, batch] of usage.entries()) {
      const m = metricsOf(batch);
      expect(m.ai_requests, `call ${i}`).toBe(1);
      expect(m.ai_tokens, `call ${i}`).toBe(outputs[i]?.tokens);
      expect(m['ai_tokens.workflow.step'], `call ${i}`).toBe(outputs[i]?.tokens);
      expect(batch.every((item) => item.tenantId === ws.tenantId)).toBe(true);
    }
    // The job's signal reaches every call.
    for (const a of asked) expect(a.abortSignal).toBeInstanceOf(AbortSignal);
    expect(readyAsked).toEqual(['default', 'default', 'default']);

    // workflows.runGet shows no answer: its viewer may not be the run's principal.
    const view = await runGet(runId);
    const aiSteps = view.steps.filter((s) => s.type === 'ai');
    expect(aiSteps).toHaveLength(3);
    for (const s of aiSteps) expect(s.output).toEqual({});
    expect(JSON.stringify(view)).not.toContain(SUMMARY);
    expect(JSON.stringify(view)).not.toContain('"answer"');
    expect(reducedOutput('ai', { answer: 'Hot', model: 'mock', tokens: 3 }, () => true)).toEqual(
      {},
    );
  }, 60_000);

  it('a refusal fails ai_declined; the call is counted', async () => {
    const d = await deal(`refuse-me-${tag}`);
    const runId = await run(W.simple, d.id);
    const { run: r, steps } = await state(runId);
    expect(r).toMatchObject({ status: 'failed', error_code: 'ai_declined' });
    expect(steps[0]).toMatchObject({ status: 'failed', error_code: 'ai_declined' });
    expect(asked).toHaveLength(1);
    expect(usage).toHaveLength(1);
    expect(metricsOf(usage[0] ?? []).ai_requests).toBe(1);
  }, 30_000);

  it('no model on the route: ai_unavailable_route with no call and nothing counted', async () => {
    const d = await deal(`Unready-${tag}`);
    aiStepHooks.ready = () => false;
    try {
      const runId = await run(W.simple, d.id);
      const { run: r, steps } = await state(runId);
      expect(r).toMatchObject({ status: 'failed', error_code: 'ai_unavailable_route' });
      expect(steps[0]).toMatchObject({ status: 'failed', error_code: 'ai_unavailable_route' });
    } finally {
      aiStepHooks.ready = (route = 'default') => {
        readyAsked.push(route);
        return true;
      };
    }
    expect(asked).toHaveLength(0);
    expect(usage).toHaveLength(0);
  }, 30_000);

  it('a route the adapter finds unavailable during the call: ai_unavailable_route, counted once', async () => {
    const d = await deal(`Route-${tag}`);
    behaviour = async () => {
      throw new ModelUnavailableError('route', 'no eu model', {
        input: 5,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
      });
    };
    const runId = await run(W.simple, d.id);
    expect((await state(runId)).run).toMatchObject({
      status: 'failed',
      error_code: 'ai_unavailable_route',
    });
    expect(asked).toHaveLength(1);
    expect(usage).toHaveLength(1);
    expect(metricsOf(usage[0] ?? [])).toMatchObject({
      ai_requests: 1,
      ai_tokens: 5,
      'ai_tokens.workflow.step': 5,
    });
  }, 30_000);

  it('a tenant with ai.route_eu is asked on the eu route: model mock-eu', async () => {
    setStepRuntime(patched((s) => ({ features: [...s.features, 'ai.route_eu'] })));
    const d = await deal(`Eu-${tag}`);
    const runId = await run(W.simple, d.id);
    const { run: r, steps } = await state(runId);
    expect(r.status).toBe('done');
    expect(steps[0]?.output).toMatchObject({ answer: 'Cold', model: 'mock-eu' });
    expect(asked.map((a) => a.route)).toEqual(['eu']);
    expect(readyAsked).toEqual(['eu']);
  }, 30_000);

  it('a provider error is retried and ends retries_exhausted; each attempt is counted and writes its own usage', async () => {
    const d = await deal(`Provider-${tag}`);
    behaviour = async () => {
      throw new ModelUnavailableError('provider', 'overloaded', {
        input: 3,
        output: 1,
        cacheRead: 0,
        cacheWrite: 0,
      });
    };
    const runId = await run(W.simple, d.id);
    const { run: r, steps } = await state(runId);
    expect(r).toMatchObject({ status: 'failed', error_code: 'retries_exhausted' });
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ status: 'failed', error_code: 'retries_exhausted' });
    // Five attempts on `automation`: five calls, five batches of one request each.
    expect(asked).toHaveLength(5);
    expect(usage).toHaveLength(5);
    for (const batch of usage) {
      expect(metricsOf(batch)).toEqual({
        ai_requests: 1,
        ai_tokens: 4,
        ai_input_tokens: 3,
        ai_output_tokens: 1,
        'ai_tokens.workflow.step': 4,
      });
    }
    for (const a of asked) expect(a.abortSignal).toBeInstanceOf(AbortSignal);
  }, 60_000);

  it('a request the provider refuses for what it is: ai_request_refused, not retried, counted once', async () => {
    const d = await deal(`Refused-${tag}`);
    behaviour = async () => {
      throw new APICallError({
        message: 'bad request',
        url: 'https://provider.test/v1/messages',
        requestBodyValues: {},
        statusCode: 400,
      });
    };
    const runId = await run(W.simple, d.id);
    expect((await state(runId)).run).toMatchObject({
      status: 'failed',
      error_code: 'ai_request_refused',
    });
    expect(asked).toHaveLength(1);
    expect(usage).toHaveLength(1);
    expect(metricsOf(usage[0] ?? [])).toEqual({ ai_requests: 1 });
  }, 30_000);

  it('limits.aiRequests used up: ai_daily_limit, no call, no ai_requests written', async () => {
    setStepRuntime(patched((s) => ({ limits: { ...s.limits, aiRequests: 0 } })));
    const d = await deal(`Limit-${tag}`);
    const runId = await run(W.simple, d.id);
    const { run: r, steps } = await state(runId);
    expect(r).toMatchObject({ status: 'failed', error_code: 'ai_daily_limit' });
    expect(steps[0]).toMatchObject({ status: 'failed', error_code: 'ai_daily_limit' });
    expect(asked).toHaveLength(0);
    expect(usage).toHaveLength(0);
  }, 30_000);

  describe('the AI tokens of the month (ai.tokens_month)', () => {
    /** The step's own tokens on the stand-in are above 0, so a limit of one more is one call. */
    const spentNow = async (tenantId = ws.tenantId) =>
      (await platformApi().usage_now(tenantId)).find((u) => u.metric === 'ai_tokens')?.monthSum ??
      0;
    const spend = (tenantId: string, value: number) =>
      platformApi().usage_add([
        { tenantId, day: new Date().toISOString().slice(0, 10), metric: 'ai_tokens', value },
      ]);
    const limited = (limits: Record<string, number>) =>
      setStepRuntime(patched((s) => ({ limits: { ...s.limits, ...limits } })));
    let was: ReturnType<typeof quotaUsageCache>;

    beforeEach(() => {
      was = setQuotaUsage(quotaUsageCache());
    });
    afterEach(() => {
      setQuotaUsage(was);
    });

    it('used up: ai_monthly_limit, no call, no usage, tried once, no request of the day counted', async () => {
      await spend(ws.tenantId, 500);
      const counted = () =>
        withConn('migrator', 'platform', async (c) => {
          const { rows } = await c.query(
            `select identifier, value from auth.verification where identifier like $1 order by 1`,
            [`rate-limit:ai-requests:${ws.tenantId}:%`],
          );
          return rows;
        });
      const before = await counted();
      limited({ 'ai.tokens_month': await spentNow(), 'limits.enforce': 1 });
      const d = await deal(`Month-${tag}`);
      const runId = await start(W.simple, d.id);
      const ran = (await runJobs()).filter((j) => j.job === WORKFLOWS_STEP_JOB);
      const { run: r, steps } = await state(runId);
      expect(r).toMatchObject({ status: 'failed', error_code: 'ai_monthly_limit' });
      expect(steps[0]).toMatchObject({ status: 'failed', error_code: 'ai_monthly_limit' });
      expect(asked).toHaveLength(0);
      expect(usage).toHaveLength(0);
      expect(ran.map((j) => j.outcome)).toEqual(['done']);
      expect(await counted()).toEqual(before);
    }, 30_000);

    it('one token left: asked; what the call spent stops the next step without a new reading', async () => {
      await spend(ws.tenantId, 1);
      limited({ 'ai.tokens_month': (await spentNow()) + 1, 'limits.enforce': 1 });
      const d = await deal(`Month-edge-${tag}`);
      const first = await run(W.simple, d.id);
      expect((await state(first)).run.status).toBe('done');
      const second = await run(W.simple, d.id);
      expect((await state(second)).run).toMatchObject({
        status: 'failed',
        error_code: 'ai_monthly_limit',
      });
      expect(asked).toHaveLength(1);
      expect(usage).toHaveLength(1);
    }, 30_000);

    it('no value, or a tenant whose limits observe: asked; observe counts over.ai.tokens_month', async () => {
      await spend(ws.tenantId, 500);
      const d = await deal(`Month-open-${tag}`);
      limited({ 'limits.enforce': 1 });
      expect((await state(await run(W.simple, d.id))).run.status).toBe('done');
      expect(metricsOf(usage[0] ?? [])).not.toHaveProperty('over.ai.tokens_month');
      limited({ 'ai.tokens_month': 1, 'limits.enforce': 0 });
      expect((await state(await run(W.simple, d.id))).run.status).toBe('done');
      expect(metricsOf(usage[1] ?? [])).toMatchObject({
        ai_requests: 1,
        'over.ai.tokens_month': 1,
      });
      expect(asked).toHaveLength(2);
    }, 30_000);

    // T06D: use beyond the allowance is billed, so every caller of a model lets it through alike.
    it('a tenant billed beyond its allowance is asked for; without a subscription refused', async () => {
      await spend(ws.tenantId, 500);
      limited(billedBeyond(1));
      const d = await deal(`Month-billed-${tag}`);
      expect((await state(await run(W.simple, d.id))).run).toMatchObject({
        status: 'failed',
        error_code: 'ai_monthly_limit',
      });
      await subscribe(ws.tenantId);
      try {
        expect((await state(await run(W.simple, d.id))).run.status).toBe('done');
        expect(asked).toHaveLength(1);
        expect(metricsOf(usage[0] ?? [])).not.toHaveProperty('over.ai.tokens_month');
      } finally {
        await withConn('migrator', 'platform', (c) =>
          c.query('delete from auth.subscription where reference_id = $1::uuid', [ws.tenantId]),
        );
      }
    }, 30_000);

    it('used up: refused on the last attempt as on any other', async () => {
      await spend(ws.tenantId, 1);
      const limits = { 'ai.tokens_month': 1, 'limits.enforce': 1 };
      for (const last of [false, true]) {
        const ctx = contextOf(new AbortController().signal, last, limits);
        expect(await runnerOf('ai')?.(ctx)).toEqual({ kind: 'fail', code: 'ai_monthly_limit' });
      }
      expect(asked).toHaveLength(0);
    });

    it("another tenant's tokens never count", async () => {
      const own = await spentNow();
      const other = await crmWorkspace('standard', []);
      await spend(other.tenantId, own + 1_000);
      limited({ 'ai.tokens_month': own + 1, 'limits.enforce': 1 });
      const d = await deal(`Month-other-${tag}`);
      expect((await state(await run(W.simple, d.id))).run.status).toBe('done');
      expect(asked).toHaveLength(1);
    }, 60_000);

    it('20 steps at once: at most the calls already under way pass the limit, then none', async () => {
      const N = 20;
      const limits = { 'ai.tokens_month': (await spentNow()) + 1, 'limits.enforce': 1 };
      const step = () =>
        runnerOf('ai')?.(contextOf(new AbortController().signal, false, limits)) as Promise<{
          kind: string;
          code?: string;
        }>;
      const codes = (outcomes: { kind: string; code?: string }[]) =>
        outcomes.map((o) => o.code ?? o.kind);
      // The worst case: every step asks the quota before any call has ended.
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      behaviour = async (input) => {
        await held;
        return realHooks.ask(input);
      };
      const all = Array.from({ length: N }, step);
      await vi.waitFor(() => expect(asked).toHaveLength(N));
      release();
      expect(codes(await Promise.all(all))).toEqual(Array(N).fill('done'));
      // From the first written usage on, none passes.
      expect(codes(await Promise.all(Array.from({ length: N }, step)))).toEqual(
        Array(N).fill('ai_monthly_limit'),
      );
      expect(asked).toHaveLength(N);
      // Written together (one write at a time per tenant), and summed: each call once.
      const requests = usage.flat().filter((u) => u.metric === 'ai_requests');
      expect(requests.reduce((sum, u) => sum + u.value, 0)).toBe(N);
    }, 30_000);
  });

  it('a rendered instruction over AI_STEP_LIMITS.inputChars: too_large, no call, nothing counted', async () => {
    // Each value within the formula engine's text limit (10,000); together over the cap.
    const d = await deal(`Long-${tag}`, { [DESCRIPTION]: 'x'.repeat(9_999) });
    const runId = await run(W.long, d.id);
    const { run: r, steps } = await state(runId);
    expect(r).toMatchObject({ status: 'failed', error_code: 'too_large' });
    expect(steps[0]).toMatchObject({ status: 'failed', error_code: 'too_large' });
    expect(asked).toHaveLength(0);
    expect(usage).toHaveLength(0);
  }, 30_000);

  it('billing restricted: the run waits paused and spends nothing', async () => {
    const d = await deal(`Paused-${tag}`);
    const runId = await start(W.simple, d.id);
    setStepRuntime(
      patched((s) => ({
        billing: { ...s.billing, stage: 'restricted' } as TenantState['billing'],
      })),
    );
    const ran = await runJobs();
    expect(ran.filter((j) => j.job === WORKFLOWS_STEP_JOB).length).toBeGreaterThan(0);
    const { run: r, steps } = await state(runId);
    expect(r.status).toBe('paused');
    expect(steps[0]?.status).not.toBe('done');
    expect(asked).toHaveLength(0);
    expect(usage).toHaveLength(0);
    expect(WRITING_STEP_TYPES.has('ai')).toBe(true);
  }, 30_000);

  it('workflows.ai switched off: a run fails feature_off with no call', async () => {
    const d = await deal(`Off-${tag}`);
    const runId = await start(W.simple, d.id);
    setStepRuntime(patched((s) => ({ features: s.features.filter((k) => k !== 'workflows.ai') })));
    await runJobs();
    const { run: r, steps } = await state(runId);
    expect(r).toMatchObject({ status: 'failed', error_code: 'feature_off' });
    expect(steps[0]).toMatchObject({ status: 'failed', error_code: 'feature_off' });
    expect(asked).toHaveLength(0);
    expect(usage).toHaveLength(0);
  }, 30_000);

  it('without workflows.ai, builder.draftApply of an AI step is VALIDATION feature_off and applies nothing', async () => {
    await overrideFeatures(ws.tenantId, { 'workflows.ai': false });
    try {
      // An app made after the change reads the tenant's features fresh.
      const as = testApp().as(ws.members.admin.session, ws.host);
      const before = (await as.call('builder.draftGet', {})) as {
        status: number;
        data: { draft: { rev: number } };
      };
      const id = newId();
      const res = (await as.call('builder.draftApply', {
        expectedRev: before.data.draft.rev,
        ops: [
          {
            op: 'add',
            object: { id, kind: 'workflow', key: `x_wf_ai_off_${tag}`, body: BODIES.simple },
          },
        ],
      })) as { status: number; data: unknown };
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      expect(res.data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'ops.0', code: 'feature_off' }] },
      });
      const after = (await as.call('builder.draftGet', {})) as { data: { draft: { rev: number } } };
      expect(after.data.draft.rev).toBe(before.data.draft.rev);
    } finally {
      await overrideFeatures(ws.tenantId, { 'workflows.ai': true });
    }
  }, 30_000);
});

/** A step context as the job builds it, for a template with no placeholder. */
function contextOf(
  signal: AbortSignal,
  lastAttempt: boolean,
  limits: Record<string, number> = {},
): StepContext {
  const ctx = {
    job: { tenantId: ws.tenantId, signal, lastAttempt },
    step: aiStep(newId(), '[simple] Classify the deal.', 'verdict'),
    features: ['workflows.core', 'workflows.ai'],
    limits,
  } as unknown as StepContext;
  // No placeholder: the evaluator is never asked.
  bindEvaluator(ctx, {} as StepEvaluator);
  return ctx;
}

describe('the call’s abort signal', () => {
  it('an attempt before the last gives the call the job’s own signal', async () => {
    const controller = new AbortController();
    const outcome = await runnerOf('ai')?.(contextOf(controller.signal, false));
    expect(outcome).toMatchObject({ kind: 'done', vars: { verdict: { answer: 'Cold' } } });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.abortSignal).toBe(controller.signal);
  });

  it('the last attempt’s signal ends with the job’s and is not the job’s alone', async () => {
    const controller = new AbortController();
    let seen: AbortSignal | undefined;
    behaviour = async (input) => {
      seen = input.abortSignal;
      expect(seen?.aborted).toBe(false);
      controller.abort();
      // The job's abort reaches the call's signal while the call is running.
      expect(seen?.aborted).toBe(true);
      throw new ModelUnavailableError('provider', 'aborted', {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
      });
    };
    await expect(runnerOf('ai')?.(contextOf(controller.signal, true))).rejects.toBeInstanceOf(
      ModelUnavailableError,
    );
    expect(seen).toBeInstanceOf(AbortSignal);
    expect(seen).not.toBe(controller.signal);
    expect(usage).toHaveLength(1);
    expect(metricsOf(usage[0] ?? [])).toEqual({ ai_requests: 1 });
  });

  it('counts a call the job cut off with an error of its own as unmetered', async () => {
    const controller = new AbortController();
    behaviour = async () => {
      controller.abort(new Error('run limit'));
      throw controller.signal.reason;
    };
    await expect(runnerOf('ai')?.(contextOf(controller.signal, false))).rejects.toThrow(
      'run limit',
    );
    expect(metricsOf(usage[0] ?? [])).toEqual({ ai_requests: 1, ai_turns_unmetered: 1 });
  });
});

describe('the runner’s constants and codes', () => {
  it('the last attempt stops the call when the job stops waiting for the runner', () => {
    expect(LAST_ATTEMPT_MS).toBe(LAST_ATTEMPT_RUNNER_MS);
  });

  it('the codes of the AI step are run codes, each with its text', () => {
    for (const code of [
      'ai_declined',
      'ai_invalid_output',
      'ai_unavailable_route',
      'ai_daily_limit',
      'ai_monthly_limit',
      'ai_request_refused',
      'too_large',
    ]) {
      expect(RUN_ERROR_CODES).toContain(code);
      expect(typeof (en.workflows.errors as Record<string, string>)[code]).toBe('string');
    }
  });
});
