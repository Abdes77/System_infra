// The online step 0400_config_object_rows as `pnpm db:online` loads it (T04S07): over several
// tenants it moves each to storage 2; stopped after the first tenant and started again, it
// finishes the rest and leaves the first alone; a failing tenant is recorded with its reason and
// the others are moved; a second full run changes no row. The runner's `forEachTenant` is
// played here over the test's own tenants (the test database holds the tenants of other tests,
// which a real pass would move as well), with the same cursor: the last finished tenant.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { purgeTenants, type Tenant } from '../../../packages/config/test/contract/helpers.ts';
import {
  buildStorage1,
  convertFixture,
  publishConvertTemplates,
  readsOf,
  storedOf,
} from '../../../packages/config/test/server/convert-support.ts';
import type { Json, OnlineStep, OnlineStepContext } from '../../../packages/db/src/contract.ts';
import { loadSteps } from '../../../packages/db/src/online.ts';
import { platformApi } from '../../../packages/db/src/platform-api.ts';
import { tenantDbFor } from '../../../packages/db/src/tenant-db.ts';

const STEP = '0400_config_object_rows';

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
const fixtures = ['v1-tenant-customized', 'open-draft', 'orphan-and-tombstone', 'thirty-versions'];

beforeAll(async () => {
  await publishConvertTemplates();
  const found = (await loadSteps()).find((s) => s.id === STEP);
  if (!found) throw new Error(`the step ${STEP} is not in packages/db/online`);
  step = found;
});
afterAll(() => purgeTenants());

/** Runs the step and answers the lines it printed. */
async function runStep(ctx: OnlineStepContext): Promise<string[]> {
  const log = console.log;
  const out: string[] = [];
  console.log = (...args: unknown[]) => {
    out.push(args.map(String).join(' '));
  };
  try {
    await step.run(ctx);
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
