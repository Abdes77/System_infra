// Who may change a workflow in the draft (docs/design/part-08.md 2.29 and section 5, procedure
// case 1) and with which features. `builder.draftApply` asks `config.edit.workflows` (or
// `customize`, which implies it) for an operation on a workflow, then the features: any operation
// that touches a workflow needs `workflows.core`; an `add` or `update` every key of
// `workflowFeatureUnits` of the body it writes, a `restore` every key of the body it shows again.
// One operation that lacks one refuses the whole call with VALIDATION `feature_off` at its index;
// nothing is applied. T08CS07 adds procedure cases 2 to 5 (design part 8, 2.25, 2.26): publishing
// and rolling back refuse, with VALIDATION and nothing written, a workflow that runs as a role the
// acting user does not hold all of (`run_as_exceeds`), a formula naming a field hidden from them
// (`invalid_formula`), and more enabled workflows than `workflows.active` (`too_many_active`).
// T08CS09 adds every other way a workflow or a role reaches a published version on the API: a
// service role whose condition names a field hidden from the publisher, a workflow moved from the
// trigger's user to a role, one re-enabled, a role removed and added again under its id, a
// preview header (draft and as roles) on the request, and publish and rollback in storage 2.
// T08ES11 adds procedure cases 6 to 10 (design 2.27, 2.36, 4.5), through the API and the jobs
// (`runJobsUntilIdle`): a button start on a record the clicker cannot read, with a service-role
// workflow, is `FORBIDDEN` and starts nothing; a `trigger` run updating a record its user cannot
// update fails `forbidden` and writes nothing; a service-role run creates a record with no creator
// and no owner, and an "own records" rule of its role matches nothing; a member without the grant
// reads no runs and makes no hook; `workflows.core` switched off after publishing fails the next
// step with `feature_off`, and `workflows.start` answers `NOT_FOUND`. T08ES18 closes T08C's open
// points 1 and 2 on the API: a `runAs: trigger` workflow that creates or writes what the publisher
// may not is `run_as_exceeds`, and a trigger type, trigger field or value key hidden from the
// publisher is `missing_ref`, at publish and at `builder.rollback`; a rollback by staff (`publishCheck`
// with a staff actor) stays exempt.
import type { ConfigObject } from '@erp/config';
import {
  applyDraftOps,
  getDraft,
  getPublished,
  listVersions,
  publish,
  rollback,
} from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { grantsOf } from '@erp/permissions';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { storageOf, toRows } from '../../../config/src/server/convert.ts';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, ROLE_PREVIEW_FEATURE } from '../../src/context.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { featureIssue, forbiddenOp, WORKFLOWS_FEATURE } from '../../src/procedures/builder.ts';
import { publishCheck } from '../../src/procedures/publishing.ts';
import { testApp } from '../../src/testing.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { WORKFLOWS_ACTIVE_KEY } from '../../src/workflows/publish-check.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import {
  type GrantSet,
  type GrantWorkspace,
  grantWorkspace,
  overrideFeatures,
  pageIdsOf,
  pageOp,
  type View,
} from '../permissions/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
  setStepRuntime(null);
});

const SCHEDULE = 'workflows.schedule';
const INCOMING = 'workflows.incoming';
const APPROVALS = 'workflows.approvals';
const CONNECTORS = 'workflows.connectors';
const ALL_KEYS = [WORKFLOWS_FEATURE, SCHEDULE, INCOMING, APPROVALS, CONNECTORS];
/** The two grant sets that open workflows: the grant itself, and `customize` that implies it. */
const EDITORS = ['config.edit.workflows', 'customize'] as const satisfies readonly GrantSet[];

type Kind = 'plain' | 'schedule' | 'webhook' | 'approval' | 'connector';
/** The key each kind of workflow needs besides `workflows.core`. */
const KEY_OF: Record<Exclude<Kind, 'plain'>, string> = {
  schedule: SCHEDULE,
  webhook: INCOMING,
  approval: APPROVALS,
  connector: CONNECTORS,
};
const SPECIAL = Object.keys(KEY_OF) as Exclude<Kind, 'plain'>[];

/** A valid workflow body of each kind: one step, the trigger and the step its kind names. */
function bodyOf(kind: Kind): Record<string, unknown> {
  const step = newId();
  const notify = {
    id: step,
    type: 'notify',
    to: { roles: [ROLE_IDS.viewer] },
    title: { en: 'Something happened' },
  };
  const record = { kind: 'record', typeId: DEAL, on: ['created'] };
  const byRole = { kind: 'role', roleId: ROLE_IDS.viewer };
  const base = { name: { en: `A ${kind} workflow` }, enabled: true, start: step };
  switch (kind) {
    case 'plain':
      return { ...base, trigger: record, runAs: { kind: 'trigger' }, steps: [notify] };
    case 'schedule':
      return {
        ...base,
        trigger: { kind: 'schedule', every: 'hour', minute: 5, timeZone: 'UTC' },
        runAs: byRole,
        steps: [notify],
      };
    case 'webhook':
      return { ...base, trigger: { kind: 'webhook', inputs: [] }, runAs: byRole, steps: [notify] };
    case 'approval':
      return {
        ...base,
        trigger: record,
        runAs: { kind: 'trigger' },
        steps: [
          {
            id: step,
            type: 'approval',
            approvers: { roles: [ROLE_IDS.sales] },
            mode: 'any',
            title: { en: 'Approve {record}' },
          },
        ],
      };
    case 'connector':
      return {
        ...base,
        trigger: record,
        runAs: { kind: 'trigger' },
        steps: [
          {
            id: step,
            type: 'callConnector',
            connectionId: newId(),
            operation: 'request',
            input: {},
          },
        ],
      };
  }
}

const addWorkflow = (kind: Kind, id = newId()) => ({
  op: 'add' as const,
  object: { id, kind: 'workflow', key: `x_wf_${id.slice(-8)}`, body: bodyOf(kind) },
});
const addPage = () => {
  const id = newId();
  return {
    op: 'add' as const,
    object: {
      id,
      kind: 'page',
      key: `x_page_${id.slice(-8)}`,
      body: {
        title: { en: 'Extra' },
        params: [],
        vars: [],
        root: { id: newId(), type: 'text', v: 1, settings: { text: { en: 'Hello' } } },
      },
    },
  };
};

const seedActor = { userId: null, staffId: null, requestId: 'workflows-permissions-seed' };

/** Helpers bound to one workspace. */
function on(g: GrantWorkspace) {
  /** `draftApply` as the mover on the current draft; the draft before the call. */
  const apply = async (ops: unknown[]) => {
    const before = await g.draft();
    const res = await g.call(g.ws.mover, 'builder.draftApply', { expectedRev: before.rev, ops });
    return { ...res, before };
  };
  /** Refused with `feature_off` at `index`; the draft is left as it was. */
  const refusedAt = async (ops: unknown[], index: number, label: string) => {
    const res = await apply(ops);
    expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(422);
    expect(res.data, label).toMatchObject({
      data: { issues: [{ path: `ops.${index}`, code: 'feature_off' }] },
    });
    const after = await g.draft();
    expect(after.rev, `${label}: nothing applied`).toBe(res.before.rev);
    expect(after.doc, `${label}: nothing applied`).toEqual(res.before.doc);
  };
  const applied = async (ops: unknown[], label: string) => {
    const res = await apply(ops);
    expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(200);
  };
  /**
   * Puts a workflow into the draft through the store itself, past every check of the request
   * path: how a draft can hold a workflow while the tenant's features are off.
   */
  const plant = async (kind: Kind) => {
    const op = addWorkflow(kind);
    const draft = await getDraft(g.ws.db);
    await applyDraftOps(g.ws.db, seedActor, { expectedRev: draft?.rev ?? 0, ops: [op as never] });
    return op.object.id;
  };
  return { apply, refusedAt, applied, plant };
}

/**
 * Gives the mover the role of `set` alone; with `pages`, a member who holds `config.edit.workflows`
 * also gets the role of `config.edit.pages`, so a list may hold a page operation (`customize`
 * implies both).
 */
async function holdEditor(g: GrantWorkspace, set: (typeof EDITORS)[number], pages = false) {
  const roles = [g.roleOf[set]];
  if (pages && set !== 'customize') roles.push(g.roleOf['config.edit.pages']);
  await setUserRoles(g.ws.db, seedActor, g.ws.mover.userId, roles);
}

/** No workflow key. */
let off: GrantWorkspace;
/** `workflows.core` only. */
let core: GrantWorkspace;
/** Every workflow key. */
let all: GrantWorkspace;
/** Every workflow key and the preview as roles; the publish and rollback cases (2 to 5) and the limit. */
let rights: GrantWorkspace;
/** Every workflow key, in storage 2 (rows per object): the same cases on the other store. */
let rows: GrantWorkspace;

beforeAll(async () => {
  off = await grantWorkspace();
  core = await grantWorkspace({ features: { [WORKFLOWS_FEATURE]: true } });
  all = await grantWorkspace({
    features: Object.fromEntries(ALL_KEYS.map((k) => [k, true])),
  });
  rights = await grantWorkspace({
    features: Object.fromEntries([...ALL_KEYS, ROLE_PREVIEW_FEATURE].map((k) => [k, true])),
  });
  rows = await grantWorkspace({
    features: Object.fromEntries(ALL_KEYS.map((k) => [k, true])),
  });
  // The service roles the publish and rollback cases run workflows as (`rows` gets them after
  // its move to storage 2, in its case).
  await seedServiceRoles(rights);
}, 400_000);
afterAll(async () => {
  for (const g of [off, core, all, rights, rows]) await g?.discard();
});

describe('case 1: who may add a workflow', () => {
  it('case 1: a member with only config.edit.pages adds a workflow: FORBIDDEN, nothing applied', async () => {
    for (const g of [all, off]) {
      await g.discard();
      await g.hold('config.edit.pages');
      for (const ops of [[addWorkflow('plain')], [addPage(), addWorkflow('plain')]]) {
        const state = await stateOf(g);
        const res = await on(g).apply(ops);
        expect(res.status, JSON.stringify(res.data)).toBe(403);
        expect(res.data).toMatchObject({ code: 'FORBIDDEN' });
        const after = await g.draft();
        expect(after.rev).toBe(res.before.rev);
        expect(after.doc).toEqual(res.before.doc);
        // Nothing written: versions, the published version, audit rows and events.
        expect(await stateOf(g), 'case 1: nothing written').toEqual(state);
      }
      // The same member adds a page alone.
      await on(g).applied([addPage()], 'a page with config.edit.pages');
      await g.discard();
    }
  }, 120_000);

  it('case 1: config.edit.workflows alone, and customize alone, add every kind with the keys on', async () => {
    for (const set of EDITORS) {
      await all.discard();
      await holdEditor(all, set);
      const kinds: Kind[] = ['plain', ...SPECIAL];
      const ops = kinds.map((k) => addWorkflow(k));
      const res = await on(all).apply(ops);
      expect(res.status, `${set} ${JSON.stringify(res.data)}`).toBe(200);
      const ids = (await all.draft()).doc.objects.map((o) => o.id);
      for (const op of ops) expect(ids, set).toContain(op.object.id);
      // With a page operation in the same list (a holder of the grant of pages as well).
      await holdEditor(all, set, true);
      const mixed = [addPage(), ...kinds.map((k) => addWorkflow(k))];
      await on(all).applied(mixed, `${set}: with a page`);
      await all.discard();
    }
  }, 120_000);
});

describe('feature: the keys a workflow needs', () => {
  it('feature: without workflows.core every workflow operation is feature_off at its index', async () => {
    const w = on(off);
    for (const set of EDITORS) {
      await off.discard();
      await holdEditor(off, set);
      await w.refusedAt([addWorkflow('plain')], 0, `${set}: add`);
      // A workflow the draft already holds can be neither changed, removed nor restored.
      const id = await w.plant('plain');
      await w.refusedAt([{ op: 'update', id, body: bodyOf('plain') }], 0, `${set}: update`);
      await w.refusedAt([{ op: 'remove', id }], 0, `${set}: remove`);
      await w.refusedAt([{ op: 'restore', id }], 0, `${set}: restore`);
      await holdEditor(off, set, true);
      await w.refusedAt([addPage(), addWorkflow('plain')], 1, `${set}: add after a page`);
      await w.refusedAt([addPage(), { op: 'remove', id }], 1, `${set}: remove after a page`);
      // A page alone needs no workflow key.
      await w.applied([addPage()], `${set}: a page`);
      await off.discard();
    }
  }, 120_000);

  it('feature: a schedule, webhook, approval and connector workflow each without its key is feature_off', async () => {
    const w = on(core);
    for (const set of EDITORS) {
      await core.discard();
      for (const kind of SPECIAL) {
        await holdEditor(core, set);
        await w.refusedAt([addWorkflow(kind)], 0, `${set}: add ${kind}`);
        await holdEditor(core, set, true);
        // In a list that also holds a page operation and a plain workflow: refused at its index.
        await w.refusedAt(
          [addPage(), addWorkflow('plain'), addWorkflow(kind)],
          2,
          `${set}: ${kind} third`,
        );
        await w.refusedAt([addWorkflow(kind), addPage()], 0, `${set}: ${kind} first`);
      }
      // The plain workflow needs workflows.core alone.
      await w.applied([addPage(), addWorkflow('plain')], `${set}: page and plain workflow`);
      await core.discard();
    }
  }, 120_000);

  it('feature: update, remove and restore follow the same rules', async () => {
    const w = on(core);
    for (const set of EDITORS) {
      await core.discard();
      await holdEditor(core, set, true);
      const plain = addWorkflow('plain');
      await w.applied([plain], `${set}: add plain`);
      const id = plain.object.id;
      for (const kind of SPECIAL) {
        // An update that writes a body needing a key that is off.
        await w.refusedAt([{ op: 'update', id, body: bodyOf(kind) }], 0, `${set}: update ${kind}`);
        await w.refusedAt(
          [addPage(), { op: 'update', id, body: bodyOf(kind) }],
          1,
          `${set}: update ${kind} after a page`,
        );
        // A workflow planted with that key cannot be updated while the key is off, unless the
        // update writes a body that does not need it.
        const planted = await w.plant(kind);
        await w.refusedAt(
          [{ op: 'update', id: planted, body: bodyOf(kind) }],
          0,
          `${set}: update planted ${kind}`,
        );
        await w.applied(
          [{ op: 'update', id: planted, body: bodyOf('plain') }],
          `${set}: update planted ${kind} to plain`,
        );
        await w.applied([{ op: 'remove', id: planted }], `${set}: remove ${kind}`);
      }
      // Updating and removing a plain workflow need workflows.core only.
      await w.applied([{ op: 'update', id, body: bodyOf('plain') }], `${set}: update plain`);
      await w.applied([{ op: 'remove', id }], `${set}: remove plain`);
      // A restore of the tenant's own workflow passes the features and the store then finds
      // nothing below to show again: refused, but not as feature_off.
      const own = addWorkflow('plain');
      await w.applied([own], `${set}: add own`);
      const res = await w.apply([{ op: 'restore', id: own.object.id }]);
      expect(res.status, `${set}: restore own`).toBe(422);
      expect(JSON.stringify(res.data)).not.toContain('feature_off');
      await core.discard();
    }
  }, 120_000);

  it('feature: with every key on, updates to each kind are applied', async () => {
    const w = on(all);
    for (const set of EDITORS) {
      await all.discard();
      await holdEditor(all, set);
      const plain = addWorkflow('plain');
      await w.applied([plain], `${set}: add`);
      for (const kind of SPECIAL) {
        await w.applied(
          [{ op: 'update', id: plain.object.id, body: bodyOf(kind) }],
          `${set}: update to ${kind}`,
        );
      }
      await w.applied([{ op: 'remove', id: plain.object.id }], `${set}: remove`);
      await all.discard();
    }
  }, 120_000);
});

describe('feature: featureIssue on documents built by hand', () => {
  // The template holds a schedule workflow (S), an approval workflow (W) and a page (P). The draft
  // holds a tombstone over S, a page entry over W (an id whose kind changed under the draft) and
  // the tenant's own workflow O.
  const S = newId();
  const W = newId();
  const P = newId();
  const O = newId();
  const pageBody = {
    title: { en: 'P' },
    params: [],
    vars: [],
    root: { id: newId(), type: 'text' },
  };
  const target = {
    layers: [
      {
        templateId: newId(),
        version: 1,
        doc: {
          objects: [
            { id: S, kind: 'workflow', key: 'wf_s', rev: 1, body: bodyOf('schedule') },
            { id: W, kind: 'workflow', key: 'wf_w', rev: 1, body: bodyOf('approval') },
            { id: P, kind: 'page', key: 'page', rev: 1, body: pageBody },
          ],
        },
      },
    ],
    doc: {
      schemaVersion: 2,
      objects: [
        { id: S, kind: 'workflow', key: 'wf_s', rev: 2, base: {}, removed: true },
        { id: W, kind: 'page', key: 'wf_w', rev: 2, base: {}, body: pageBody },
        { id: O, kind: 'workflow', key: 'x_o', rev: 1, body: bodyOf('plain') },
      ],
    },
  } as never;
  const update = (id: string, body: unknown) => ({ op: 'update', id, body }) as never;
  const restore = (id: string) => ({ op: 'restore', id }) as never;
  const remove = (id: string) => ({ op: 'remove', id }) as never;
  const BASE = ['builder', 'builder.theme', 'builder.role_apps'];

  it('feature: a restore needs the keys of the body it shows again', () => {
    // The tombstone over the schedule workflow: restoring it shows the schedule again.
    expect(featureIssue(target, [restore(S)], [...BASE, WORKFLOWS_FEATURE])).toBe(0);
    expect(featureIssue(target, [restore(S)], [...BASE, WORKFLOWS_FEATURE, SCHEDULE])).toBeNull();
    // Removing it again needs workflows.core only.
    expect(featureIssue(target, [remove(S)], [...BASE, WORKFLOWS_FEATURE])).toBeNull();
    expect(featureIssue(target, [remove(S)], BASE)).toBe(0);
    // The tenant's own workflow: nothing below, so a restore needs workflows.core only.
    expect(featureIssue(target, [restore(O)], [...BASE, WORKFLOWS_FEATURE])).toBeNull();
    expect(featureIssue(target, [restore(O)], BASE)).toBe(0);
  });

  it('feature: an id whose kind changed under the draft is judged as a workflow', () => {
    const core = [...BASE, WORKFLOWS_FEATURE];
    // A page entry over a workflow below: any operation touches a workflow.
    expect(featureIssue(target, [update(W, pageBody)], BASE)).toBe(0);
    expect(featureIssue(target, [update(W, pageBody)], core)).toBeNull();
    expect(featureIssue(target, [remove(W)], BASE)).toBe(0);
    // Restoring it shows the approval workflow below again.
    expect(featureIssue(target, [restore(W)], core)).toBe(0);
    expect(featureIssue(target, [restore(W)], [...core, APPROVALS])).toBeNull();
    // The page live below is no workflow.
    expect(featureIssue(target, [update(P, pageBody)], BASE)).toBeNull();
  });

  it('grant: an id whose kind changed under the draft needs config.edit.workflows as well', () => {
    const holding = (...keys: string[]) =>
      grantsOf([
        { id: newId(), grants: Object.fromEntries(keys.map((k) => [k, true])), rules: {} },
      ]);
    const pages = holding('config.edit.pages');
    const workflows = holding('config.edit.workflows');
    const both = holding('config.edit.pages', 'config.edit.workflows');
    // The page entry over the approval workflow below: each operation needs both grants.
    for (const op of [update(W, pageBody), remove(W), restore(W)]) {
      expect(forbiddenOp(target, [op], pages), JSON.stringify(op)).toBe(0);
      expect(forbiddenOp(target, [op], workflows), JSON.stringify(op)).toBe(0);
      expect(forbiddenOp(target, [op], both), JSON.stringify(op)).toBeNull();
    }
    // The tombstone over the schedule workflow and the tenant's own workflow: the workflow grant.
    for (const op of [restore(S), remove(S), update(O, bodyOf('plain')), remove(O)]) {
      expect(forbiddenOp(target, [op], pages), JSON.stringify(op)).toBe(0);
      expect(forbiddenOp(target, [op], workflows), JSON.stringify(op)).toBeNull();
    }
    // `customize` implies both.
    expect(forbiddenOp(target, [restore(W)], holding('customize'))).toBeNull();
  });

  it('feature: the body an update writes decides, never what an earlier operation wrote', () => {
    const core = [...BASE, WORKFLOWS_FEATURE];
    expect(featureIssue(target, [update(O, bodyOf('webhook'))], core)).toBe(0);
    expect(featureIssue(target, [update(O, bodyOf('webhook'))], [...core, INCOMING])).toBeNull();
    // An id an earlier add of the call added as a workflow stays one for later operations.
    const X = newId();
    const asWorkflow = addWorkflow('plain', X) as never;
    expect(featureIssue(target, [asWorkflow, update(X, bodyOf('connector'))], core)).toBe(1);
    expect(featureIssue(target, [asWorkflow, remove(X)], BASE)).toBe(0);
    // A page added under the id of the tenant's workflow still touches a workflow.
    const asPage = { op: 'add', object: { id: O, kind: 'page', key: 'x_p', body: pageBody } };
    expect(featureIssue(target, [asPage as never], BASE)).toBe(0);
    expect(featureIssue(target, [asPage as never], core)).toBeNull();
    // An id nobody knows is left to the store.
    expect(featureIssue(target, [update(newId(), bodyOf('schedule'))], BASE)).toBeNull();
  });
});

// ---------- cases 2 to 5: publishing and rolling back check the rights (T08CS07) ----------

const allow = { allow: true };
/** Reads deals with the amount hidden: what the mover holds through `LIMITED_ROLE`. */
const dealsWithoutAmount = { [DEAL]: { read: allow, fields: { [AMOUNT]: 'hidden' } } };
/** The service roles the cases run workflows as, published by the seed. */
const SVC = {
  /** Covered by the mover. */
  ok: newId(),
  /** Reads companies, which the mover cannot read. */
  company: newId(),
  /** Sees the amount of a deal, which is hidden from the mover. */
  amount: newId(),
  /** Holds `manageMembers`, which the mover lacks. */
  members: newId(),
  /** Reads the deals whose amount is set, the amount hidden: a condition on what the mover cannot see. */
  cond: newId(),
};
/** The deals whose amount is set. */
const amountSet = { v: 1, root: { op: 'not', arg: { op: 'empty', arg: { field: AMOUNT } } } };
const roleObject = (id: string, key: string, grants: object, rules: object) => ({
  id,
  kind: 'role',
  key,
  body: { name: { en: key }, grants, rules },
});

/** A plain record workflow that runs as `roleId` (or as the triggering user). */
function serviceBody(roleId: string | 'trigger', more: Record<string, unknown> = {}) {
  return {
    ...bodyOf('plain'),
    runAs: roleId === 'trigger' ? { kind: 'trigger' } : { kind: 'role', roleId },
    ...more,
  };
}
const addService = (roleId: string | 'trigger', more: Record<string, unknown> = {}) => {
  const id = newId();
  return {
    op: 'add' as const,
    object: { id, kind: 'workflow', key: `x_wf_${id.slice(-8)}`, body: serviceBody(roleId, more) },
  };
};

/** Applies and publishes through the store itself, past every check: the seed of a case. */
async function seedPublish(g: GrantWorkspace, ops: unknown[]): Promise<number> {
  const draft = await getDraft(g.ws.db);
  const view = await applyDraftOps(g.ws.db, seedActor, {
    expectedRev: draft?.rev ?? 0,
    ops: ops as never,
  });
  const info = await publish(g.ws.db, seedActor, {
    baseVersion: view.baseVersion,
    expectedRev: view.rev,
  });
  return info.version;
}

/** Every row of the tenant's audit log and outbox, oldest first. */
async function logsOf(tenantId: string) {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const audit = await c.query(
      `select id::text as id, action from tenant.audit_log where tenant_id = $1::uuid
        order by at, id`,
      [tenantId],
    );
    const outbox = await c.query(
      `select id::text as id, topic from tenant.outbox where tenant_id = $1::uuid
        order by created_at, id`,
      [tenantId],
    );
    await c.query('commit');
    return { audit, outbox };
  });
}

/** What a refused publish or rollback must leave as it was. */
async function stateOf(g: GrantWorkspace) {
  const versions = await g.call(g.ws.members.admin, 'builder.versions');
  expect(versions.status).toBe(200);
  return {
    versions: versions.data,
    published: await getPublished(g.ws.db),
    logs: await logsOf(g.ws.tenantId),
  };
}

/** Expects VALIDATION with exactly these `[path, code]` issues, and nothing written. */
function refusedWith(
  res: { status: number; data: unknown },
  issues: [string, string][],
  label: string,
) {
  expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(422);
  expect((res.data as { code?: string }).code, label).toBe('VALIDATION');
  const found = (res.data as { data?: { issues?: { path: string; code: string }[] } }).data?.issues;
  expect(
    found?.map((i) => [i.path, i.code]),
    label,
  ).toEqual(issues);
}

/** The mover holds `sets`, plus the deals without their amount (`LIMITED_ROLE`). */
async function holdWithDeals(g: GrantWorkspace, sets: GrantSet[]) {
  await setUserRoles(g.ws.db, seedActor, g.ws.mover.userId, [
    ...sets.map((s) => g.roleOf[s]),
    LIMITED_ROLE,
  ]);
}

/** The mover applies `ops` to a fresh draft and publishes it; the state before the publish. */
async function moverPublishes(g: GrantWorkspace, ops: unknown[]) {
  await g.discard();
  const d = await g.draft();
  const applied = await g.call(g.ws.mover, 'builder.draftApply', { expectedRev: d.rev, ops });
  expect(applied.status, JSON.stringify(applied.data)).toBe(200);
  const view = applied.data as View;
  const before = await stateOf(g);
  const res = await g.call(g.ws.mover, 'builder.publish', {
    baseVersion: view.baseVersion,
    expectedRev: view.rev,
  });
  return { res, before, view };
}

/** A refused publish: the issues, then versions, the published version and the logs unchanged. */
async function publishRefused(
  g: GrantWorkspace,
  ops: unknown[],
  issues: [string, string][],
  label: string,
) {
  const { res, before, view } = await moverPublishes(g, ops);
  refusedWith(res, issues, label);
  expect(await stateOf(g), `${label}: nothing written`).toEqual(before);
  // The draft is still open, as it was.
  const draft = await g.draft();
  expect([draft.open, draft.rev], label).toEqual([true, view.rev]);
  await g.discard();
}

/** Publishes the service roles of `SVC` in a workspace, through the store itself. */
function seedServiceRoles(g: GrantWorkspace): Promise<number> {
  return seedPublish(
    g,
    [
      roleObject(SVC.ok, 'x_svc_ok', {}, dealsWithoutAmount),
      roleObject(SVC.company, 'x_svc_company', {}, { [COMPANY]: { read: allow } }),
      roleObject(SVC.amount, 'x_svc_amount', {}, { [DEAL]: { read: allow } }),
      roleObject(SVC.members, 'x_svc_members', { manageMembers: true }, dealsWithoutAmount),
      roleObject(
        SVC.cond,
        'x_svc_cond',
        {},
        {
          [DEAL]: { read: { allow: true, when: amountSet }, fields: { [AMOUNT]: 'hidden' } },
        },
      ),
    ].map((object) => ({ op: 'add', object })),
  );
}

// ---------- T08CS09: every way a workflow or a role reaches a published version ----------

describe('T08CS09: every path to a published version meets the checks', () => {
  /** Publishes as `m` the draft the call left; the answer. */
  const publishAs = (g: GrantWorkspace, view: View, headers: Record<string, string> = {}) =>
    g.call(
      g.ws.mover,
      'builder.publish',
      { baseVersion: view.baseVersion, expectedRev: view.rev },
      headers,
    );

  it('case 2: a service role whose condition names a field hidden from the publisher: run_as_exceeds', async () => {
    const g = rights;
    await holdWithDeals(g, ['config.edit.workflows', 'config.publish']);
    const op = addService(SVC.cond);
    await publishRefused(
      g,
      [op],
      [[`objects.${op.object.id}`, 'run_as_exceeds']],
      'case 2: a condition on the amount',
    );
    // The admin sees the amount: the same workflow is theirs to publish.
    await g.discard();
    const d = await g.draft();
    const applied = await g.call(g.ws.members.admin, 'builder.draftApply', {
      expectedRev: d.rev,
      ops: [op],
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const view = applied.data as View;
    const res = await g.call(g.ws.members.admin, 'builder.publish', {
      baseVersion: view.baseVersion,
      expectedRev: view.rev,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  }, 120_000);

  it('paths: a workflow moved from the trigger user to a role, and one re-enabled, are checked', async () => {
    const g = rights;
    await g.discard();
    const asTrigger = addService('trigger');
    const disabled = addService(SVC.company, { enabled: false });
    await seedPublish(g, [asTrigger, disabled]);
    await holdWithDeals(g, ['config.edit.workflows', 'config.publish']);
    const toRole = { op: 'update', id: asTrigger.object.id, body: serviceBody(SVC.company) };
    await publishRefused(
      g,
      [toRole],
      [[`objects.${asTrigger.object.id}`, 'run_as_exceeds']],
      'runAs trigger to a role',
    );
    const enable = { op: 'update', id: disabled.object.id, body: serviceBody(SVC.company) };
    await publishRefused(
      g,
      [enable],
      [[`objects.${disabled.object.id}`, 'run_as_exceeds']],
      're-enabled',
    );
    // To a role the mover holds all of: published.
    const covered = { op: 'update', id: asTrigger.object.id, body: serviceBody(SVC.ok) };
    const { res } = await moverPublishes(g, [covered]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  }, 120_000);

  it('paths: a role removed and added again under its id is checked against its new rules', async () => {
    const g = rights;
    await g.discard();
    const roleId = newId();
    const key = `x_r_${roleId.slice(-8)}`;
    const workflow = addService(roleId);
    await seedPublish(g, [
      { op: 'add', object: roleObject(roleId, key, {}, dealsWithoutAmount) },
      workflow,
    ]);
    await holdWithDeals(g, ['config.edit.roles', 'config.edit.workflows', 'config.publish']);
    const wider = roleObject(
      roleId,
      key,
      {},
      { ...dealsWithoutAmount, [COMPANY]: { read: allow } },
    );
    // In one draft: removed, then added again wider.
    await publishRefused(
      g,
      [
        { op: 'remove', id: roleId },
        { op: 'add', object: wider },
      ],
      [
        [`objects.${workflow.object.id}`, 'run_as_exceeds'],
        // The role made live wider than the mover's rights (T12DS06, design part 12, 2.13).
        [`objects.${roleId}`, 'exceeds_own_rights'],
      ],
      'removed and added in one draft',
    );
    // Over two versions: a version without either, then both again, the role wider.
    await seedPublish(g, [
      { op: 'remove', id: workflow.object.id },
      { op: 'remove', id: roleId },
    ]);
    await publishRefused(
      g,
      [{ op: 'add', object: wider }, workflow],
      [
        [`objects.${workflow.object.id}`, 'run_as_exceeds'],
        [`objects.${roleId}`, 'exceeds_own_rights'],
      ],
      'added again in a later version',
    );
    // Added again as it was: covered.
    const { res } = await moverPublishes(g, [
      { op: 'add', object: roleObject(roleId, key, {}, dealsWithoutAmount) },
      workflow,
    ]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  }, 120_000);

  it('paths: the holder is the published one, whatever preview header the request carries', async () => {
    const g = rights;
    await g.discard();
    // A version with a workflow as a role the mover does not cover, then one without it.
    const old = addService(SVC.company);
    const withIt = await seedPublish(g, [old]);
    await seedPublish(g, [{ op: 'remove', id: old.object.id }]);
    await holdWithDeals(g, ['config.edit.roles', 'config.edit.workflows', 'config.publish']);
    // The mover's draft widens their own role to read companies and adds a workflow as a role
    // that reads companies: covered by the draft's rights, not by the published ones.
    const limited = await getPublished(g.ws.db);
    const own = limited?.doc.objects.find((o) => o.id === LIMITED_ROLE);
    const ownBody = (own as { body?: { rules: Record<string, unknown> } } | undefined)?.body;
    expect(ownBody, 'the limited role is the tenant’s').toBeDefined();
    const widen = {
      op: 'update',
      id: LIMITED_ROLE,
      body: { ...ownBody, rules: { ...ownBody?.rules, [COMPANY]: { read: allow } } },
    };
    const op = addService(SVC.company);
    // A page of the admin's in the same draft shows that a preview is in effect.
    const pageId = newId();
    const paged = await g.call(g.ws.members.admin, 'builder.draftApply', {
      expectedRev: (await g.draft()).rev,
      ops: [pageOp(pageId, 'x_paths_page')],
    });
    expect(paged.status, JSON.stringify(paged.data)).toBe(200);
    const d = await g.draft();
    const applied = await g.call(g.ws.mover, 'builder.draftApply', {
      expectedRev: d.rev,
      ops: [widen, op],
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const view = applied.data as View;
    try {
      // Controls: the draft preview is in effect (its page is given with the header, not without)
      // and widens nothing (companies stay unread, configuration.md §8.3), and the preview as
      // roles narrows the request's policy (as a role that reads no deal, the deals are not
      // listed), so the equal refusals below prove something.
      const companies = { typeId: COMPANY };
      const deals = { typeId: DEAL };
      expect(await pageIdsOf(g, g.ws.mover)).not.toContain(pageId);
      expect((await g.call(g.ws.mover, 'records.list', companies)).status).toBe(403);
      for (const value of ['1', 'live']) {
        const headers = { [PREVIEW_HEADER]: value };
        expect(await pageIdsOf(g, g.ws.mover, headers), value).toContain(pageId);
        const list = await g.call(g.ws.mover, 'records.list', companies, headers);
        expect(list.status, `${value} ${JSON.stringify(list.data)}`).toBe(403);
      }
      const asRoles = { [PREVIEW_HEADER]: '1', [PREVIEW_ROLES_HEADER]: SVC.company };
      expect((await g.call(g.ws.mover, 'records.list', deals)).status).toBe(200);
      expect((await g.call(g.ws.mover, 'records.list', deals, asRoles)).status).not.toBe(200);
      const headerSets: Record<string, string>[] = [
        {},
        { [PREVIEW_HEADER]: '1' },
        { [PREVIEW_HEADER]: 'live' },
        asRoles,
        { [PREVIEW_HEADER]: 'live', [PREVIEW_ROLES_HEADER]: ROLE_IDS.admin },
      ];
      const before = await stateOf(g);
      for (const headers of headerSets) {
        const label = `publish ${JSON.stringify(headers)}`;
        refusedWith(
          await publishAs(g, view, headers),
          [
            [`objects.${op.object.id}`, 'run_as_exceeds'],
            // The widened role is judged against the published rights too (T12DS06).
            [`objects.${widen.id}`, 'exceeds_own_rights'],
          ],
          label,
        );
        expect(await stateOf(g), `${label}: nothing written`).toEqual(before);
        const back = await g.call(g.ws.mover, 'builder.rollback', { toVersion: withIt }, headers);
        refusedWith(back, [[`objects.${old.object.id}`, 'run_as_exceeds']], `rollback ${label}`);
        expect(await stateOf(g), `rollback ${label}: nothing written`).toEqual(before);
      }
      const draft = await g.draft();
      expect([draft.open, draft.rev]).toEqual([true, view.rev]);
    } finally {
      await g.discard();
    }
  }, 180_000);

  it('paths: in storage 2, publish and rollback meet the same checks; the conversion publishes nothing', async () => {
    const g = rows;
    const versions = await listVersions(g.ws.db);
    const moved = await toRows(g.ws.db);
    expect(moved).toMatchObject({ storage: 2, moved: true, version: null });
    expect(await storageOf(g.ws.db)).toBe(2);
    expect(await listVersions(g.ws.db), 'the conversion writes no version').toEqual(versions);
    await seedServiceRoles(g);
    await holdWithDeals(g, ['config.edit.roles', 'config.edit.workflows', 'config.publish']);
    // Case 2, and the condition on a hidden field.
    for (const roleId of [SVC.company, SVC.amount, SVC.members, SVC.cond]) {
      const op = addService(roleId);
      await publishRefused(
        g,
        [op],
        [[`objects.${op.object.id}`, 'run_as_exceeds']],
        `storage 2, case 2: ${roleId}`,
      );
    }
    // Case 5.
    const hidden = addService('trigger', {
      trigger: { kind: 'record', typeId: DEAL, on: ['created'], when: { formula: 'amount > 1' } },
    });
    await publishRefused(
      g,
      [hidden],
      [[`objects.${hidden.object.id}`, 'invalid_formula']],
      'storage 2, case 5',
    );
    // Case 3: a role of a published workflow widened.
    const roleId = newId();
    const key = `x_r_${roleId.slice(-8)}`;
    const workflow = addService(roleId);
    await seedPublish(g, [
      { op: 'add', object: roleObject(roleId, key, {}, dealsWithoutAmount) },
      workflow,
    ]);
    const widen = {
      op: 'update',
      id: roleId,
      body: {
        name: { en: 'Wider' },
        grants: {},
        rules: { ...dealsWithoutAmount, [COMPANY]: { read: allow } },
      },
    };
    await publishRefused(
      g,
      [widen],
      [
        [`objects.${workflow.object.id}`, 'run_as_exceeds'],
        [`objects.${roleId}`, 'exceeds_own_rights'],
      ],
      'storage 2, case 3',
    );
    // Case 4: a rollback to a version with a workflow as a role the mover does not cover.
    const old = addService(SVC.company);
    const withIt = await seedPublish(g, [old]);
    await seedPublish(g, [{ op: 'remove', id: old.object.id }]);
    const before = await stateOf(g);
    const back = await g.call(g.ws.mover, 'builder.rollback', { toVersion: withIt });
    refusedWith(back, [[`objects.${old.object.id}`, 'run_as_exceeds']], 'storage 2, case 4');
    expect(await stateOf(g), 'storage 2, case 4: nothing written').toEqual(before);
    // What the mover covers is published, and rolled back.
    const { res } = await moverPublishes(g, [addService(SVC.ok)]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const undo = await g.call(g.ws.mover, 'builder.rollback', { toVersion: withIt + 1 });
    expect(undo.status, JSON.stringify(undo.data)).toBe(200);
    expect(await storageOf(g.ws.db)).toBe(2);
  }, 240_000);
});

describe('cases 2 to 5: publishing and rolling back check the rights', () => {
  it('case 2: a service role beyond the publisher (a type, a hidden field, manageMembers): run_as_exceeds; no version', async () => {
    const g = rights;
    await holdWithDeals(g, ['config.edit.workflows', 'config.publish']);
    for (const [roleId, label] of [
      [SVC.company, 'reads companies'],
      [SVC.amount, 'sees the amount'],
      [SVC.members, 'holds manageMembers'],
    ] as const) {
      const op = addService(roleId);
      await publishRefused(
        g,
        [op],
        [[`objects.${op.object.id}`, 'run_as_exceeds']],
        `case 2: ${label}`,
      );
    }
    // A service role the publisher holds all of, and a run as the trigger's user, are published.
    const covered = addService(SVC.ok);
    const asTrigger = addService('trigger');
    const { res } = await moverPublishes(g, [covered, asTrigger]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  }, 180_000);

  it("case 2: a record type only the draft has is not in the publisher's published rights: run_as_exceeds", async () => {
    const g = rights;
    await holdWithDeals(g, ['customize', 'config.publish']);
    const typeId = newId();
    const roleId = newId();
    const op = addService(roleId);
    await publishRefused(
      g,
      [
        {
          op: 'add',
          object: {
            id: typeId,
            kind: 'record_type',
            key: `x_t_${typeId.slice(-8)}`,
            body: { name: { en: 'New' }, pluralName: { en: 'News' }, storage: 'json' },
          },
        },
        {
          op: 'add',
          object: roleObject(roleId, `x_r_${roleId.slice(-8)}`, {}, { [typeId]: { read: allow } }),
        },
        op,
      ],
      // The role itself is accepted: the mover creates the type (T12DS06, configuration.md §7.14).
      [[`objects.${op.object.id}`, 'run_as_exceeds']],
      'case 2: a draft-only type',
    );
  }, 120_000);

  it('case 3: widening the role of a published workflow through config.edit.roles: run_as_exceeds', async () => {
    const g = rights;
    const roleId = newId();
    const workflow = addService(roleId);
    await seedPublish(g, [
      { op: 'add', object: roleObject(roleId, `x_r_${roleId.slice(-8)}`, {}, dealsWithoutAmount) },
      workflow,
    ]);
    await holdWithDeals(g, ['config.edit.roles', 'config.publish']);
    const widen = {
      op: 'update',
      id: roleId,
      body: {
        name: { en: 'Wider' },
        grants: {},
        rules: { ...dealsWithoutAmount, [COMPANY]: { read: allow } },
      },
    };
    await publishRefused(
      g,
      [widen],
      [
        [`objects.${workflow.object.id}`, 'run_as_exceeds'],
        [`objects.${roleId}`, 'exceeds_own_rights'],
      ],
      'case 3',
    );
    // Renaming the role leaves its grants and rules: published.
    const rename = {
      ...widen,
      body: { name: { en: 'Renamed' }, grants: {}, rules: dealsWithoutAmount },
    };
    const { res } = await moverPublishes(g, [rename]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  }, 120_000);

  it('case 4: a rollback to a version whose workflow uses a role the user does not cover: run_as_exceeds', async () => {
    const g = rights;
    const workflow = addService(SVC.company);
    const withIt = await seedPublish(g, [workflow]);
    await seedPublish(g, [{ op: 'remove', id: workflow.object.id }]);
    await holdWithDeals(g, ['config.publish']);
    const before = await stateOf(g);
    const res = await g.call(g.ws.mover, 'builder.rollback', { toVersion: withIt });
    refusedWith(res, [[`objects.${workflow.object.id}`, 'run_as_exceeds']], 'case 4');
    expect(await stateOf(g), 'case 4: nothing written').toEqual(before);
    // The admin, who reads companies, may roll back to it.
    const byAdmin = await g.call(g.ws.members.admin, 'builder.rollback', { toVersion: withIt });
    expect(byAdmin.status, JSON.stringify(byAdmin.data)).toBe(200);
    // Rolling back to the version without it again checks nothing it does not make live.
    const back = await g.call(g.ws.mover, 'builder.rollback', { toVersion: withIt + 1 });
    expect(back.status, JSON.stringify(back.data)).toBe(200);
  }, 120_000);

  it('case 5: a condition naming a field hidden from the publisher: invalid_formula', async () => {
    const g = rights;
    await holdWithDeals(g, ['config.edit.workflows', 'config.publish']);
    const when = (formula: string) =>
      addService('trigger', {
        trigger: { kind: 'record', typeId: DEAL, on: ['created'], when: { formula } },
      });
    const hidden = when('AMOUNT(amount) > 10');
    await publishRefused(
      g,
      [hidden],
      [[`objects.${hidden.object.id}`, 'invalid_formula']],
      'case 5',
    );
    // The admin sees the amount and publishes the same workflow.
    await g.discard();
    const d = await g.draft();
    const applied = await g.call(g.ws.members.admin, 'builder.draftApply', {
      expectedRev: d.rev,
      ops: [hidden],
    });
    expect(applied.status).toBe(200);
    const view = applied.data as View;
    const res = await g.call(g.ws.members.admin, 'builder.publish', {
      baseVersion: view.baseVersion,
      expectedRev: view.rev,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    // Now published and unchanged, it is not checked again when the mover publishes other work.
    const { res: other } = await moverPublishes(g, [when('probability > 10')]);
    expect(other.status, JSON.stringify(other.data)).toBe(200);
  }, 120_000);

  it('too_many_active: more enabled workflows than workflows.active; nothing written', async () => {
    const g = rights;
    await holdWithDeals(g, ['config.edit.workflows', 'config.publish']);
    const published = await getPublished(g.ws.db);
    const enabled = (published?.doc.objects ?? []).filter(
      (o) =>
        o.kind === 'workflow' && !o.removed && (o.body as { enabled?: boolean }).enabled === true,
    ).length;
    expect(enabled).toBeGreaterThan(0);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
         on conflict (tenant_id) do update
           set limits = coalesce(platform.tenant_overrides.limits, '{}'::jsonb) || excluded.limits`,
        [g.ws.tenantId, JSON.stringify({ [WORKFLOWS_ACTIVE_KEY]: enabled })],
      ),
    );
    // A new app: the tenant's runtime (with its limits) is cached per app.
    const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
    const mover = app.as(g.ws.mover.session, g.ws.host);
    await g.discard();
    const d = await g.draft();
    const one = addService('trigger');
    const applied = await mover.call('builder.draftApply', { expectedRev: d.rev, ops: [one] });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const view = applied.data as View;
    const before = await stateOf(g);
    const res = await mover.call('builder.publish', {
      baseVersion: view.baseVersion,
      expectedRev: view.rev,
    });
    refusedWith(res, [['objects', 'too_many_active']], 'too_many_active');
    expect(await stateOf(g), 'too_many_active: nothing written').toEqual(before);
    // The same workflow disabled is within the limit.
    const off = {
      op: 'update',
      id: one.object.id,
      body: serviceBody('trigger', { enabled: false }),
    };
    const again = await mover.call('builder.draftApply', { expectedRev: view.rev, ops: [off] });
    expect(again.status, JSON.stringify(again.data)).toBe(200);
    const next = again.data as View;
    const ok = await mover.call('builder.publish', {
      baseVersion: next.baseVersion,
      expectedRev: next.rev,
    });
    expect(ok.status, JSON.stringify(ok.data)).toBe(200);

    // The same of a rollback to a version with one more than the limit.
    const beyond = await seedPublish(g, [
      { op: 'update', id: one.object.id, body: serviceBody('trigger') },
    ]);
    await seedPublish(g, [off]);
    const then = await stateOf(g);
    const back = await mover.call('builder.rollback', { toVersion: beyond });
    refusedWith(back, [['objects', 'too_many_active']], 'too_many_active: rollback');
    expect(await stateOf(g), 'rollback: nothing written').toEqual(then);
  }, 120_000);
});

// ---------- T08ES18: T08C's open points 1 and 2 on the API ----------

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;

describe('T08ES18: open points 1 and 2 at publish and rollback', () => {
  /** A deal workflow as the triggering user whose one step is `step` (its id is `start`). */
  const asTrigger = (step: Record<string, unknown>, trigger?: Record<string, unknown>) => {
    const op = addService('trigger', {
      start: step.id,
      steps: [step],
      ...(trigger ? { trigger } : {}),
    });
    return op;
  };
  /** A company, with its name or without a value. */
  const createCompany = (named = false) => ({
    id: newId(),
    type: 'createRecord',
    typeId: COMPANY,
    values: named ? { [COMPANY_NAME]: { formula: '"Acme"' } } : {},
  });
  /** A value of the deal's field: the amount is money, the name text. */
  const dealValue = (field: string) => ({
    [field]: { formula: field === AMOUNT ? 'ROUND(MONEY(10, "EUR"))' : '"x"' },
  });
  const setOnDeal = (field: string) => ({
    id: newId(),
    type: 'updateRecord',
    target: { kind: 'trigger' },
    values: dealValue(field),
  });

  it('open point 1: a runAs trigger workflow creating what the publisher may not, or writing a hidden field: refused, nothing written', async () => {
    const g = rights;
    await holdWithDeals(g, ['config.edit.workflows', 'config.publish']);
    const company = asTrigger(createCompany());
    await publishRefused(
      g,
      [company],
      [[`objects.${company.object.id}`, 'run_as_exceeds']],
      'open point 1: creates a company',
    );
    // With its name, which the publisher cannot see either.
    const named = asTrigger(createCompany(true));
    await publishRefused(
      g,
      [named],
      [
        [`objects.${named.object.id}`, 'run_as_exceeds'],
        [`objects.${named.object.id}`, 'missing_ref'],
      ],
      'open point 1: creates a named company',
    );
    const amount = asTrigger(setOnDeal(AMOUNT));
    await publishRefused(
      g,
      [amount],
      [
        [`objects.${amount.object.id}`, 'run_as_exceeds'],
        [`objects.${amount.object.id}`, 'missing_ref'],
      ],
      'open point 1: sets the amount',
    );
    // What the publisher may do themselves is published: they update deals and see their name.
    const { res } = await moverPublishes(g, [asTrigger(setOnDeal(NAME))]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    // The admin creates companies: the same workflow is theirs to publish.
    await g.discard();
    const d = await g.draft();
    const applied = await g.call(g.ws.members.admin, 'builder.draftApply', {
      expectedRev: d.rev,
      ops: [company],
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const view = applied.data as View;
    const byAdmin = await g.call(g.ws.members.admin, 'builder.publish', {
      baseVersion: view.baseVersion,
      expectedRev: view.rev,
    });
    expect(byAdmin.status, JSON.stringify(byAdmin.data)).toBe(200);
    await seedPublish(g, [{ op: 'remove', id: company.object.id }]);
  }, 180_000);

  it('open point 2: a hidden trigger type, trigger field or values key: missing_ref, nothing written', async () => {
    const g = rights;
    await holdWithDeals(g, ['config.edit.workflows', 'config.publish']);
    const onCompany = addService(SVC.ok, {
      trigger: { kind: 'record', typeId: COMPANY, on: ['created'] },
    });
    const onAmount = addService(SVC.ok, {
      trigger: { kind: 'record', typeId: DEAL, on: ['updated'], fields: [NAME, AMOUNT] },
    });
    const step = {
      id: newId(),
      type: 'createRecord',
      typeId: DEAL,
      values: dealValue(AMOUNT),
    };
    const writesAmount = addService(SVC.ok, { start: step.id, steps: [step] });
    for (const [op, label] of [
      [onCompany, 'a trigger on companies'],
      [onAmount, 'a trigger watching the amount'],
      [writesAmount, 'a value of the amount'],
    ] as const) {
      await publishRefused(g, [op], [[`objects.${op.object.id}`, 'missing_ref']], label);
    }
    // A field that exists and that the publisher sees passes.
    const onName = addService(SVC.ok, {
      trigger: { kind: 'record', typeId: DEAL, on: ['updated'], fields: [NAME] },
    });
    const { res } = await moverPublishes(g, [onName]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  }, 180_000);

  it('open points 1 and 2: builder.rollback to a version with such a workflow is refused; staff rollback stays exempt', async () => {
    const g = rights;
    await g.discard();
    const amount = asTrigger(setOnDeal(AMOUNT));
    const onCompany = addService(SVC.ok, {
      trigger: { kind: 'record', typeId: COMPANY, on: ['created'] },
    });
    const withThem = await seedPublish(g, [amount, onCompany]);
    const without = await seedPublish(g, [
      { op: 'remove', id: amount.object.id },
      { op: 'remove', id: onCompany.object.id },
    ]);
    await holdWithDeals(g, ['config.publish']);
    const before = await stateOf(g);
    const back = await g.call(g.ws.mover, 'builder.rollback', { toVersion: withThem });
    expect(back.status, JSON.stringify(back.data)).toBe(422);
    expect((back.data as { code?: string }).code).toBe('VALIDATION');
    const found = (back.data as { data: { issues: { path: string; code: string }[] } }).data.issues;
    expect(found.map((i) => `${i.path} ${i.code}`).sort()).toEqual(
      [
        `objects.${amount.object.id} run_as_exceeds`,
        `objects.${amount.object.id} missing_ref`,
        `objects.${onCompany.object.id} missing_ref`,
      ].sort(),
    );
    expect(await stateOf(g), 'rollback: nothing written').toEqual(before);
    // Staff: the check of the procedure (`publishCheck`) with a staff actor judges workflows by the
    // limit only (configuration.md §7.14).
    const staffActor = { userId: null, staffId: newId(), requestId: 'workflows-permissions-staff' };
    const staffBack = await rollback(
      g.ws.db,
      staffActor,
      { toVersion: withThem },
      publishCheck(staffActor, {}),
    );
    expect(staffBack.version).toBe(without + 1);
    const live = (await getPublished(g.ws.db))?.doc.objects.map((o) => o.id) ?? [];
    expect(live).toEqual(expect.arrayContaining([amount.object.id, onCompany.object.id]));
    // Undone again, so the other cases meet none of them.
    await rollback(g.ws.db, staffActor, { toVersion: without }, publishCheck(staffActor, {}));
  }, 180_000);
});

// Procedure cases 6 to 10 (T08ES11): a CRM workspace with three service roles and four button
// workflows. The mover holds only `x_wf_won_reader` (reads won deals, nothing else); the viewer
// reads every deal and may update none; the sales member updates only the deals they own.
const DESCRIPTION = objectOf('field', 'description', DEAL).id;
/** Reads, creates and updates every deal. */
const BOT_ROLE = '0190f300-0000-7000-8000-00000000e811';
/** Reads and creates deals; updates only "own records" (`ownerId` = the user). */
const OWN_ROLE = '0190f300-0000-7000-8000-00000000e812';
/** Reads won deals only; no grant. */
const READER_ROLE = '0190f300-0000-7000-8000-00000000e813';
const OWN_RULE = {
  v: 1,
  root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
};
const caseRole = (id: string, key: string, rules: Record<string, unknown>): ConfigObject =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules },
  }) as ConfigObject;
const caseRoles = [
  caseRole(BOT_ROLE, 'x_wf_case_bot', {
    [DEAL]: { read: { allow: true }, create: { allow: true }, update: { allow: true } },
  }),
  caseRole(OWN_ROLE, 'x_wf_case_own', {
    [DEAL]: {
      read: { allow: true },
      create: { allow: true },
      update: { allow: true, when: OWN_RULE },
    },
  }),
  caseRole(READER_ROLE, 'x_wf_won_reader', {
    [DEAL]: {
      read: {
        allow: true,
        when: { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } } },
      },
    },
  }),
];
const P = { bot: newId(), touch: newId(), made: newId(), later: newId() };
const PS = { bot: newId(), touch: newId(), made: newId(), madeUpdate: newId(), later: newId() };
const button = (
  key: keyof typeof P,
  start: string,
  steps: unknown[],
  runAs: Record<string, unknown>,
): ConfigObject =>
  ({
    id: P[key],
    kind: 'workflow',
    key: `x_wf_case_${key}`,
    rev: 1,
    body: {
      name: { en: `Case ${key}` },
      enabled: true,
      start,
      trigger: { kind: 'button', typeId: DEAL },
      runAs,
      steps,
    },
  }) as ConfigObject;
const caseWorkflows = [
  button('bot', PS.bot, [{ id: PS.bot, type: 'condition', when: { formula: '1 = 1' } }], {
    kind: 'role',
    roleId: BOT_ROLE,
  }),
  button(
    'touch',
    PS.touch,
    [
      {
        id: PS.touch,
        type: 'updateRecord',
        target: { kind: 'trigger' },
        values: { [DESCRIPTION]: { formula: '"touched"' } },
      },
    ],
    { kind: 'trigger' },
  ),
  button(
    'made',
    PS.made,
    [
      {
        id: PS.made,
        type: 'createRecord',
        typeId: DEAL,
        values: { [NAME]: { formula: '"Made by a role"' }, [STAGE]: { formula: 'stage' } },
        saveAs: 'made',
        next: PS.madeUpdate,
      },
      {
        id: PS.madeUpdate,
        type: 'updateRecord',
        target: { kind: 'trigger' },
        values: { [DESCRIPTION]: { formula: '"seen by the role"' } },
      },
    ],
    { kind: 'role', roleId: OWN_ROLE },
  ),
  button('later', PS.later, [{ id: PS.later, type: 'condition', when: { formula: '1 = 1' } }], {
    kind: 'trigger',
  }),
];

describe('procedure cases 6 to 10: runs through the API and the jobs', () => {
  let cws: Workspace;
  let adminStore: RecordStore;
  const appOf = () => testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  let app = appOf();
  const as = (who: 'admin' | 'sales' | 'viewer' | 'mover') =>
    app.as((who === 'mover' ? cws.mover : cws.members[who]).session, cws.host);
  const runJobs = () => runJobsUntilIdle({ tenantIds: [cws.tenantId], maxPasses: 500 });
  const asOwner = (sql: string, params: unknown[] = []) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [cws.tenantId]);
      const rows = await c.query(sql, params);
      await c.query('commit');
      return rows;
    });
  const runsOf = async (workflowId: string) =>
    (
      await asOwner(
        'select id::text as id from tenant.workflow_runs where tenant_id = $1::uuid and workflow_id = $2::uuid',
        [cws.tenantId, workflowId],
      )
    ).map((r) => String(r.id));
  const usageRuns = async () =>
    Number(
      (
        await asOwner(
          'select coalesce(sum(runs), 0)::int as n from tenant.workflow_usage where tenant_id = $1::uuid',
          [cws.tenantId],
        )
      )[0]?.n ?? 0,
    );
  /** A deal made by `who` through the API (its owner and creator). */
  const deal = async (who: 'admin' | 'sales', name: string, stage = 'lead') => {
    const res = await as(who).call('records.create', {
      typeId: DEAL,
      values: { [NAME]: name, [STAGE]: stage },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data as { id: string; version: number };
  };
  const start = (
    who: 'admin' | 'sales' | 'viewer' | 'mover',
    workflowId: string,
    recordId?: string,
  ) =>
    as(who).call('workflows.start', {
      workflowId,
      ...(recordId !== undefined ? { recordId } : {}),
      commandId: newId(),
    });
  const runGet = async (runId: string) => {
    const res = await as('admin').call('workflows.runGet', { runId });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data as {
      run: { status: string; errorCode: string | null; errorStep: string | null };
      steps: {
        stepId: string;
        status: string;
        errorCode: string | null;
        output: Record<string, unknown>;
      }[];
    };
  };

  beforeAll(async () => {
    cws = await crmWorkspace('standard', [...caseRoles, ...caseWorkflows]);
    await overrideFeatures(cws.tenantId, {
      [WORKFLOWS_FEATURE]: true,
      [INCOMING]: true,
    });
    await setUserRoles(cws.db, seedActor, cws.mover.userId, [READER_ROLE]);
    resetJobs();
    registerServerJobs();
    setStepRuntime(runtimeReader());
    app = appOf();
    adminStore = (
      await principalOf(
        cws.db,
        { kind: 'user', userId: cws.members.admin.userId, roleId: null },
        'wf-permissions-cases',
      )
    ).store;
  }, 120_000);

  afterAll(async () => {
    setStepRuntime(null);
    await closeJobsHarness();
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.failures where tenant_id = $1::uuid', [cws.tenantId]),
    );
    resetJobs();
  }, 30_000);

  it('case 6: a button start on a record the clicker cannot read, with a service-role workflow: FORBIDDEN, no run', async () => {
    const lead = await deal('admin', 'Case 6 lead');
    const won = await deal('admin', 'Case 6 won', 'won');
    // The service role reads the lead; the clicker does not.
    expect(await adminStore.get(DEAL, lead.id)).not.toBeNull();
    const usage = await usageRuns();
    const res = await start('mover', P.bot, lead.id);
    expect(res.status, JSON.stringify(res.data)).toBe(403);
    expect(res.data).toMatchObject({ code: 'FORBIDDEN' });
    expect(JSON.stringify(res.data)).not.toContain('Case 6 lead');
    expect(await runsOf(P.bot)).toEqual([]);
    expect(await usageRuns()).toBe(usage);
    // The same clicker on a record they read starts the run.
    const ok = await start('mover', P.bot, won.id);
    expect(ok.status, JSON.stringify(ok.data)).toBe(200);
    expect(await runsOf(P.bot)).toEqual([(ok.data as { runId: string }).runId]);
  }, 60_000);

  it('case 7: a trigger workflow updating a record its triggering user cannot update: the step fails forbidden; nothing is written', async () => {
    const target = await deal('admin', 'Case 7 deal');
    const before = await adminStore.get(DEAL, target.id);
    const res = await start('viewer', P.touch, target.id);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { runId } = res.data as { runId: string };
    await runJobs();
    const got = await runGet(runId);
    expect(got.run).toMatchObject({
      status: 'failed',
      errorCode: 'forbidden',
      errorStep: PS.touch,
    });
    expect(got.steps).toMatchObject([
      { stepId: PS.touch, status: 'failed', errorCode: 'forbidden' },
    ]);
    const after = await adminStore.get(DEAL, target.id);
    expect(after?.version).toBe(before?.version);
    expect(after?.values[DESCRIPTION] ?? null).toBe(before?.values[DESCRIPTION] ?? null);
  }, 60_000);

  it('case 8: a run as a service role creates a record with no creator and no owner; an own-records rule of the role matches nothing', async () => {
    // The clicker's own deal: "own" for the sales member, never for the role.
    const own = await deal('sales', 'Case 8 own deal');
    const before = await adminStore.get(DEAL, own.id);
    expect(before?.ownerId).toBe(cws.members.sales.userId);
    const res = await start('sales', P.made, own.id);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { runId } = res.data as { runId: string };
    await runJobs();
    const got = await runGet(runId);
    expect(got.run).toMatchObject({
      status: 'failed',
      errorCode: 'forbidden',
      errorStep: PS.madeUpdate,
    });
    const created = got.steps.find((s) => s.stepId === PS.made);
    expect(created?.status).toBe('done');
    const madeId = created?.output.recordId as string;
    expect(madeId).toEqual(expect.any(String));
    const made = await adminStore.get(DEAL, madeId);
    expect(made?.values[NAME]).toBe('Made by a role');
    expect(made?.createdBy).toBeNull();
    expect(made?.ownerId).toBeNull();
    // The update under the role's own-records rule was refused: the trigger deal is unchanged.
    expect(got.steps.find((s) => s.stepId === PS.madeUpdate)).toMatchObject({
      status: 'failed',
      errorCode: 'forbidden',
    });
    const after = await adminStore.get(DEAL, own.id);
    expect(after?.version).toBe(before?.version);
    // The same rule lets the sales member update their own deal.
    const updated = await as('sales').call('records.update', {
      typeId: DEAL,
      id: own.id,
      expectedVersion: own.version,
      values: { [DESCRIPTION]: 'by hand' },
    });
    expect(updated.status, JSON.stringify(updated.data)).toBe(200);
  }, 60_000);

  it('case 9: a member without the grant reads runs or creates hooks: FORBIDDEN', async () => {
    const won = await deal('admin', 'Case 9 deal', 'won');
    const res = await start('viewer', P.bot, won.id);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { runId } = res.data as { runId: string };
    const calls: [string, unknown][] = [
      ['workflows.list', undefined],
      ['workflows.runs', {}],
      ['workflows.runs', { workflowId: P.bot }],
      ['workflows.runGet', { runId }],
      ['workflows.cancel', { runId }],
      ['workflows.cancel', { workflowId: P.bot }],
      ['workflows.retry', { runId }],
      ['workflowHooks.list', { workflowId: P.bot }],
      ['workflowHooks.create', { id: newId(), workflowId: P.bot }],
    ];
    for (const who of ['viewer', 'sales', 'mover'] as const) {
      for (const [path, input] of calls) {
        const answer = await as(who).call(path, input);
        expect(answer.status, `${who} ${path}`).toBe(403);
        expect(answer.data, `${who} ${path}`).toMatchObject({ code: 'FORBIDDEN' });
        expect(JSON.stringify(answer.data)).not.toContain('Case 9 deal');
      }
    }
    // Nothing written: no hook, and the run is as it was (not cancelled).
    expect(
      await asOwner('select id from tenant.workflow_hooks where tenant_id = $1::uuid', [
        cws.tenantId,
      ]),
    ).toEqual([]);
    const [run] = await asOwner(
      'select status from tenant.workflow_runs where tenant_id = $1::uuid and id = $2::uuid',
      [cws.tenantId, runId],
    );
    expect(run?.status).toBe('running');
    // The holder of the grant reads it.
    expect((await as('admin').call('workflows.runGet', { runId })).status).toBe(200);
  }, 60_000);

  it('case 10: workflows.core switched off after publishing: the next step fails feature_off; workflows.start answers NOT_FOUND', async () => {
    const target = await deal('admin', 'Case 10 deal');
    const res = await start('admin', P.later, target.id);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { runId } = res.data as { runId: string };
    await overrideFeatures(cws.tenantId, { [WORKFLOWS_FEATURE]: false });
    try {
      // The step job and the request path read the tenant's state again.
      setStepRuntime(runtimeReader());
      app = appOf();
      await runJobs();
      const [run] = await asOwner(
        'select status, error_code from tenant.workflow_runs where tenant_id = $1::uuid and id = $2::uuid',
        [cws.tenantId, runId],
      );
      expect(run).toMatchObject({ status: 'failed', error_code: 'feature_off' });
      const runs = await runsOf(P.later);
      const again = await start('admin', P.later, target.id);
      expect(again.status, JSON.stringify(again.data)).toBe(404);
      expect(again.data).toMatchObject({ code: 'NOT_FOUND' });
      expect(await runsOf(P.later)).toEqual(runs);
    } finally {
      await overrideFeatures(cws.tenantId, { [WORKFLOWS_FEATURE]: true });
      setStepRuntime(runtimeReader());
      app = appOf();
    }
  }, 60_000);
});

// ---------- T08ES15: the button reads the clicker's published rights, whatever preview ----------

describe('T08ES15: case 6 under a preview header', () => {
  /** The ids of the runs of `workflowId` in the tenant of `g`. */
  const runIds = (g: GrantWorkspace, workflowId: string) =>
    withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [g.ws.tenantId]);
      const rows = await c.query(
        `select id::text as id from tenant.workflow_runs
          where tenant_id = $1::uuid and workflow_id = $2::uuid order by id`,
        [g.ws.tenantId, workflowId],
      );
      await c.query('commit');
      return rows.map((r) => String(r.id));
    });

  it('case 6: a read-only preview starts no run, and a live preview whose draft widens the clicker reads with their published rights: FORBIDDEN, no run', async () => {
    const g = rights;
    await g.discard();
    const companyName = objectOf('field', 'name', COMPANY).id;
    // Two button workflows as the service role that reads companies: on companies, and untyped.
    const onCompany = newId();
    const untyped = newId();
    const button = (id: string, trigger: Record<string, unknown>) => ({
      op: 'add',
      object: {
        id,
        kind: 'workflow',
        key: `x_wf_${id.slice(-8)}`,
        body: serviceBody(SVC.company, { trigger }),
      },
    });
    await seedPublish(g, [
      button(onCompany, { kind: 'button', typeId: COMPANY }),
      button(untyped, { kind: 'button' }),
    ]);
    const made = await g.call(g.ws.members.admin, 'records.create', {
      typeId: COMPANY,
      values: { [companyName]: 'T08ES15 company' },
    });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const company = (made.data as { id: string }).id;
    // The mover publishes and edits roles, reads deals but no company; their draft widens their
    // own role to read companies.
    await holdWithDeals(g, ['config.edit.roles', 'config.edit.workflows', 'config.publish']);
    const published = await getPublished(g.ws.db);
    const own = published?.doc.objects.find((o) => o.id === LIMITED_ROLE);
    const ownBody = (own as { body?: { rules: Record<string, unknown> } } | undefined)?.body;
    expect(ownBody, 'the limited role is the tenant’s').toBeDefined();
    const d = await g.draft();
    // A page of the admin's in the same draft shows that a preview is in effect.
    const pageId = newId();
    const paged = await g.call(g.ws.members.admin, 'builder.draftApply', {
      expectedRev: d.rev,
      ops: [pageOp(pageId, 'x_case6_page')],
    });
    expect(paged.status, JSON.stringify(paged.data)).toBe(200);
    const widened = await g.call(g.ws.mover, 'builder.draftApply', {
      expectedRev: (paged.data as View).rev,
      ops: [
        {
          op: 'update',
          id: LIMITED_ROLE,
          body: { ...ownBody, rules: { ...ownBody?.rules, [COMPANY]: { read: allow } } },
        },
      ],
    });
    expect(widened.status, JSON.stringify(widened.data)).toBe(200);
    const start = (workflowId: string, headers: Record<string, string>, recordId?: string) =>
      g.call(
        g.ws.mover,
        'workflows.start',
        { workflowId, ...(recordId !== undefined ? { recordId } : {}), commandId: newId() },
        headers,
      );
    const readsCompany = async (headers: Record<string, string>) => {
      const res = await g.call(
        g.ws.mover,
        'records.get',
        { typeId: COMPANY, id: company },
        headers,
      );
      return res.status === 200 && res.data !== null;
    };
    try {
      // Controls: the preview is in effect (the draft's page is given with the header, not
      // without), and the company is there to be read (the admin reads it). Neither the mover's
      // published rights nor a live preview of the wider draft read it.
      expect(await pageIdsOf(g, g.ws.mover)).not.toContain(pageId);
      for (const value of ['1', 'live']) {
        expect(await pageIdsOf(g, g.ws.mover, { [PREVIEW_HEADER]: value })).toContain(pageId);
      }
      expect(await readsCompany({})).toBe(false);
      expect(await readsCompany({ [PREVIEW_HEADER]: 'live' })).toBe(false);
      const readable = { typeId: COMPANY, id: company };
      expect((await g.call(g.ws.members.admin, 'records.get', readable)).status).toBe(200);
      for (const value of ['1', 'live']) {
        const res = await start(onCompany, { [PREVIEW_HEADER]: value }, company);
        expect(res.status, `${value} ${JSON.stringify(res.data)}`).toBe(403);
        expect(res.data, value).toMatchObject({ code: 'FORBIDDEN' });
        expect(JSON.stringify(res.data)).not.toContain('T08ES15 company');
      }
      const readOnly = await start(untyped, { [PREVIEW_HEADER]: '1' });
      expect(readOnly.status, JSON.stringify(readOnly.data)).toBe(403);
      expect(readOnly.data).toMatchObject({ code: 'FORBIDDEN' });
      // T08ES16a: a preview as roles is read-only also under `live` (configuration.md §8.3; review
      // of T08ES15): the mover's own live role, which the tenant's `builder.role_preview` honours.
      const asRoles = await start(untyped, {
        [PREVIEW_HEADER]: 'live',
        [PREVIEW_ROLES_HEADER]: LIMITED_ROLE,
      });
      expect(asRoles.status, JSON.stringify(asRoles.data)).toBe(403);
      expect(asRoles.data).toMatchObject({ code: 'FORBIDDEN' });
      expect(await runIds(g, onCompany)).toEqual([]);
      expect(await runIds(g, untyped)).toEqual([]);
      // Without a preview, and in a live preview, the untyped button starts its run. The roles
      // header without a preview header is ignored (§8.2, §8.3; review of T08ES16a): it starts.
      for (const headers of [
        {},
        { [PREVIEW_HEADER]: 'live' },
        { [PREVIEW_ROLES_HEADER]: LIMITED_ROLE },
      ]) {
        const res = await start(untyped, headers);
        expect(res.status, `${JSON.stringify(headers)} ${JSON.stringify(res.data)}`).toBe(200);
      }
      expect(await runIds(g, untyped)).toHaveLength(3);
    } finally {
      await g.discard();
      await seedPublish(g, [
        { op: 'remove', id: onCompany },
        { op: 'remove', id: untyped },
      ]);
    }
  }, 120_000);
});
