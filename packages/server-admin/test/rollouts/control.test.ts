// T11ES02 (autobuild/steps/T11E-contract.md sections 2, 4 and 9, design part 11 2.23, Q11.60):
// staff control of a rollout: start, pause, resume and cancel, each one statement with its
// conflict code; a pause or cancel takes effect before the tick's next batch; a resume after a gate
// pause goes on to the next wave; a paused or cancelled rollout with an `applying` target is
// rechecked and nothing new is applied. One template of this file's own and two tenants pinned to
// it, made once; where only the control matters, targets are written directly (tenant ids of no
// tenant, applied through an `apply` seam that writes nothing). Every tick passes `rolloutIds`,
// the file's own `cursorPrefix` and no mail settings; each rollout is closed before the next one
// is created. Everything written is deleted.
import { ConfigConflictError, type DraftOp } from '@erp/config';
import { commitVersion, listVersions } from '@erp/config/server';
import { getTenantDb, type SqlRunner, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import { applyUpgrade } from '../../src/config/upgrade.ts';
import {
  cancelRollout,
  createRollout,
  pauseRollout,
  ROLLOUT_PAUSE_REASON_MAX,
  type RolloutCursor,
  RolloutNotFoundError,
  type RolloutTickOptions,
  resumeRollout,
  runRolloutTick,
  startRollout,
} from '../../src/fleet/rollouts/index.ts';
import { addRolloutStaff } from './staff.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const PREFIX = `t11e_control_${SUFFIX}`;
const NOW = new Date('2026-12-02T09:00:00.000Z');
const staff = { userId: null, staffId: newId(), requestId: 't11e-control-test' };
const other = { userId: null, staffId: newId(), requestId: 't11e-control-test' };
const third = { userId: null, staffId: newId(), requestId: 't11e-control-test' };
const DEPS = { alert: { env: {} }, queueOf: null } as const;

const add = (id: string, kind: string, key: string, body: unknown) =>
  ({ op: 'add', object: { id, kind, key, body } }) as DraftOp;
const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

let templateId = '';
/** Two tenants on version 1. */
const tenants: string[] = [];

beforeAll(async () => {
  await addRolloutStaff(staff.staffId);
  await addRolloutStaff(other.staffId);
  await addRolloutStaff(third.staffId);
  await withConn('admin', 'platform', async (conn: SqlRunner) => {
    templateId = (
      await createTemplate(conn, staff, { key: `t11e_control_${SUFFIX}`, name: 'Control' })
    ).id;
    const type = newId();
    await saveTemplateDraft(conn, staff, templateId, [
      add(type, 'record_type', 'thing', {
        name: { en: 'Thing' },
        pluralName: { en: 'Things' },
        storage: 'json',
      }),
    ]);
    await publishTemplateVersion(conn, staff, templateId);
    await saveTemplateDraft(conn, staff, templateId, [
      add(newId(), 'field', 'code', {
        typeId: type,
        name: { en: 'Code' },
        type: 'text',
        order: 10,
      }),
    ]);
    await publishTemplateVersion(conn, staff, templateId);
  });
  for (let i = 0; i < 2; i++) {
    const { tenantId } = await createTestTenant();
    tenants.push(tenantId);
    await commitVersion(getTenantDb(tenantId), staff, {
      source: 'provision',
      expectedVersion: null,
      pins: [{ templateId, version: 1 }],
      doc: { schemaVersion: 1, objects: [] },
    });
  }
  tenants.sort();
}, 30_000);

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
  for (const id of tenants) await purgeTenant(id);
}, 30_000);

const create = async (tenantIds: string[] = tenants, input: { waveSizes?: number[] } = {}) =>
  (
    await createRollout(
      { templateId, version: 2, selector: { tenantIds }, observeMinutes: 0, ...input },
      staff,
    )
  ).id;
const tick = (id: string, opts: Partial<RolloutTickOptions> = {}) =>
  runRolloutTick({
    budgetMs: 60_000,
    now: NOW,
    clock: () => 0,
    cursorPrefix: PREFIX,
    rolloutIds: [id],
    deps: DEPS,
    ...opts,
  });
const conflict = (reason: string) => expect.objectContaining({ reason });
const rolloutRow = async (id: string) =>
  (
    await platform<{
      state: string;
      current_wave: number | null;
      pause_reason: string | null;
      started_at: Date | null;
      finished_at: Date | null;
      wave_done_at: Date | null;
      cursor: RolloutCursor;
    }>(
      `select state, current_wave, pause_reason, started_at, finished_at, wave_done_at, cursor
         from platform.rollouts where id = $1::uuid`,
      [id],
    )
  )[0];
const targetStates = async (id: string) =>
  (
    await platform<{ tenant_id: string; state: string; config_version: number | null }>(
      `select tenant_id::text as tenant_id, state, config_version
         from platform.rollout_targets where rollout_id = $1::uuid order by tenant_id`,
      [id],
    )
  ).map((t) => [t.tenant_id, t.state, t.config_version]);

/** A `ready` rollout whose `planned` targets are written directly: `count` ids of no tenant. */
async function readyWith(count: number): Promise<{ id: string; ids: string[] }> {
  const id = await create();
  const ids = Array.from({ length: count }, () => newId()).sort();
  await platform(
    `insert into platform.rollout_targets (rollout_id, tenant_id, wave, state, from_version, planned_at)
     select $1::uuid, t, 1, 'planned', 1, $3::timestamptz from unnest($2::uuid[]) as t`,
    [id, ids, NOW.toISOString()],
  );
  await platform(
    `update platform.rollouts set state = 'ready', planned_at = $2::timestamptz where id = $1::uuid`,
    [id, NOW.toISOString()],
  );
  return { id, ids };
}
/** An apply seam that writes nothing and answers `ok` with version 7. */
const fakeOk: typeof applyUpgrade = async (tenantIds, target) =>
  tenantIds.map((tenantId) => ({
    tenantId,
    ok: true as const,
    version: 7,
    plan: { from: target, items: [], issues: [] } as never,
  }));
const refuse: typeof applyUpgrade = async (tenantIds) =>
  tenantIds.map((tenantId) => ({
    tenantId,
    ok: false as const,
    code: 'CONFLICT',
    message: 'refused for the test',
  }));

describe('rollout control', () => {
  it('every transition, and every refused one with its code', async () => {
    const id = await create();
    // planning
    await expect(startRollout(id, staff)).rejects.toEqual(conflict('not_ready'));
    await expect(pauseRollout(id, staff)).rejects.toEqual(conflict('not_running'));
    await expect(resumeRollout(id, staff)).rejects.toEqual(conflict('not_paused'));
    await expect(startRollout(id, staff)).rejects.toBeInstanceOf(ConfigConflictError);
    expect((await tick(id)).rollouts[id]?.state).toBe('ready');
    // ready
    await expect(pauseRollout(id, staff)).rejects.toEqual(conflict('not_running'));
    await expect(resumeRollout(id, staff)).rejects.toEqual(conflict('not_paused'));
    // Two starts at once: one wins, the other answers not_ready.
    const [x, y] = await Promise.allSettled([
      startRollout(id, staff, { now: NOW }),
      startRollout(id, other, { now: NOW }),
    ]);
    const won = [x, y].filter((r) => r.status === 'fulfilled');
    const lost = [x, y].filter((r) => r.status === 'rejected');
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect((lost[0] as PromiseRejectedResult).reason).toEqual(conflict('not_ready'));
    const winner = x.status === 'fulfilled' ? staff : other;
    const started = (won[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof startRollout>>>)
      .value;
    expect(started).toMatchObject({ id, state: 'running', currentWave: 1 });
    expect(started.startedAt).toBe(NOW.toISOString());
    expect((await rolloutRow(id))?.cursor.actor).toBe(winner.staffId);
    // running
    await expect(startRollout(id, staff)).rejects.toEqual(conflict('not_ready'));
    await expect(resumeRollout(id, staff)).rejects.toEqual(conflict('not_paused'));
    const paused = await pauseRollout(id, other, `  ${'x'.repeat(300)}  `);
    expect(paused.state).toBe('paused');
    expect(paused.pauseReason).toBe('x'.repeat(ROLLOUT_PAUSE_REASON_MAX));
    // paused
    await expect(pauseRollout(id, staff)).rejects.toEqual(conflict('not_running'));
    await expect(startRollout(id, staff)).rejects.toEqual(conflict('not_ready'));
    const resumed = await resumeRollout(id, third);
    expect(resumed).toMatchObject({ state: 'running', pauseReason: null, currentWave: 1 });
    expect((await rolloutRow(id))?.cursor.actor).toBe(third.staffId);
    expect((await pauseRollout(id, staff, '   ')).pauseReason).toBe('staff');
    expect((await resumeRollout(id, staff)).pauseReason).toBeNull();
    // cancelled: planned targets stay planned
    const cancelled = await cancelRollout(id, staff, { now: NOW });
    expect(cancelled).toMatchObject({ state: 'cancelled', finishedAt: NOW.toISOString() });
    expect((await targetStates(id)).map((t) => t[1])).toEqual(['planned', 'planned']);
    await expect(cancelRollout(id, staff)).rejects.toEqual(conflict('not_open'));
    await expect(startRollout(id, staff)).rejects.toEqual(conflict('not_ready'));
    await expect(pauseRollout(id, staff)).rejects.toEqual(conflict('not_running'));
    await expect(resumeRollout(id, staff)).rejects.toEqual(conflict('not_paused'));
    // Unknown ids and bad actors.
    for (const unknown of [newId(), 'not-a-uuid']) {
      await expect(startRollout(unknown, staff)).rejects.toBeInstanceOf(RolloutNotFoundError);
      await expect(pauseRollout(unknown, staff)).rejects.toBeInstanceOf(RolloutNotFoundError);
      await expect(resumeRollout(unknown, staff)).rejects.toBeInstanceOf(RolloutNotFoundError);
      await expect(cancelRollout(unknown, staff)).rejects.toBeInstanceOf(RolloutNotFoundError);
    }
    const noStaff = { userId: newId(), staffId: null, requestId: 'x' };
    await expect(cancelRollout(id, noStaff)).rejects.toBeInstanceOf(ValidationError);

    // An empty rollout (nothing below version 1) and a done one are not open.
    const empty = (
      await createRollout({ templateId, version: 1, selector: { tenantIds: tenants } }, staff)
    ).id;
    expect((await tick(empty)).rollouts[empty]?.state).toBe('empty');
    await expect(cancelRollout(empty, staff)).rejects.toEqual(conflict('not_open'));
    await expect(startRollout(empty, staff)).rejects.toEqual(conflict('not_ready'));
  });

  it('a pause takes effect before the next batch; the batch in flight finishes', async () => {
    const { id, ids } = await readyWith(6);
    await startRollout(id, staff, { now: NOW });
    let paused = false;
    const apply = vi.fn<typeof applyUpgrade>(async (tenantIds, target, actor) => {
      if (!paused) {
        paused = true;
        await pauseRollout(id, other);
      }
      return fakeOk(tenantIds, target, actor);
    });
    const summary = await tick(id, { deps: { ...DEPS, apply } });
    expect(summary.errors).toEqual([]);
    expect(summary.rollouts[id]).toMatchObject({ state: 'paused', applied: 4, failed: 0 });
    expect(apply).toHaveBeenCalledTimes(4);
    expect(await targetStates(id)).toEqual([
      ...ids.slice(0, 4).map((t) => [t, 'applied', 7]),
      ...ids.slice(4).map((t) => [t, 'planned', null]),
    ]);
    expect(await rolloutRow(id)).toMatchObject({ state: 'paused', pause_reason: 'staff' });
    await cancelRollout(id, staff);
  });

  it('a cancel leaves the planned targets as they are', async () => {
    const { id, ids } = await readyWith(6);
    await startRollout(id, staff, { now: NOW });
    let cancelled = false;
    const apply = vi.fn<typeof applyUpgrade>(async (tenantIds, target, actor) => {
      if (!cancelled) {
        cancelled = true;
        await cancelRollout(id, other, { now: NOW });
      }
      return fakeOk(tenantIds, target, actor);
    });
    const summary = await tick(id, { deps: { ...DEPS, apply } });
    expect(summary.rollouts[id]).toMatchObject({ state: 'cancelled', applied: 4 });
    expect(apply).toHaveBeenCalledTimes(4);
    const after = [
      ...ids.slice(0, 4).map((t) => [t, 'applied', 7]),
      ...ids.slice(4).map((t) => [t, 'planned', null]),
    ];
    expect(await targetStates(id)).toEqual(after);
    // Nothing applying: the next tick does not take the cancelled rollout up.
    expect((await tick(id, { deps: { ...DEPS, apply } })).rollouts).toEqual({});
    expect(apply).toHaveBeenCalledTimes(4);
    expect(await targetStates(id)).toEqual(after);
  });

  it('a resume after a gate pause overrides that gate and goes on to the next wave', async () => {
    const id = await create(tenants, { waveSizes: [1] });
    expect((await tick(id)).rollouts[id]?.state).toBe('ready');
    await startRollout(id, staff, { now: NOW });
    const [first, second] = tenants as [string, string];
    const gated = await tick(id, { deps: { ...DEPS, apply: refuse } });
    expect(gated.rollouts[id]).toMatchObject({ state: 'paused', failed: 1, gate: 'wave_failures' });
    const open = () =>
      platform('select 1 from platform.alerts where key = $1 and resolved_at is null', [
        `rollout_paused:${id}`,
      ]);
    expect(await open()).toHaveLength(1);

    const resumed = await resumeRollout(id, other);
    expect(resumed).toMatchObject({
      state: 'running',
      pauseReason: null,
      currentWave: 2,
      waveDoneAt: null,
    });
    const row = await rolloutRow(id);
    expect(row?.cursor.actor).toBe(other.staffId);
    expect(row?.cursor.waves?.['1']?.gate).toMatchObject({
      ok: false,
      reasons: ['wave_failures'],
      overriddenBy: other.staffId,
    });
    // The next minute: the alert resolves, wave 2 is applied as the staff member who resumed.
    const apply = vi.fn<typeof applyUpgrade>(async (tenantIds, target, actor) => {
      expect(actor.staffId).toBe(other.staffId);
      return fakeOk(tenantIds, target, actor);
    });
    const later = new Date(NOW.getTime() + 60_000);
    const summary = await tick(id, { now: later, deps: { ...DEPS, apply } });
    expect(summary.errors).toEqual([]);
    expect(summary.rollouts[id]).toMatchObject({ state: 'done', applied: 1, gate: 'ok' });
    expect(apply.mock.calls.map((c) => c[0])).toEqual([[second]]);
    expect(await targetStates(id)).toEqual([
      [first, 'failed', null],
      [second, 'applied', 7],
    ]);
    expect(await open()).toHaveLength(0);
    expect((await rolloutRow(id))?.cursor.waves?.['1']?.gate?.overriddenBy).toBe(other.staffId);
  });

  it('a resume after a gate pause of the last wave finishes without gating it again', async () => {
    const id = await create([tenants[0] as string]);
    expect((await tick(id)).rollouts[id]?.state).toBe('ready');
    await startRollout(id, staff, { now: NOW });
    expect((await tick(id, { deps: { ...DEPS, apply: refuse } })).rollouts[id]).toMatchObject({
      state: 'paused',
      gate: 'wave_failures',
    });
    expect(await resumeRollout(id, other)).toMatchObject({ state: 'running', currentWave: 1 });
    const apply = vi.fn(fakeOk);
    const summary = await tick(id, { deps: { ...DEPS, apply } });
    expect(summary.rollouts[id]).toMatchObject({ state: 'done', applied: 0, gate: 'ok' });
    expect(apply).not.toHaveBeenCalled();
    expect(await rolloutRow(id)).toMatchObject({ state: 'done', finished_at: NOW });
  });

  it('a paused and a cancelled rollout with an applying target are rechecked; nothing new is applied', async () => {
    const [first, second] = tenants as [string, string];
    const apply = vi.fn(applyUpgrade);
    // Paused, its target applying without an upgrade: back to planned.
    const pausedId = await create([first]);
    expect((await tick(pausedId)).rollouts[pausedId]?.state).toBe('ready');
    await startRollout(pausedId, staff, { now: NOW });
    await platform(
      `update platform.rollout_targets set state = 'applying' where rollout_id = $1::uuid`,
      [pausedId],
    );
    await pauseRollout(pausedId, staff);
    const paused = await tick(pausedId, { deps: { ...DEPS, apply } });
    expect(paused.errors).toEqual([]);
    expect(paused.rollouts[pausedId]).toMatchObject({ state: 'paused', applied: 0, failed: 0 });
    expect(await targetStates(pausedId)).toEqual([[first, 'planned', null]]);
    await cancelRollout(pausedId, staff);

    // Cancelled, its target applying with the upgrade written: applied with that version; another
    // target still planned stays planned.
    const cancelledId = await create([second]);
    expect((await tick(cancelledId)).rollouts[cancelledId]?.state).toBe('ready');
    const extra = newId();
    await platform(
      `insert into platform.rollout_targets (rollout_id, tenant_id, wave, state, from_version, planned_at)
       values ($1::uuid, $2::uuid, 1, 'planned', 1, $3::timestamptz)`,
      [cancelledId, extra, NOW.toISOString()],
    );
    await startRollout(cancelledId, staff, { now: NOW });
    await platform(
      `update platform.rollout_targets set state = 'applying'
        where rollout_id = $1::uuid and tenant_id = $2::uuid`,
      [cancelledId, second],
    );
    const [written] = await applyUpgrade([second], { templateId, version: 2 }, staff);
    expect(written?.ok).toBe(true);
    await cancelRollout(cancelledId, staff);
    const cancelled = await tick(cancelledId, { deps: { ...DEPS, apply } });
    expect(cancelled.errors).toEqual([]);
    expect(cancelled.rollouts[cancelledId]).toMatchObject({ state: 'cancelled', applied: 1 });
    const versions = (await listVersions(getTenantDb(second))).filter(
      (v) => v.source === 'upgrade',
    );
    expect(versions).toHaveLength(1);
    expect(await targetStates(cancelledId)).toEqual(
      [
        [second, 'applied', versions[0]?.version],
        [extra, 'planned', null],
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    );
    expect(apply).not.toHaveBeenCalled();
    // Nothing applying any more: neither is taken up again.
    expect((await tick(cancelledId, { deps: { ...DEPS, apply } })).rollouts).toEqual({});
  });
});
