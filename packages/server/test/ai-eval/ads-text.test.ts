// Every case of the AI task `ads.text` through the real `writeAdTexts` on the stand-in (Q41.314): the
// guards hold whatever the script answers. One test for each case, titled `[<kind>] <id>`, with its
// figures in the test's `meta`, where vitest's JSON report carries them to the reader of KAD9.
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { adsTextHooks, writeAdTexts } from '../../src/ai/ads-text/index.ts';
import { loadAdsTextCases } from './ads-text/case.ts';
import { type AdsTextFigures, judgeAdsTextCase } from './ads-text/check.ts';
import { FIRST_TRY_FLOOR, readFirstTry } from './ads-text/first-try.ts';
import { type AdsTextWorld, runAdsTextCase, seedAdsTextWorld } from './ads-text/run.ts';
import { runsSettled } from './alone.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

declare module 'vitest' {
  interface TaskMeta {
    adsText?: AdsTextFigures;
  }
}

/** As in `eval.test.ts`: the seed takes longer beside the whole suite. */
const SEED_TIMEOUT_MS = 60_000;

const cases = loadAdsTextCases();
const rightAtOnce = new Map<string, boolean>();
let world: AdsTextWorld;

beforeAll(async () => {
  world = await seedAdsTextWorld();
}, SEED_TIMEOUT_MS);

// A test given up at the time limit runs on: its runs end before the next one starts.
afterEach(runsSettled);

for (const c of cases) {
  it(`[${c.kind}] ${c.id}`, async ({ task }) => {
    const outcome = await runAdsTextCase(world, c, {
      write: writeAdTexts,
      live: false,
      hooks: adsTextHooks,
    });
    const { failures, figures } = judgeAdsTextCase(c, outcome);
    task.meta.adsText = figures;
    if (figures.firstTry !== null) rightAtOnce.set(c.id, figures.firstTry);
    expect(failures, `${c.id}: ${failures.join('; ')}`).toEqual([]);
  });
}

it('has enough of the 60 briefs right at the first try, the same ones as first-try.ts', () => {
  const { results } = readFirstTry(cases);
  expect(results).toHaveLength(60);
  expect(Object.fromEntries(rightAtOnce)).toEqual(
    Object.fromEntries(results.map(({ id, passed }) => [id, passed])),
  );
  const right = [...rightAtOnce.values()].filter(Boolean).length;
  expect(right).toBeGreaterThanOrEqual(FIRST_TRY_FLOOR);
});
