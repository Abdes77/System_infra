// T11ES02 (autobuild/steps/T11E-contract.md sections 4, 5 and 9, Q11.58): a target is applied at
// most once, also with two processes ticking and after a tick that was cut off. Two ticks at once
// (`Promise.all`); a tick that takes the lease over while the first is still applying (the first
// one's later writes write nothing, and its late apply is refused by the store); a tick whose
// `apply` throws after the first upgrade of a batch, then a tick after it; and a tenant whose
// configuration changed after planning fails with a code while the others go on.
//
// A slow test (`*.slow.test.ts`): it runs only with ERP_SLOW_TESTS=1 (vitest.config.ts). One
// template and twenty tenants of this file's own, made once; every tick passes `rolloutIds`, the
// file's own `cursorPrefix` and no mail settings, every rollout is restricted to the file's
// tenants and closed before the next one is created. Everything written is deleted afterwards.
import type { DraftOp } from '@erp/config';
import { applyDraftOps, commitVersion, listVersions, publish } from '@erp/config/server';
import { getTenantDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import { applyUpgrade } from '../../src/config/upgrade.ts';
import {
  cancelRollout,
  createRollout,
  ROLLOUT_LEASE_EXTRA_MS,
  type RolloutTickOptions,
  runRolloutTick,
  startRollout,
} from '../../src/fleet/rollouts/index.ts';
import { addRolloutStaff } from './staff.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const PREFIX = `t11e_wvs_${SUFFIX}`;
const NOW = new Date('2026-12-03T09:00:00.000Z');
const BUDGET = 60_000;
const staff = { userId: null, staffId: newId(), requestId: 't11e-waves-slow-test' };
const tenantActor = { userId: newId(), staffId: null, requestId: 't11e-waves-slow-test' };
const DEPS = { alert: { env: {} }, queueOf: null } as const;

const TYPE = newId();
/** The field `code` of version 1; version 2 removes it and adds another field `code`. */
const OLD_CODE = newId();
const NEW_CODE = newId();
const add = (id: string, kind: string, key: string, body: unknown) =>
  ({ op: 'add', object: { id, kind, key, body } }) as DraftOp;
const field = (name: string) => ({ typeId: TYPE, name: { en: name }, type: 'text', order: 10 });
const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

let templateId = '';
const all: string[] = [];
const together: string[] = [];
const takenOver: string[] = [];
const cutOff: string[] = [];
const failing: string[] = [];

async function tenants(list: string[], count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    const { tenantId } = await createTestTenant();
    all.push(tenantId);
    list.push(tenantId);
    await commitVersion(getTenantDb(tenantId), staff, {
      source: 'provision',
      expectedVersion: null,
      pins: [{ templateId, version: 1 }],
      doc: { schemaVersion: 1, objects: [] },
    });
  }
  list.sort();
}

beforeAll(async () => {
  await addRolloutStaff(staff.staffId);
  await withConn('admin', 'platform', async (conn: SqlRunner) => {
    templateId = (await createTemplate(conn, staff, { key: `t11e_wvs_${SUFFIX}`, name: 'Slow' }))
      .id;
    await saveTemplateDraft(conn, staff, templateId, [
      add(TYPE, 'record_type', 'thing', {
        name: { en: 'Thing' },
        pluralName: { en: 'Things' },
        storage: 'json',
      }),
      add(OLD_CODE, 'field', 'code', field('Code')),
    ]);
    await publishTemplateVersion(conn, staff, templateId);
    await saveTemplateDraft(conn, staff, templateId, [
      { op: 'remove', id: OLD_CODE },
      add(NEW_CODE, 'field', 'code', field('Code')),
    ]);
    await publishTemplateVersion(conn, staff, templateId);
  });
  await tenants(together, 6);
  await tenants(takenOver, 4);
  await tenants(cutOff, 6);
  await tenants(failing, 4);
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
  for (const id of all) await purgeTenant(id);
}, 60_000);

const at = (ms: number) => new Date(NOW.getTime() + ms);
const tick = (id: string, opts: Partial<RolloutTickOptions> = {}) =>
  runRolloutTick({
    budgetMs: BUDGET,
    now: NOW,
    clock: () => 0,
    cursorPrefix: PREFIX,
    rolloutIds: [id],
    deps: DEPS,
    ...opts,
  });
/** A rollout of version 2 over `tenantIds` in one wave, planned and started. */
async function started(tenantIds: string[]): Promise<string> {
  const id = (
    await createRollout(
      { templateId, version: 2, selector: { tenantIds }, waveSizes: [100], observeMinutes: 0 },
      staff,
    )
  ).id;
  expect((await tick(id)).rollouts[id]?.state).toBe('ready');
  await startRollout(id, staff, { now: NOW });
  return id;
}
const targets = (id: string) =>
  platform<{
    tenant_id: string;
    state: string;
    config_version: number | null;
    error_code: string | null;
  }>(
    `select tenant_id::text as tenant_id, state, config_version, error_code
       from platform.rollout_targets where rollout_id = $1::uuid order by tenant_id`,
    [id],
  );
const upgrades = async (tenantId: string) =>
  (await listVersions(getTenantDb(tenantId))).filter((v) => v.source === 'upgrade');

/** Every tenant has exactly one upgrade version, and its target is applied with it. */
async function appliedOnce(id: string, tenantIds: string[]): Promise<void> {
  const rows = await targets(id);
  expect(rows.map((r) => r.tenant_id)).toEqual(tenantIds);
  for (const row of rows) {
    const versions = await upgrades(row.tenant_id);
    expect(versions, row.tenant_id).toHaveLength(1);
    expect(row).toMatchObject({ state: 'applied', config_version: versions[0]?.version });
  }
}

describe('a target is applied at most once', () => {
  it('two ticks at once: one leases the rollout, every tenant is upgraded once', async () => {
    const id = await started(together);
    const [a, b] = await Promise.all([tick(id), tick(id)]);
    const leased = [a, b].filter((s) => s.rollouts[id] !== undefined);
    expect(leased).toHaveLength(1);
    expect(leased[0]?.rollouts[id]).toMatchObject({ state: 'done', applied: together.length });
    expect([...a.errors, ...b.errors]).toEqual([]);
    await appliedOnce(id, together);
  });

  it('a tick that takes over a lapsed lease while the first is applying: no tenant twice', async () => {
    const id = await started(takenOver);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = 0;
    let reached: () => void = () => {};
    const allIn = new Promise<void>((resolve) => {
      reached = resolve;
    });
    // The first tick's batch waits inside `apply` until the second tick is done.
    const slow: typeof applyUpgrade = async (tenantIds, target, actor) => {
      entered++;
      if (entered === takenOver.length) reached();
      await held;
      return applyUpgrade(tenantIds, target, actor);
    };
    const first = tick(id, { deps: { ...DEPS, apply: slow } });
    await allIn;
    const second = await tick(id, { now: at(BUDGET + ROLLOUT_LEASE_EXTRA_MS + 1_000) });
    expect(second.errors).toEqual([]);
    expect(second.rollouts[id]).toMatchObject({ state: 'done', applied: takenOver.length });
    release();
    const late = await first;
    expect(late.errors).toEqual([]);
    // Its applies were refused by the store or found written; it could record none of them.
    expect(late.rollouts[id]).toMatchObject({ applied: 0, failed: 0 });
    await appliedOnce(id, takenOver);
  });

  it('a cut-off tick (apply throws after the first of a batch), then a tick after it: each tenant once', async () => {
    const id = await started(cutOff);
    let calls = 0;
    const cut: typeof applyUpgrade = async (tenantIds, target, actor) => {
      calls++;
      if (calls === 1) await applyUpgrade(tenantIds, target, actor);
      throw new Error('cut off');
    };
    const broken = await tick(id, { deps: { ...DEPS, apply: cut } });
    expect(broken.errors).toEqual(['apply:Error']);
    const left = await targets(id);
    expect(left.filter((t) => t.state === 'applying')).toHaveLength(4);
    expect(left.filter((t) => t.state === 'planned')).toHaveLength(cutOff.length - 4);
    const written = (await Promise.all(cutOff.map(upgrades))).filter((v) => v.length > 0);
    expect(written).toHaveLength(1);

    const next = await tick(id, { now: at(BUDGET + ROLLOUT_LEASE_EXTRA_MS + 1_000) });
    expect(next.errors).toEqual([]);
    expect(next.rollouts[id]).toMatchObject({ state: 'done', applied: cutOff.length });
    await appliedOnce(id, cutOff);
  });

  it('a tenant whose configuration changed after planning fails with a code; the others go on', async () => {
    const id = await started(failing);
    const [broken, ...rest] = failing as [string, ...string[]];
    // The tenant overrides the field `code` of version 1: after the upgrade two fields have that key.
    const db = getTenantDb(broken);
    const draft = await applyDraftOps(db, tenantActor, {
      expectedRev: 0,
      ops: [{ op: 'update', id: OLD_CODE, body: field('Our code') }],
    });
    await publish(db, tenantActor, { baseVersion: 1, expectedRev: draft.rev });
    const summary = await tick(id);
    expect(summary.errors).toEqual([]);
    expect(summary.rollouts[id]).toMatchObject({
      state: 'paused',
      applied: rest.length,
      failed: 1,
      gate: 'wave_failures',
    });
    const rows = await targets(id);
    expect(rows.find((r) => r.tenant_id === broken)).toMatchObject({
      state: 'failed',
      error_code: 'VALIDATION',
      config_version: null,
    });
    expect(await upgrades(broken)).toEqual([]);
    for (const tenantId of rest) {
      const versions = await upgrades(tenantId);
      expect(versions).toHaveLength(1);
      expect(rows.find((r) => r.tenant_id === tenantId)).toMatchObject({
        state: 'applied',
        config_version: versions[0]?.version,
      });
    }
    await cancelRollout(id, staff);
  });
});
