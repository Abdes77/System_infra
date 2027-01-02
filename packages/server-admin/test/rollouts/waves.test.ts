// T11ES02 (autobuild/steps/T11E-contract.md sections 4, 5 and 9, design part 11 2.23, Q11.58):
// applying a started rollout wave by wave under the tick's lease, the gate's pause, and the recheck
// that keeps a target from being applied twice. One template of this file's own (two versions,
// published through the template store) and ten tenants pinned to it, made once; every tick passes
// `rolloutIds`, the file's own `cursorPrefix` and no mail settings; every rollout is restricted to
// the file's tenants and closed before the next one is created. Time by the injected `now`: rollouts
// are planned at NOW, before every configuration version written here, except where a test plans
// after an old upgrade on purpose. Everything written is deleted.
import type { DraftOp } from '@erp/config';
import { applyDraftOps, commitVersion, listVersions, publish, rollback } from '@erp/config/server';
import { getTenantDb, type SqlRunner, TenantReachOffError } from '@erp/db';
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
  type RolloutCursor,
  type RolloutTickOptions,
  runRolloutTick,
  startRollout,
} from '../../src/fleet/rollouts/index.ts';
import { recheckApplying } from '../../src/fleet/rollouts/waves.ts';
import { addRolloutStaff } from './staff.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const PREFIX = `t11e_waves_${SUFFIX}`;
const NOW = new Date('2026-12-01T09:00:00.000Z');
const DAY = NOW.toISOString().slice(0, 10);
const staff = { userId: null, staffId: newId(), requestId: 't11e-waves-test' };
const tenantActor = { userId: newId(), staffId: null, requestId: 't11e-waves-test' };
const DEPS = { alert: { env: {} }, queueOf: null } as const;

const TYPE = newId();
const CODE = newId();
const add = (id: string, kind: string, key: string, body: unknown) =>
  ({ op: 'add', object: { id, kind, key, body } }) as DraftOp;
const field = (name: string) => ({ typeId: TYPE, name: { en: name }, type: 'text', order: 10 });

const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

let templateId = '';
const all: string[] = [];
/** Five tenants on version 1; `ordered[0]` is tenant number one (the feature `staff`). */
const ordered: string[] = [];
/** Two tenants the gate test fails. */
const gated: string[] = [];
/** Two tenants upgraded outside the rollout while their targets were `applying`. */
const rechecked: string[] = [];
/** Upgraded to version 2 and rolled back to version 1 before any rollout was planned. */
let rolledBack = '';

async function tenant(list: string[]): Promise<string> {
  const { tenantId } = await createTestTenant();
  all.push(tenantId);
  list.push(tenantId);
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
    templateId = (await createTemplate(conn, staff, { key: `t11e_waves_${SUFFIX}`, name: 'Waves' }))
      .id;
    await saveTemplateDraft(conn, staff, templateId, [
      add(TYPE, 'record_type', 'thing', {
        name: { en: 'Thing' },
        pluralName: { en: 'Things' },
        storage: 'json',
      }),
    ]);
    await publishTemplateVersion(conn, staff, templateId);
    await saveTemplateDraft(conn, staff, templateId, [add(CODE, 'field', 'code', field('Code'))]);
    await publishTemplateVersion(conn, staff, templateId);
  });
  for (let i = 0; i < 5; i++) await tenant(ordered);
  for (let i = 0; i < 2; i++) await tenant(gated);
  for (let i = 0; i < 2; i++) await tenant(rechecked);
  const solo: string[] = [];
  rolledBack = await tenant(solo);
  await platform(
    `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, '{"staff": true}')`,
    [ordered[0]],
  );
  const [upgraded] = await applyUpgrade([rolledBack], { templateId, version: 2 }, staff);
  expect(upgraded?.ok).toBe(true);
  await rollback(getTenantDb(rolledBack), staff, { toVersion: 1 });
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
  await platform('delete from platform.usage_daily where tenant_id = any($1::uuid[])', [all]);
  await platform('delete from platform.tenant_overrides where tenant_id = any($1::uuid[])', [all]);
  for (const id of all) await purgeTenant(id);
}, 30_000);

const create = async (tenantIds: string[], input: { waveSizes?: number[] } = {}) =>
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
/** Plans the rollout with one tick and starts it. */
async function planAndStart(id: string, now = NOW): Promise<void> {
  const planned = await tick(id, { now });
  expect(planned.rollouts[id]?.state).toBe('ready');
  await startRollout(id, staff, { now });
}
const targets = (id: string) =>
  platform<{
    tenant_id: string;
    state: string;
    wave: number | null;
    config_version: number | null;
    applied_at: Date | null;
    errors_at_apply: string | null;
    error_code: string | null;
    error_message: string | null;
  }>(
    `select tenant_id::text as tenant_id, state, wave, config_version, applied_at,
            errors_at_apply::text as errors_at_apply, error_code, error_message
       from platform.rollout_targets where rollout_id = $1::uuid order by tenant_id`,
    [id],
  );
const rolloutRow = async (id: string) =>
  (
    await platform<{
      state: string;
      current_wave: number | null;
      pause_reason: string | null;
      finished_at: Date | null;
      lease_until: Date | null;
      cursor: RolloutCursor;
    }>(
      `select state, current_wave, pause_reason, finished_at, lease_until, cursor
         from platform.rollouts where id = $1::uuid`,
      [id],
    )
  )[0];
const upgrades = async (tenantId: string) =>
  (await listVersions(getTenantDb(tenantId))).filter((v) => v.source === 'upgrade');
const refuse: typeof applyUpgrade = async (tenantIds) =>
  tenantIds.map((tenantId) => ({
    tenantId,
    ok: false as const,
    code: 'CONFLICT',
    message: 'refused for the test',
  }));

describe('applying a rollout wave by wave', () => {
  it('runs to done in order: wave 0 (tenant one) first, each tenant upgraded once', async () => {
    const id = await create(ordered, { waveSizes: [2] });
    await platform(
      `insert into platform.usage_daily (tenant_id, day, metric, value)
       values ($1::uuid, $2::date, 'api_errors', 3)`,
      [ordered[1], DAY],
    );
    await planAndStart(id);
    const events: string[] = [];
    const apply: typeof applyUpgrade = async (tenantIds, target, actor) => {
      expect(actor).toEqual({ userId: null, staffId: staff.staffId, requestId: `rollout:${id}` });
      events.push(`start:${tenantIds[0]}`);
      const out = await applyUpgrade(tenantIds, target, actor);
      events.push(`end:${tenantIds[0]}`);
      return out;
    };
    const summary = await tick(id, { deps: { ...DEPS, apply } });
    expect(summary.errors).toEqual([]);
    expect(summary.rollouts[id]).toEqual({
      state: 'done',
      planned: 0,
      applied: 5,
      failed: 0,
      gate: 'ok',
    });

    const rest = ordered.slice(1).sort();
    const waveOf = new Map<string, number>([
      [ordered[0] as string, 0],
      ...rest.slice(0, 2).map((t) => [t, 1] as [string, number]),
      ...rest.slice(2).map((t) => [t, 2] as [string, number]),
    ]);
    // Every apply of a wave ended before the first of the next wave started.
    for (const [n, event] of events.entries()) {
      if (!event.startsWith('start:')) continue;
      const wave = waveOf.get(event.slice(6)) ?? -1;
      const earlier = events.slice(0, n).filter((e) => e.startsWith('start:'));
      for (const e of earlier) expect(waveOf.get(e.slice(6))).toBeLessThanOrEqual(wave);
      for (const [tenantId, w] of waveOf) {
        if (w < wave) expect(events.indexOf(`end:${tenantId}`)).toBeLessThan(n);
      }
    }
    expect(events[0]).toBe(`start:${ordered[0]}`);
    expect(events.filter((e) => e.startsWith('start:'))).toHaveLength(5);

    const rows = await targets(id);
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      const versions = await upgrades(row.tenant_id);
      expect(versions).toHaveLength(1);
      expect(row).toMatchObject({
        state: 'applied',
        wave: waveOf.get(row.tenant_id),
        config_version: versions[0]?.version,
        applied_at: NOW,
        errors_at_apply: row.tenant_id === ordered[1] ? '3' : '0',
        error_code: null,
      });
    }
    const after = await rolloutRow(id);
    expect(after).toMatchObject({ state: 'done', finished_at: NOW, lease_until: null });
    expect(Object.keys(after?.cursor.waves ?? {}).sort()).toEqual(['0', '1', '2']);
    for (const wave of ['0', '1', '2']) {
      expect(after?.cursor.waves?.[wave]).toEqual({
        doneAt: NOW.toISOString(),
        gate: { ok: true, reasons: [], at: NOW.toISOString(), unchecked: ['job_failures'] },
      });
    }
    expect(after?.cursor.actor).toBe(staff.staffId);
  });

  it("the gate's pause stops before the next wave and raises rollout_paused", async () => {
    const id = await create(gated, { waveSizes: [1] });
    await planAndStart(id);
    const [first, second] = [...gated].sort();
    const apply = vi.fn(refuse);
    const summary = await tick(id, { deps: { ...DEPS, apply } });
    expect(summary.errors).toEqual([]);
    expect(summary.rollouts[id]).toEqual({
      state: 'paused',
      planned: 0,
      applied: 0,
      failed: 1,
      gate: 'wave_failures',
    });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0]?.[0]).toEqual([first]);
    expect((await targets(id)).map((t) => [t.tenant_id, t.wave, t.state, t.error_code])).toEqual([
      [first, 1, 'failed', 'CONFLICT'],
      [second, 2, 'planned', null],
    ]);
    expect((await targets(id))[0]?.error_message).toBe('refused for the test');
    const paused = await rolloutRow(id);
    expect(paused).toMatchObject({
      state: 'paused',
      pause_reason: 'wave_failures',
      current_wave: 1,
    });
    expect(paused?.cursor.waves?.['1']?.gate).toEqual({
      ok: false,
      reasons: ['wave_failures'],
      at: NOW.toISOString(),
      unchecked: ['job_failures'],
    });
    const alerts = await platform<{ params: Record<string, unknown>; severity: string }>(
      'select params, severity from platform.alerts where key = $1 and resolved_at is null',
      [`rollout_paused:${id}`],
    );
    expect(alerts).toEqual([
      { params: { rolloutId: id, reason: 'wave_failures', wave: 1 }, severity: 'warning' },
    ]);
    // Paused without an applying target: the next tick does not take it up.
    const again = await tick(id, { deps: { ...DEPS, apply } });
    expect(again.rollouts).toEqual({});
    expect(apply).toHaveBeenCalledTimes(1);
    await cancelRollout(id, staff, { now: NOW });
  });

  it('the gate waits while the queue of a database of the wave is not reached from here (T12H)', async () => {
    const solo: string[] = [];
    const id = await create([await tenant(solo)]);
    await planAndStart(id);
    const off = () => Promise.reject(new TenantReachOffError('b', 'no credential'));
    const waits = await tick(id, { deps: { ...DEPS, queueOf: off } });
    // No error and no pause: the upgrade is made, and another host may ask for the failures.
    expect(waits.errors).toEqual([]);
    expect(waits.unreached).toEqual(['b']);
    expect(waits.rollouts[id]).toMatchObject({ state: 'running', applied: 1 });
    expect(waits.rollouts[id]).not.toHaveProperty('gate');
    const goesOn = await tick(id);
    expect(goesOn).not.toHaveProperty('unreached');
    expect(goesOn.rollouts[id]).toMatchObject({ state: 'done', gate: 'ok' });
  });

  it('the recheck of targets left applying under a lapsed lease marks them applied and writes no second version', async () => {
    const id = await create(rechecked);
    await planAndStart(id);
    const [byUpgrade, byPins] = [...rechecked].sort() as [string, string];
    // Upgraded outside the rollout while their targets were applying (a cut-off tick).
    const [a] = await applyUpgrade([byUpgrade], { templateId, version: 2 }, staff);
    const [b] = await applyUpgrade([byPins], { templateId, version: 2 }, staff);
    expect(a?.ok && b?.ok).toBe(true);
    // `byPins`: its upgrade counts as before planning, and a later publish of the tenant's own
    // change is its published version, pinned at the target.
    const db = getTenantDb(byPins);
    const draft = await applyDraftOps(db, tenantActor, {
      expectedRev: 0,
      ops: [{ op: 'update', id: CODE, body: field('Our code') }],
    });
    const published = await publish(db, tenantActor, {
      baseVersion: (await upgrades(byPins))[0]?.version ?? 0,
      expectedRev: draft.rev,
    });
    await platform(`update platform.rollout_targets set state = 'applying' where rollout_id = $1`, [
      id,
    ]);
    await platform(
      `update platform.rollout_targets set planned_at = '2030-01-01T00:00:00Z'
        where rollout_id = $1::uuid and tenant_id = $2::uuid`,
      [id, byPins],
    );
    await platform(
      `update platform.rollouts
          set lease_until = $2::timestamptz, cursor = jsonb_set(cursor, '{holder}', to_jsonb($3::text))
        where id = $1::uuid`,
      [id, new Date(NOW.getTime() - 1_000).toISOString(), newId()],
    );
    const apply = vi.fn(applyUpgrade);
    const summary = await tick(id, { deps: { ...DEPS, apply } });
    expect(summary.errors).toEqual([]);
    expect(apply).not.toHaveBeenCalled();
    expect(summary.rollouts[id]).toMatchObject({ state: 'done', applied: 2, failed: 0 });
    const upgradeA = await upgrades(byUpgrade);
    expect(upgradeA).toHaveLength(1);
    expect(await upgrades(byPins)).toHaveLength(1);
    expect(published.version).toBeGreaterThan(upgradeA[0]?.version ?? 0);
    expect((await targets(id)).map((t) => [t.tenant_id, t.state, t.config_version])).toEqual([
      [byUpgrade, 'applied', upgradeA[0]?.version],
      [byPins, 'applied', published.version],
    ]);
  });

  it('an upgrade rolled back before planning does not count: a failed apply ends failed', async () => {
    // Planned after the old upgrade was written (its target's `planned_at` is later).
    const later = new Date(Date.now() + 1_000);
    const before = await upgrades(rolledBack);
    expect(before).toHaveLength(1);
    expect(before[0]?.pins).toEqual([{ templateId, version: 2 }]);
    const id = await create([rolledBack]);
    await planAndStart(id, later);
    const summary = await tick(id, { now: later, deps: { ...DEPS, apply: refuse } });
    expect(summary.errors).toEqual([]);
    expect(summary.rollouts[id]).toMatchObject({ applied: 0, failed: 1 });
    expect((await targets(id)).map((t) => [t.state, t.error_code, t.config_version])).toEqual([
      ['failed', 'CONFLICT', null],
    ]);
    expect(await upgrades(rolledBack)).toEqual(before);
    await cancelRollout(id, staff, { now: later });
  });

  it('keeps the words of an error with a known code only: any other may quote what the customer wrote', async () => {
    const words = `invalid input "${newId()} Street 5"`;
    const failing =
      (code: string): typeof applyUpgrade =>
      async (ids) =>
        ids.map((tenantId) => ({ tenantId, ok: false as const, code, message: words }));
    for (const [code, message] of [
      ['ERROR', null],
      ['VALIDATION', words],
    ] as const) {
      const id = await create([rolledBack]);
      const later = new Date(Date.now() + 1_000);
      await planAndStart(id, later);
      await tick(id, { now: later, deps: { ...DEPS, apply: failing(code) } });
      expect((await targets(id)).map((t) => [t.state, t.error_code, t.error_message])).toEqual([
        ['failed', code, message],
      ]);
      await cancelRollout(id, staff, { now: later });
    }
  });

  it('a tick that lost its rollout while it applied writes no target: applied, failed and put back', async () => {
    const later = new Date(Date.now() + 1_000);
    const lose = (id: string) =>
      platform(
        `update platform.rollouts set cursor = jsonb_set(cursor, '{holder}', '"somebody-else"')
          where id = $1::uuid`,
        [id],
      );
    const wins: typeof applyUpgrade = async (ids) =>
      ids.map((tenantId) => ({
        tenantId,
        ok: true as const,
        version: 99,
        plan: { items: [], issues: [] } as never,
      }));
    for (const outcome of [wins, refuse]) {
      const id = await create([rolledBack]);
      await planAndStart(id, later);
      const summary = await tick(id, {
        now: later,
        deps: {
          ...DEPS,
          apply: async (...args) => {
            await lose(id);
            return outcome(...args);
          },
        },
      });
      expect(summary.rollouts[id] ?? { applied: 0, failed: 0 }).toMatchObject({
        applied: 0,
        failed: 0,
      });
      const left = await targets(id);
      expect(left.map((t) => [t.state, t.error_code, t.config_version])).toEqual([
        ['applying', null, null],
      ]);
      // The recheck of a holder that is none puts nothing back either.
      const report = { applied: 0, failed: 0, stoppedForBudget: false };
      const ctx = { now: later, holder: newId(), left: () => 60_000, minLeftMs: 0, deps: DEPS };
      await recheckApplying({ id, templateId, targetVersion: 2 }, ctx, report);
      expect((await targets(id)).map((t) => t.state)).toEqual(['applying']);
      await platform(
        `update platform.rollouts set lease_until = null, cursor = cursor - 'holder' where id = $1::uuid`,
        [id],
      );
      await cancelRollout(id, staff, { now: later });
    }
  });
});
