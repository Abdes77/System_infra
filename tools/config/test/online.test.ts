// The online step 0400_config_object_rows as `pnpm db:online` loads it (T04S07): over several
// tenants it moves each to storage 2; stopped after the first tenant and started again, it
// finishes the rest and leaves the first alone; a failing tenant is recorded with its reason and
// the others are moved; a second full run changes no row. The runner's `forEachTenant` is
// played here over the test's own tenants (the test database holds the tenants of other tests,
// which a real pass would move as well), with the same cursor: the last finished tenant.
//
// The online step 0401_config_overrides likewise (T04S17): it converts the whole-body overrides
// of every tenant in storage 2, reports a tenant in storage 1 as skipped and one whose proof
// fails as failed, resumes after a stop, and a second run changes no row. `tools/config/
// storage.ts --to-patches` converts one tenant; `--check patches` fails before and passes after.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { effectiveConfig } from '../../../packages/config/src/index.ts';
import { toRows } from '../../../packages/config/src/server/convert.ts';
import { getPublished } from '../../../packages/config/src/server/index.ts';
import { layersOf } from '../../../packages/config/src/server/tenant-store.ts';
import {
  CRM,
  layerOf,
  purgeTenants,
  type Tenant,
} from '../../../packages/config/test/contract/helpers.ts';
import {
  buildStorage1,
  type ConvertFixture,
  convertFixture,
  migratorDb,
  publishConvertTemplates,
  readsOf,
  storedOf,
} from '../../../packages/config/test/server/convert-support.ts';
import type { Json, OnlineStep, OnlineStepContext } from '../../../packages/db/src/contract.ts';
import { loadSteps } from '../../../packages/db/src/online.ts';
import { platformApi } from '../../../packages/db/src/platform-api.ts';
import { tenantDbFor } from '../../../packages/db/src/tenant-db.ts';
import { runStorage } from '../storage.ts';

const STEP = '0400_config_object_rows';
const STEP_PATCHES = '0401_config_overrides';

/** The state the runner keeps for a step: its saved state and the tenant cursor. */
interface Runner {
  state: Json | null;
  cursor: string | null;
}

/**
 * A context as `runOnline` gives one, over `tenants` in id order: it resumes after the cursor,
 * and with `stopAfter` it stops (as a process that dies) once that many tenants finished.
 */
function contextOf(runner: Runner, tenants: string[], stopAfter?: number): OnlineStepContext {
  const ctx: OnlineStepContext = {
    state: runner.state,
    async saveState(state) {
      runner.state = state;
      ctx.state = state;
    },
    platform: platformApi('migrator'),
    env: process.env,
    async forEachTenant(fn) {
      let finished = 0;
      for (const id of [...tenants].sort()) {
        if (runner.cursor !== null && id <= runner.cursor) continue;
        await fn(tenantDbFor(id, 'migrator'), id);
        runner.cursor = id;
        finished += 1;
        if (stopAfter !== undefined && finished >= stopAfter) throw new Error('process stopped');
      }
      runner.cursor = null;
    },
  };
  return ctx;
}

let step: OnlineStep;
let patchStep: OnlineStep;
const fixtures = ['v1-tenant-customized', 'open-draft', 'orphan-and-tombstone', 'thirty-versions'];

beforeAll(async () => {
  await publishConvertTemplates();
  const steps = await loadSteps();
  const found = steps.find((s) => s.id === STEP);
  if (!found) throw new Error(`the step ${STEP} is not in packages/db/online`);
  step = found;
  const patches = steps.find((s) => s.id === STEP_PATCHES);
  if (!patches) throw new Error(`the step ${STEP_PATCHES} is not in packages/db/online`);
  patchStep = patches;
  // 0401 runs after 0400 (file order).
  expect(steps.map((s) => s.id).indexOf(STEP_PATCHES)).toBe(steps.indexOf(found) + 1);
});
afterAll(() => purgeTenants());

/** Runs the step (0400 unless another is given) and answers the lines it printed. */
async function runStep(ctx: OnlineStepContext, which?: OnlineStep): Promise<string[]> {
  const log = console.log;
  const out: string[] = [];
  console.log = (...args: unknown[]) => {
    out.push(args.map(String).join(' '));
  };
  try {
    await (which ?? step).run(ctx);
  } finally {
    console.log = log;
  }
  return out;
}

const snapshot = async (tenants: Tenant[]) => Promise.all(tenants.map((t) => storedOf(t)));

describe(`the online step ${STEP}`, () => {
  it('is loaded from packages/db/online and moves every tenant to storage 2', async () => {
    const tenants = await Promise.all(fixtures.map((f) => buildStorage1(convertFixture(f))));
    const reads = await Promise.all(tenants.map(readsOf));
    const runner: Runner = { state: null, cursor: null };
    const ids = tenants.map((t) => t.tenantId);
    const out = await runStep(contextOf(runner, ids));
    expect(out.at(-1)).toBe(
      `config rows: ${tenants.length} tenant(s) moved to storage 2, 0 left alone, 0 failed`,
    );
    for (const [i, t] of tenants.entries()) {
      expect((await storedOf(t)).state).toMatchObject({ storage: 2 });
      expect(await readsOf(t)).toEqual(reads[i]);
    }
    expect(runner.cursor).toBeNull();
  });

  it('stopped after the first tenant and started again, it finishes the rest and leaves the first alone', async () => {
    const tenants = await Promise.all(fixtures.map((f) => buildStorage1(convertFixture(f))));
    const ids = tenants.map((t) => t.tenantId);
    const sorted = [...tenants].sort((a, b) => (a.tenantId < b.tenantId ? -1 : 1));
    const first = sorted[0] as Tenant;
    const runner: Runner = { state: null, cursor: null };
    await expect(runStep(contextOf(runner, ids, 1))).rejects.toThrow('process stopped');
    expect(runner.cursor).toBe(first.tenantId);
    const states = await Promise.all(sorted.map(async (t) => (await storedOf(t)).state?.storage));
    expect(states).toEqual([2, ...sorted.slice(1).map(() => 1)]);
    const firstAfterStop = await storedOf(first);

    // Started again: it resumes after the first tenant.
    const out = await runStep(contextOf(runner, ids));
    expect(out.at(-1)).toBe(
      `config rows: ${tenants.length - 1} tenant(s) moved to storage 2, 0 left alone, 0 failed`,
    );
    expect(await storedOf(first)).toEqual(firstAfterStop);
    for (const t of sorted) expect((await storedOf(t)).state).toMatchObject({ storage: 2 });
  });

  it('records a failing tenant with its reason and moves the others; a second full run changes no row', async () => {
    const tenants = await Promise.all(fixtures.map((f) => buildStorage1(convertFixture(f))));
    const broken = convertFixture('v1-tenant-customized');
    broken.versions.push({
      pins: broken.versions[0]?.pins ?? [],
      source: 'publish',
      doc: { schemaVersion: 1, objects: [{ id: 'x', kind: 'nope' }] } as never,
    });
    const bad = await buildStorage1(broken);
    const all = [...tenants, bad];
    const ids = all.map((t) => t.tenantId);
    const badBefore = await storedOf(bad);
    const runner: Runner = { state: null, cursor: null };
    const out = await runStep(contextOf(runner, ids));
    const reason = (runner.state as { failed: { tenantId: string; reason: string }[] }).failed;
    expect(reason).toHaveLength(1);
    expect(reason[0]?.tenantId).toBe(bad.tenantId);
    expect(reason[0]?.reason).toMatch(/config version 4 cannot be read/);
    // The last lines of the output name it.
    expect(out.slice(-3)).toEqual([
      `config rows: ${tenants.length} tenant(s) moved to storage 2, 0 left alone, 1 failed`,
      `config rows: FAILED ${bad.tenantId}: ${reason[0]?.reason}`,
      'config rows: move them with tsx tools/config/storage.ts --to-rows --tenant <id>',
    ]);
    // The failing tenant was rolled back whole; the others are in storage 2.
    expect(await storedOf(bad)).toEqual(badBefore);
    for (const t of tenants) expect((await storedOf(t)).state).toMatchObject({ storage: 2 });

    // A second full pass: no row of any tenant changes; the failure is still recorded.
    const before = await snapshot(all);
    const again = await runStep(contextOf(runner, ids));
    expect(await snapshot(all)).toEqual(before);
    expect(again.slice(-3, -1)).toEqual([
      `config rows: 0 tenant(s) moved to storage 2, ${tenants.length} left alone, 1 failed`,
      `config rows: FAILED ${bad.tenantId}: ${reason[0]?.reason}`,
    ]);
    expect((runner.state as { failed: unknown[] }).failed).toHaveLength(1);
  });
});

/** A tenant of a fixture, moved to storage 2 (as step 0400 leaves it). */
async function inStorage2(name: string): Promise<Tenant> {
  const t = await buildStorage1(convertFixture(name));
  await toRows(migratorDb(t));
  return t;
}

/** A fixture with an override no patch can store: a role under a template nav item's id. */
function unprovable(): ConvertFixture {
  const fx = convertFixture('v1-tenant-customized');
  const last = fx.versions.at(-1) as ConvertFixture['versions'][number];
  const taken = new Set(last.doc.objects.map((o) => o.id));
  const below = effectiveConfig({
    layers: [layerOf('crm-template-v1')],
    doc: { schemaVersion: 2, objects: [] },
  }).objects;
  const nav = below.find((o) => o.kind === 'nav_item' && !taken.has(o.id));
  const role = below.find((o) => o.kind === 'role');
  if (!nav || !role) throw new Error('the template has no nav item or role');
  last.doc.objects.push({
    id: nav.id,
    kind: 'role',
    key: nav.key,
    rev: 1,
    base: { layer: CRM, rev: nav.rev },
    body: role.body,
  } as never);
  return fx;
}

/** The whole-body overrides of objects live below that the published version still holds. */
async function wholeOverrides(t: Tenant): Promise<number> {
  const published = await getPublished(t.db);
  if (!published) return 0;
  const below = new Set(
    effectiveConfig({
      layers: await layersOf(published.pins),
      doc: { schemaVersion: 2, objects: [] },
    }).objects.map((o) => o.id),
  );
  return published.doc.objects.filter(
    (o) => o.base && !('patch' in o) && o.removed !== true && below.has(o.id),
  ).length;
}

const withOverrides = [
  'v1-tenant-customized',
  'open-draft',
  'overrides-all-kinds',
  'thirty-versions',
];

describe(`the online step ${STEP_PATCHES}`, () => {
  it('is loaded from packages/db/online and converts every tenant in storage 2; one in storage 1 is skipped', async () => {
    const tenants = await Promise.all(withOverrides.map(inStorage2));
    const old = await buildStorage1(convertFixture('v1-tenant-overridden-page'));
    const plain = await inStorage2('v1-tenant-empty');
    const ids = [...tenants, old, plain].map((t) => t.tenantId);
    for (const t of tenants) expect(await wholeOverrides(t)).toBeGreaterThan(0);
    const runner: Runner = { state: null, cursor: null };
    const out = await runStep(contextOf(runner, ids), patchStep);
    expect(out.slice(-3)).toEqual([
      `config patches: ${tenants.length} tenant(s) converted, 1 left alone, 1 skipped, 0 failed`,
      `config patches: SKIPPED ${old.tenantId}: in storage 1; move it with tsx tools/config/storage.ts --to-rows first`,
      'config patches: convert them with tsx tools/config/storage.ts --to-patches --tenant <id>',
    ]);
    expect(runner.state).toEqual({
      failed: [],
      skipped: [
        {
          tenantId: old.tenantId,
          reason: 'in storage 1; move it with tsx tools/config/storage.ts --to-rows first',
        },
      ],
    });
    for (const t of tenants) {
      expect(await wholeOverrides(t)).toBe(0);
      expect((await storedOf(t)).state).toMatchObject({ storage: 2 });
    }
    expect((await storedOf(old)).state).toMatchObject({ storage: 1 });
    expect(runner.cursor).toBeNull();

    // Once moved, a later run converts the skipped tenant and forgets it.
    await toRows(migratorDb(old));
    const again = await runStep(contextOf(runner, ids), patchStep);
    expect(again.at(-1)).toBe(
      `config patches: 1 tenant(s) converted, ${tenants.length + 1} left alone, 0 skipped, 0 failed`,
    );
    expect(await wholeOverrides(old)).toBe(0);
    expect(runner.state).toEqual({ failed: [], skipped: [] });
  });

  it('stopped after the first tenant and started again, it finishes the rest and leaves the first alone', async () => {
    const tenants = await Promise.all(withOverrides.map(inStorage2));
    const ids = tenants.map((t) => t.tenantId);
    const sorted = [...tenants].sort((a, b) => (a.tenantId < b.tenantId ? -1 : 1));
    const first = sorted[0] as Tenant;
    const runner: Runner = { state: null, cursor: null };
    await expect(runStep(contextOf(runner, ids, 1), patchStep)).rejects.toThrow('process stopped');
    expect(runner.cursor).toBe(first.tenantId);
    const left = await Promise.all(sorted.map(wholeOverrides));
    expect(left[0]).toBe(0);
    for (const n of left.slice(1)) expect(n).toBeGreaterThan(0);
    const firstAfterStop = await storedOf(first);

    const out = await runStep(contextOf(runner, ids), patchStep);
    expect(out.at(-1)).toBe(
      `config patches: ${tenants.length - 1} tenant(s) converted, 0 left alone, 0 skipped, 0 failed`,
    );
    expect(await storedOf(first)).toEqual(firstAfterStop);
    for (const t of sorted) expect(await wholeOverrides(t)).toBe(0);
  });

  it('records a failing tenant with its reason and converts the others; a second full run changes no row', async () => {
    const tenants = await Promise.all(withOverrides.map(inStorage2));
    const bad = await buildStorage1(unprovable());
    await toRows(migratorDb(bad));
    const all = [...tenants, bad];
    const ids = all.map((t) => t.tenantId);
    const badBefore = await storedOf(bad);
    const reads = await readsOf(bad);
    const runner: Runner = { state: null, cursor: null };
    const out = await runStep(contextOf(runner, ids), patchStep);
    const failed = (runner.state as { failed: { tenantId: string; reason: string }[] }).failed;
    expect(failed).toHaveLength(1);
    expect(failed[0]?.tenantId).toBe(bad.tenantId);
    expect(failed[0]?.reason).toMatch(/^config version 3 cannot be stored as patches/);
    expect(out.slice(-3)).toEqual([
      `config patches: ${tenants.length} tenant(s) converted, 0 left alone, 0 skipped, 1 failed`,
      `config patches: FAILED ${bad.tenantId}: ${failed[0]?.reason}`,
      'config patches: convert them with tsx tools/config/storage.ts --to-patches --tenant <id>',
    ]);
    // The failing tenant is as it was; its legacy overrides keep working.
    expect(await storedOf(bad)).toEqual(badBefore);
    expect(await readsOf(bad)).toEqual(reads);
    for (const t of tenants) expect(await wholeOverrides(t)).toBe(0);

    const before = await snapshot(all);
    const again = await runStep(contextOf(runner, ids), patchStep);
    expect(await snapshot(all)).toEqual(before);
    expect(again.slice(-3, -1)).toEqual([
      `config patches: 0 tenant(s) converted, ${tenants.length} left alone, 0 skipped, 1 failed`,
      `config patches: FAILED ${bad.tenantId}: ${failed[0]?.reason}`,
    ]);
    expect((runner.state as { failed: unknown[] }).failed).toHaveLength(1);
  });

  it('tools/config/storage.ts --to-patches converts one tenant; --check patches fails before and passes after', async () => {
    const t = await inStorage2('overrides-all-kinds');
    const lines: string[] = [];
    const log = (line: string) => lines.push(line);
    const check = { mode: 'check-patches', tenantId: t.tenantId, target: undefined } as const;
    const n = await wholeOverrides(t);
    expect(n).toBe(5);

    expect(await runStorage(check, log)).toBe(1);
    expect(lines.at(-1)).toMatch(
      new RegExp(
        `^config patches: 1 tenant\\(s\\) still hold whole-body overrides: ${t.tenantId} \\(published( [0-9a-f-]{36}){5}\\)$`,
      ),
    );
    const convert = { mode: 'to-patches', tenantId: t.tenantId, target: undefined } as const;
    expect(await runStorage(convert, log)).toBe(0);
    expect(lines.at(-1)).toBe(
      `${t.tenantId}: converted, version 4: 5 override(s) stored as patches, 0 removed`,
    );
    expect(await runStorage(check, log)).toBe(0);
    expect(lines.at(-1)).toBe(
      'config patches: no tenant in storage 2 holds a whole-body override of an object live below (1 checked)',
    );
    expect(await runStorage(convert, log)).toBe(0);
    expect(lines.at(-1)).toBe(`${t.tenantId}: left alone, no whole-body override to convert`);

    // A tenant in storage 1 is skipped by the conversion and passes the check (--check rows
    // names it); one whose proof fails exits 1 and is rolled back.
    const old = await buildStorage1(convertFixture('v1-tenant-customized'));
    expect(await runStorage({ ...convert, tenantId: old.tenantId }, log)).toBe(0);
    expect(lines.at(-1)).toBe(
      `${old.tenantId}: skipped, in storage 1 (move it with --to-rows first)`,
    );
    expect(await runStorage({ ...check, tenantId: old.tenantId }, log)).toBe(0);
    const bad = await buildStorage1(unprovable());
    await toRows(migratorDb(bad));
    const badBefore = await storedOf(bad);
    expect(await runStorage({ ...convert, tenantId: bad.tenantId }, log)).toBe(1);
    expect(lines.at(-1)).toMatch(
      new RegExp(`^${bad.tenantId}: FAILED, rolled back: config version 3 cannot be stored`),
    );
    expect(await storedOf(bad)).toEqual(badBefore);
    expect(await runStorage({ ...check, tenantId: bad.tenantId }, log)).toBe(1);
  });
});
