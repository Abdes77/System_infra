// The whole flow at API level (docs/design/part-08.md section 9, the browser flow of T08E; step
// T08ES14). The browser test of this flow waits for the owner's mockups (autobuild/UI_DEFERRED.md);
// this file drives the same flow through the procedures only, never a runner or an engine function:
//   1. An administrator of a CRM tenant with the `workflows.*` keys on writes three workflows as
//      data into the draft (`builder.draftApply`) and publishes them (`builder.publish`): "Deal
//      won" (a record trigger on a change of the stage, a condition, an `updateRecord`, a `notify`
//      and an approval), a button workflow and a webhook workflow.
//   2. A deal is changed with `records.update` (first to another stage: the condition sends the run
//      to its end; then to won); the jobs run through the worker harness from their outbox events.
//   3. The approver sees the approval in `approvals.list` and approves with `approvals.decide`;
//      `workflows.runGet` shows the run `done` with each step.
//   4. The button workflow is started with `workflows.start` on the deal and runs to its end.
//   5. An endpoint is made with `workflowHooks.create` and called with a body signed by
//      `signWebhookBody` (202); the webhook workflow's run ends `done` with its inputs.

import type { ConfigObject } from '@erp/config';
import { FEATURE_KEYS } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { testApp } from '../../src/testing.ts';
import { SIGNATURE_HEADER, signWebhookBody } from '../../src/workflows/hook-signature.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  PROBABILITY,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

/** The flow's own limit (section 9: the flow and the leak search each run in under 90 seconds). */
const FLOW_MAX_MS = 90_000;
const DESCRIPTION = objectOf('field', 'description', DEAL).id;
/** The service role of "Deal won" and of the webhook workflow: reads and updates deals. */
const BOT_ROLE = '0190f300-0000-7000-8000-00000000e143';
const W = { won: newId(), button: newId(), webhook: newId() };
const S = Object.fromEntries(
  ['isWon', 'update', 'notify', 'approval', 'approved', 'rejected', 'click', 'incoming'].map(
    (k) => [k, newId()],
  ),
) as Record<string, string>;
const f = (formula: string) => ({ formula });
const asBot = { kind: 'role', roleId: BOT_ROLE };

const botRole = {
  id: BOT_ROLE,
  kind: 'role',
  key: 'x_wf_flow_bot',
  rev: 1,
  body: {
    name: { en: 'Flow bot' },
    grants: {},
    rules: { [DEAL]: { read: { allow: true }, update: { allow: true } } },
  },
} as ConfigObject;

/** The three workflows as the builder writes them into the draft. */
const drafted = [
  {
    id: W.won,
    kind: 'workflow',
    key: 'x_wf_flow_deal_won',
    body: {
      name: { en: 'Deal won' },
      enabled: true,
      trigger: { kind: 'record', typeId: DEAL, on: ['updated'], fields: [STAGE] },
      runAs: asBot,
      start: S.isWon,
      steps: [
        // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
        { id: S.isWon, type: 'condition', when: f('stage = "won"'), then: S.update },
        {
          id: S.update,
          type: 'updateRecord',
          target: { kind: 'trigger' },
          values: { [PROBABILITY]: f('100') },
          next: S.notify,
        },
        {
          id: S.notify,
          type: 'notify',
          to: { roles: [ROLE_IDS.sales] },
          title: { en: '{record} was won' },
          record: 'trigger',
          next: S.approval,
        },
        {
          id: S.approval,
          type: 'approval',
          approvers: { roles: [ROLE_IDS.admin] },
          mode: 'any',
          title: { en: 'Approve the win of {record}' },
          approved: S.approved,
          rejected: S.rejected,
        },
        { id: S.approved, type: 'condition', when: f('1 = 1') },
        { id: S.rejected, type: 'condition', when: f('1 = 1') },
      ],
    },
  },
  {
    id: W.button,
    kind: 'workflow',
    key: 'x_wf_flow_button',
    body: {
      name: { en: 'Mark followed up' },
      enabled: true,
      trigger: { kind: 'button', typeId: DEAL },
      runAs: { kind: 'trigger' },
      start: S.click,
      steps: [
        {
          id: S.click,
          type: 'updateRecord',
          target: { kind: 'trigger' },
          values: { [DESCRIPTION]: f('"followed up"') },
        },
      ],
    },
  },
  {
    id: W.webhook,
    kind: 'workflow',
    key: 'x_wf_flow_webhook',
    body: {
      name: { en: 'Lead from the site' },
      enabled: true,
      trigger: { kind: 'webhook', inputs: [{ name: 'title', type: 'text' }] },
      runAs: asBot,
      start: S.incoming,
      steps: [{ id: S.incoming, type: 'condition', when: f('input.title = "From the site"') }],
    },
  },
];

let ws: Workspace;
let app: ReturnType<typeof testApp>;
let admin: Member;

const call = <T>(m: Member, path: string, input?: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));
const ok = async <T>(m: Member, path: string, input?: unknown): Promise<T> => {
  const res = await call<T>(m, path, input);
  expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};
const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });

interface RunItem {
  id: string;
  workflowId: string;
  status: string;
  triggerKind: string;
  record: { recordId: string } | null;
}
interface RunView {
  run: RunItem;
  steps: { stepId: string; type: string; status: string; output: Record<string, unknown> }[];
}
const runsOf = async (workflowId: string) =>
  (await ok<{ items: RunItem[] }>(admin, 'workflows.runs', { workflowId })).items;

beforeAll(async () => {
  ws = await crmWorkspace('standard', [botRole]);
  admin = ws.members.admin;
  await overrideFeatures(ws.tenantId, {
    ...Object.fromEntries(
      FEATURE_KEYS.filter((k) => k.startsWith('workflows.')).map((k) => [k, true]),
    ),
    'notifications.inbox': true,
  });
  // Made after the overrides; the engine's own readers first read this tenant after them too.
  app = testApp();
  resetJobs();
  registerServerJobs();
}, 120_000);

afterAll(async () => {
  await closeJobsHarness();
  if (ws) {
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
    );
  }
  resetJobs();
}, 30_000);

describe('the whole flow through the procedures', () => {
  it(
    'publish as data, a record change, an approval, a button and a signed incoming call',
    async () => {
      const started = performance.now();

      // 1. The workflows are written into the draft and published.
      const draft = await ok<{ draft: { rev: number } }>(admin, 'builder.draftGet');
      const applied = await ok<{ rev: number }>(admin, 'builder.draftApply', {
        expectedRev: draft.draft.rev,
        ops: drafted.map((object) => ({ op: 'add', object })),
      });
      const published = await ok<{ version: number; source: string }>(admin, 'builder.publish', {
        baseVersion: 1,
        expectedRev: applied.rev,
        note: 'deal won',
      });
      expect(published).toMatchObject({ version: 2, source: 'publish' });
      const listed = await ok<{ items: { id: string; triggerKind: string; enabled: boolean }[] }>(
        admin,
        'workflows.list',
      );
      expect(
        Object.fromEntries(listed.items.map((i) => [i.id, [i.triggerKind, i.enabled]])),
      ).toEqual({
        [W.won]: ['record', true],
        [W.button]: ['button', true],
        [W.webhook]: ['webhook', true],
      });

      // 2. A deal changes stage: to "proposal" the condition ends the run; to "won" it goes on.
      const deal = await ok<{ id: string; version: number }>(admin, 'records.create', {
        typeId: DEAL,
        values: { [NAME]: 'Flow deal', [STAGE]: 'lead' },
      });
      const proposal = await ok<{ version: number }>(admin, 'records.update', {
        typeId: DEAL,
        id: deal.id,
        expectedVersion: deal.version,
        values: { [STAGE]: 'proposal' },
      });
      await runJobs();
      const [notWon] = await runsOf(W.won);
      expect(notWon).toMatchObject({ status: 'done', record: { recordId: deal.id } });
      const ended = await ok<RunView>(admin, 'workflows.runGet', { runId: notWon?.id });
      expect(ended.steps.map((s) => [s.stepId, s.status, s.output])).toEqual([
        [S.isWon, 'done', { branch: 'else' }],
      ]);

      await ok(admin, 'records.update', {
        typeId: DEAL,
        id: deal.id,
        expectedVersion: proposal.version,
        values: { [STAGE]: 'won' },
      });
      await runJobs();
      const wonRuns = (await runsOf(W.won)).filter((r) => r.id !== notWon?.id);
      expect(wonRuns).toHaveLength(1);
      const wonRun = wonRuns[0] as RunItem;
      expect(wonRun).toMatchObject({ status: 'waiting', triggerKind: 'record' });

      // 3. The approver sees it and approves; the run ends with each step done.
      const open = await ok<{ items: { id: string; title: string }[]; open: number }>(
        admin,
        'approvals.list',
        { filter: 'open' },
      );
      expect(open.open).toBe(1);
      expect(open.items.map((i) => i.title)).toEqual(['Approve the win of Flow deal']);
      const decided = await ok<{ state: string }>(admin, 'approvals.decide', {
        id: open.items[0]?.id,
        decision: 'approve',
        commandId: newId(),
      });
      expect(decided.state).toBe('approved');
      await runJobs();
      const done = await ok<RunView>(admin, 'workflows.runGet', { runId: wonRun.id });
      expect(done.run).toMatchObject({ status: 'done', record: { recordId: deal.id } });
      expect(done.steps.map((s) => [s.stepId, s.type, s.status])).toEqual([
        [S.isWon, 'condition', 'done'],
        [S.update, 'updateRecord', 'done'],
        [S.notify, 'notify', 'done'],
        [S.approval, 'approval', 'done'],
        [S.approved, 'condition', 'done'],
      ]);
      expect(done.steps[3]?.output).toMatchObject({ decision: 'approved' });
      const afterWin = await ok<{ values: Record<string, unknown> }>(admin, 'records.get', {
        typeId: DEAL,
        id: deal.id,
      });
      expect(afterWin.values[PROBABILITY]).toBe(100);
      const seller = await ok<{ items: { kind: string }[] }>(
        ws.members.sales,
        'notifications.list',
        {},
      );
      expect(seller.items.map((n) => n.kind)).toContain('workflow.notify');
      expect(await ok(admin, 'approvals.list', { filter: 'open' })).toMatchObject({ open: 0 });

      // 4. The button workflow, started on the deal.
      const { runId: clicked } = await ok<{ runId: string }>(admin, 'workflows.start', {
        workflowId: W.button,
        recordId: deal.id,
        commandId: newId(),
      });
      await runJobs();
      const button = await ok<RunView>(admin, 'workflows.runGet', { runId: clicked });
      expect(button.run).toMatchObject({ status: 'done', triggerKind: 'button' });
      expect(button.steps.map((s) => [s.stepId, s.status])).toEqual([[S.click, 'done']]);
      const followed = await ok<{ values: Record<string, unknown> }>(admin, 'records.get', {
        typeId: DEAL,
        id: deal.id,
      });
      expect(followed.values[DESCRIPTION]).toBe('followed up');

      // 5. The webhook workflow, called with a signed request.
      const hook = await ok<{ id: string; secret: string }>(admin, 'workflowHooks.create', {
        id: newId(),
        workflowId: W.webhook,
      });
      const body = JSON.stringify({ title: 'From the site', extra: true });
      const res = await app.fetch(
        new Request(`https://${ws.host}/api/hooks/${hook.id}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            [SIGNATURE_HEADER]: signWebhookBody(hook.secret, body, new Date()),
          },
          body,
        }),
      );
      expect(res.status).toBe(202);
      await runJobs();
      const [incoming] = await runsOf(W.webhook);
      expect(incoming).toMatchObject({ status: 'done', triggerKind: 'webhook', record: null });
      const hooked = await ok<RunView>(admin, 'workflows.runGet', { runId: incoming?.id });
      expect(hooked.steps.map((s) => [s.stepId, s.status, s.output])).toEqual([
        [S.incoming, 'done', { branch: 'then' }],
      ]);
      // The run's inputs: the declared one only, as sent.
      const [input] = await withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
        const rows = await c.query(
          'select input from tenant.workflow_runs where tenant_id = $1::uuid and id = $2::uuid',
          [ws.tenantId, incoming?.id],
        );
        await c.query('commit');
        return rows;
      });
      expect(input?.input).toEqual({ title: 'From the site' });

      expect(performance.now() - started).toBeLessThan(FLOW_MAX_MS);
    },
    FLOW_MAX_MS,
  );
});
