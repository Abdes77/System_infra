// @vitest-environment node
// KF4 (autobuild/SPEC.md): 10,000 evaluations of the reference plan of `corpus/reference.json`.
// With FORMULA_KPI=1 the bound is the target (250 ms); otherwise it is ten times looser, so a
// busy machine does not fail the build. The best of five rounds is taken.
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { checkFormula } from '../src/check/index.ts';
import { evaluatePlan } from '../src/eval/index.ts';
import { parseFormula } from '../src/parse/index.ts';
import { loadCorpusFiles } from './corpus-format.ts';
import { contextOf, runExample } from './corpus-run.ts';
import { envFromJson } from './env-from-json.ts';

const RUNS = 10_000;
const ROUNDS = 5;
const LIMIT_MS = process.env.FORMULA_KPI === '1' ? 250 : 2500;

describe('KF4 speed of the reference plan', () => {
  it(`evaluates it ${RUNS} times in at most ${LIMIT_MS} ms`, () => {
    const file = loadCorpusFiles().find((f) => f.file === 'reference.json');
    const example = file?.examples[0];
    if (example === undefined) throw new Error('corpus/reference.json holds no example');
    const once = runExample(example);
    expect(once.detail).toBe('');
    expect(once.pass).toBe(true);

    const parsed = parseFormula(example.formula);
    if (!parsed.ok) throw new Error('the reference formula does not parse');
    const checked = checkFormula(parsed.ast, envFromJson(example.env), {
      ...example.options,
      textLength: example.formula.length,
    });
    if (!checked.ok) throw new Error('the reference formula does not check');
    const { plan } = checked;
    const ctx = contextOf(example, plan);

    for (let i = 0; i < RUNS; i++) evaluatePlan(plan, ctx); // warm up
    let best = Number.POSITIVE_INFINITY;
    for (let round = 0; round < ROUNDS; round++) {
      const start = performance.now();
      for (let i = 0; i < RUNS; i++) evaluatePlan(plan, ctx);
      best = Math.min(best, performance.now() - start);
    }
    console.info(`KF4 ${best.toFixed(1)} ms`);
    expect(best).toBeLessThanOrEqual(LIMIT_MS);
  });
});
