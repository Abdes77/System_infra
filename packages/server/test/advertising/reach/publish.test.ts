// The trigger kind `event` checked, published and listed (TADVS03, Q41.2004, Q41.2008): what the
// stack says of every case, that the editor's check and publishing agree on who a workflow may run
// as for every kind of trigger, and the whole way through the procedures: an event workflow is
// written, published and listed, and refused where a workflow of an incoming call would be.
import { type ConfigStack, stackIssues } from '@erp/config';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { workflowBodySchema } from '@erp/workflow';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { workflowTriggerKindSchema } from '../../../../api-contract/src/contract/workflows.ts';
import { insertSql, inTenant } from '../../../../db/test/contract/support.ts';
import { tenantRows } from '../../../../db/test/tenant-rows.ts';
import { featureIssue } from '../../../src/procedures/builder.ts';
import { workflowCheck } from '../../../src/procedures/workflows.ts';
import { seedTenant } from '../../../src/testing.ts';
import { type GrantWorkspace, grantWorkspace } from '../../permissions/support.ts';
import { AMOUNT, COMPANY, DEAL, LIMITED_ROLE } from '../../procedures/support.ts';
import { CASE_ROLE_ID, EVENT_WORKFLOW_CASES } from './cases.ts';

const CORE = 'workflows.core';
const EVENTS = 'advertising.workflows';

type Obj = Record<string, unknown>;
const asRole = (roleId: string) => ({ kind: 'role', roleId });
const LEAD = { kind: 'event', topic: 'advertising.lead.received', where: { platform: ['one'] } };

/** A workflow with one step: a notice to a role, or the step given (its id is `start`). */
function bodyOf(trigger: Obj, runAs: Obj, step: Obj = {}): Obj {
  const id = newId();
  return {
    name: { en: 'On an event' },
    enabled: true,
    trigger,
    runAs,
    start: id,
    steps: [
      { type: 'notify', to: { roles: [LIMITED_ROLE] }, title: { en: 'It happened' }, ...step, id },
    ],
  };
}
const role = (id: string, key: string, rules: Obj): Obj => ({
  id,
  kind: 'role',
  key,
  rev: 1,
  body: { name: { en: key }, grants: {}, rules },
});

// ---------- without a database ----------

describe('the checks on a stack', () => {
  const W = '00000000-0000-4000-8000-0000000000f1';
  const TYPE = '00000000-0000-4000-8000-0000000000f2';
  const type = {
    id: TYPE,
    kind: 'record_type',
    key: 'x_ticket',
    rev: 1,
    body: { name: { en: 'Ticket' }, pluralName: { en: 'Tickets' }, storage: 'json' },
  };
  const stackOf = (body?: Obj): ConfigStack => ({
    layers: [],
    doc: {
      schemaVersion: 2,
      objects: [
        type,
        role(CASE_ROLE_ID, 'x_case', {}),
        role(LIMITED_ROLE, 'x_limited', {}),
        ...(body ? [{ id: W, kind: 'workflow', key: 'x_w', rev: 1, body }] : []),
      ],
    },
  });
  const published = (body: Obj) => stackIssues(stackOf(body)).map((i) => [i.path, i.code]);
  const checked = (body: Obj) =>
    workflowCheck({ id: W, body, draft: stackOf(), holder: null, features: [CORE, EVENTS] });

  const right = EVENT_WORKFLOW_CASES.filter((c) => c.stackCodes !== undefined);
  it.each(right.map((c) => [c.id, c] as const))('case %s: publishing and the check', (_id, c) => {
    const body = bodyOf(c.trigger, c.runAs);
    const codes = c.stackCodes ?? [];
    expect(published(body)).toEqual(codes.map((code) => [`objects.${W}`, code]));
    expect(checked(body)).toEqual({
      issues: codes.map((code) => ({ path: 'runAs', code })),
      features: [],
    });
  });

  const wrong = EVENT_WORKFLOW_CASES.filter((c) => c.stackCodes === undefined);
  it.each(wrong.map((c) => [c.id, c] as const))('case %s: the check says the same', (_id, c) => {
    expect(checked(bodyOf(c.trigger, c.runAs)).issues).toEqual(c.issues);
  });

  it('says the same of `run_as_required` in both places, for every kind of trigger', () => {
    /** Each kind, and whether its runs have a person to run as. */
    const kinds: Record<string, { trigger: Obj; person: boolean }> = {
      record: { trigger: { kind: 'record', typeId: TYPE, on: ['created'] }, person: true },
      schedule: {
        trigger: { kind: 'schedule', every: 'hour', minute: 5, timeZone: 'UTC' },
        person: false,
      },
      button: { trigger: { kind: 'button' }, person: true },
      webhook: { trigger: { kind: 'webhook', inputs: [] }, person: false },
      event: { trigger: LEAD, person: false },
    };
    // A kind the contract answers and this list lacks would go unchecked.
    expect(Object.keys(kinds).sort()).toEqual([...workflowTriggerKindSchema.options].sort());
    for (const [kind, { trigger, person }] of Object.entries(kinds)) {
      for (const runAs of [{ kind: 'trigger' }, asRole(CASE_ROLE_ID)]) {
        const body = bodyOf(trigger, runAs);
        expect(workflowBodySchema.safeParse(body).success, kind).toBe(true);
        const refused = !person && runAs.kind === 'trigger';
        const label = `${kind} as ${runAs.kind}`;
        expect(published(body), label).toEqual(
          refused ? [[`objects.${W}`, 'run_as_required']] : [],
        );
        expect(checked(body).issues, label).toEqual(
          refused ? [{ path: 'runAs', code: 'run_as_required' }] : [],
        );
      }
    }
  });

  it('an operation needs the key of the topic: add, update and a restore of what lies below', () => {
    const body = bodyOf(LEAD, asRole(CASE_ROLE_ID));
    const below = { id: W, kind: 'workflow', key: 'lead', rev: 1, body };
    const target = {
      layers: [{ templateId: newId(), version: 1, doc: { objects: [below] } }],
      doc: { schemaVersion: 2, objects: [{ ...below, base: {}, body: undefined, removed: true }] },
    } as never;
    const ops = [
      { op: 'add', object: { id: newId(), kind: 'workflow', key: 'x_n', body } },
      { op: 'update', id: W, body },
      { op: 'restore', id: W },
    ];
    for (const op of ops) {
      expect(featureIssue(target, [op as never], ['builder', CORE]), op.op).toBe(0);
      expect(featureIssue(target, [op as never], ['builder', CORE, EVENTS]), op.op).toBeNull();
    }
    // Taking such a workflow away needs no key of its own.
    const remove = { op: 'remove', id: W } as never;
    expect(featureIssue(target, [remove], ['builder', CORE])).toBeNull();
  });
});

// ---------- through the procedures ----------

const allow = { allow: true };
const seedActor = { userId: null, staffId: null, requestId: 'event-workflows-seed' };
/** Covered by the person who publishes, who reads the deals without their amount. */
const COVERED = newId();
/** Reads the companies as well, which that person cannot. */
const WIDER = newId();
const ROLES = [
  role(COVERED, 'x_ev_covered', { [DEAL]: { read: allow, fields: { [AMOUNT]: 'hidden' } } }),
  role(WIDER, 'x_ev_wider', { [COMPANY]: { read: allow } }),
].map(({ rev: _rev, ...object }) => ({ op: 'add', object }));

/** With both keys. */
let on: GrantWorkspace;
/** With `workflows.core` only. */
let off: GrantWorkspace;

/** Applies operations through the store itself, past every check: the seed of a case. */
async function seedDraft(g: GrantWorkspace, ops: unknown[]) {
  const draft = await getDraft(g.ws.db);
  return applyDraftOps(g.ws.db, seedActor, { expectedRev: draft?.rev ?? 0, ops: ops as never });
}

beforeAll(async () => {
  on = await grantWorkspace({ features: { [CORE]: true, [EVENTS]: true } });
  off = await grantWorkspace({ features: { [CORE]: true } });
  for (const g of [on, off]) {
    const view = await seedDraft(g, ROLES);
    await publish(g.ws.db, seedActor, { baseVersion: view.baseVersion, expectedRev: view.rev });
    await setUserRoles(g.ws.db, seedActor, g.ws.mover.userId, [
      g.roleOf['config.edit.workflows'],
      g.roleOf['config.publish'],
      LIMITED_ROLE,
    ]);
  }
}, 120_000);
afterAll(async () => {
  for (const g of [on, off]) await g?.discard();
});

const adding = (body: Obj, id = newId()) => ({
  op: 'add',
  object: { id, kind: 'workflow', key: `x_ev_${id.slice(-8)}`, body },
});
const issuesOf = (data: unknown) =>
  (data as { data?: { issues?: { path: string; code: string }[] } }).data?.issues?.map((i) => [
    i.path,
    i.code,
  ]);

/** A person without all rights writes the workflow into a fresh draft. */
async function write(g: GrantWorkspace, body: Obj) {
  await g.discard();
  const op = adding(body);
  const { rev } = await g.draft();
  const res = await g.call(g.ws.mover, 'builder.draftApply', { expectedRev: rev, ops: [op] });
  return { id: op.object.id, res };
}
/** The same person publishes the draft as it is. */
async function publishDraft(g: GrantWorkspace) {
  const { baseVersion, rev } = await g.draft();
  return g.call(g.ws.mover, 'builder.publish', { baseVersion, expectedRev: rev });
}
const check = (g: GrantWorkspace, body: Obj) =>
  g.call(g.ws.mover, 'workflows.check', { id: newId(), body });

describe('through the procedures', () => {
  it('a plan the test helper makes does not have the key: a tenant gets it by a grant only', async () => {
    // The first test file of a fresh database makes the shared plan `standard` this way.
    const plan = `evplan${newId().slice(-12)}`;
    await seedTenant({ subdomain: plan, plan, users: [`${plan}@example.test`] });
    const keys = await withConn('migrator', 'platform', (c) =>
      c.query<{ key: string }>(
        'select feature_key as key from platform.plan_features where plan_key = $1',
        [plan],
      ),
    );
    expect(keys.map((r) => r.key)).toContain('core');
    expect(keys.map((r) => r.key)).not.toContain(EVENTS);
  });

  it('writes, checks, publishes and lists an event workflow, and lists its runs', async () => {
    const body = bodyOf(LEAD, asRole(COVERED), {
      title: { en: 'A lead has come in' },
    });
    expect(await check(on, body)).toEqual({ status: 200, data: { issues: [], features: [] } });
    const { id, res } = await write(on, body);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const done = await publishDraft(on);
    expect(done.status, JSON.stringify(done.data)).toBe(200);

    const list = await on.call(on.ws.mover, 'workflows.list');
    expect(list.status, JSON.stringify(list.data)).toBe(200);
    expect((list.data as { items: unknown[] }).items).toEqual([
      expect.objectContaining({ id, triggerKind: 'event', enabled: true, runs7d: 0 }),
    ]);

    // A run of the kind, as the table takes it.
    const runId = newId();
    const made = tenantRows.workflow_runs?.(on.ws.tenantId);
    const { text, params } = insertSql('workflow_runs', {
      ...made?.row,
      id: runId,
      workflow_id: id,
      trigger_kind: 'event',
      principal_kind: 'role',
      principal_user_id: null,
      principal_role_id: COVERED,
      status: 'done',
      input: { platform: 'one' },
    });
    await inTenant('client', 'tenant', on.ws.tenantId, (c) => c.query(text, params), true);
    const runs = await on.call(on.ws.mover, 'workflows.runs', { workflowId: id });
    expect(runs.status, JSON.stringify(runs.data)).toBe(200);
    expect((runs.data as { items: unknown[] }).items).toEqual([
      expect.objectContaining({ id: runId, triggerKind: 'event', startedBy: null, record: null }),
    ]);
  });

  it('refuses the draft while the key is off, and the check names the key', async () => {
    const body = bodyOf(LEAD, asRole(COVERED));
    const { res } = await write(off, body);
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(issuesOf(res.data)).toEqual([['ops.0', 'feature_off']]);
    expect(await check(off, body)).toEqual({
      status: 200,
      data: { issues: [], features: [EVENTS] },
    });
  });

  it('refuses a body of a wrong shape at saving with the path, and in the check', async () => {
    const body = bodyOf({ ...LEAD, where: { recordId: ['x'] } }, asRole(COVERED));
    const { res } = await write(on, body);
    expect(res.status, JSON.stringify(res.data)).toBe(400);
    expect(res.data).toMatchObject({
      data: { issues: [{ path: ['ops', 0, 'object', 'body', 'trigger', 'where'] }] },
    });
    const { data } = await check(on, body);
    expect(data).toEqual({
      issues: [{ path: 'trigger.where.recordId', code: 'invalid_shape' }],
      features: [],
    });
  });

  it.each([
    ['a person instead of a role', { runAs: { kind: 'trigger' } }, 'run_as_required'],
    ['a role that is gone', { runAs: asRole(newId()) }, 'missing_ref'],
    ['a role with more rights than the person', { runAs: asRole(WIDER) }, 'run_as_exceeds'],
    [
      'a formula on an input the topic does not have',
      { step: { type: 'condition', when: { formula: 'input.cause = "unpaid"' } } },
      'invalid_formula',
    ],
    [
      'a notice that names the record of the trigger',
      { step: { type: 'notify', to: {}, title: { en: '{record}' }, record: 'trigger' } },
      'invalid_formula',
    ],
  ] as [string, { runAs?: Obj; step?: Obj }, string][])(
    'refuses to publish %s',
    async (_what, { runAs = asRole(COVERED), step }, code) => {
      const body = bodyOf(LEAD, runAs);
      if (step) body.steps = [{ id: body.start, ...step }];
      const { id, res } = await write(on, body);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const refused = await publishDraft(on);
      expect(refused.status, JSON.stringify(refused.data)).toBe(422);
      expect(issuesOf(refused.data)).toEqual([[`objects.${id}`, code]]);
    },
  );
});
