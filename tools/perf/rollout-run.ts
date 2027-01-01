// The KF3 harness (docs/design/part-11.md section 9, autobuild/steps/T11E-contract.md section 8): a
// rollout over the fleet of `pnpm perf:fleet-seed --template kf3_rollout@<n>` on database
// `erp_perf`, in process, through the product's own calls. Run by `pnpm kpi:rollout`
// (tools/kpi/rollout.mjs), which judges the one line `KF3_RESULT {json}` it prints.
//
// `--prepare`: makes sure the KPI's own template `kf3_rollout` is published with a pair of
// versions n and n+1 (n has a record type and a field `code`; n+1 removes that field and adds
// another field `code`), publishing only what is missing, and prints `KF3_TEMPLATE {json}` with
// the pair. A published template version is never deleted, so later runs reuse the pair.
//
// Without it: reads the pair again, then `createRollout` of n+1 over exactly the active fleet
// tenants (`selector.tenantIds`, default wave sizes, `observeMinutes` 0), and `runRolloutTick`
// again and again (budget 20,000 ms, the worker's; `rolloutIds` this rollout; cursor prefix `kf3`;
// `now` 30 s later each time, the worker's pace; no mail settings; the real clock) until it is
// `ready`. Then one target of wave 2 is made to fail for real: the tenant overrides the field
// `code` of version n in its own configuration and publishes it, so the upgrade to n+1 would give
// two fields `code` and `applyUpgrade` refuses it (no seam replaces `applyUpgrade`). Then
// `startRollout`, ticks until the rollout stops (the gate pauses it after wave 2), a reading of
// every target and of every tenant's configuration versions at that moment, `resumeRollout`, and
// ticks until it is `done`. "Applied once" is read from the tenants' own `tenant.config_versions`
// (versions of source `upgrade` pinning n+1), not from the rollout's rows. Writes nothing it does
// not leave to the cleanup of tools/kpi/rollout.mjs (the rollout, its targets, its alert, the
// `kf3.*` cursors, the fleet).
import { performance } from 'node:perf_hooks';
import type { DraftOp } from '../../packages/config/src/index.ts';
import {
  applyDraftOps,
  getDraft,
  getPublished,
  publish,
} from '../../packages/config/src/server/index.ts';
import { loadDbEnv } from '../../packages/db/src/env.ts';
import { newId } from '../../packages/db/src/id.ts';
import { getTenantDb } from '../../packages/db/src/index.ts';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../packages/server-admin/src/config/template-store.ts';
import {
  createRollout,
  resumeRollout,
  runRolloutTick,
  startRollout,
} from '../../packages/server-admin/src/fleet/rollouts/index.ts';
import { addRolloutStaff } from '../../packages/server-admin/test/rollouts/staff.ts';
import { psql } from '../db/lib.mjs';
import { connectSeed } from '../seed/connect.mjs';
import { usePerfEnv } from './model.ts';

export const KF3_TEMPLATE_KEY = 'kf3_rollout';
/** The staff worker's budget and pace (ROLLOUT_WORKER_BUDGET_MS, ROLLOUT_WORKER_EVERY_MS). */
export const KF3_BUDGET_MS = 20_000;
export const KF3_STEP_MS = 30_000;
/** Ticks per phase before the harness gives up (the judge then finds the phase unfinished). */
export const KF3_MAX_TICKS = 300;
const PREFIX = 'kf3';
const FIELD_KEY = 'code';

const round = (n: number): number => Math.round(n * 10) / 10;
const staff = { userId: null, staffId: newId(), requestId: 'kpi-rollout' };

interface Conn {
  query: (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
}

interface TemplateObject {
  id: string;
  kind: string;
  key: string;
  body: unknown;
}
interface Pair {
  templateId: string;
  from: number;
  to: number;
  /** The id of the field `code` of version `from`, the one the planted tenant overrides. */
  oldField: string;
  /** Its body in version `from`. */
  oldBody: Record<string, unknown>;
}

const add = (o: TemplateObject): DraftOp => ({ op: 'add', object: o }) as DraftOp;
const codeField = (typeId: string): TemplateObject => ({
  id: newId(),
  kind: 'field',
  key: FIELD_KEY,
  body: { typeId, name: { en: 'Code' }, type: 'text', order: 10 },
});

async function versionsOf(conn: Conn, templateId: string) {
  const rows = await conn.query(
    `select version, doc from platform.template_versions
      where template_id = $1::uuid and status = 'published' order by version`,
    [templateId],
  );
  return rows.map((r) => {
    const doc = (typeof r.doc === 'string' ? JSON.parse(r.doc) : r.doc) as {
      objects: TemplateObject[];
    };
    return { version: Number(r.version), objects: doc.objects };
  });
}

const fieldOf = (objects: TemplateObject[]) =>
  objects.find((o) => o.kind === 'field' && o.key === FIELD_KEY);

/**
 * The pair n, n+1 of the KPI's template: the two newest published versions when the newer one
 * replaces the field `code` of the older one. With `publishMissing`, creates the template and
 * publishes what is missing first.
 */
async function pairOf(conn: Conn, publishMissing: boolean): Promise<Pair> {
  const [found] = await conn.query('select id::text as id from platform.templates where key = $1', [
    KF3_TEMPLATE_KEY,
  ]);
  let templateId = found?.id ? String(found.id) : null;
  if (!templateId) {
    if (!publishMissing) throw new Error(`the template ${KF3_TEMPLATE_KEY} is missing`);
    templateId = (
      await createTemplate(conn as never, staff, { key: KF3_TEMPLATE_KEY, name: 'KF3 rollout' })
    ).id;
  }
  const isPair = (vs: Awaited<ReturnType<typeof versionsOf>>): boolean => {
    const [older, newer] = vs.slice(-2);
    const a = older && fieldOf(older.objects);
    const b = newer && fieldOf(newer.objects);
    return Boolean(a && b && a.id !== b.id);
  };
  let versions = await versionsOf(conn, templateId);
  for (let i = 0; i < 2 && !isPair(versions); i++) {
    if (!publishMissing) throw new Error(`the template ${KF3_TEMPLATE_KEY} has no version pair`);
    const last = versions[versions.length - 1];
    const field = last ? fieldOf(last.objects) : undefined;
    const type = last?.objects.find((o) => o.kind === 'record_type');
    if (!last || !field || !type) {
      // The first version: a record type and its field `code`.
      const typeId = newId();
      await saveTemplateDraft(conn as never, staff, templateId, [
        add({
          id: typeId,
          kind: 'record_type',
          key: 'kf3_thing',
          body: { name: { en: 'Thing' }, pluralName: { en: 'Things' }, storage: 'json' },
        }),
        add(codeField(typeId)),
      ]);
    } else {
      // The next version: the field `code` replaced by another field `code`.
      await saveTemplateDraft(conn as never, staff, templateId, [
        { op: 'remove', id: field.id } as DraftOp,
        add(codeField(type.id)),
      ]);
    }
    await publishTemplateVersion(conn as never, staff, templateId);
    versions = await versionsOf(conn, templateId);
  }
  if (!isPair(versions)) throw new Error(`the template ${KF3_TEMPLATE_KEY} has no version pair`);
  const [older, newer] = versions.slice(-2) as [(typeof versions)[0], (typeof versions)[0]];
  const oldField = fieldOf(older.objects);
  if (!oldField) throw new Error('the older version has no field code');
  return {
    templateId,
    from: older.version,
    to: newer.version,
    oldField: oldField.id,
    oldBody: oldField.body as Record<string, unknown>,
  };
}

async function withPlatform<T>(fn: (conn: Conn) => Promise<T>): Promise<T> {
  const sql = connectSeed(loadDbEnv('admin', process.env).platformUrl);
  try {
    return await fn({
      query: async (text, params = []) =>
        (await sql.unsafe(text, params as never[])).map((r: Record<string, unknown>) => ({
          ...r,
        })),
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** Rows of a superuser query (`-At`: one row a line, columns split by `|`). */
const rowsOf = (sql: string): string[][] =>
  psql(sql, { db: 'erp_perf' })
    .split('\n')
    .filter((l: string) => l !== '')
    .map((l: string) => l.split('|'));

const uuidArray = (ids: readonly string[]): string =>
  `array[${ids.map((id) => `'${id}'`).join(',')}]::uuid[]`;

/**
 * For every tenant, how many configuration versions of source `upgrade` pin the target version,
 * read from the tenants' own `tenant.config_versions` (as the superuser: row-level security binds
 * every other role to one tenant).
 */
function upgradesOf(tenantIds: readonly string[], pair: Pair): Map<string, number> {
  const pin = JSON.stringify([{ templateId: pair.templateId, version: pair.to }]);
  const counts = new Map(tenantIds.map((id) => [id, 0]));
  for (const [tenantId, n] of rowsOf(
    `select tenant_id::text, count(*) from tenant.config_versions
      where tenant_id = any(${uuidArray(tenantIds)}) and source = 'upgrade'
        and pins @> '${pin}'::jsonb
      group by tenant_id`,
  )) {
    if (tenantId) counts.set(tenantId, Number(n));
  }
  return counts;
}

interface TargetRow {
  t: string;
  w: number | null;
  s: string;
  /** Upgrade versions to the target the tenant holds. */
  u: number;
  code: string | null;
}

/** Every target of the rollout with its tenant's upgrade versions. */
function targetsOf(rolloutId: string, pair: Pair): TargetRow[] {
  const rows = rowsOf(
    `select tenant_id::text, coalesce(wave::text, ''), state, coalesce(error_code, '')
       from platform.rollout_targets where rollout_id = '${rolloutId}'::uuid order by tenant_id`,
  );
  const upgrades = upgradesOf(
    rows.map((r) => r[0] as string),
    pair,
  );
  return rows.map(([t, w, s, code]) => ({
    t: t as string,
    w: w === '' ? null : Number(w),
    s: s as string,
    u: upgrades.get(t as string) ?? 0,
    code: code === '' ? null : (code as string),
  }));
}

function rolloutRow(rolloutId: string) {
  const [r] = rowsOf(
    `select state, coalesce(pause_reason, ''), coalesce(current_wave::text, '')
       from platform.rollouts where id = '${rolloutId}'::uuid`,
  );
  if (!r) throw new Error('the rollout is gone');
  return {
    state: r[0] as string,
    pauseReason: r[1] === '' ? null : (r[1] as string),
    wave: r[2] === '' ? null : Number(r[2]),
  };
}

interface TickRow {
  phase: string;
  tick: number;
  now: string;
  wallMs: number;
  elapsedMs: number;
  budgetMs: number;
  state: string;
  planned: number;
  applied: number;
  failed: number;
  gate: string | null;
  stoppedEarly: boolean;
  errors: string[];
}

async function prepare(): Promise<void> {
  const pair = await withPlatform((conn) => pairOf(conn, true));
  const { templateId, from, to } = pair;
  console.log(`KF3_TEMPLATE ${JSON.stringify({ key: KF3_TEMPLATE_KEY, templateId, from, to })}`);
}

async function run(): Promise<void> {
  const pair = await withPlatform((conn) => pairOf(conn, false));
  const tenants = rowsOf(
    `select id::text from platform.tenants
      where subdomain ~ '^fleet-[0-9]+$' and status = 'active' order by id`,
  ).map((r) => r[0] as string);
  if (tenants.length === 0) throw new Error('no active fleet tenant: run the seed first');
  const staffTenants = rowsOf(
    `select o.tenant_id::text from platform.tenant_overrides o
       join platform.tenants t on t.id = o.tenant_id
      where t.subdomain ~ '^fleet-[0-9]+$' and o.features -> 'staff' = 'true'::jsonb`,
  ).map((r) => r[0] as string);
  const pinnedBefore = upgradesOf(tenants, pair);

  const start = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  let n = 0;
  const nowOf = () => new Date(start.getTime() + n * KF3_STEP_MS);
  const ticks: TickRow[] = [];
  const phases: Record<string, number> = {};
  const began = performance.now();

  let t0 = performance.now();
  const rollout = await createRollout(
    {
      templateId: pair.templateId,
      version: pair.to,
      selector: { tenantIds: tenants },
      observeMinutes: 0,
      note: 'KF3 (pnpm kpi:rollout)',
    },
    staff,
  );
  const id = rollout.id;

  /** Ticks until the rollout leaves the states of `whileIn`, or KF3_MAX_TICKS ticks ran. */
  async function tickWhile(phase: string, whileIn: string[]): Promise<string> {
    let state = rolloutRow(id).state;
    for (let i = 0; i < KF3_MAX_TICKS && whileIn.includes(state); i++) {
      const now = nowOf();
      n++;
      const t = performance.now();
      const summary = await runRolloutTick({
        budgetMs: KF3_BUDGET_MS,
        now,
        cursorPrefix: PREFIX,
        rolloutIds: [id],
        deps: { alert: { env: {} } },
      });
      const wallMs = round(performance.now() - t);
      const mine = summary.rollouts[id];
      state = rolloutRow(id).state;
      ticks.push({
        phase,
        tick: ticks.length + 1,
        now: now.toISOString(),
        wallMs,
        elapsedMs: round(summary.elapsedMs),
        budgetMs: KF3_BUDGET_MS,
        state,
        planned: mine?.planned ?? 0,
        applied: mine?.applied ?? 0,
        failed: mine?.failed ?? 0,
        gate: mine?.gate ?? null,
        stoppedEarly: summary.stoppedEarly,
        errors: summary.errors,
      });
    }
    return state;
  }

  const planState = await tickWhile('plan', ['planning']);
  phases.plan = round(performance.now() - t0);
  const planned = targetsOf(id, pair);

  // The planted failure: the first target of wave 2 overrides the field `code` of version n in its
  // own configuration, after planning.
  const victim = planned.find((t) => t.w === 2 && t.s === 'planned');
  let plant: Record<string, unknown> | null = null;
  if (planState === 'ready' && victim) {
    const db = getTenantDb(victim.t);
    const before = await getPublished(db);
    const draft = await getDraft(db);
    if (!before || !draft) throw new Error('the planted tenant has no configuration');
    const actor = { userId: newId(), staffId: null, requestId: 'kpi-rollout-plant' };
    const opened = await applyDraftOps(db, actor, {
      expectedRev: draft.rev,
      ops: [
        {
          op: 'update',
          id: pair.oldField,
          body: { ...pair.oldBody, name: { en: 'Our code' } },
        } as DraftOp,
      ],
    });
    const after = await publish(db, actor, {
      baseVersion: before.version,
      expectedRev: opened.rev,
    });
    plant = {
      tenantId: victim.t,
      wave: victim.w,
      versionBefore: before.version,
      versionAfter: after.version,
      pinsAfter: after.pins,
    };
  }

  let runState = planState;
  let atPause: Record<string, unknown> | null = null;
  let finalState = planState;
  if (planState === 'ready') {
    t0 = performance.now();
    await addRolloutStaff(staff.staffId);
    await startRollout(id, staff, { now: nowOf() });
    runState = await tickWhile('run', ['running']);
    phases.run = round(performance.now() - t0);
    const r = rolloutRow(id);
    atPause = { ...r, targets: targetsOf(id, pair) };
    finalState = runState;
    if (runState === 'paused') {
      t0 = performance.now();
      await resumeRollout(id, staff);
      finalState = await tickWhile('resume', ['running']);
      phases.resume = round(performance.now() - t0);
    }
  }
  const totalMs = round(performance.now() - began);
  const result = {
    template: { key: KF3_TEMPLATE_KEY, templateId: pair.templateId, from: pair.from, to: pair.to },
    rolloutId: id,
    tenants: tenants.length,
    staffTenants,
    upgradesBefore: [...pinnedBefore.values()].reduce((a, b) => a + b, 0),
    planState,
    runState,
    finalState,
    plant,
    planned: planned.map(({ t, w, s }) => ({ t, w, s })),
    atPause,
    final: targetsOf(id, pair),
    ticks,
    phasesMs: phases,
    totalMs,
    budgetMs: KF3_BUDGET_MS,
    stepMs: KF3_STEP_MS,
  };
  // The line is long: it is flushed before the process exits.
  await new Promise<void>((resolve) =>
    process.stdout.write(`KF3_RESULT ${JSON.stringify(result)}\n`, () => resolve()),
  );
}

try {
  usePerfEnv();
  delete process.env.ALERT_EMAILS;
  if (process.argv.includes('--prepare')) await prepare();
  else await run();
  // The tenant database pools of `getTenantDb` stay open; the work is done.
  process.exit(0);
} catch (e) {
  console.error(`rollout-run: ${(e as Error).message}`);
  process.exit(1);
}
