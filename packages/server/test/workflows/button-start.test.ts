// T13BS04A: the start path of a button workflow as functions (`procedures/workflows.ts`), called
// with a member's context as the assistant calls them. `checkButtonStart` gives each refusal and
// starts nothing; `startableButtons` lists exactly what `checkButtonStart` lets the person start;
// `startButton` starts a run once per command id; `monthRunsUsedUp` is the month's limit without
// the lock. The handler of `workflows.start` answers each refusal as its error of the contract.
import type { StoredObject } from '@erp/config';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { getUserRoleIds, setUserRoles } from '@erp/permissions/server';
import { call as callProcedure } from '@orpc/server';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PREVIEW_HEADER, PREVIEW_VALUES } from '../../src/context.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import {
  ButtonStartError,
  checkButtonStart,
  monthRunsUsedUp,
  namedButtons,
  startableButtons,
  startButton,
  startedRun,
  workflows,
} from '../../src/procedures/workflows.ts';
import { contextOf } from '../ai/actions-support.ts';
import { type GrantWorkspace, grantWorkspace } from '../permissions/support.ts';
import { COMPANY, DEAL, type Member, NAME, ROLE_IDS, STAGE } from '../procedures/support.ts';

const seedActor = { userId: null, staffId: null, requestId: 'workflows-button-start-seed' };
const FEATURES = ['workflows.core', 'workflows.approvals', 'builder'];
const RUNS_KEY = 'workflows.runsPerMonth';

const W = {
  bare: newId(),
  deal: newId(),
  company: newId(),
  sales: newId(),
  approve: newId(),
  off: newId(),
  record: newId(),
};
type Key = keyof typeof W;
const NAMES: Record<Key, string> = {
  bare: 'E no record',
  deal: 'D on a deal',
  company: 'C on a company',
  sales: 'B sales only',
  approve: 'A needs approvals',
  off: 'Switched off',
  record: 'On delete',
};

let g: GrantWorkspace;
let dealId: string;

function workflow(
  id: string,
  name: Record<string, string>,
  trigger: Record<string, unknown>,
  more: { enabled?: boolean; step?: Record<string, unknown> } = {},
): Partial<StoredObject> {
  const step = newId();
  return {
    id,
    kind: 'workflow',
    key: `x_wf_${id.slice(-12)}`,
    body: {
      name,
      enabled: more.enabled ?? true,
      trigger,
      runAs: { kind: 'trigger' },
      start: step,
      steps: [{ id: step, ...(more.step ?? { type: 'condition', when: { formula: '1 = 1' } }) }],
    },
  } as unknown as Partial<StoredObject>;
}

async function publishObjects(objects: unknown[]): Promise<void> {
  const draft = await getDraft(g.ws.db);
  const view = await applyDraftOps(g.ws.db, seedActor, {
    expectedRev: draft?.rev ?? 0,
    ops: objects.map((object) => ({ op: 'add', object })) as never,
  });
  await publish(g.ws.db, seedActor, { baseVersion: view.baseVersion, expectedRev: view.rev });
}

/** The context of a member's request, with the tenant's state a start reads. */
async function as(
  member: Member,
  more: {
    features?: readonly string[];
    limits?: Record<string, number>;
    stage?: string;
    preview?: string;
  } = {},
): Promise<TenantContext> {
  const features = more.features ?? FEATURES;
  const limits = more.limits ?? {};
  return contextOf(g.ws, member, features, {
    limits,
    runtime: { status: 'active', features, limits, billing: { stage: more.stage ?? 'ok' } },
    ...(more.preview ? { headers: new Headers({ [PREVIEW_HEADER]: more.preview }) } : {}),
  });
}

const runCount = () =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [g.ws.tenantId]);
    const [row] = await c.query(
      'select count(*)::int as n from tenant.workflow_runs where tenant_id = $1::uuid',
      [g.ws.tenantId],
    );
    await c.query('commit');
    return Number(row?.n);
  });

/** What a call was refused with; `passed` when it was not. */
async function refusalOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
    return 'passed';
  } catch (error) {
    if (error instanceof ButtonStartError) return error.refusal;
    throw error;
  }
}

const namesOf = (buttons: { name: string }[]) => buttons.map((b) => b.name);

beforeAll(async () => {
  g = await grantWorkspace();
  const button = { kind: 'button' };
  await publishObjects([
    workflow(W.bare, { en: NAMES.bare, sv: 'E utan post' }, button),
    workflow(W.deal, { en: NAMES.deal }, { ...button, typeId: DEAL }),
    workflow(W.company, { en: NAMES.company }, { ...button, typeId: COMPANY }),
    workflow(W.sales, { en: NAMES.sales }, { ...button, typeId: DEAL, roles: [ROLE_IDS.sales] }),
    workflow(
      W.approve,
      { en: NAMES.approve },
      { ...button, typeId: DEAL },
      {
        step: {
          type: 'approval',
          approvers: { roles: [ROLE_IDS.admin] },
          mode: 'any',
          title: { en: 'Approve' },
        },
      },
    ),
    workflow(W.off, { en: NAMES.off }, { ...button, typeId: DEAL }, { enabled: false }),
    workflow(W.record, { en: NAMES.record }, { kind: 'record', typeId: DEAL, on: ['deleted'] }),
  ]);
  // The mover holds a role that reads no record type at all.
  await setUserRoles(g.ws.db, seedActor, g.ws.mover.userId, [g.roleOf.none]);
  const admin = await as(g.ws.members.admin);
  dealId = (await admin.store.create(DEAL, { values: { [NAME]: 'A deal', [STAGE]: 'lead' } })).id;
}, 120_000);

describe('checkButtonStart', () => {
  afterEach(async () => {
    // No check of this block, passed or refused, starts a run.
    expect(await runCount()).toBe(0);
  });

  it('passes with the body and the type of the trigger, with and without a record', async () => {
    const admin = await as(g.ws.members.admin);
    const checked = await checkButtonStart(admin, { workflowId: W.deal, recordId: dealId });
    expect(checked).toMatchObject({ typeId: DEAL, body: { name: { en: NAMES.deal } } });
    expect(await checkButtonStart(admin, { workflowId: W.deal })).toEqual(checked);
    expect((await checkButtonStart(admin, { workflowId: W.bare })).typeId).toBeNull();
    const sales = await as(g.ws.members.sales);
    expect((await checkButtonStart(sales, { workflowId: W.sales })).typeId).toBe(DEAL);
  });

  it('not_found: unknown, no workflow, disabled, another trigger, without the role, a feature off', async () => {
    const admin = await as(g.ws.members.admin);
    // A read-only preview too: neither tells an unknown id from a workflow of another role.
    const preview = await as(g.ws.members.admin, { preview: PREVIEW_VALUES.readOnly });
    for (const workflowId of [newId(), DEAL, W.off, W.record, W.sales]) {
      for (const [who, t] of Object.entries({ admin, preview })) {
        for (const recordId of [undefined, dealId, newId()]) {
          expect(
            await refusalOf(checkButtonStart(t, { workflowId, recordId })),
            `${who} ${workflowId} ${recordId}`,
          ).toBe('not_found');
        }
      }
    }
    const without = await as(g.ws.members.admin, { features: ['workflows.core'] });
    expect(await refusalOf(checkButtonStart(admin, { workflowId: W.approve }))).toBe('passed');
    expect(await refusalOf(checkButtonStart(without, { workflowId: W.approve }))).toBe('not_found');
  });

  it('forbidden: for a record that is not readable, of another type or without a type', async () => {
    const admin = await as(g.ws.members.admin);
    const mover = await as(g.ws.mover);
    const refused: [string, TenantContext, { workflowId: string; recordId?: string }][] = [
      ['an unreadable type', mover, { workflowId: W.deal, recordId: dealId }],
      ['an unknown record', admin, { workflowId: W.deal, recordId: newId() }],
      ['a deal on a company button', admin, { workflowId: W.company, recordId: dealId }],
      ['a record without a type', admin, { workflowId: W.bare, recordId: dealId }],
    ];
    for (const [label, t, input] of refused) {
      expect(await refusalOf(checkButtonStart(t, input)), label).toBe('forbidden');
    }
  });

  it('a read-only preview is forbidden, after not_found; a live one reads with the published rights', async () => {
    const preview = await as(g.ws.members.admin, { preview: PREVIEW_VALUES.readOnly });
    expect(await refusalOf(checkButtonStart(preview, { workflowId: W.deal }))).toBe('forbidden');
    expect(await refusalOf(checkButtonStart(preview, { workflowId: W.off }))).toBe('not_found');
    expect(await startableButtons(preview)).toEqual([]);
    const live = await as(g.ws.members.admin, { preview: PREVIEW_VALUES.live });
    // The preview's own store reads nothing here: the record is read through the published one.
    const nothing = { ...live, store: { get: async () => null } } as unknown as TenantContext;
    expect(
      await refusalOf(checkButtonStart(nothing, { workflowId: W.deal, recordId: dealId })),
    ).toBe('passed');
  });
});

describe('startableButtons', () => {
  it('lists by name what the person may start and narrows by type', async () => {
    const admin = await as(g.ws.members.admin);
    expect(await startableButtons(admin)).toEqual([
      { id: W.approve, name: NAMES.approve, typeId: DEAL },
      { id: W.company, name: NAMES.company, typeId: COMPANY },
      { id: W.deal, name: NAMES.deal, typeId: DEAL },
      { id: W.bare, name: NAMES.bare, typeId: null },
    ]);
    expect(namesOf(await startableButtons(admin, DEAL))).toEqual([NAMES.approve, NAMES.deal]);
    expect(namesOf(await startableButtons(admin, COMPANY))).toEqual([NAMES.company]);
    expect(await startableButtons(admin, newId())).toEqual([]);
    const sales = await as(g.ws.members.sales);
    expect(namesOf(await startableButtons(sales, DEAL))).toEqual([
      NAMES.approve,
      NAMES.sales,
      NAMES.deal,
    ]);
    const without = await as(g.ws.members.admin, { features: ['workflows.core'] });
    expect(namesOf(await startableButtons(without, DEAL))).toEqual([NAMES.deal]);
  });

  it('names no type the person may not read, nor narrows by it; the name is in their language', async () => {
    const mover = await as(g.ws.mover);
    const swedish = { ...mover, headers: new Headers({ 'accept-language': 'sv' }) };
    expect(await startableButtons(swedish)).toEqual([
      { id: W.approve, name: NAMES.approve, typeId: null },
      { id: W.company, name: NAMES.company, typeId: null },
      { id: W.deal, name: NAMES.deal, typeId: null },
      { id: W.bare, name: 'E utan post', typeId: null },
    ]);
    expect(await startableButtons(mover, DEAL)).toEqual([]);
  });

  it('agrees with checkButtonStart for every workflow, person and set of features', async () => {
    const { admin, sales } = g.ws.members;
    for (const member of [admin, sales, g.ws.mover]) {
      for (const features of [FEATURES, ['workflows.core']]) {
        const t = await as(member, { features });
        const listed = new Set((await startableButtons(t)).map((b) => b.id));
        for (const k of Object.keys(W) as Key[]) {
          const refusal = await refusalOf(checkButtonStart(t, { workflowId: W[k] }));
          expect(listed.has(W[k]), `${member.role} ${k} ${refusal}`).toBe(refusal === 'passed');
        }
      }
    }
  });
});

describe('startButton', () => {
  it('starts one run for a command id: twice, and twice at once', async () => {
    const admin = await as(g.ws.members.admin);
    const before = await runCount();
    const click = { workflowId: W.deal, recordId: dealId, commandId: newId() };
    expect(await startedRun(admin, W.deal, click.commandId)).toBeNull();
    const first = await startButton(admin, click);
    expect(await startButton(admin, click)).toEqual(first);
    expect(await startedRun(admin, W.deal, click.commandId)).toEqual(first);
    expect(await runCount()).toBe(before + 1);

    const atOnce = { workflowId: W.bare, commandId: newId() };
    const [a, b] = await Promise.all([startButton(admin, atOnce), startButton(admin, atOnce)]);
    expect(a).toEqual(b);
    expect(await runCount()).toBe(before + 2);
  });

  it('another person’s command id: startedRun is null, the start is command_used', async () => {
    const admin = await as(g.ws.members.admin);
    const sales = await as(g.ws.members.sales);
    const click = { workflowId: W.bare, commandId: newId() };
    await startButton(admin, click);
    const count = await runCount();
    expect(await startedRun(sales, W.bare, click.commandId)).toBeNull();
    expect(await refusalOf(startButton(sales, click))).toBe('command_used');
    expect(await runCount()).toBe(count);
  });

  it('the month’s limit: monthRunsUsedUp at it and below it; a repeated click still answers its run', async () => {
    const click = { workflowId: W.bare, commandId: newId() };
    const run = await startButton(await as(g.ws.members.admin), click);
    const used = await runCount();
    const below = await as(g.ws.members.admin, { limits: { [RUNS_KEY]: used + 1 } });
    expect(await monthRunsUsedUp(below)).toBe(false);
    const at = await as(g.ws.members.admin, { limits: { [RUNS_KEY]: used } });
    expect(await monthRunsUsedUp(at)).toBe(true);
    expect(await refusalOf(startButton(at, { ...click, commandId: newId() }))).toBe('limit_runs');
    expect(await startButton(at, click)).toEqual(run);
    expect(await runCount()).toBe(used);
  });

  it('refuses what checkButtonStart refuses, and a workspace that is read-only', async () => {
    const count = await runCount();
    const commandId = newId();
    const admin = await as(g.ws.members.admin);
    expect(await refusalOf(startButton(admin, { workflowId: W.off, commandId }))).toBe('not_found');
    expect(await refusalOf(startButton(admin, { workflowId: W.sales, commandId }))).toBe(
      'not_found',
    );
    const shut = await as(g.ws.members.admin, { stage: 'restricted' });
    expect(await refusalOf(startButton(shut, { workflowId: W.bare, commandId }))).toBe('read_only');
    expect(await runCount()).toBe(count);
  });
});

describe('the handler of workflows.start', () => {
  it('answers each refusal as its error, with its data', async () => {
    const admin = await as(g.ws.members.admin);
    const start = (context: TenantContext, workflowId: string, commandId = newId()) =>
      callProcedure(workflows.start, { workflowId, commandId }, { context });
    const commandId = newId();
    expect(Object.keys(await start(admin, W.bare, commandId))).toEqual(['runId']);

    await expect(start(admin, W.off)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(start(admin, W.sales)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(start(await as(g.ws.members.sales), W.bare, commandId)).rejects.toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'command_used' },
    });
    await expect(
      start(await as(g.ws.members.admin, { limits: { [RUNS_KEY]: 1 } }), W.bare),
    ).rejects.toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'workflowId', code: 'limit_runs' }] },
    });
    await expect(
      start(await as(g.ws.members.admin, { stage: 'restricted' }), W.bare),
    ).rejects.toMatchObject({ code: 'TENANT_READ_ONLY' });
  });
});

// Permissions: T20B's rule (configuration.md §3.6, `rolesOf`) holds on every way to a button start.
// It publishes one more workflow, so it stands after the lists above.
describe('a portal role among the roles of a member', () => {
  it('opens no button workflow, in no list, no name and no start', async () => {
    const portal = newId();
    const wf = newId();
    const role = {
      id: portal,
      kind: 'role',
      key: 'x_portal_button',
      body: { name: { en: 'Portal' }, audience: 'portal', grants: {}, rules: {} },
    };
    await publishObjects([
      role,
      workflow(wf, { en: 'Z portal only' }, { kind: 'button', roles: [portal] }),
    ]);
    // The id stands among the assigned roles, however it came there.
    await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [g.ws.tenantId]);
      await c.query(
        `insert into tenant.user_roles (tenant_id, user_id, role_id) values ($1::uuid, $2::uuid, $3::uuid)`,
        [g.ws.tenantId, g.ws.mover.userId, portal],
      );
      await c.query('commit');
    });
    const mover = await as(g.ws.mover);
    expect(await getUserRoleIds(g.ws.db, g.ws.mover.userId)).toContain(portal);
    expect(await refusalOf(checkButtonStart(mover, { workflowId: wf }))).toBe('not_found');
    expect(await refusalOf(startButton(mover, { workflowId: wf, commandId: newId() }))).toBe(
      'not_found',
    );
    expect(namesOf(await startableButtons(mover))).not.toContain('Z portal only');
    expect((await namedButtons(mover, new Set([wf]))).size).toBe(0);
  });
});

// Last: it publishes more workflows.
describe('startableButtons with many workflows', () => {
  it('gives the first 50 by name', async () => {
    const many = Array.from({ length: 50 }, (_, i) =>
      workflow(newId(), { en: `Many ${String(i).padStart(2, '0')}` }, { kind: 'button' }),
    );
    await publishObjects(many);
    const names = namesOf(await startableButtons(await as(g.ws.members.admin)));
    expect(names).toHaveLength(50);
    expect(names.slice(0, 5)).toEqual([
      NAMES.approve,
      NAMES.company,
      NAMES.deal,
      NAMES.bare,
      'Many 00',
    ]);
    expect(names.at(-1)).toBe('Many 45');
  });
});
