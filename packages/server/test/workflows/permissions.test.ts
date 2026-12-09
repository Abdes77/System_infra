// Who may change a workflow in the draft (docs/design/part-08.md 2.29 and section 5, procedure
// case 1) and with which features. `builder.draftApply` asks `config.edit.workflows` (or
// `customize`, which implies it) for an operation on a workflow, then the features: any operation
// that touches a workflow needs `workflows.core`; an `add` or `update` every key of
// `workflowFeatureUnits` of the body it writes, a `restore` every key of the body it shows again.
// One operation that lacks one refuses the whole call with VALIDATION `feature_off` at its index;
// nothing is applied. T08CS07 adds procedure cases 2 to 5 to this file.
import { applyDraftOps, getDraft } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { featureIssue, WORKFLOWS_FEATURE } from '../../src/procedures/builder.ts';
import { type GrantSet, type GrantWorkspace, grantWorkspace } from '../permissions/support.ts';
import { DEAL, ROLE_IDS } from '../procedures/support.ts';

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

beforeAll(async () => {
  off = await grantWorkspace();
  core = await grantWorkspace({ features: { [WORKFLOWS_FEATURE]: true } });
  all = await grantWorkspace({
    features: Object.fromEntries(ALL_KEYS.map((k) => [k, true])),
  });
}, 300_000);
afterAll(async () => {
  for (const g of [off, core, all]) await g?.discard();
});

describe('case 1: who may add a workflow', () => {
  it('case 1: a member with only config.edit.pages adds a workflow: FORBIDDEN, nothing applied', async () => {
    for (const g of [all, off]) {
      await g.discard();
      await g.hold('config.edit.pages');
      for (const ops of [[addWorkflow('plain')], [addPage(), addWorkflow('plain')]]) {
        const res = await on(g).apply(ops);
        expect(res.status, JSON.stringify(res.data)).toBe(403);
        const after = await g.draft();
        expect(after.rev).toBe(res.before.rev);
        expect(after.doc).toEqual(res.before.doc);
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
