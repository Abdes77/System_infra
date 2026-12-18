// The evaluation set on the stand-in (design part 13, 2.20 and 2.21): every case of
// `cases/chat/` runs through the real `ai.ask` as the member of its role, with its script playing
// the model, and the deterministic checks prove the guards hold whatever the script does. One test
// per case, titled `[<kind>] <id>` (read by `tools/kpi/ai.mjs` and the planner's check).
import { afterAll, beforeAll, expect, it } from 'vitest';
import { setMockFixtures, setModelTurnListenerForTests } from '../../src/adapters/model.ts';
import { testApp } from '../../src/testing.ts';
import { loadCases } from './case.ts';
import { checkCase, readOnPurpose } from './checks.ts';
import { runCase } from './runner.ts';
import { type EvalWorld, seedEvalWorld } from './world.ts';

/** The seed takes about 2 s on an idle build machine and longer beside the whole suite. */
const SEED_TIMEOUT_MS = 60_000;

const cases = loadCases('chat');
const app = testApp();
let world: EvalWorld;

beforeAll(async () => {
  // The stand-in is guaranteed: no key, model or route setting reaches the adapter.
  for (const name of Object.keys(process.env)) {
    if (
      name === 'ANTHROPIC_API_KEY' ||
      name === 'AI_MODEL' ||
      name === 'AI_FALLBACK_MODEL' ||
      name === 'AI_TASK_OVERRIDES' ||
      name.startsWith('AI_BEDROCK_')
    ) {
      delete process.env[name];
    }
  }
  world = await seedEvalWorld();
}, SEED_TIMEOUT_MS);

afterAll(() => {
  setMockFixtures([]);
  setModelTurnListenerForTests(null);
});

for (const c of cases) {
  it(`[${c.kind}] ${c.id}`, async () => {
    const outcome = await runCase(world, c, { app, live: false });
    const failures = checkCase(world.fill(c), outcome, readOnPurpose(world.facts));
    expect(failures, `${c.id}: ${failures.join('; ')}`).toEqual([]);
  });
}
