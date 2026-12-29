// T11ES01 (autobuild/steps/T11E-contract.md section 3, design part 11 2.23): creating a rollout
// and planning it page by page, by calling `createRollout` and `planRolloutPage` directly on
// rollouts nobody leases (`holder: null`). One set of this file's own templates (made and
// published through the template store) and tenants pinned to them, made once; every rollout is
// restricted to the file's tenants with the selector `tenantIds`, and cancelled before the next
// one of the template is created. Everything written is deleted afterwards.
import { type DraftOp, effectiveConfig, toSchemaView } from '@erp/config';
import { applyDraftOps, commitVersion, loadConfigInput, publish } from '@erp/config/server';
import { getTenantDb, type SqlRunner, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { createRecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import { applyUpgrade } from '../../src/config/upgrade.ts';
import {
  type CreateRolloutInput,
  createRollout,
  type PlanRolloutPageOptions,
  planRolloutPage,
  type RolloutCursor,
} from '../../src/fleet/rollouts/index.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const PLAN_B = `t11e_plan_b_${SUFFIX}`;
const NOW = new Date('2026-12-18T09:00:00.000Z');
const staff = { userId: null, staffId: newId(), requestId: 't11e-plan-test' };
const tenantActor = { userId: newId(), staffId: null, requestId: 't11e-plan-test' };

const TYPE = newId();
/** The field `code` of version 1; version 2 removes it and adds another field `code`. */
const OLD_CODE = newId();
const NEW_CODE = newId();
const add = (id: string, kind: string, key: string, body: unknown) =>
  ({ op: 'add', object: { id, kind, key, body } }) as DraftOp;
const field = (name: string, order: number) => ({
  typeId: TYPE,
  name: { en: name },
  type: 'text',
  order,
});

const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

let templateId = '';
let otherTemplateId = '';
let retypedTemplateId = '';
const all: string[] = [];
/** Seven tenants on version 1 that plan cleanly; `planned[0]` has the feature `staff`. */
const planned: string[] = [];
/** Two of `planned` are on the plan `PLAN_B`. */
const onPlanB: string[] = [];
let blocked = '';
let atTarget = '';
let otherTemplate = '';
let unprovisioned = '';
let hiddenBySnapshot = '';
const rollouts: string[] = [];

/** A tenant with its published configuration pinned to `pins`. */
async function tenant(pins: { templateId: string; version: number }[], planKey?: string) {
  const { tenantId } = await createTestTenant(planKey ? { planKey } : {});
  all.push(tenantId);
  await commitVersion(getTenantDb(tenantId), staff, {
    source: 'provision',
    expectedVersion: null,
    pins,
    doc: { schemaVersion: 1, objects: [] },
  });
  return tenantId;
}

const health = (tenantId: string, pins: unknown[]) =>
  platform(
    `insert into platform.tenant_health (tenant_id, refreshed_at, state, pins)
     values ($1::uuid, now(), 'ok', $2::text::jsonb)`,
    [tenantId, JSON.stringify(pins)],
  );

beforeAll(async () => {
  await platform(`insert into platform.plans (key, name) values ($1, $1)`, [PLAN_B]);
  await withConn('admin', 'platform', async (conn: SqlRunner) => {
    const made = await createTemplate(conn, staff, { key: `t11e_plan_${SUFFIX}`, name: 'Plan' });
    templateId = made.id;
    await saveTemplateDraft(conn, staff, templateId, [
      add(TYPE, 'record_type', 'thing', {
        name: { en: 'Thing' },
        pluralName: { en: 'Things' },
        storage: 'json',
      }),
      add(OLD_CODE, 'field', 'code', field('Code', 10)),
    ]);
    await publishTemplateVersion(conn, staff, templateId);
    // Version 2 replaces the field `code` with a new one of the same key.
    await saveTemplateDraft(conn, staff, templateId, [
      { op: 'remove', id: OLD_CODE },
      add(NEW_CODE, 'field', 'code', field('Code', 10)),
    ]);
    await publishTemplateVersion(conn, staff, templateId);
    const other = await createTemplate(conn, staff, { key: `t11e_plo_${SUFFIX}`, name: 'Other' });
    otherTemplateId = other.id;
    await saveTemplateDraft(conn, staff, otherTemplateId, [
      add(newId(), 'record_type', 'other', {
        name: { en: 'Other' },
        pluralName: { en: 'Others' },
        storage: 'json',
      }),
    ]);
    await publishTemplateVersion(conn, staff, otherTemplateId);
  });
  const v1 = [{ templateId, version: 1 }];
  for (let i = 0; i < 7; i++) {
    const id = await tenant(v1, i === 2 || i === 4 ? PLAN_B : undefined);
    planned.push(id);
    if (i === 2 || i === 4) onPlanB.push(id);
  }
  // Tenant number one.
  await platform(
    `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, '{"staff": true}')`,
    [planned[0]],
  );
  // A tenant that overrides the field `code` of version 1: the override keeps it, so after the
  // upgrade two fields have the key `code` and the plan has issues (§10.4).
  blocked = await tenant(v1);
  const db = getTenantDb(blocked);
  const draft = await applyDraftOps(db, tenantActor, {
    expectedRev: 0,
    ops: [{ op: 'update', id: OLD_CODE, body: field('Our code', 10) }],
  });
  await publish(db, tenantActor, { baseVersion: 1, expectedRev: draft.rev });
  // A stale snapshot says version 1; the configuration is at the target already.
  atTarget = await tenant([{ templateId, version: 2 }]);
  await health(atTarget, [{ templateId, version: 1 }]);
  otherTemplate = await tenant([{ templateId: otherTemplateId, version: 1 }]);
  unprovisioned = (await createTestTenant()).tenantId;
  all.push(unprovisioned);
  // Its snapshot says it is at the target: never a candidate, never read.
  hiddenBySnapshot = await tenant(v1);
  await health(hiddenBySnapshot, [{ templateId, version: 2 }]);
}, 30_000);

afterAll(async () => {
  await platform(
    `delete from platform.rollout_targets
      where rollout_id in (select id from platform.rollouts where template_id = any($1::uuid[]))`,
    [[templateId, otherTemplateId, retypedTemplateId || templateId]],
  );
  await platform('delete from platform.rollouts where template_id = any($1::uuid[])', [
    [templateId, otherTemplateId, retypedTemplateId || templateId],
  ]);
  await platform('delete from platform.tenant_health where tenant_id = any($1::uuid[])', [all]);
  await platform('delete from platform.tenant_overrides where tenant_id = any($1::uuid[])', [all]);
  for (const id of all) await purgeTenant(id);
}, 30_000);

const create = async (input: Partial<CreateRolloutInput> = {}) => {
  const made = await createRollout({ templateId, version: 2, ...input }, staff);
  rollouts.push(made.id);
  return made;
};
const cancel = (id: string) =>
  platform(`update platform.rollouts set state = 'cancelled' where id = $1::uuid`, [id]);
const page = (id: string, opts: Partial<PlanRolloutPageOptions> = {}) =>
  planRolloutPage(id, { now: NOW, holder: null, left: () => 1_000, ...opts });
/** Plans pages until planning is over; the sum of what each page wrote. */
async function planAll(id: string, pageSize?: number) {
  const sum = { planned: 0, blocked: 0, skipped: 0, pages: 0 };
  for (;;) {
    const r = await page(id, pageSize ? { pageSize } : {});
    sum.planned += r.planned;
    sum.blocked += r.blocked;
    sum.skipped += r.skipped;
    sum.pages++;
    if (r.finished) return sum;
    expect(sum.pages).toBeLessThan(50);
  }
}
interface TargetRow {
  tenant_id: string;
  state: string;
  wave: number | null;
  from_version: number | null;
  summary: Record<string, number> | null;
  issues: { path: string; code: string }[] | null;
  error_code: string | null;
  planned_at: Date | null;
}
const targets = (id: string) =>
  platform<TargetRow & Record<string, unknown>>(
    `select tenant_id::text as tenant_id, state, wave, from_version, summary, issues, error_code,
            planned_at
       from platform.rollout_targets where rollout_id = $1::uuid order by tenant_id`,
    [id],
  );
const rolloutRow = async (id: string) =>
  (
    await platform<Record<string, unknown>>(
      `select state, cursor, planned_at, finished_at from platform.rollouts where id = $1::uuid`,
      [id],
    )
  )[0] as {
    state: string;
    cursor: RolloutCursor;
    planned_at: Date | null;
    finished_at: Date | null;
  };
const issuesOf = async (run: Promise<unknown>) => {
  try {
    await run;
  } catch (error) {
    if (error instanceof ValidationError) return error.issues.map((i) => `${i.path}:${i.code}`);
    return [`${(error as { name?: string }).name}:${(error as { reason?: string }).reason}`];
  }
  return [];
};

/**
 * The rows of the tenants' configuration, drafts, audit and outbox: planning writes none. The audit
 * log and the outbox are both tables each: the database's flag `logs` decides which one a save
 * writes (part 11, 4.1), and a fresh database writes the dated ones. Read per tenant under its own
 * `app.tenant_id`, as the tables are protected by tenant.
 */
const TENANT_TABLES = [
  'config_versions',
  'config_state',
  'config_draft_entries',
  'config_object_revs',
  'audit_log',
  'audit_log_v2',
  'outbox',
  'outbox_v2',
];
const tenantWrites = () =>
  withConn('migrator', 'tenant', async (c) => {
    const out: Record<string, number> = Object.fromEntries(TENANT_TABLES.map((t) => [t, 0]));
    for (const id of all) {
      await c.query('begin');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [id]);
        for (const table of TENANT_TABLES) {
          const [row] = await c.query<{ n: number }>(
            `select count(*)::int as n from tenant.${table} where tenant_id = $1::uuid`,
            [id],
          );
          out[table] = (out[table] ?? 0) + Number(row?.n);
        }
      } finally {
        await c.query('rollback');
      }
    }
    return out;
  });

describe('createRollout', () => {
  it('refuses each bad range, an unknown or unpublished version, and a second open rollout', async () => {
    const bad = (input: Partial<CreateRolloutInput>) =>
      issuesOf(createRollout({ templateId, version: 2, ...input } as CreateRolloutInput, staff));
    expect(await bad({ waveSizes: [] })).toEqual(['waveSizes:out_of_range']);
    expect(await bad({ waveSizes: Array.from({ length: 11 }, () => 1) })).toEqual([
      'waveSizes:out_of_range',
    ]);
    expect(await bad({ waveSizes: [1, 0, 100_001, 2.5] })).toEqual([
      'waveSizes.1:out_of_range',
      'waveSizes.2:out_of_range',
      'waveSizes.3:out_of_range',
    ]);
    expect(await bad({ observeMinutes: -1 })).toEqual(['observeMinutes:out_of_range']);
    expect(await bad({ observeMinutes: 1_441 })).toEqual(['observeMinutes:out_of_range']);
    expect(await bad({ maxFailures: -1 })).toEqual(['maxFailures:out_of_range']);
    expect(await bad({ errorThreshold: 0 })).toEqual(['errorThreshold:out_of_range']);
    expect(await bad({ note: 'x'.repeat(501) })).toEqual(['note:out_of_range']);
    expect(await bad({ selector: { tenantIds: Array.from({ length: 1_001 }, newId) } })).toEqual([
      'selector.tenantIds:out_of_range',
    ]);
    expect(
      await bad({ selector: { tenantIds: ['nope'], excludeTenantIds: [7 as never] } }),
    ).toEqual(['selector.tenantIds.0:invalid_shape', 'selector.excludeTenantIds.0:invalid_shape']);
    expect(await bad({ selector: { planKeys: [''], other: [] } as never })).toEqual([
      'selector.other:invalid_shape',
      'selector.planKeys.0:invalid_shape',
    ]);
    expect(await bad({ templateId: 'nope', version: 0 })).toEqual([
      'templateId:invalid_shape',
      'version:invalid_shape',
    ]);
    // The version must be a published row: unknown version, unknown template, a draft.
    expect(await bad({ version: 3 })).toEqual(['version:unknown_template_version']);
    expect(await bad({ templateId: newId() })).toEqual(['version:unknown_template_version']);
    await withConn('admin', 'platform', (conn) =>
      saveTemplateDraft(conn, staff, otherTemplateId, [
        add(newId(), 'record_type', 'draft_only', {
          name: { en: 'Draft' },
          pluralName: { en: 'Drafts' },
          storage: 'json',
        }),
      ]),
    );
    expect(await bad({ templateId: otherTemplateId, version: 2 })).toEqual([
      'version:unknown_template_version',
    ]);
    expect(
      await platform(
        'select count(*)::int as n from platform.rollouts where template_id = $1::uuid',
        [templateId],
      ),
    ).toEqual([{ n: 0 }]);

    // The defaults are the columns' own; a second open rollout of the template is refused.
    const first = await create({ note: 'first', selector: { tenantIds: [planned[0] as string] } });
    expect(first).toMatchObject({
      templateId,
      targetVersion: 2,
      state: 'planning',
      selector: { tenantIds: [planned[0]] },
      waveSizes: [10, 50, 250],
      observeMinutes: 30,
      maxFailures: 0,
      errorThreshold: 5,
      currentWave: null,
      note: 'first',
      createdBy: staff.staffId,
      plannedAt: null,
    });
    expect(first.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(await bad({})).toEqual(['ConfigConflictError:rollout_open']);
    await cancel(first.id);
    const second = await create({
      waveSizes: [1],
      observeMinutes: 0,
      maxFailures: 2,
      errorThreshold: 9,
    });
    expect(second).toMatchObject({
      waveSizes: [1],
      observeMinutes: 0,
      maxFailures: 2,
      errorThreshold: 9,
    });
    await cancel(second.id);
  });
});

describe('planRolloutPage', () => {
  it('plans only pinned candidates page by page, writes nothing to a tenant, and assigns waves with tenant number one first', async () => {
    const before = await tenantWrites();
    expect(before.config_versions).toBeGreaterThan(0);
    const rollout = await create({
      waveSizes: [2, 3],
      selector: {
        tenantIds: [...planned, blocked, atTarget, otherTemplate, unprovisioned, hiddenBySnapshot],
      },
    });
    // The candidates, by id: every selected tenant except the one whose snapshot is at the target.
    const candidates = [...planned, blocked, atTarget, otherTemplate, unprovisioned].sort();

    // No time left: nothing started, nothing written, the cursor stays.
    expect(await page(rollout.id, { pageSize: 2, left: () => 0 })).toEqual({
      planned: 0,
      blocked: 0,
      skipped: 0,
      finished: false,
    });
    expect((await rolloutRow(rollout.id)).cursor).toEqual({});
    expect(await targets(rollout.id)).toEqual([]);

    // Time runs out mid-page: the first candidate is planned, the second is not started, and the
    // cursor stops at the first.
    let budget = 1;
    const cut = await page(rollout.id, { pageSize: 2, left: () => budget-- });
    expect((await rolloutRow(rollout.id)).cursor).toEqual({ plan: { after: candidates[0] } });
    const firstRows = await targets(rollout.id);
    expect(firstRows.map((t) => t.tenant_id).every((id) => id === candidates[0])).toBe(true);
    expect(cut.planned + cut.blocked + cut.skipped).toBe(firstRows.length);

    // The rest in pages of two, each resuming from the cursor, which only moves forward.
    const sum = { planned: cut.planned, blocked: cut.blocked, skipped: cut.skipped };
    let after = candidates[0] as string;
    for (let n = 0; ; n++) {
      expect(n).toBeLessThan(20);
      const r = await page(rollout.id, { pageSize: 2 });
      sum.planned += r.planned;
      sum.blocked += r.blocked;
      sum.skipped += r.skipped;
      if (r.finished) break;
      const next = (await rolloutRow(rollout.id)).cursor.plan?.after as string;
      expect(next > after).toBe(true);
      after = next;
    }
    expect(after).toBe(candidates.at(-1));

    const rows = await targets(rollout.id);
    // Each tenant once; no row for the tenant of another template, the unprovisioned one and the
    // one the snapshot hid.
    expect(rows.map((t) => t.tenant_id)).toEqual([...planned, blocked, atTarget].sort());
    expect(sum).toEqual({ planned: 7, blocked: 1, skipped: 1 });

    const byId = new Map(rows.map((t) => [t.tenant_id, t]));
    for (const id of planned) {
      expect(byId.get(id)).toMatchObject({
        state: 'planned',
        from_version: 1,
        summary: { added: 1, changed: 0, removed: 1, kept: 0, merged: 0 },
        issues: null,
        error_code: null,
      });
      expect(byId.get(id)?.planned_at?.toISOString()).toBe(NOW.toISOString());
    }
    // Planned tenants had no health snapshot: they were read directly.
    expect(
      await platform(
        'select count(*)::int as n from platform.tenant_health where tenant_id = any($1::uuid[])',
        [planned],
      ),
    ).toEqual([{ n: 0 }]);
    expect(byId.get(atTarget)).toMatchObject({
      state: 'skipped',
      error_code: 'at_target',
      from_version: 2,
      wave: null,
    });
    const refused = byId.get(blocked);
    expect(refused).toMatchObject({ state: 'blocked', from_version: 1, wave: null });
    expect(refused?.issues).toEqual([{ path: `objects.${NEW_CODE}`, code: 'duplicate_key' }]);

    // Waves: tenant number one wave 0, then sizes [2, 3] by tenant id, the rest wave 3.
    expect(byId.get(planned[0] as string)?.wave).toBe(0);
    const others = planned.slice(1).sort();
    expect(others.map((id) => byId.get(id)?.wave)).toEqual([1, 1, 2, 2, 2, 3]);

    const done = await rolloutRow(rollout.id);
    expect(done.state).toBe('ready');
    expect(done.planned_at?.toISOString()).toBe(NOW.toISOString());
    expect(done.finished_at).toBeNull();
    // A finished rollout has nothing more to plan.
    expect(await page(rollout.id)).toEqual({ planned: 0, blocked: 0, skipped: 0, finished: true });

    expect(await tenantWrites()).toEqual(before);
    await cancel(rollout.id);
  });

  it('takes only the tenants matching the plan keys, less the exclusions', async () => {
    const rollout = await create({
      selector: {
        tenantIds: [...planned, blocked, atTarget],
        planKeys: [PLAN_B],
        excludeTenantIds: [onPlanB[0] as string],
      },
    });
    const sum = await planAll(rollout.id);
    expect(sum).toMatchObject({ planned: 1, blocked: 0, skipped: 0 });
    expect(await targets(rollout.id)).toMatchObject([
      { tenant_id: onPlanB[1], state: 'planned', wave: 1 },
    ]);
    expect((await rolloutRow(rollout.id)).state).toBe('ready');
    await cancel(rollout.id);
  });

  it('ends empty when nothing is planned, and a caller that does not hold the rollout writes nothing', async () => {
    const rollout = await create({
      selector: { tenantIds: [atTarget, otherTemplate, unprovisioned] },
    });
    // Another holder leases it: a page without that holder writes nothing.
    await platform(
      `update platform.rollouts set cursor = '{"holder": "someone"}' where id = $1::uuid`,
      [rollout.id],
    );
    expect(await page(rollout.id)).toEqual({ planned: 0, blocked: 0, skipped: 0, finished: false });
    expect(await targets(rollout.id)).toEqual([]);
    const held = await page(rollout.id, { holder: 'someone' });
    expect(held).toEqual({ planned: 0, blocked: 0, skipped: 1, finished: false });
    expect(await page(rollout.id, { holder: 'someone' })).toMatchObject({ finished: true });
    expect(await targets(rollout.id)).toMatchObject([
      { tenant_id: atTarget, state: 'skipped', error_code: 'at_target' },
    ]);
    const row = await rolloutRow(rollout.id);
    expect(row.state).toBe('empty');
    expect(row.planned_at?.toISOString()).toBe(NOW.toISOString());
    expect(row.finished_at?.toISOString()).toBe(NOW.toISOString());
    // Empty is not open: another rollout of the template may be created.
    const next = await create({ selector: { tenantIds: [unprovisioned] } });
    await cancel(next.id);
  });
});

it('a tenant whose records hold old values of a field that comes back with another type is blocked (type_changed)', async () => {
  const [type, code] = [newId(), newId()];
  const codeAs = (as: string) =>
    add(code, 'field', 'code', { typeId: type, name: { en: 'Code' }, type: as, order: 10 });
  await withConn('admin', 'platform', async (conn: SqlRunner) => {
    const made = await createTemplate(conn, staff, { key: `t11e_plr_${SUFFIX}`, name: 'Retyped' });
    retypedTemplateId = made.id;
    const thing = {
      name: { en: 'Thing' },
      pluralName: { en: 'Things' },
      storage: 'json',
    };
    for (const ops of [
      [add(type, 'record_type', 'thing', thing), codeAs('text')],
      [{ op: 'remove', id: code } as DraftOp],
      [codeAs('number')],
    ]) {
      await saveTemplateDraft(conn, staff, retypedTemplateId, ops);
      await publishTemplateVersion(conn, staff, retypedTemplateId);
    }
  });
  const at = (version: number) => ({ templateId: retypedTemplateId, version });
  const holds = await tenant([at(1)]);
  const empty = await tenant([at(1)]);
  const allow = { allow: true } as const;
  await createRecordStore({
    db: getTenantDb(holds),
    schema: toSchemaView(effectiveConfig(await loadConfigInput(holds))),
    policy: {
      types: {},
      all: { read: allow, create: allow, update: allow, delete: allow, hidden: [], readonly: [] },
    },
    actor: staff,
  }).create(type, { values: { [code]: 'abc' } });
  expect(await applyUpgrade([holds, empty], at(2), staff)).toMatchObject([
    { ok: true },
    { ok: true },
  ]);

  const rollout = await create({
    templateId: retypedTemplateId,
    version: 3,
    selector: { tenantIds: [holds, empty] },
  });
  expect(await planAll(rollout.id)).toMatchObject({ planned: 1, blocked: 1, skipped: 0 });
  const rows = new Map((await targets(rollout.id)).map((r) => [r.tenant_id, r]));
  expect(rows.get(empty)).toMatchObject({ state: 'planned', issues: null });
  expect(rows.get(holds)).toMatchObject({
    state: 'blocked',
    issues: [{ path: `objects.${code}`, code: 'type_changed' }],
  });
  await cancel(rollout.id);
});
