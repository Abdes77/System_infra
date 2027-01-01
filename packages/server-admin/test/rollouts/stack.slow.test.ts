// T11ES06 (autobuild/steps/T11E-contract.md sections 2 to 7 and 9, Q11.56 to Q11.62): the whole
// rollout path the way the product runs it. A signed-in owner writes a change set through the
// staff API, previews and applies it to two templates of this file (X and Y), and creates a rollout
// of each new version; the admin cron route (opened by CRON_SECRET) runs the rollout tick, which
// plans both, then applies them wave by wave with tenant number one first (wave 0 of X). A tenant
// of X's wave 2 whose configuration changed after planning fails for real, so X pauses with
// `wave_failures` before wave 3 and `alerts.list` shows its `rollout_paused`; Y goes on to `done`.
// Staff resume X, the ticks run it to `done`, the alert resolves itself, and every tenant but the
// planted one has exactly one upgrade version. Last, `rollouts.rollback` of one tenant of Y puts it
// back on its previous pins.
//
// A slow test (`*.slow.test.ts`): it runs only with ERP_SLOW_TESTS=1 (vitest.config.ts). Everything
// is the file's own (contract section 9): two templates and thirteen tenants made once in
// `beforeAll`, a cursor prefix, the rollout tick restricted to the file's rollouts (`rolloutIds`)
// with a clock the file moves on (31 minutes when the ticks have nothing left to do before a gate),
// no alert mail, a scratch queue for the cron route's drain, and every rollout restricted to the
// file's tenants. Everything written is deleted at the end.
import type { DraftOp } from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  getPublished,
  listVersions,
  publish,
} from '@erp/config/server';
import { getTenantDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  withConn,
} from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import { type RolloutTickSummary, runRolloutTick } from '../../src/fleet/rollouts/index.ts';
import {
  ADMIN_TEST_HOST,
  type StaffTestSession,
  signInStaff,
  staffApp,
} from '../../src/testing.ts';
import { addRolloutStaff } from './staff.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const PREFIX = `t11e_stack_${SUFFIX}`;
const SECRET = `t11e-stack-secret-${SUFFIX}`;
const MINUTE = 60_000;
/** More than the rollouts' `observeMinutes` (30): one step of the clock lets a gate fall due. */
const STEP_MINUTES = 31;
const maker = { userId: null, staffId: newId(), requestId: 't11e-stack-test' };
const tenantActor = { userId: newId(), staffId: null, requestId: 't11e-stack-test' };

/** The record type of both templates (version 1); the change set adds a field `extra` on it. */
const TYPE = newId();
const FIELD = newId();
/** The field `code` of version 1. */
const CODE = newId();
const add = (id: string, kind: string, key: string, body: unknown) =>
  ({ op: 'add', object: { id, kind, key, body } }) as DraftOp;
const field = (name: string) => ({ typeId: TYPE, name: { en: name }, type: 'text', order: 20 });
const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

const T = { X: '', Y: '' };
/** Tenant number one (the feature `staff`), pinned to X. */
let one = '';
/** The six other tenants of X and the six of Y. */
const onX: string[] = [];
const onY: string[] = [];
const all: string[] = [];
const rolloutIds: string[] = [];
const changeSetIds: string[] = [];

let owner: StaffTestSession;
let scratch: ScratchQueue;
/** The clock of the file's rollout ticks; moved on by `drive`. */
let now = new Date();
const summaries: RolloutTickSummary[] = [];

const app = staffApp({
  fleetTick: false,
  // T11F: the real lifecycle tick would claim operations of other test files.
  lifecycleTick: false,
  rolloutTick: async (budgetMs) => {
    const summary = await runRolloutTick({
      budgetMs,
      now,
      cursorPrefix: PREFIX,
      rolloutIds,
      deps: { alert: { env: {} } },
    });
    summaries.push(summary);
    return summary;
  },
  cronDrainSeams: {
    get schema() {
      return scratch.schema;
    },
    databaseIds: ['main'],
    tenantIds: all,
    workerIds: [],
    superviseIntervalSeconds: 1,
  },
});

type Answer = { status: number; data: Record<string, unknown> };
async function ok<R = Record<string, unknown>>(procedure: string, input: unknown): Promise<R> {
  const res = (await app.call(procedure, input, owner.cookie)) as Answer;
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as R;
}

/** One call of the admin cron route with the secret; resolves the rollout tick's summary. */
async function cron(): Promise<RolloutTickSummary> {
  const res = await app.fetch(
    new Request(`https://${ADMIN_TEST_HOST}/api/internal/cron`, {
      method: 'POST',
      headers: { authorization: `Bearer ${SECRET}` },
    }),
  );
  expect(res.status).toBe(200);
  const body = (await res.json()) as { fleet: unknown; rollouts: RolloutTickSummary | null };
  expect(body.fleet).toBeNull();
  expect(body.rollouts).not.toBeNull();
  return body.rollouts as RolloutTickSummary;
}

/**
 * Cron calls until `done()` holds. A call whose tick leased nothing with work left (no target
 * planned, applied or failed, no gate decided, nothing left for want of time) moves the clock on
 * by STEP_MINUTES, so the next wave's gate falls due, as the real time between cron calls does.
 */
async function drive(done: () => Promise<boolean>, label: string): Promise<void> {
  for (let i = 0; i < 80; i++) {
    const summary = await cron();
    if (await done()) return;
    const worked = Object.values(summary.rollouts).some(
      (r) => r.planned + r.applied + r.failed > 0 || r.gate !== undefined,
    );
    if (!worked && !summary.stoppedEarly) now = new Date(now.getTime() + STEP_MINUTES * MINUTE);
  }
  throw new Error(`the cron calls did not reach: ${label}`);
}

interface RolloutDetail {
  id: string;
  state: string;
  currentWave: number | null;
  pauseReason: string | null;
  counts: Record<string, number>;
  waves: {
    wave: number;
    size: number;
    applied: number;
    failed: number;
    gate: { ok: boolean; reasons: string[] } | null;
  }[];
}
interface Target {
  tenantId: string;
  wave: number | null;
  state: string;
  errorCode: string | null;
  appliedAt: string | null;
}
const detail = (rolloutId: string) => ok<RolloutDetail>('rollouts.get', { rolloutId });
const stateOf = async (rolloutId: string) => (await detail(rolloutId)).state;
async function targetsOf(rolloutId: string, filter: { wave?: number } = {}): Promise<Target[]> {
  const out: Target[] = [];
  let cursor: string | undefined;
  do {
    const page = await ok<{ items: Target[]; nextCursor: string | null }>('rollouts.targets', {
      rolloutId,
      ...filter,
      ...(cursor ? { cursor } : {}),
      limit: 100,
    });
    out.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return out;
}
const upgrades = async (tenantId: string) =>
  (await listVersions(getTenantDb(tenantId))).filter((v) => v.source === 'upgrade');

interface AlertItem {
  key: string;
  code: string;
  subjectId: string | null;
  params: Record<string, string | number>;
  resolvedAt: string | null;
}
/** The alert of `key` as `alerts.list` (warnings, open and resolved) shows it, or undefined. */
async function listedAlert(key: string): Promise<AlertItem | undefined> {
  let cursor: string | undefined;
  for (let page = 0; page < 200; page++) {
    const res = await ok<{ items: AlertItem[]; nextCursor: string | null }>('alerts.list', {
      state: 'all',
      severity: 'warning',
      limit: 100,
      ...(cursor ? { cursor } : {}),
    });
    const found = res.items.find((a) => a.key === key);
    if (found) return found;
    if (!res.nextCursor) return undefined;
    cursor = res.nextCursor;
  }
  return undefined;
}

/** A tenant of the file with its published configuration pinned to `templateId` version 1. */
async function tenant(templateId: string): Promise<string> {
  const { tenantId } = await createTestTenant();
  all.push(tenantId);
  await commitVersion(getTenantDb(tenantId), maker, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId, version: 1 }],
    doc: { schemaVersion: 1, objects: [] },
  });
  return tenantId;
}

beforeAll(async () => {
  await addRolloutStaff(maker.staffId);
  vi.stubEnv('CRON_SECRET', SECRET);
  scratch = await scratchQueue();
  await withConn('admin', 'platform', async (conn: SqlRunner) => {
    for (const name of ['X', 'Y'] as const) {
      T[name] = (
        await createTemplate(conn, maker, {
          key: `t11e_stack_${name.toLowerCase()}_${SUFFIX}`,
          name,
        })
      ).id;
      await saveTemplateDraft(conn, maker, T[name], [
        add(TYPE, 'record_type', 'thing', {
          name: { en: 'Thing' },
          pluralName: { en: 'Things' },
          storage: 'json',
        }),
        add(CODE, 'field', 'code', { ...field('Code'), order: 10 }),
      ]);
      await publishTemplateVersion(conn, maker, T[name]);
    }
  });
  one = await tenant(T.X);
  await platform(
    `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, '{"staff": true}')`,
    [one],
  );
  for (let i = 0; i < 6; i++) onX.push(await tenant(T.X));
  for (let i = 0; i < 6; i++) onY.push(await tenant(T.Y));
  onX.sort();
  onY.sort();
  owner = await signInStaff('owner');
}, 120_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  const ids = (
    await platform<{ id: string }>(
      'select id::text as id from platform.rollouts where template_id = any($1::uuid[])',
      [[T.X, T.Y].filter(Boolean)],
    )
  ).map((r) => r.id);
  await platform('delete from platform.alerts where key = any($1::text[])', [
    ids.map((id) => `rollout_paused:${id}`),
  ]);
  await platform('delete from platform.rollout_targets where rollout_id = any($1::uuid[])', [ids]);
  await platform('delete from platform.rollouts where id = any($1::uuid[])', [ids]);
  await platform('delete from platform.change_set_runs where change_set_id = any($1::uuid[])', [
    changeSetIds,
  ]);
  await platform('delete from platform.change_sets where id = any($1::uuid[])', [changeSetIds]);
  await platform('delete from platform.job_cursors where name like $1', [`${PREFIX}%`]);
  await platform('delete from platform.tenant_health where tenant_id = any($1::uuid[])', [all]);
  await platform('delete from platform.tenant_overrides where tenant_id = any($1::uuid[])', [all]);
  for (const id of all) await purgeTenant(id);
  await scratch?.drop();
}, 120_000);

describe('a change set, two rollouts, a pause, a resume', () => {
  let X = '';
  let Y = '';
  /** The tenant of X's wave 2 whose configuration changes after planning. */
  let planted = '';
  let wave3OfX: string[] = [];

  it('staff write a change set, preview it and apply it: X and Y each publish version 2', async () => {
    const created = await ok<{ id: string }>('changeSets.create', {
      name: `Stack ${SUFFIX}`,
      ops: [add(FIELD, 'field', 'extra', field('Extra'))],
    });
    changeSetIds.push(created.id);
    const templateIds = [T.X, T.Y];
    const preview = await ok<{ results: unknown[] }>('changeSets.preview', {
      changeSetId: created.id,
      templateIds,
    });
    expect(preview.results).toEqual(
      templateIds.map((templateId) =>
        expect.objectContaining({
          templateId,
          ok: true,
          draftOpen: false,
          baseVersion: 1,
          issues: [],
          counts: { added: 1, changed: 0, removed: 0 },
        }),
      ),
    );
    const applied = await ok<{ results: unknown[] }>('changeSets.apply', {
      changeSetId: created.id,
      templateIds,
    });
    expect(applied.results).toEqual(
      templateIds.map((templateId) =>
        expect.objectContaining({ templateId, state: 'applied', version: 2 }),
      ),
    );
  }, 60_000);

  it('a rollout of each new version is planned by the cron ticks; tenant number one is wave 0 of X', async () => {
    const tenantIds = [...all];
    for (const templateId of [T.X, T.Y]) {
      const made = await ok<{ id: string; state: string }>('rollouts.create', {
        templateId,
        version: 2,
        selector: { tenantIds },
        waveSizes: [2, 3],
        observeMinutes: 30,
        note: `t11e stack ${SUFFIX}`,
      });
      expect(made.state).toBe('planning');
      rolloutIds.push(made.id);
    }
    [X, Y] = rolloutIds as [string, string];
    await drive(
      async () => (await stateOf(X)) === 'ready' && (await stateOf(Y)) === 'ready',
      'both ready',
    );

    // X: tenant number one alone in wave 0, then 2, 3 and the one left; Y starts at wave 1.
    const xTargets = await targetsOf(X);
    expect(xTargets.every((t) => t.state === 'planned')).toBe(true);
    expect(xTargets.map((t) => t.tenantId).sort()).toEqual([one, ...onX].sort());
    expect((await targetsOf(X, { wave: 0 })).map((t) => t.tenantId)).toEqual([one]);
    const xWaves = (await detail(X)).waves.map((w) => [w.wave, w.size]);
    expect(xWaves).toEqual([
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 1],
    ]);
    const others = (w: number) => xTargets.filter((t) => t.wave === w).map((t) => t.tenantId);
    expect([...others(1), ...others(2), ...others(3)]).toEqual(onX);
    const yTargets = await targetsOf(Y);
    // A rollout of Y never records a tenant not pinned to Y.
    expect(yTargets.map((t) => t.tenantId)).toEqual(onY);
    expect((await detail(Y)).waves.map((w) => [w.wave, w.size])).toEqual([
      [1, 2],
      [2, 3],
      [3, 1],
    ]);
    planted = others(2)[1] ?? '';
    wave3OfX = others(3);

    expect(await ok('rollouts.start', { rolloutId: X })).toMatchObject({
      state: 'running',
      currentWave: 0,
    });
    expect(await ok('rollouts.start', { rolloutId: Y })).toMatchObject({
      state: 'running',
      currentWave: 1,
    });
  }, 180_000);

  it('the ticks apply wave by wave; a real failure in wave 2 pauses X with rollout_paused; Y is done', async () => {
    // After planning, the tenant removes the type of version 1 (and its field `code`): version 2
    // adds a field on that type, so `applyUpgrade` refuses it (a real failure, not a seam).
    const db = getTenantDb(planted);
    const draft = await applyDraftOps(db, tenantActor, {
      expectedRev: 0,
      ops: [
        { op: 'remove', id: CODE },
        { op: 'remove', id: TYPE },
      ],
    });
    await publish(db, tenantActor, { baseVersion: 1, expectedRev: draft.rev });

    await drive(
      async () => (await stateOf(X)) === 'paused' && (await stateOf(Y)) === 'done',
      'X paused and Y done',
    );
    const x = await detail(X);
    expect(x).toMatchObject({ state: 'paused', pauseReason: 'wave_failures', currentWave: 2 });
    expect(x.waves.find((w) => w.wave === 2)).toMatchObject({
      size: 3,
      applied: 2,
      failed: 1,
      gate: { ok: false, reasons: ['wave_failures'] },
    });
    for (const w of [0, 1]) {
      expect(x.waves.find((v) => v.wave === w)?.gate).toEqual({ ok: true, reasons: [] });
    }
    expect((await targetsOf(X)).find((t) => t.tenantId === planted)).toMatchObject({
      state: 'failed',
      errorCode: 'VALIDATION',
    });
    expect(await upgrades(planted)).toEqual([]);
    // Nothing of wave 3 was applied.
    for (const t of await targetsOf(X, { wave: 3 })) expect(t.state).toBe('planned');
    for (const tenantId of wave3OfX) expect(await upgrades(tenantId)).toEqual([]);

    // Tenant number one was applied before every tenant of wave 1 (a gate of 30 minutes between).
    const xTargets = await targetsOf(X);
    const firstAt = Date.parse(xTargets.find((t) => t.tenantId === one)?.appliedAt ?? '');
    for (const t of xTargets.filter((v) => v.wave === 1)) {
      expect(Date.parse(t.appliedAt ?? '')).toBeGreaterThanOrEqual(firstAt + 30 * MINUTE);
    }

    const alert = await listedAlert(`rollout_paused:${X}`);
    expect(alert).toMatchObject({
      code: 'rollout_paused',
      subjectId: X,
      params: { rolloutId: X, reason: 'wave_failures', wave: 2 },
      resolvedAt: null,
    });
    expect(await listedAlert(`rollout_paused:${Y}`)).toBeUndefined();

    const y = await detail(Y);
    expect(y.counts.applied).toBe(onY.length);
    expect(y.waves.every((w) => w.gate?.ok === true)).toBe(true);
  }, 300_000);

  it('staff resume X: the ticks run it to done, the alert resolves, each tenant is upgraded once', async () => {
    expect(await ok('rollouts.resume', { rolloutId: X })).toMatchObject({
      state: 'running',
      pauseReason: null,
    });
    await drive(async () => {
      if ((await stateOf(X)) !== 'done') return false;
      const [row] = await platform<{ resolved: boolean }>(
        `select resolved_at is not null as resolved from platform.alerts where key = $1`,
        [`rollout_paused:${X}`],
      );
      return row?.resolved === true;
    }, 'X done and its alert resolved');
    expect((await listedAlert(`rollout_paused:${X}`))?.resolvedAt).toEqual(expect.any(String));

    const x = await detail(X);
    expect(x.counts).toMatchObject({ applied: 6, failed: 1 });
    for (const t of await targetsOf(X, { wave: 3 })) expect(t.state).toBe('applied');
    expect(summaries.flatMap((s) => s.errors)).toEqual([]);

    // Every tenant has exactly one upgrade version, to version 2 of its template; the planted one none.
    for (const [templateId, tenants] of [
      [T.X, [one, ...onX]],
      [T.Y, onY],
    ] as const) {
      for (const tenantId of tenants) {
        const versions = await upgrades(tenantId);
        if (tenantId === planted) {
          expect(versions, tenantId).toEqual([]);
          continue;
        }
        expect(versions, tenantId).toHaveLength(1);
        const published = await getPublished(getTenantDb(tenantId));
        expect(published?.version, tenantId).toBe(versions[0]?.version);
        expect(published?.pins, tenantId).toEqual([{ templateId, version: 2 }]);
      }
    }
  }, 300_000);

  it('rollouts.rollback of one tenant of Y puts it back on its previous pins', async () => {
    const tenantId = onY[0] ?? '';
    expect(await ok('rollouts.rollback', { rolloutId: Y, tenantIds: [tenantId] })).toEqual({
      rolledBack: 1,
      refused: [],
      left: 0,
    });
    expect((await getPublished(getTenantDb(tenantId)))?.pins).toEqual([
      { templateId: T.Y, version: 1 },
    ]);
    expect((await targetsOf(Y)).find((t) => t.tenantId === tenantId)?.state).toBe('rolled_back');
  }, 60_000);
});
