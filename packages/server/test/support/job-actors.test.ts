// Jobs queued from a support session that write records under the person's name (repair F4 of
// `autobuild/reviews/chain-f/F-files-scripts.md`). A support session acts as a member, and every
// row it writes in a request carries the staff member's id beside the person's
// (`actor_staff_id`). The work it leaves to a job must say the same: the rows of an import
// (`records.import`), and the rows a workflow writes that runs as the person who started it
// (`runAs: trigger`), started by a change of a record and by a button. The control in each case
// is the same work started by the member's own session: no staff id.
import type { ConfigObject } from '@erp/config';
import { FEATURE_KEYS } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { rpc, tenantRows } from '../offline/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { removeSupportStaff } from './staff-member.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

afterAll(removeSupportStaff);

const DESCRIPTION = objectOf('field', 'description', DEAL).id;
const W = { onStage: newId(), button: newId() };
const S = { onStage: newId(), button: newId() };
const f = (formula: string) => ({ formula });

/** Two workflows that run as the person who started them and write one record each. */
const workflows = [
  {
    id: W.onStage,
    kind: 'workflow',
    key: 'x_f4_stage_note',
    body: {
      name: { en: 'Note the stage' },
      enabled: true,
      trigger: { kind: 'record', typeId: DEAL, on: ['updated'], fields: [STAGE] },
      runAs: { kind: 'trigger' },
      start: S.onStage,
      steps: [
        {
          id: S.onStage,
          type: 'updateRecord',
          target: { kind: 'trigger' },
          values: { [DESCRIPTION]: f('"stage noted"') },
        },
      ],
    },
  },
  {
    id: W.button,
    kind: 'workflow',
    key: 'x_f4_button_note',
    body: {
      name: { en: 'Mark followed up' },
      enabled: true,
      trigger: { kind: 'button', typeId: DEAL },
      runAs: { kind: 'trigger' },
      start: S.button,
      steps: [
        {
          id: S.button,
          type: 'updateRecord',
          target: { kind: 'trigger' },
          values: { [DESCRIPTION]: f('"followed up"') },
        },
      ],
    },
  },
] as unknown as ConfigObject[];

let ws: Workspace;
let app: ReturnType<typeof testApp>;
let member: Member;
let support: { cookie: string };
let staffId: string;

/** A call of the member's own session (`asSupport` false) or of the support session as them. */
async function call<T>(asSupport: boolean, procedure: string, input?: unknown): Promise<T> {
  const session = asSupport ? support : member.session;
  const res = await rpc<T>(app, session, ws.host, procedure, input);
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}
const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });

interface AuditRow {
  action: string;
  user: string | null;
  staff: string | null;
  request: string | null;
}
/** The audit rows about one record, oldest first. */
const auditOf = (recordId: string) =>
  tenantRows<AuditRow>(
    ws.tenantId,
    `select action, actor_user_id::text as "user", actor_staff_id::text as staff,
            request_id as request
       from tenant.audit_log
      where tenant_id = $1::uuid and object_kind = 'record' and object_id = $2
      order by at, id`,
    [ws.tenantId, recordId],
  );
/** Who wrote each version of one record, as the record's history keeps it. */
const versionsOf = (recordId: string) =>
  tenantRows<{ version: number; user: string | null; staff: string | null }>(
    ws.tenantId,
    `select version, actor_user_id::text as "user", actor_staff_id::text as staff
       from tenant.record_versions
      where tenant_id = $1::uuid and record_id = $2::uuid order by version`,
    [ws.tenantId, recordId],
  );
/** The ids of the member's deals whose name starts with `prefix`. */
const dealsNamed = async (prefix: string): Promise<string[]> => {
  const rows = await tenantRows<{ object_id: string }>(
    ws.tenantId,
    `select object_id from tenant.audit_log
      where tenant_id = $1::uuid and action = 'record.create' and object_kind = 'record'
        and detail -> 'changes' -> $2 ->> 1 like $3
      order by at, id`,
    [ws.tenantId, NAME, `${prefix}%`],
  );
  return rows.map((r) => r.object_id);
};

beforeAll(async () => {
  ws = await crmWorkspace('standard');
  member = ws.members.sales;
  await overrideFeatures(ws.tenantId, {
    ...Object.fromEntries(
      FEATURE_KEYS.filter((k) => k.startsWith('workflows.')).map((k) => [k, true]),
    ),
    'records.csv': true,
  });
  app = testApp({ usage: async () => {} });
  resetJobs();
  registerServerJobs();
  // The administrator publishes the two workflows.
  const admin = ws.members.admin.session;
  const draft = await rpc<{ draft: { rev: number } }>(app, admin, ws.host, 'builder.draftGet');
  const applied = await rpc<{ rev: number }>(app, admin, ws.host, 'builder.draftApply', {
    expectedRev: draft.data.draft.rev,
    ops: workflows.map((object) => ({ op: 'add', object })),
  });
  expect(applied.status, JSON.stringify(applied.data)).toBe(200);
  const published = await rpc(app, admin, ws.host, 'builder.publish', {
    baseVersion: 1,
    expectedRev: applied.data.rev,
    note: 'F4',
  });
  expect(published.status, JSON.stringify(published.data)).toBe(200);
  support = await supportSession(app, member.userId, ws);
  const me = await rpc<{ support?: { staffId: string } | null }>(app, support, ws.host, 'me.get');
  staffId = me.data.support?.staffId as string;
  expect(staffId).toMatch(/^[0-9a-f-]{36}$/);
}, 180_000);

afterAll(async () => {
  await closeJobsHarness();
  if (ws) {
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
      await c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
    });
  }
  resetJobs();
}, 30_000);

describe('an import started in a support session', () => {
  it('writes its rows in the job with the staff id, as the import inside the request does', async () => {
    await call(true, 'records.importCsv', {
      typeId: DEAL,
      mode: 'create',
      dryRun: false,
      csv: 'name,stage\r\nF4 inline by support,lead\r\n',
    });
    await call(true, 'records.importStart', {
      typeId: DEAL,
      mode: 'create',
      csv: 'name,stage\r\nF4 job by support 0,lead\r\nF4 job by support 1,lead\r\n',
    });
    // The control: the member's own session starts the same import.
    await call(false, 'records.importStart', {
      typeId: DEAL,
      mode: 'create',
      csv: 'name,stage\r\nF4 job by member 0,lead\r\n',
    });
    await runJobs();

    const inline = await dealsNamed('F4 inline by support');
    const bySupport = await dealsNamed('F4 job by support');
    const byMember = await dealsNamed('F4 job by member');
    expect([inline.length, bySupport.length, byMember.length]).toEqual([1, 2, 1]);
    const actors = async (ids: string[]) =>
      (await Promise.all(ids.map(auditOf))).flat().map((r) => [r.action, r.user, r.staff]);
    expect(await actors(inline)).toEqual([['record.create', member.userId, staffId]]);
    expect(await actors(bySupport)).toEqual([
      ['record.create', member.userId, staffId],
      ['record.create', member.userId, staffId],
    ]);
    expect(await actors(byMember)).toEqual([['record.create', member.userId, null]]);
    // The record's own history says the same.
    for (const id of bySupport) {
      expect(await versionsOf(id)).toEqual([{ version: 1, user: member.userId, staff: staffId }]);
    }
    for (const id of byMember) {
      expect(await versionsOf(id)).toEqual([{ version: 1, user: member.userId, staff: null }]);
    }
  }, 120_000);
});

describe('a workflow that runs as the person who started it', () => {
  /** A deal of the member, made and moved to another stage by `asSupport`; then the jobs run. */
  async function dealMoved(asSupport: boolean, name: string): Promise<string> {
    const deal = await call<{ id: string; version: number }>(asSupport, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: name, [STAGE]: 'lead' },
    });
    await call(asSupport, 'records.update', {
      typeId: DEAL,
      id: deal.id,
      expectedVersion: deal.version,
      values: { [STAGE]: 'proposal' },
    });
    await runJobs();
    return deal.id;
  }
  /** The rows the workflow engine wrote about a record: their request id starts with `wf:`. */
  const byWorkflow = async (recordId: string) =>
    (await auditOf(recordId))
      .filter((r) => r.request?.startsWith('wf:'))
      .map((r) => [r.action, r.user, r.staff]);

  it('started by a record change of a support session, writes with the staff id', async () => {
    const bySupport = await dealMoved(true, 'F4 moved by support');
    const byMember = await dealMoved(false, 'F4 moved by member');
    expect(await byWorkflow(bySupport)).toEqual([['record.update', member.userId, staffId]]);
    expect(await byWorkflow(byMember)).toEqual([['record.update', member.userId, null]]);
    expect((await versionsOf(bySupport)).map((v) => v.staff)).toEqual([staffId, staffId, staffId]);
    expect((await versionsOf(byMember)).map((v) => v.staff)).toEqual([null, null, null]);
  }, 120_000);

  it('started by a button in a support session, writes with the staff id', async () => {
    const start = async (asSupport: boolean, name: string): Promise<string> => {
      const deal = await call<{ id: string }>(asSupport, 'records.create', {
        typeId: DEAL,
        values: { [NAME]: name, [STAGE]: 'lead' },
      });
      await call(asSupport, 'workflows.start', {
        workflowId: W.button,
        recordId: deal.id,
        commandId: newId(),
      });
      await runJobs();
      return deal.id;
    };
    const bySupport = await start(true, 'F4 button by support');
    const byMember = await start(false, 'F4 button by member');
    expect(await byWorkflow(bySupport)).toEqual([['record.update', member.userId, staffId]]);
    expect(await byWorkflow(byMember)).toEqual([['record.update', member.userId, null]]);
  }, 120_000);
});
