// T11ES02b (autobuild/steps/T11E-contract.md sections 4 and 9, Q11.60): rolling back finished
// rollouts. A rollout of three tenants is rolled back to their previous pins; a tenant that
// published after the upgrade is refused `not_upgraded` and keeps its version; a tenant whose
// rollback would widen the role its own workflow runs as is refused `workflow_issues` (the scenario
// of T08ES18b, written again here); the `wave` and `tenantIds` filters; two rollbacks at once (one
// rolls back, the other answers `rollout_busy`, each tenant has one rollback version); a second
// call finds nothing; with more targets than the (injected) maximum `left` counts the rest.
//
// A slow test (`*.slow.test.ts`): it runs only with ERP_SLOW_TESTS=1 (vitest.config.ts). One
// template and five tenants of this file's own, made once; a rolled-back tenant is back on
// version 1, so the next scenario's rollout upgrades it again. Every tick passes `rolloutIds`, the
// file's own `cursorPrefix` and no mail settings; every rollout is restricted to the file's tenants
// and finished before the next one is created. Everything written is deleted afterwards.
import type { DraftOp } from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  getDraft,
  getPublished,
  listVersions,
  publish,
} from '@erp/config/server';
import { getTenantDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import {
  createRollout,
  type RollbackRolloutResult,
  rollbackRollout,
  runRolloutTick,
  startRollout,
} from '../../src/fleet/rollouts/index.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';
import { addRolloutStaff, requestOf } from './staff.ts';

useOwnDatabase();

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const PREFIX = `t11e_rbs_${SUFFIX}`;
const NOW = new Date('2026-12-04T09:00:00.000Z');
const staff = { userId: null, staffId: newId(), requestId: 't11e-rollback-slow-test' };
const tenantActor = { userId: newId(), staffId: null, requestId: 't11e-rollback-slow-test' };
const DEPS = { alert: { env: {} }, queueOf: null } as const;

const T = { type: newId(), member: newId(), svc: newId() };
const all = { allow: true };
const add = (id: string, kind: string, key: string, body: unknown) =>
  ({ op: 'add', object: { id, kind, key, body } }) as DraftOp;
const roleBody = (name: string, rules: Record<string, unknown>) => ({
  name: { en: name },
  grants: {},
  rules,
});
/** The service role: reads the type; `wide` (version 1) also deletes it. */
const svcRules = (wide: boolean) => ({
  [T.type]: wide ? { read: all, delete: all } : { read: all },
});
const workflowBody = () => {
  const step = newId();
  return {
    name: { en: 'Notify' },
    enabled: true,
    start: step,
    trigger: { kind: 'record', typeId: T.type, on: ['created'] },
    runAs: { kind: 'role', roleId: T.svc },
    steps: [{ id: step, type: 'notify', to: { roles: [T.member] }, title: { en: 'New' } }],
  };
};
const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

let templateId = '';
/** Three tenants on version 1, sorted. */
const plain: string[] = [];
/** A tenant that publishes after the upgrade. */
let later = '';
/** A tenant whose own workflow runs as the service role. */
let flowed = '';
const made: string[] = [];

async function tenant(): Promise<string> {
  const { tenantId } = await createTestTenant();
  made.push(tenantId);
  await commitVersion(getTenantDb(tenantId), staff, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId, version: 1 }],
    doc: { schemaVersion: 1, objects: [] },
  });
  return tenantId;
}

beforeAll(async () => {
  await addRolloutStaff(staff.staffId);
  await withConn('admin', 'platform', async (conn: SqlRunner) => {
    templateId = (await createTemplate(conn, staff, { key: `t11e_rbs_${SUFFIX}`, name: 'Back' }))
      .id;
    await saveTemplateDraft(conn, staff, templateId, [
      add(T.type, 'record_type', 'ticket', {
        name: { en: 'Ticket' },
        pluralName: { en: 'Tickets' },
        storage: 'json',
      }),
      add(newId(), 'field', 'name', {
        typeId: T.type,
        name: { en: 'Name' },
        type: 'text',
        order: 10,
      }),
      add(T.member, 'role', 'member', {
        ...roleBody('Member', { [T.type]: { read: all, create: all, update: all } }),
      }),
      add(T.svc, 'role', 'svc', roleBody('Service', svcRules(true))),
    ]);
    await publishTemplateVersion(conn, staff, templateId);
    // Version 2 narrows the service role: an upgrade passes, its rollback would widen it.
    await saveTemplateDraft(conn, staff, templateId, [
      { op: 'update', id: T.svc, body: roleBody('Service', svcRules(false)) } as DraftOp,
    ]);
    await publishTemplateVersion(conn, staff, templateId);
  });
  for (let i = 0; i < 3; i++) plain.push(await tenant());
  plain.sort();
  later = await tenant();
  flowed = await tenant();
  const db = getTenantDb(flowed);
  const draft = await applyDraftOps(db, tenantActor, {
    expectedRev: 0,
    ops: [add(newId(), 'workflow', 'x_flow', workflowBody())] as never,
  });
  await publish(db, tenantActor, { baseVersion: 1, expectedRev: draft.rev });
}, 60_000);

afterAll(async () => {
  const ids = (
    await platform<{ id: string }>(
      'select id::text as id from platform.rollouts where template_id = $1::uuid',
      [templateId],
    )
  ).map((r) => r.id);
  await platform('delete from platform.alerts where key = any($1::text[])', [
    ids.map((id) => `rollout_paused:${id}`),
  ]);
  await platform('delete from platform.rollout_targets where rollout_id = any($1::uuid[])', [ids]);
  await platform('delete from platform.rollouts where id = any($1::uuid[])', [ids]);
  await platform('delete from platform.job_cursors where name like $1', [`${PREFIX}%`]);
  for (const id of made) await purgeTenant(id);
}, 60_000);

const tick = (id: string) =>
  runRolloutTick({
    budgetMs: 60_000,
    now: NOW,
    clock: () => 0,
    cursorPrefix: PREFIX,
    rolloutIds: [id],
    deps: DEPS,
  });

/** A rollout of version 2 over `tenantIds`, planned, started and ticked until `done`. */
async function finished(tenantIds: string[], waveSizes = [100]): Promise<string> {
  const id = (
    await createRollout(
      { templateId, version: 2, selector: { tenantIds }, waveSizes, observeMinutes: 0 },
      staff,
    )
  ).id;
  expect((await tick(id)).rollouts[id]?.state).toBe('ready');
  await startRollout(id, staff, { now: NOW });
  for (let n = 0; n < 10; n++) {
    const summary = await tick(id);
    expect(summary.errors).toEqual([]);
    if (summary.rollouts[id]?.state === 'done') break;
  }
  const rows = await targets(id);
  expect(rows.map((r) => r.state)).toEqual(tenantIds.map(() => 'applied'));
  expect(await rolloutState(id)).toBe('done');
  return id;
}
const targets = (id: string) =>
  platform<{ tenant_id: string; wave: number; state: string }>(
    `select tenant_id::text as tenant_id, wave, state from platform.rollout_targets
      where rollout_id = $1::uuid order by tenant_id`,
    [id],
  );
const stateOf = async (id: string, tenantId: string) =>
  (await targets(id)).find((t) => t.tenant_id === tenantId)?.state;
const rolloutState = async (id: string) =>
  (
    await platform<{ state: string }>('select state from platform.rollouts where id = $1::uuid', [
      id,
    ])
  )[0]?.state;
const rollbacks = async (tenantId: string) =>
  (await listVersions(getTenantDb(tenantId))).filter((v) => v.source === 'rollback').length;
/** The tenant is back on version 1 of the template, by a rollback. */
async function back(tenantId: string): Promise<void> {
  expect(await getPublished(getTenantDb(tenantId)), tenantId).toMatchObject({
    source: 'rollback',
    pins: [{ templateId, version: 1 }],
  });
}
const sortRefused = (r: RollbackRolloutResult) => ({
  ...r,
  refused: [...r.refused].sort((a, b) => a.tenantId.localeCompare(b.tenantId)),
});

describe('rolling back a rollout', () => {
  it('three tenants rolled back; a later publish not_upgraded, a widened workflow workflow_issues', async () => {
    const everyone = [...plain, later, flowed].sort();
    const id = await finished(everyone);
    // `later` publishes a change of its own after the upgrade.
    const db = getTenantDb(later);
    const open = await getDraft(db);
    const draft = await applyDraftOps(db, tenantActor, {
      expectedRev: open?.rev ?? 0,
      ops: [
        add(newId(), 'field', 'x_note', {
          typeId: T.type,
          name: { en: 'Note' },
          type: 'text',
          order: 20,
        }),
      ] as never,
    });
    const published = await getPublished(db);
    await publish(db, tenantActor, {
      baseVersion: published?.version ?? 0,
      expectedRev: draft.rev,
    });
    const laterVersions = await listVersions(db);
    const flowedVersions = await listVersions(getTenantDb(flowed));

    const result = sortRefused(await rollbackRollout(requestOf(staff.staffId), id));
    expect(result).toEqual({
      rolledBack: 3,
      refused: [
        { tenantId: later, code: 'not_upgraded' },
        { tenantId: flowed, code: 'workflow_issues' },
      ].sort((a, b) => a.tenantId.localeCompare(b.tenantId)),
      left: 0,
    });
    for (const t of plain) {
      await back(t);
      expect(await rollbacks(t)).toBe(1);
      expect(await stateOf(id, t)).toBe('rolled_back');
    }
    expect(await listVersions(db)).toEqual(laterVersions);
    expect(await listVersions(getTenantDb(flowed))).toEqual(flowedVersions);
    expect(await stateOf(id, later)).toBe('applied');
    expect(await stateOf(id, flowed)).toBe('applied');
    expect(await rolloutState(id)).toBe('done');
    // A second call rolls nothing back; the refused tenants are refused again.
    expect(sortRefused(await rollbackRollout(requestOf(staff.staffId), id))).toEqual({
      ...result,
      rolledBack: 0,
    });
  }, 120_000);

  it('the wave and tenantIds filters take only the matching applied targets', async () => {
    const id = await finished(plain, [1, 2]);
    const rows = await targets(id);
    const first = rows.filter((r) => r.wave === 1).map((r) => r.tenant_id);
    const second = rows.filter((r) => r.wave === 2).map((r) => r.tenant_id);
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(2);
    expect(await rollbackRollout(requestOf(staff.staffId), id, { wave: 2 })).toEqual({
      rolledBack: 2,
      refused: [],
      left: 0,
    });
    for (const t of second) expect(await stateOf(id, t)).toBe('rolled_back');
    expect(await stateOf(id, first[0] as string)).toBe('applied');
    // A tenant of the rolled-back wave matches no applied target any more.
    expect(await rollbackRollout(requestOf(staff.staffId), id, { tenantIds: second })).toEqual({
      rolledBack: 0,
      refused: [],
      left: 0,
    });
    expect(await rollbackRollout(requestOf(staff.staffId), id, { tenantIds: first })).toEqual({
      rolledBack: 1,
      refused: [],
      left: 0,
    });
    for (const t of plain) {
      await back(t);
      expect(await stateOf(id, t)).toBe('rolled_back');
    }
  }, 120_000);

  it('two rollbacks at once: one rolls back, the other is rollout_busy; each tenant once', async () => {
    const id = await finished(plain);
    const before = await Promise.all(plain.map(rollbacks));
    const [x, y] = await Promise.allSettled([
      rollbackRollout(requestOf(staff.staffId), id),
      rollbackRollout(requestOf(staff.staffId), id),
    ]);
    const won = [x, y].filter((r) => r.status === 'fulfilled');
    const lost = [x, y].filter((r) => r.status === 'rejected');
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect((won[0] as PromiseFulfilledResult<RollbackRolloutResult>).value).toEqual({
      rolledBack: 3,
      refused: [],
      left: 0,
    });
    expect((lost[0] as PromiseRejectedResult).reason).toEqual(
      expect.objectContaining({ reason: 'rollout_busy' }),
    );
    expect(await Promise.all(plain.map(rollbacks))).toEqual(before.map((n) => n + 1));
    for (const t of plain) await back(t);
    // A second call afterwards: the lease is free and nothing is left.
    expect(await rollbackRollout(requestOf(staff.staffId), id)).toEqual({
      rolledBack: 0,
      refused: [],
      left: 0,
    });
  }, 120_000);

  it('with more matching targets than the maximum, left counts the rest', async () => {
    const id = await finished(plain);
    expect(await rollbackRollout(requestOf(staff.staffId), id, { max: 2 })).toEqual({
      rolledBack: 2,
      refused: [],
      left: 1,
    });
    // By tenant id: the first two went back.
    expect((await targets(id)).map((t) => t.state)).toEqual([
      'rolled_back',
      'rolled_back',
      'applied',
    ]);
    expect(await rollbackRollout(requestOf(staff.staffId), id, { max: 2 })).toEqual({
      rolledBack: 1,
      refused: [],
      left: 0,
    });
    for (const t of plain) await back(t);
  }, 120_000);
});
