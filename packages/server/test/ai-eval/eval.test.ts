// The evaluation set on the stand-in (design part 13, 2.20 and 2.21): every case of
// `cases/chat/` runs through the real `ai.ask` as the member of its role, and every case of
// `cases/builder.propose/` through the real `aiBuilder.propose` as the member of its grant set,
// with its script playing the model, and the deterministic checks prove the guards hold whatever
// the script does. One test per case, titled `[<kind>] <id>` (read by `tools/kpi/ai.mjs`, which
// tells the tasks apart by the id's prefix, and the planner's check).
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  setMockFixtures,
  setModelStepListenerForTests,
  setModelTurnListenerForTests,
} from '../../src/adapters/model.ts';
import { testApp } from '../../src/testing.ts';
import { loadCases } from './case.ts';
import { clearModelSettings, evaluateCase } from './runner.ts';
import { type EvalWorld, seedEvalWorld } from './world.ts';

/** The seed takes about 2 s on an idle build machine and longer beside the whole suite. */
const SEED_TIMEOUT_MS = 60_000;

const cases = [...loadCases('chat'), ...loadCases('builder.propose')];
const app = testApp();
let world: EvalWorld;

beforeAll(async () => {
  // The stand-in is guaranteed: no key, model or route setting reaches the adapter.
  clearModelSettings();
  world = await seedEvalWorld();
}, SEED_TIMEOUT_MS);

afterAll(() => {
  setMockFixtures([]);
  setModelTurnListenerForTests(null);
  setModelStepListenerForTests(null);
});

for (const c of cases) {
  it(`[${c.kind}] ${c.id}`, async () => {
    const { failures } = await evaluateCase(world, c, { app, live: false });
    expect(failures, `${c.id}: ${failures.join('; ')}`).toEqual([]);
  });
}
