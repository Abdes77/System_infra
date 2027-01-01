// `approvals.*` and `me.get`'s `approvals` (step T08ES19, docs/design/part-08.md 2.37, 4.5): a
// member lists their approvals Open and Decided, newest first with the opaque cursor and `open`
// counted up to 100; reads one with its assignees; decides it (a non-assignee gets `NOT_FOUND`, a
// task no longer open `CONFLICT`); an approval about a record the caller cannot read gives
// `record: null` and a title without its label; `me.get` carries `approvals.open` with the
// feature and no `approvals` member without it; without the feature every procedure is
// `NOT_FOUND`; in a read-only workspace `decide` answers `TENANT_READ_ONLY` and `list` answers.
// One approval comes from a real run of an approval step (the engine of T08ES07); the others are
// written straight into the tables, as the step writes them, to set their times and states.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { clearPeopleCache } from '../../src/notifications/people.ts';
import { testApp } from '../../src/testing.ts';
import { startRun } from '../../src/workflows/runs.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import { callAs } from '../isolation/api.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';
import {
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

interface Item {
  id: string;
  title: string;
  createdAt: string;
  dueAt: string | null;
  state: string;
  workflowName: string;
  record: { typeId: string; recordId: string; label: string } | null;
  myDecision: 'approve' | 'reject' | null;
}
interface Page {
  items: Item[];
  nextCursor: string | null;
  open: number;
}
interface Detail extends Item {
  assignees: {
    id: string;
    name: string;
    decision: string | null;
    decidedAt: string | null;
    comment: string | null;
  }[];
}
interface Refusal {
  code: string;
  data?: { reason?: string; issues?: { path: unknown; code: string }[] };
}

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const WORKFLOW = newId();
const STEP = newId();
const APPROVED = newId();
const REJECTED = newId();
const token = unique('ap').toLowerCase();
const workflow = {
  id: WORKFLOW,
  kind: 'workflow',
  key: 'x_appr_proc',
  rev: 1,
  body: {
    name: { en: `Deal approval ${token}` },
    enabled: true,
    trigger: { kind: 'button', typeId: DEAL },
    runAs: { kind: 'trigger' },
    start: STEP,
    steps: [
      {
        id: STEP,
        type: 'approval',
        approvers: { roles: [ROLE_IDS.admin, ROLE_IDS.sales] },
        mode: 'any',
        title: { en: 'Approve {record} for {actor}', fr: 'Approuver {record}' },
        approved: APPROVED,
        rejected: REJECTED,
      },
      { id: APPROVED, type: 'condition', when: { formula: '1 = 1' } },
      { id: REJECTED, type: 'condition', when: { formula: '1 = 1' } },
    ],
  },
} as ConfigObject;

let app = testApp();
let ws: Workspace;
let dealId: string;
let companyId: string;
/** The approval of the real run: admin and sales its assignees. */
let realId: string;

const call = <T = unknown>(m: Member, path: string, input?: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));
const list = (m: Member, input: object) => call<Page>(m, 'approvals.list', input);

const asOwner = (sql: string, params: unknown[]) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows;
  });

interface Seed {
  userIds: string[];
  minutesAgo: number;
  state?: 'open' | 'approved' | 'rejected' | 'cancelled';
  record?: { typeId: string; recordId: string } | null;
  title?: Record<string, string>;
  /** The decision of the first of `userIds`. */
  decision?: 'approve' | 'reject';
  mode?: 'any' | 'all';
}

/** An approval written as the step writes it, `minutesAgo` minutes old. */
async function seed(s: Seed): Promise<string> {
  const id = newId();
  const record = s.record === undefined ? { typeId: DEAL, recordId: dealId } : s.record;
  await asOwner(
    `insert into tenant.workflow_approvals
       (tenant_id, id, run_id, step_run_id, workflow_id, type_id, record_id, title, mode, state,
        created_at, due_at, decided_at)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7::uuid, $8::jsonb, $9,
             $10, now() - make_interval(mins => $11::int), now() + interval '1 day',
             case when $10 = 'open' then null else now() end)`,
    [
      ws.tenantId,
      id,
      newId(),
      newId(),
      WORKFLOW,
      record?.typeId ?? null,
      record?.recordId ?? null,
      JSON.stringify(s.title ?? { en: 'Seeded {record}' }),
      s.mode ?? 'any',
      s.state ?? 'open',
      s.minutesAgo,
    ],
  );
  await asOwner(
    `insert into tenant.workflow_approval_assignees
       (tenant_id, approval_id, user_id, added_by, decision, decided_at)
     select $1::uuid, $2::uuid, u, 'step',
            case when n = 1 then $4 else null end,
            case when n = 1 and $4 is not null then now() else null end
       from unnest($3::uuid[]) with ordinality as t(u, n)`,
    [ws.tenantId, id, s.userIds, s.decision ?? null],
  );
  return id;
}

async function overdueFor(days: number | null): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, $2, now())
       on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
      [ws.tenantId, days === null ? null : new Date(Date.now() - days * 86_400_000)],
    ),
  );
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', [workflow]);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true, 'workflows.approvals': true });
  app = testApp();
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  await withConn('migrator', 'platform', (c) =>
    c.query('update auth."user" set name = $1 where id = $2::uuid', [
      `Sam ${token}`,
      ws.members.sales.userId,
    ]),
  );
  clearPeopleCache();
  const deal = await call<{ id: string }>(ws.members.admin, 'records.create', {
    typeId: DEAL,
    values: { [NAME]: `Deal ${token}`, [STAGE]: 'lead' },
  });
  expect(deal.status, JSON.stringify(deal.data)).toBe(200);
  dealId = deal.data.id;
  const company = await call<{ id: string }>(ws.members.admin, 'records.create', {
    typeId: COMPANY,
    values: { [COMPANY_NAME]: `Company ${token}` },
  });
  expect(company.status, JSON.stringify(company.data)).toBe(200);
  companyId = company.data.id;

  // The real run: sales clicks the button on the deal; the approval step asks admin and sales.
  const started = await startRun(
    ws.db,
    null,
    {
      workflowId: WORKFLOW,
      trigger: { kind: 'button', recordId: dealId, commandId: newId() },
      startedBy: ws.members.sales.userId,
      depth: 1,
    },
    { runtime: runtimeReader() },
  );
  if (!('runId' in started)) throw new Error(`skipped: ${started.skipped}`);
  await runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 200 });
  const [row] = await asOwner(
    'select id::text as id from tenant.workflow_approvals where tenant_id = $1 and run_id = $2',
    [ws.tenantId, started.runId],
  );
  if (!row) throw new Error('the approval step wrote no approval');
  realId = String(row.id);
}, 120_000);

afterAll(async () => {
  setStepRuntime(null);
  if (ws) await overdueFor(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
}, 30_000);

describe('approvals.list', () => {
  it('lists the open approvals newest first in pages, the decided ones apart, and counts the open', async () => {
    const m = ws.members.viewer;
    const open: string[] = [];
    for (let i = 5; i >= 1; i -= 1) open.push(await seed({ userIds: [m.userId], minutesAgo: i }));
    // Decided: the task is over, or the caller decided and the task waits for someone else.
    const over = await seed({ userIds: [m.userId], minutesAgo: 30, state: 'approved' });
    const mine = await seed({
      userIds: [m.userId, ws.members.admin.userId],
      minutesAgo: 20,
      mode: 'all',
      decision: 'approve',
    });
    // Someone else's approval is never listed.
    const other = await seed({ userIds: [ws.members.admin.userId], minutesAgo: 0 });

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res: Awaited<ReturnType<typeof list>> = await list(m, {
        filter: 'open',
        limit: 2,
        ...(cursor ? { cursor } : {}),
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data.items.length).toBeLessThanOrEqual(2);
      expect(res.data.open).toBe(5);
      seen.push(...res.data.items.map((i) => i.id));
      cursor = res.data.nextCursor;
      pages += 1;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toEqual([...open].reverse());
    expect(seen).not.toContain(other);

    const decided = await list(m, { filter: 'decided' });
    expect(decided.status).toBe(200);
    expect(decided.data.items.map((i) => i.id)).toEqual([mine, over]);
    expect(decided.data.items[0]).toMatchObject({ state: 'open', myDecision: 'approve' });
    expect(decided.data.items[1]).toMatchObject({ state: 'approved', myDecision: null });
    expect(decided.data.nextCursor).toBeNull();
    expect(decided.data.open).toBe(5);

    const first = (await list(m, { filter: 'open', limit: 1 })).data.items[0];
    expect(first).toMatchObject({
      id: open.at(-1),
      title: `Seeded Deal ${token}`,
      state: 'open',
      workflowName: `Deal approval ${token}`,
      record: { typeId: DEAL, recordId: dealId, label: `Deal ${token}` },
      myDecision: null,
    });
    expect(first?.dueAt).not.toBeNull();
    expect(Date.parse(first?.createdAt ?? '')).toBeLessThan(Date.now());
  });

  it('refuses a cursor that is not one, a limit out of 1 to 50 and another filter', async () => {
    const m = ws.members.viewer;
    const bad = await call<Refusal>(m, 'approvals.list', { filter: 'open', cursor: 'nope' });
    expect(bad.status).toBe(422);
    expect(bad.data.data?.issues).toEqual([{ path: 'cursor', code: 'invalid' }]);
    // Inputs the contract refuses answer 400, as every procedure's do.
    for (const limit of [0, 51]) {
      const res = await call(m, 'approvals.list', { filter: 'open', limit });
      expect(res.status, String(limit)).toBe(400);
    }
    expect((await call(m, 'approvals.list', { filter: 'all' })).status).toBe(400);
  });

  it('counts the open approvals up to 100, in the list and in me.get', async () => {
    const m = ws.mover;
    await asOwner(
      `with made as (
         insert into tenant.workflow_approvals
           (tenant_id, id, run_id, step_run_id, workflow_id, title, mode, state)
         select $1::uuid, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), $2::uuid,
                '{"en":"Many"}'::jsonb, 'any', 'open'
           from generate_series(1, 105)
         returning id)
       insert into tenant.workflow_approval_assignees (tenant_id, approval_id, user_id, added_by)
       select $1::uuid, id, $3::uuid, 'step' from made`,
      [ws.tenantId, WORKFLOW, m.userId],
    );
    const res = await list(m, { filter: 'open', limit: 50 });
    expect(res.status).toBe(200);
    expect(res.data.open).toBe(100);
    expect(res.data.items).toHaveLength(50);
    expect(res.data.nextCursor).not.toBeNull();
    expect(res.data.items[0]).toMatchObject({ title: 'Many', record: null });
    const me = await call<{ approvals?: { open: number } }>(m, 'me.get');
    expect(me.status).toBe(200);
    expect(me.data.approvals).toEqual({ open: 100 });
  });
});

describe('approvals.get', () => {
  it('gives the approval of the real run with its assignees and the title drawn for the caller', async () => {
    const res = await call<Detail>(ws.members.admin, 'approvals.get', { id: realId });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({
      id: realId,
      title: `Approve Deal ${token} for Sam ${token}`,
      state: 'open',
      dueAt: null,
      workflowName: `Deal approval ${token}`,
      record: { typeId: DEAL, recordId: dealId, label: `Deal ${token}` },
      myDecision: null,
    });
    const people = [ws.members.admin.userId, ws.members.sales.userId];
    expect(res.data.assignees.map((a) => a.id).sort()).toEqual([...people].sort());
    const sales = res.data.assignees.find((a) => a.id === ws.members.sales.userId);
    expect(sales).toEqual({
      id: ws.members.sales.userId,
      name: `Sam ${token}`,
      decision: null,
      decidedAt: null,
      comment: null,
    });
    // The request's language picks the title's language (the caller set none of their own).
    const fr = await callAs(
      app,
      {
        host: ws.host,
        cookie: ws.members.admin.session.cookie,
        headers: { 'accept-language': 'fr-CA,fr;q=0.9' },
      },
      'approvals.get',
      { id: realId },
    );
    expect(fr.status).toBe(200);
    expect((fr.data as Detail).title).toBe(`Approuver Deal ${token}`);
  });

  it('TUI04S01: gives the comment of a decision to the others who were asked, to nobody else, and keeps it out of the audit log and the outbox', async () => {
    const { viewer, sales, admin } = ws.members;
    const id = await seed({ userIds: [viewer.userId, sales.userId], minutesAgo: 15, mode: 'all' });
    const comment = `Needs a second look ${token}`;
    const decided = await call<{ state: string }>(viewer, 'approvals.decide', {
      id,
      decision: 'approve',
      comment,
      commandId: newId(),
    });
    expect(decided.status, JSON.stringify(decided.data)).toBe(200);
    expect(decided.data).toEqual({ state: 'open' });
    for (const m of [sales, viewer]) {
      const res = await call<Detail>(m, 'approvals.get', { id });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const comments = new Map(res.data.assignees.map((a) => [a.id, a.comment]));
      expect(comments).toEqual(
        new Map([
          [viewer.userId, comment],
          [sales.userId, null],
        ]),
      );
    }
    // An administrator who was not asked: as for an approval that does not exist.
    const refused = await call<Refusal>(admin, 'approvals.get', { id });
    expect(refused.status).toBe(404);
    expect(refused.data.code).toBe('NOT_FOUND');
    expect(JSON.stringify(refused.data)).not.toContain(comment);
    // The list carries no comment either.
    const listed = await list(sales, { filter: 'open' });
    expect(listed.data.items.map((i) => i.id)).toContain(id);
    expect(JSON.stringify(listed.data)).not.toContain(comment);
    // The decision left its audit row and its event, without the comment.
    for (const [table, column] of [
      ['audit_log', 'detail'],
      ['outbox', 'payload'],
    ] as const) {
      const [row] = await asOwner(
        `select count(*) filter (where position($2 in ${column}::text) > 0)::int as decision,
                count(*) filter (where position($3 in t::text) > 0)::int as comment
           from tenant.${table} t where tenant_id = $1::uuid`,
        [ws.tenantId, id, comment],
      );
      expect(Number(row?.decision), table).toBeGreaterThan(0);
      expect(Number(row?.comment), table).toBe(0);
    }
  });

  it('answers NOT_FOUND for an approval of someone else and for an unknown id', async () => {
    for (const id of [realId, newId(), 'not-an-id']) {
      const res = await call<Refusal>(ws.members.viewer, 'approvals.get', { id });
      expect(res.status, id).toBe(404);
      expect(res.data.code).toBe('NOT_FOUND');
    }
  });

  it('gives record: null and no label for a record the caller cannot read', async () => {
    const m = ws.members.limited;
    const readable = await call(m, 'records.get', { typeId: COMPANY, id: companyId });
    expect(readable.status, 'the limited role reads no company').not.toBe(200);
    const id = await seed({
      userIds: [m.userId, ws.members.admin.userId],
      minutesAgo: 1,
      record: { typeId: COMPANY, recordId: companyId },
      title: { en: 'Check {record} now' },
    });
    const res = await call<Detail>(m, 'approvals.get', { id });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.record).toBeNull();
    expect(res.data.title).toBe('Check now');
    expect(JSON.stringify(res.data)).not.toContain(companyId);
    expect(JSON.stringify(res.data)).not.toContain(`Company ${token}`);
    const listed = await list(m, { filter: 'open' });
    const item = listed.data.items.find((i) => i.id === id);
    expect(item).toMatchObject({ record: null, title: 'Check now' });
    // The admin reads the company: the same approval shows it.
    const admin = await call<Detail>(ws.members.admin, 'approvals.get', { id });
    expect(admin.data.record).toEqual({
      typeId: COMPANY,
      recordId: companyId,
      label: `Company ${token}`,
    });
    expect(admin.data.title).toBe(`Check Company ${token} now`);
  });
});

describe('approvals.decide', () => {
  it('a non-assignee gets NOT_FOUND and changes nothing', async () => {
    const res = await call<Refusal>(ws.members.viewer, 'approvals.decide', {
      id: realId,
      decision: 'approve',
      commandId: newId(),
    });
    expect(res.status, JSON.stringify(res.data)).toBe(404);
    const [row] = await asOwner(
      'select state from tenant.workflow_approvals where tenant_id = $1 and id = $2',
      [ws.tenantId, realId],
    );
    expect(row?.state).toBe('open');
  });

  it('an assignee decides; the same decision again answers the state; a decided task is CONFLICT', async () => {
    const admin = ws.members.admin;
    const commandId = newId();
    const input = { id: realId, decision: 'approve', comment: 'Fine', commandId };
    const res = await call<{ state: string }>(admin, 'approvals.decide', input);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ state: 'approved' });
    // The same command again, and the same decision in a new command: the current state.
    expect((await call(admin, 'approvals.decide', input)).data).toEqual({ state: 'approved' });
    const again = await call(admin, 'approvals.decide', { ...input, commandId: newId() });
    expect(again.data).toEqual({ state: 'approved' });
    // The other decision of the same assignee, and the other assignee once the task is over.
    const other = await call<Refusal>(admin, 'approvals.decide', {
      id: realId,
      decision: 'reject',
      commandId: newId(),
    });
    expect(other.status).toBe(409);
    expect(other.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'decided' } });
    const late = await call<Refusal>(ws.members.sales, 'approvals.decide', {
      id: realId,
      decision: 'reject',
      commandId: newId(),
    });
    expect(late.status).toBe(409);
    expect(late.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'not_open' } });

    const detail = await call<Detail>(admin, 'approvals.get', { id: realId });
    expect(detail.data).toMatchObject({ state: 'approved', myDecision: 'approve' });
    const mine = detail.data.assignees.find((a) => a.id === admin.userId);
    expect(mine?.decision).toBe('approve');
    expect(mine?.decidedAt).not.toBeNull();
    // Decided for both: it moves from Open to Decided.
    for (const m of [admin, ws.members.sales]) {
      expect((await list(m, { filter: 'open' })).data.items.map((i) => i.id)).not.toContain(realId);
      expect((await list(m, { filter: 'decided' })).data.items.map((i) => i.id)).toContain(realId);
    }
  });

  it('refuses a comment over 1,000 characters', async () => {
    const m = ws.members.viewer;
    const id = await seed({ userIds: [m.userId], minutesAgo: 90 });
    const res = await call<Refusal>(m, 'approvals.decide', {
      id,
      decision: 'reject',
      comment: 'x'.repeat(1001),
      commandId: newId(),
    });
    expect(res.status).toBe(422);
    expect(res.data.data?.issues).toEqual([{ path: 'comment', code: 'too_long' }]);
  });
});

describe('the workspace stage and the feature', () => {
  it('in a read-only workspace decide answers TENANT_READ_ONLY and list answers', async () => {
    const m = ws.members.viewer;
    const id = await seed({ userIds: [m.userId], minutesAgo: 100 });
    await overdueFor(15);
    try {
      app = testApp();
      const refused = await call<Refusal>(m, 'approvals.decide', {
        id,
        decision: 'approve',
        commandId: newId(),
      });
      expect(refused.status).toBe(402);
      expect(refused.data.code).toBe('TENANT_READ_ONLY');
      const listed = await list(m, { filter: 'open' });
      expect(listed.status).toBe(200);
      expect(listed.data.items.map((i) => i.id)).toContain(id);
      expect((await call(m, 'approvals.get', { id })).status).toBe(200);
    } finally {
      await overdueFor(null);
      app = testApp();
    }
    const [row] = await asOwner(
      'select state from tenant.workflow_approvals where tenant_id = $1 and id = $2',
      [ws.tenantId, id],
    );
    expect(row?.state).toBe('open');
  });

  it('me.get has approvals.open with the feature, no approvals member without it, and the procedures are NOT_FOUND', async () => {
    const m = ws.members.viewer;
    const withIt = await call<{ approvals?: { open: number } }>(m, 'me.get');
    const open = (await list(m, { filter: 'open' })).data.open;
    expect(withIt.data.approvals).toEqual({ open });
    expect(open).toBeGreaterThan(0);

    await overrideFeatures(ws.tenantId, { 'workflows.approvals': false });
    app = testApp();
    const without = await call<Record<string, unknown>>(m, 'me.get');
    expect(without.status).toBe(200);
    expect(Object.hasOwn(without.data, 'approvals')).toBe(false);
    for (const [path, input] of [
      ['approvals.list', { filter: 'open' }],
      ['approvals.get', { id: realId }],
      ['approvals.decide', { id: realId, decision: 'approve', commandId: newId() }],
    ] as const) {
      const res = await call<Refusal>(m, path, input);
      expect(res.status, path).toBe(404);
      expect(res.data.code).toBe('NOT_FOUND');
    }
  });
});
