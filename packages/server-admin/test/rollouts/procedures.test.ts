// T11ES04 (autobuild/steps/T11E-contract.md section 7, design part 11 4.5, Q11.61): the nine
// `rollouts.*` procedures through the staff API. `create` answers `planning`, `rollout_open` as 409
// and each range rule as 422 with its path, storing nothing; `get` gives the counts, the waves and
// the gate results a tick stored; `targets` filters by state and wave and pages by tenant id, with
// `name` and `subdomain` from `platform.tenants` (null for an id of no tenant); start, pause,
// resume and cancel answer their 409 codes; rollback answers `{ rolledBack, refused, left }`.
// One template of this file's own with two published versions and one tenant of its own; targets
// are written directly where only the procedures matter, and the tick applies through a seam that
// writes nothing, restricted to this file's rollout with its own cursor prefix. Everything written
// is deleted.
import type { DraftOp } from '@erp/config';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StaffAuditEntry } from '../../src/audit.ts';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import type { applyUpgrade } from '../../src/config/upgrade.ts';
import { runRolloutTick } from '../../src/fleet/rollouts/index.ts';
import { adminTestApp } from '../../src/testing.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';
import { addRolloutStaff } from './staff.ts';

useOwnDatabase();

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const PREFIX = `t11e_proc_${SUFFIX}`;
const maker = { userId: null, staffId: newId(), requestId: 't11e-procedures-test' };

const add = (id: string, kind: string, key: string, body: unknown) =>
  ({ op: 'add', object: { id, kind, key, body } }) as DraftOp;
const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

let templateId = '';
/** The tenant of this file: its target shows its name and subdomain. */
let tenant = { id: '', name: '', subdomain: '' };

const written: StaffAuditEntry[] = [];
const app = adminTestApp({
  session: { staffId: maker.staffId, roleKey: 'owner', secondFactor: true },
  audit: async (entry) => void written.push(entry),
});
type Answer = { status: number; data: Record<string, unknown> };
const call = async (path: string, input: unknown): Promise<Answer> =>
  (await app.call(path, input)) as Answer;
const ok = async (path: string, input: unknown) => {
  const res = await call(path, input);
  expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};
const conflict = (reason: string) => ({
  status: 409,
  data: { code: 'CONFLICT', data: { reason } },
});
const invalid = (path: string, code: string) => ({
  status: 422,
  data: { code: 'VALIDATION', data: { issues: [{ path, code }] } },
});

beforeAll(async () => {
  await addRolloutStaff(maker.staffId);
  await withConn('admin', 'platform', async (conn: SqlRunner) => {
    templateId = (
      await createTemplate(conn, maker, { key: `t11e_proc_${SUFFIX}`, name: 'Procedures' })
    ).id;
    const type = newId();
    await saveTemplateDraft(conn, maker, templateId, [
      add(type, 'record_type', 'thing', {
        name: { en: 'Thing' },
        pluralName: { en: 'Things' },
        storage: 'json',
      }),
    ]);
    await publishTemplateVersion(conn, maker, templateId);
    await saveTemplateDraft(conn, maker, templateId, [
      add(newId(), 'field', 'code', {
        typeId: type,
        name: { en: 'Code' },
        type: 'text',
        order: 10,
      }),
    ]);
    await publishTemplateVersion(conn, maker, templateId);
  });
  const { tenantId } = await createTestTenant();
  const [row] = await platform<{ name: string; subdomain: string }>(
    'select name, subdomain from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  tenant = { id: tenantId, name: String(row?.name), subdomain: String(row?.subdomain) };
}, 20_000);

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
  if (tenant.id) await purgeTenant(tenant.id);
}, 20_000);

const rolloutsOfTemplate = async () =>
  Number(
    (
      await platform<{ n: number }>(
        'select count(*)::int as n from platform.rollouts where template_id = $1::uuid',
        [templateId],
      )
    )[0]?.n,
  );

/**
 * A `ready` rollout whose targets are written directly: three ids of no tenant in wave 1, the
 * file's tenant and one more in wave 2, and one `skipped` without a wave.
 */
async function ready(): Promise<{ id: string; wave1: string[]; wave2: string[]; skipped: string }> {
  const created = await ok('rollouts.create', {
    templateId,
    version: 2,
    selector: { tenantIds: [tenant.id] },
    observeMinutes: 0,
  });
  const id = String(created.id);
  const wave1 = [newId(), newId(), newId()].sort();
  const wave2 = [tenant.id, newId()].sort();
  const skipped = newId();
  await platform(
    `insert into platform.rollout_targets
       (rollout_id, tenant_id, wave, state, from_version, summary, planned_at)
     select $1::uuid, t.id, t.wave, 'planned', 1,
            '{"added":1,"changed":0,"removed":0,"kept":0,"merged":0}'::jsonb, now()
       from unnest($2::uuid[], $3::int[]) as t(id, wave)`,
    [id, [...wave1, ...wave2], [...wave1.map(() => 1), ...wave2.map(() => 2)]],
  );
  await platform(
    `insert into platform.rollout_targets (rollout_id, tenant_id, state, error_code, issues)
     values ($1::uuid, $2::uuid, 'skipped', 'not_active', '[{"path":"tenant","code":"not_active"}]')`,
    [id, skipped],
  );
  await platform(
    `update platform.rollouts set state = 'ready', planned_at = now() where id = $1::uuid`,
    [id],
  );
  return { id, wave1, wave2, skipped };
}

/** An apply seam that writes nothing: `ok` with version 3, except for the tenants in `fail`. */
const applyExcept =
  (fail: readonly string[]): typeof applyUpgrade =>
  async (tenantIds, target) =>
    tenantIds.map((tenantId) =>
      fail.includes(tenantId)
        ? { tenantId, ok: false as const, code: 'VALIDATION', message: 'refused for the test' }
        : {
            tenantId,
            ok: true as const,
            version: 3,
            plan: { from: target, items: [], issues: [] } as never,
          },
    );

describe('rollouts.create', () => {
  it('creates a rollout in planning; a second open one is rollout_open; each range is refused', async () => {
    const before = await rolloutsOfTemplate();
    const refusals: [unknown, string, string][] = [
      [{ templateId: 'x', version: 2 }, 'templateId', 'invalid_shape'],
      [{ templateId, version: 0 }, 'version', 'invalid_shape'],
      [{ templateId, version: 9 }, 'version', 'unknown_template_version'],
      [{ templateId, version: 2, waveSizes: [] }, 'waveSizes', 'out_of_range'],
      [{ templateId, version: 2, waveSizes: Array(11).fill(1) }, 'waveSizes', 'out_of_range'],
      [{ templateId, version: 2, waveSizes: [10, 0] }, 'waveSizes.1', 'out_of_range'],
      [{ templateId, version: 2, observeMinutes: 1441 }, 'observeMinutes', 'out_of_range'],
      [{ templateId, version: 2, maxFailures: -1 }, 'maxFailures', 'out_of_range'],
      [{ templateId, version: 2, errorThreshold: 0 }, 'errorThreshold', 'out_of_range'],
      [{ templateId, version: 2, note: 'n'.repeat(501) }, 'note', 'out_of_range'],
      [
        { templateId, version: 2, selector: { tenantIds: ['x'] } },
        'selector.tenantIds.0',
        'invalid_shape',
      ],
    ];
    for (const [input, path, code] of refusals) {
      expect(await call('rollouts.create', input), path).toMatchObject(invalid(path, code));
    }
    expect(await rolloutsOfTemplate()).toBe(before);

    const created = await ok('rollouts.create', {
      templateId,
      version: 2,
      selector: { tenantIds: [tenant.id] },
      waveSizes: [1, 5],
      observeMinutes: 0,
      note: 'first',
    });
    expect(created).toMatchObject({
      templateId,
      targetVersion: 2,
      state: 'planning',
      selector: { tenantIds: [tenant.id] },
      waveSizes: [1, 5],
      observeMinutes: 0,
      maxFailures: 0,
      errorThreshold: 5,
      currentWave: null,
      note: 'first',
      createdBy: maker.staffId,
      plannedAt: null,
    });
    expect(created).not.toHaveProperty('cursor');
    expect(created).not.toHaveProperty('leaseUntil');
    expect(await call('rollouts.create', { templateId, version: 2 })).toMatchObject(
      conflict('rollout_open'),
    );
    const id = String(created.id);
    expect((await ok('rollouts.get', { rolloutId: id })).state).toBe('planning');
    expect((await ok('rollouts.cancel', { rolloutId: id })).state).toBe('cancelled');
    // The audit row names the new rollout.
    const row = written.find((e) => e.procedure === 'rollouts.create');
    expect(row?.target).toBe(`rollout:${id}`);
  });
});

describe('rollouts: control, reading and rollback', () => {
  it('start, pause, resume, cancel and their 409 codes; unknown and malformed ids', async () => {
    const { id } = await ready();
    expect(await call('rollouts.pause', { rolloutId: id })).toMatchObject(conflict('not_running'));
    expect(await call('rollouts.resume', { rolloutId: id })).toMatchObject(conflict('not_paused'));
    expect(await call('rollouts.rollback', { rolloutId: id })).toMatchObject({
      status: 200,
      data: { rolledBack: 0, refused: [], left: 0 },
    });
    const started = await ok('rollouts.start', { rolloutId: id });
    expect(started).toMatchObject({ id, state: 'running', currentWave: 1 });
    expect(started.startedAt).toEqual(expect.any(String));
    expect(await call('rollouts.start', { rolloutId: id })).toMatchObject(conflict('not_ready'));
    expect(await call('rollouts.resume', { rolloutId: id })).toMatchObject(conflict('not_paused'));
    expect(await call('rollouts.rollback', { rolloutId: id })).toMatchObject(
      conflict('rollout_running'),
    );
    expect(await ok('rollouts.pause', { rolloutId: id })).toMatchObject({
      state: 'paused',
      pauseReason: 'staff',
    });
    expect(await call('rollouts.pause', { rolloutId: id })).toMatchObject(conflict('not_running'));
    expect(await call('rollouts.start', { rolloutId: id })).toMatchObject(conflict('not_ready'));
    expect(await ok('rollouts.resume', { rolloutId: id })).toMatchObject({
      state: 'running',
      pauseReason: null,
    });
    expect(await ok('rollouts.pause', { rolloutId: id, reason: '  looking  ' })).toMatchObject({
      pauseReason: 'looking',
    });
    expect(await ok('rollouts.cancel', { rolloutId: id })).toMatchObject({ state: 'cancelled' });
    expect(await call('rollouts.cancel', { rolloutId: id })).toMatchObject(conflict('not_open'));

    for (const path of [
      'rollouts.get',
      'rollouts.targets',
      'rollouts.start',
      'rollouts.pause',
      'rollouts.resume',
      'rollouts.cancel',
      'rollouts.rollback',
    ]) {
      expect(await call(path, { rolloutId: 'nope' }), path).toMatchObject(
        invalid('rolloutId', 'invalid_id'),
      );
      expect(await call(path, { rolloutId: newId() }), path).toMatchObject({
        status: 404,
        data: { code: 'NOT_FOUND' },
      });
    }
    expect(await call('rollouts.rollback', { rolloutId: id, tenantIds: ['x'] })).toMatchObject(
      invalid('tenantIds', 'invalid_shape'),
    );
  });

  it('get, targets and rollback after a tick that pauses at the gate of wave 2', async () => {
    const { id, wave1, wave2, skipped } = await ready();
    await ok('rollouts.start', { rolloutId: id });
    // The file's tenant fails (the recheck finds no upgrade in its versions); the rest apply.
    const failing = tenant.id;
    const other = wave2.find((t) => t !== tenant.id) as string;
    const summary = await runRolloutTick({
      budgetMs: 60_000,
      now: new Date(),
      clock: () => 0,
      cursorPrefix: PREFIX,
      rolloutIds: [id],
      deps: { alert: { env: {} }, queueOf: null, apply: applyExcept([failing]) },
    });
    expect(summary.errors).toEqual([]);
    expect(summary.rollouts[id]).toMatchObject({ state: 'paused', gate: 'wave_failures' });

    const got = await ok('rollouts.get', { rolloutId: id });
    expect(got).toMatchObject({
      id,
      state: 'paused',
      pauseReason: 'wave_failures',
      currentWave: 2,
    });
    expect(got.counts).toEqual({
      pending: 0,
      planned: 0,
      blocked: 0,
      skipped: 1,
      applying: 0,
      applied: 4,
      failed: 1,
      rolled_back: 0,
    });
    expect(got.waves).toEqual([
      {
        wave: 1,
        size: 3,
        applied: 3,
        failed: 0,
        doneAt: expect.any(String),
        gate: { ok: true, reasons: [] },
      },
      {
        wave: 2,
        size: 2,
        applied: 1,
        failed: 1,
        doneAt: expect.any(String),
        gate: { ok: false, reasons: ['wave_failures'] },
      },
    ]);
    expect(got).not.toHaveProperty('cursor');

    // Targets: by tenant id; the file's tenant with its name and subdomain, the others null.
    const all = await ok('rollouts.targets', { rolloutId: id });
    const ids = [...wave1, ...wave2, skipped].sort();
    expect((all.items as { tenantId: string }[]).map((t) => t.tenantId)).toEqual(ids);
    expect(all.nextCursor).toBeNull();
    const find = (tenantId: string) =>
      (all.items as Record<string, unknown>[]).find((t) => t.tenantId === tenantId);
    expect(find(failing)).toMatchObject({
      name: tenant.name,
      subdomain: tenant.subdomain,
      wave: 2,
      state: 'failed',
      fromVersion: 1,
      summary: { added: 1, changed: 0, removed: 0, kept: 0, merged: 0 },
      issues: [],
      errorCode: 'VALIDATION',
      errorMessage: 'refused for the test',
      appliedAt: null,
    });
    expect(find(wave1[0] as string)).toMatchObject({
      name: null,
      subdomain: null,
      wave: 1,
      state: 'applied',
      errorCode: null,
      errorMessage: null,
      appliedAt: expect.any(String),
    });
    expect(
      (all.items as Record<string, unknown>[]).find((t) => t.tenantId === skipped),
    ).toMatchObject({
      wave: null,
      state: 'skipped',
      errorCode: 'not_active',
      issues: [{ path: 'tenant', code: 'not_active' }],
    });
    // Filters.
    const tenantsOf = (data: Record<string, unknown>) =>
      (data.items as { tenantId: string }[]).map((t) => t.tenantId);
    expect(tenantsOf(await ok('rollouts.targets', { rolloutId: id, wave: 1 }))).toEqual(wave1);
    expect(tenantsOf(await ok('rollouts.targets', { rolloutId: id, state: 'failed' }))).toEqual([
      failing,
    ]);
    expect(
      tenantsOf(await ok('rollouts.targets', { rolloutId: id, state: 'applied', wave: 2 })),
    ).toEqual([other]);
    expect(tenantsOf(await ok('rollouts.targets', { rolloutId: id, wave: 0 }))).toEqual([]);
    // Pages of two, then the cursor of another list and a cursor of nothing are refused.
    const paged: string[] = [];
    let cursor: string | null | undefined;
    do {
      const page = await ok('rollouts.targets', {
        rolloutId: id,
        limit: 2,
        ...(cursor ? { cursor } : {}),
      });
      expect((page.items as unknown[]).length).toBeLessThanOrEqual(2);
      paged.push(...tenantsOf(page));
      cursor = page.nextCursor as string | null;
    } while (cursor);
    expect(paged).toEqual(ids);
    for (const bad of ['%%%', Buffer.from('{"t":"x"}').toString('base64url')]) {
      expect(await call('rollouts.targets', { rolloutId: id, cursor: bad })).toMatchObject(
        invalid('cursor', 'invalid_cursor'),
      );
    }

    // Rollback of wave 2: the applied target is an id of no tenant, refused with its code.
    const back = await ok('rollouts.rollback', { rolloutId: id, wave: 2 });
    expect(back).toEqual({
      rolledBack: 0,
      refused: [{ tenantId: other, code: expect.any(String) }],
      left: 0,
    });
    expect(await ok('rollouts.cancel', { rolloutId: id })).toMatchObject({ state: 'cancelled' });
  });

  it('list: newest first, by state, in pages; a malformed cursor is refused', async () => {
    const mine = (
      await platform<{ id: string }>(
        'select id::text as id from platform.rollouts where template_id = $1::uuid',
        [templateId],
      )
    ).map((r) => r.id);
    expect(mine.length).toBeGreaterThanOrEqual(3);
    const seen: { id: string; createdAt: string; state: string }[] = [];
    let cursor: string | null | undefined;
    for (let n = 0; n < 50; n++) {
      const page = await ok('rollouts.list', { limit: 2, ...(cursor ? { cursor } : {}) });
      const items = page.items as { id: string; createdAt: string; state: string }[];
      expect(items.length).toBeLessThanOrEqual(2);
      seen.push(...items);
      cursor = page.nextCursor as string | null;
      if (!cursor || mine.every((id) => seen.some((s) => s.id === id))) break;
    }
    for (const id of mine)
      expect(
        seen.some((s) => s.id === id),
        id,
      ).toBe(true);
    const times = seen.map((s) => s.createdAt);
    expect(times).toEqual([...times].sort().reverse());
    expect(new Set(seen.map((s) => s.id)).size).toBe(seen.length);
    const cancelled = await ok('rollouts.list', { state: 'cancelled', limit: 5 });
    for (const item of cancelled.items as { state: string }[]) expect(item.state).toBe('cancelled');
    for (const bad of [
      '%%%',
      Buffer.from('{"c":"2026-13-01T00:00:00.000000Z","i":"x"}').toString('base64url'),
    ]) {
      expect(await call('rollouts.list', { cursor: bad })).toMatchObject(
        invalid('cursor', 'invalid_cursor'),
      );
    }
  });
});
