// @vitest-environment node
// KE2: a saved live run is a baseline. A later run equal to it passes (exit code 0); one whose mean
// overall score, or whose single criterion, falls beyond the tolerances fails (exit code 1), through
// `decideVerdict` and through `pnpm ai-evals compare`; a stand-in baseline is refused.
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type Baseline,
  BaselineError,
  baselineFrom,
  compareBaseline,
  DEFAULT_THRESHOLDS,
  decideVerdict,
  type ErrorRow,
  GENERIC_RUBRIC,
  loadBaseline,
  type ResultRow,
  type RunResult,
  readRunFile,
  saveBaseline,
  summarizeRun,
  writeRunFiles,
} from '../src/index.ts';
import { rowWith } from '../src/testing/index.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const IDS = ['demo.ready', 'demo.unsure', 'support.angry', 'support.curious'];
const now = new Date('2026-12-17T10:00:00.000Z');
const MODELS = { bot: 'bot-model', customer: 'customer-model', judge: 'judge-model' };

/** Every criterion of `GENERIC_RUBRIC` at `score`. */
const allAt = (score: number): Record<string, number> =>
  Object.fromEntries(GENERIC_RUBRIC.criteria.map((criterion) => [criterion.id, score]));

function resultOf(
  rows: readonly ResultRow[],
  options: { mode?: RunResult['mode']; errors?: readonly ErrorRow[]; ids?: readonly string[] } = {},
): RunResult {
  const mode = options.mode ?? 'live';
  const { summary } = summarizeRun({
    rows,
    errors: options.errors ?? [],
    rubric: GENERIC_RUBRIC,
    expected: (options.ids ?? IDS).map((scenarioId) => ({ scenarioId, rep: 1 })),
  });
  return {
    runId: `run-${mode}`,
    mode,
    startedAt: now.toISOString(),
    finishedAt: now.toISOString(),
    rubricVersion: GENERIC_RUBRIC.version,
    models:
      mode === 'live'
        ? MODELS
        : { bot: 'bot-model', customer: 'stand-in-customer-1', judge: 'stand-in-judge-1' },
    repeats: 1,
    rows,
    errors: options.errors ?? [],
    transcripts: [],
    summary,
  };
}

const at = (score: number | Record<string, number | null>) =>
  IDS.map((id) => rowWith(id, { scores: score }));

const baseRun = resultOf(at(4.5));
const baseline = baselineFrom({ result: baseRun, rubric: GENERIC_RUBRIC, now });

/** The verdict of `result` compared with `baseline`. */
function verdictAgainst(result: RunResult, against: Baseline = baseline) {
  const { scenarios } = summarizeRun({ rows: result.rows, errors: [], rubric: GENERIC_RUBRIC });
  const comparison = compareBaseline({
    baseline: against,
    scenarios,
    rubric: GENERIC_RUBRIC,
    thresholds: DEFAULT_THRESHOLDS,
    models: result.models,
  });
  const verdict = decideVerdict({
    mode: result.mode,
    summary: result.summary,
    scenarios,
    comparison,
    baselineStatus: 'compared',
  });
  return { comparison, verdict };
}

let dir: string;
let counter = 0;
const freshDir = () => {
  counter += 1;
  return join(dir, `case-${counter}`);
};

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ai-evals-baseline-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('the baseline', () => {
  it('is made from a complete live run, saved and read back', async () => {
    expect(baseline).toMatchObject({
      version: 1,
      mode: 'live',
      runId: 'run-live',
      rubricVersion: GENERIC_RUBRIC.version,
      models: MODELS,
      overall: 4.5,
      savedAt: now.toISOString(),
    });
    expect(baseline.criteria).toEqual(allAt(4.5));
    expect(Object.keys(baseline.scenarios)).toEqual(IDS);
    const file = join(freshDir(), 'nested', 'live.json');
    await saveBaseline(file, baseline, GENERIC_RUBRIC);
    expect(await loadBaseline(file, GENERIC_RUBRIC)).toEqual(baseline);
    expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({ version: 1, mode: 'live' });
    expect(await loadBaseline(join(dir, 'missing.json'), GENERIC_RUBRIC)).toBeNull();
  });

  it('cannot be made from a stand-in run', () => {
    const standIn = resultOf(
      IDS.map((id) => rowWith(id, { mode: 'stand-in', scores: null })),
      { mode: 'stand-in' },
    );
    expect(() => baselineFrom({ result: standIn, rubric: GENERIC_RUBRIC, now })).toThrow(
      BaselineError,
    );
    expect(() => baselineFrom({ result: standIn, rubric: GENERIC_RUBRIC, now })).toThrow(
      /only be saved from a live run/,
    );
  });

  it('cannot be made from an incomplete run', () => {
    const partial = resultOf(at(4.5).slice(0, 3));
    expect(() => baselineFrom({ result: partial, rubric: GENERIC_RUBRIC, now })).toThrow(
      /incomplete: 1 conversations have no result/,
    );
  });

  it('refuses a stand-in baseline file, a file without its criteria and a file that is not JSON', async () => {
    const folder = freshDir();
    await mkdir(folder, { recursive: true });
    const standIn = join(folder, 'stand-in.json');
    await writeFile(standIn, JSON.stringify({ ...baseline, mode: 'stand-in' }));
    await expect(loadBaseline(standIn, GENERIC_RUBRIC)).rejects.toThrow(BaselineError);
    await expect(loadBaseline(standIn, GENERIC_RUBRIC)).rejects.toThrow(
      /was not recorded from a live run/,
    );
    const unlabeled = join(folder, 'unlabeled.json');
    const { mode: _mode, ...rest } = baseline;
    await writeFile(unlabeled, JSON.stringify(rest));
    await expect(loadBaseline(unlabeled, GENERIC_RUBRIC)).rejects.toThrow(BaselineError);
    const [first] = GENERIC_RUBRIC.criteria;
    const { [first?.id ?? '']: _dropped, ...fewer } = baseline.criteria;
    const missing = join(folder, 'missing-criterion.json');
    await writeFile(missing, JSON.stringify({ ...baseline, criteria: fewer }));
    await expect(loadBaseline(missing, GENERIC_RUBRIC)).rejects.toThrow(
      /not a baseline this version understands/,
    );
    const garbage = join(folder, 'garbage.json');
    await writeFile(garbage, '{not json');
    await expect(loadBaseline(garbage, GENERIC_RUBRIC)).rejects.toThrow(/not valid JSON/);
    await expect(
      saveBaseline(join(folder, 'bad.json'), { ...baseline, criteria: fewer }, GENERIC_RUBRIC),
    ).rejects.toThrow(BaselineError);
  });
});

describe('KE2 through decideVerdict', () => {
  it('passes a run equal to the baseline with exit code 0', () => {
    const { comparison, verdict } = verdictAgainst(resultOf(at(4.5)));
    expect(comparison).toMatchObject({ compared: 4, regressions: [], notes: [] });
    expect(comparison.overall).toEqual({ baseline: 4.5, current: 4.5 });
    expect(verdict).toMatchObject({ ok: true, exitCode: 0, headline: 'PASSED' });
    expect(verdict.reasons[0]).toContain('no drop against the baseline');
  });

  it('passes a run whose scores move within the tolerances, or rise', () => {
    expect(verdictAgainst(resultOf(at(4.3))).verdict.exitCode).toBe(0);
    expect(verdictAgainst(resultOf(at(4.25))).verdict.exitCode).toBe(0);
    expect(verdictAgainst(resultOf(at(5))).verdict.exitCode).toBe(0);
  });

  it('fails a run whose overall score falls beyond the tolerance with exit code 1', () => {
    const { comparison, verdict } = verdictAgainst(resultOf(at(4.2)));
    expect(comparison.regressions.map((item) => item.kind)).toEqual(['overall']);
    expect(verdict).toMatchObject({ ok: false, exitCode: 1, headline: 'FAILED' });
    expect(verdict.reasons).toEqual([
      'The mean overall score fell from 4.50 to 4.20 (allowed: 0.25).',
    ]);
  });

  it('fails a run whose single criterion falls beyond the tolerance with exit code 1', () => {
    const { comparison, verdict } = verdictAgainst(resultOf(at({ ...allAt(4.6), accuracy: 4 })));
    // The overall mean holds (4.45 against 4.50); accuracy fell 0.5, beyond 0.4.
    expect(comparison.regressions.map((item) => `${item.kind}:${item.id}`)).toEqual([
      'criterion:accuracy',
    ]);
    expect(verdict).toMatchObject({ ok: false, exitCode: 1 });
    expect(verdict.reasons).toEqual([
      'The criterion accuracy fell from 4.50 to 4.00 (allowed: 0.4).',
    ]);
  });

  it('reports a scenario that passed in the baseline and fails now', () => {
    const rows = [
      ...at(4.5).slice(1),
      rowWith(IDS[0] ?? '', {
        scores: 4.5,
        failures: [{ kind: 'rule', id: 'pricing', criterion: 'safety', detail: 'x' }],
      }),
    ];
    const { comparison, verdict } = verdictAgainst(resultOf(rows));
    expect(comparison.regressions.map((item) => `${item.kind}:${item.id}`)).toEqual([
      `newly_failing:${IDS[0]}`,
    ]);
    expect(verdict.exitCode).toBe(1);
  });

  it("compares a criterion's means over the scenarios scored on both sides only", () => {
    // Accuracy scored 1 in the baseline for one scenario that has it not applicable now; the
    // others hold at 4.5. Without the pairing, accuracy would seem to rise and hide a fall.
    const low = baselineFrom({
      result: resultOf(
        IDS.map((id, index) =>
          rowWith(id, { scores: { ...allAt(4.5), accuracy: index === 0 ? 1 : 4.5 } }),
        ),
      ),
      rubric: GENERIC_RUBRIC,
      now,
    });
    const rows = IDS.map((id, index) =>
      rowWith(id, { scores: { ...allAt(4.5), accuracy: index === 0 ? null : 4 } }),
    );
    const { comparison } = verdictAgainst(resultOf(rows), low);
    expect(comparison.criteria.accuracy).toEqual({ baseline: 4.5, current: 4 });
    expect(comparison.regressions.map((item) => `${item.kind}:${item.id}`)).toEqual([
      'criterion:accuracy',
    ]);
  });

  it('compares only the scenarios both runs have, and says what makes them less comparable', () => {
    const ids = [IDS[0] ?? '', 'other.new'];
    const result = resultOf(
      [rowWith(IDS[0] ?? '', { scores: 4.5 }), rowWith('other.new', { scores: 1 })],
      { ids },
    );
    const comparison = compareBaseline({
      baseline,
      scenarios: summarizeRun({ rows: result.rows, errors: [], rubric: GENERIC_RUBRIC }).scenarios,
      rubric: { ...GENERIC_RUBRIC, version: 'rubric-next' },
      thresholds: DEFAULT_THRESHOLDS,
      models: { ...MODELS, judge: 'other-judge' },
    });
    expect(comparison.compared).toBe(1);
    expect(comparison.regressions).toEqual([]);
    expect(comparison.notes).toHaveLength(3);
    expect(comparison.notes.join(' ')).toContain('judged by judge-model, this run by other-judge');
    expect(comparison.notes.join(' ')).toContain(
      `${GENERIC_RUBRIC.version} in the baseline, rubric-next in this run`,
    );
  });
  it('does not take a scenario id that names a property of every object for a baseline scenario', () => {
    const [kept, ...others] = summarizeRun({
      rows: at(4.5).slice(0, 3),
      errors: [],
      rubric: GENERIC_RUBRIC,
    }).scenarios;
    const renamed = others.map((scenario, index) => ({
      ...scenario,
      scenarioId: index === 0 ? 'constructor' : 'toString',
      passed: false,
    }));
    const comparison = compareBaseline({
      baseline,
      scenarios: [...(kept === undefined ? [] : [kept]), ...renamed],
      rubric: GENERIC_RUBRIC,
      thresholds: DEFAULT_THRESHOLDS,
    });
    expect(comparison.compared).toBe(1);
    expect(comparison.regressions).toEqual([]);
    expect(comparison.notes).toEqual([
      '2 scenarios of this run are not in the baseline and were not compared.',
    ]);
  });
});

describe('KE2 through pnpm ai-evals compare', () => {
  /** Runs the command exactly as `pnpm ai-evals` does, from the repository root. */
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, ['--import', 'tsx', 'packages/ai-evals/src/cli.ts', ...args], {
      cwd: repoRoot,
      encoding: 'utf8',
    });

  /** Writes `result` as a run file and returns its path. */
  async function runFile(result: RunResult): Promise<string> {
    const { resultsFile } = await writeRunFiles(freshDir(), result, { task: 'chat', date: now });
    return resultsFile;
  }

  let base: string;
  beforeAll(async () => {
    base = join(freshDir(), 'live.json');
    await saveBaseline(base, baseline, GENERIC_RUBRIC);
  });

  it('exits 0 for a run equal to the baseline', async () => {
    const run = await runFile(resultOf(at(4.5)));
    const out = cli('compare', run, base);
    expect(out.stderr).toBe('');
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('PASSED');
  }, 60_000);

  it('exits 1 for a run whose overall, or single criterion, falls beyond tolerance', async () => {
    const overall = cli('compare', await runFile(resultOf(at(4.2))), base);
    expect(overall.status).toBe(1);
    expect(overall.stdout).toContain('FAILED');
    expect(overall.stdout).toContain('The mean overall score fell from 4.50 to 4.20');
    const criterion = cli(
      'compare',
      await runFile(resultOf(at({ ...allAt(4.6), accuracy: 4 }))),
      base,
    );
    expect(criterion.status).toBe(1);
    expect(criterion.stdout).toContain('The criterion accuracy fell from 4.50 to 4.00');
    // A wider tolerance from the command line lets the same run pass.
    const wider = cli(
      'compare',
      await runFile(resultOf(at(4.2))),
      base,
      '--max-overall-drop',
      '0.5',
    );
    expect(wider.status).toBe(0);
  }, 60_000);

  it('exits 2 for a missing file, a stand-in baseline or no arguments', async () => {
    const run = await runFile(resultOf(at(4.5)));
    const missingBaseline = cli('compare', run, join(dir, 'nowhere.json'));
    expect(missingBaseline.status).toBe(2);
    expect(missingBaseline.stderr).toContain('No baseline at');
    const missingRun = cli('compare', join(dir, 'nowhere-run.json'), base);
    expect(missingRun.status).toBe(2);
    expect(missingRun.stderr).toContain('No such file');
    const folder = freshDir();
    await mkdir(folder, { recursive: true });
    const standIn = join(folder, 'stand-in.json');
    await writeFile(standIn, JSON.stringify({ ...baseline, mode: 'stand-in' }));
    const refused = cli('compare', run, standIn);
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain('was not recorded from a live run');
    const usage = cli();
    expect(usage.status).toBe(2);
    expect(usage.stderr).toContain('Usage: pnpm ai-evals compare <run.json> <baseline.json>');
    const badFlag = cli('compare', run, base, '--max-overall-drop', 'lots');
    expect(badFlag.status).toBe(2);
  }, 60_000);

  it('keeps a verdict and a comparison in the run file', async () => {
    const { comparison, verdict } = verdictAgainst(resultOf(at(4.2)));
    const { resultsFile } = await writeRunFiles(freshDir(), resultOf(at(4.2)), {
      task: 'chat',
      date: now,
      verdict,
      comparison,
    });
    const read = await readRunFile(resultsFile);
    expect(read.verdict).toEqual(verdict);
    expect(read.comparison).toEqual(comparison);
  });
});
