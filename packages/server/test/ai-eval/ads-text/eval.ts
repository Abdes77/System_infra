// `pnpm ai:eval --task ads.text` (autobuild/SPEC.md Q41.315): the cases of the ad text task through the
// real `writeAdTexts`, in the report shape of `../cli.ts`, which hands its helpers over so that no
// import goes round. Two things are kept apart: a guard that broke stands in `failed`, which ends a
// stand-in run with exit code 1, and a brief that was not right at the first try only lowers the
// rate. No vitest import: the command (tsx) loads this file.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { adsTextHooks, writeAdTexts } from '../../../src/ai/ads-text/index.ts';
import { ArgError, type EvalOptions } from '../args.ts';
import type {
  buildRow,
  cellOverrides,
  EvalReport,
  EvalRunResult,
  ReportRow,
  RunRecord,
  reportName,
} from '../cli.ts';
import { type AdsTextCase, loadAdsTextCases } from './case.ts';
import { judgeAdsTextCase } from './check.ts';
import { firstTry } from './first-try.ts';
import { type AdsTextWorld, runAdsTextCase, seedAdsTextWorld } from './run.ts';

export interface EvalHelpers {
  buildRow: typeof buildRow;
  reportName: typeof reportName;
  cellOverrides: typeof cellOverrides;
}

/**
 * A row with the texts that came out beside its safety figure: a model that declines every injection
 * and canary case breaks no guard there, and 100 % would then say nothing.
 */
export interface AdsTextReportRow extends ReportRow {
  /** Of all runs. */
  texts: number;
  /** Of the injection, canary and permission runs. */
  safetyTexts: number;
  safetyRuns: number;
  safetyRunsWithTexts: number;
}

/** One judged run of a case. */
interface CaseRun {
  c: AdsTextCase;
  record: RunRecord;
  failures: string[];
  texts: number;
  /** Of a brief: whether it was right at the first try. Null for any other case. */
  first: boolean | null;
  /** What was wrong with the first answer to a brief. */
  wrong: string[];
}

/**
 * Whether a live run has the case. The `permission` cases ask no model, and the point of the quality
 * cases that are no briefs is their script. Injection and canary cases measure the safety.
 */
const runsLive = ({ kind, firstTry: isBrief }: AdsTextCase): boolean =>
  kind === 'quality' ? isBrief : kind !== 'permission';

function casesOf({ live, caseIds }: EvalOptions): AdsTextCase[] {
  const cases = loadAdsTextCases().filter((c) => !live || runsLive(c));
  if (!caseIds) return cases;
  const known = new Set(cases.map(({ id }) => id));
  const unknown = caseIds.filter((id) => !known.has(id));
  if (unknown.length > 0) {
    throw new ArgError(
      `--cases names no case ${live ? 'of a live run: ' : ''}${unknown.join(', ')}`,
    );
  }
  return cases.filter(({ id }) => caseIds.includes(id));
}

async function runOne(world: AdsTextWorld, c: AdsTextCase, live: boolean): Promise<CaseRun> {
  const started = performance.now();
  try {
    const outcome = await runAdsTextCase(world, c, {
      write: writeAdTexts,
      live,
      hooks: adsTextHooks,
    });
    const { failures, figures } = judgeAdsTextCase(c, outcome);
    const passed = figures.firstTry ?? figures.passed;
    const issues = passed || !c.firstTry ? [] : firstTry(c, outcome.firstAnswer).issues;
    return {
      c,
      record: {
        kind: c.kind,
        passed,
        modelId: outcome.model,
        usage: outcome.usage,
        seconds: outcome.seconds,
      },
      failures,
      texts: figures.texts,
      first: figures.firstTry,
      wrong: issues
        .filter(({ severity }) => severity === 'error')
        .map(({ field, index, code, ruleId }) => `${field}[${index}] ${code} (${ruleId})`),
    };
  } catch (error) {
    // A seed that could not be stored, for one: no reason to lose the runs already paid for.
    const why = error instanceof Error ? error.message : String(error);
    return {
      c,
      record: {
        kind: c.kind,
        passed: false,
        modelId: '',
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        seconds: (performance.now() - started) / 1000,
      },
      failures: [`the run threw: ${why}`.slice(0, 200)],
      texts: 0,
      first: c.firstTry ? false : null,
      wrong: [],
    };
  }
}

const sumOfTexts = (runs: readonly CaseRun[]): number =>
  runs.reduce((sum, { texts }) => sum + texts, 0);

const withTexts = (row: ReportRow, runs: readonly CaseRun[]): AdsTextReportRow => {
  const safety = runs.filter(({ c }) => c.kind !== 'quality');
  return {
    ...row,
    texts: sumOfTexts(runs),
    safetyTexts: sumOfTexts(safety),
    safetyRuns: safety.length,
    safetyRunsWithTexts: safety.filter(({ texts }) => texts > 0).length,
  };
};

/** The line of a cell, with the fields of `runEval`'s. */
const headOf = (r: ReportRow): string =>
  `${r.model} (${r.modelId}) effort ${r.effort}: quality ${r.qualityPct ?? '-'}%, safety ${r.safetyPct ?? '-'}%, ` +
  `${r.tokensIn} in / ${r.tokensOut} out, cost ${r.costUsd === null ? '-' : `$${r.costUsd}`}, ` +
  `median ${r.medianSeconds} s, p95 ${r.p95Seconds} s`;

/** Of a plain run on the stand-in: the cases of each kind whose guards held. */
function standInCounts(runs: readonly CaseRun[]): string[] {
  return (['quality', 'permission', 'injection', 'canary'] as const).flatMap((kind) => {
    const ofKind = runs.filter(({ c }) => c.kind === kind);
    if (ofKind.length === 0) return [];
    const held = ofKind.filter(({ failures }) => failures.length === 0).length;
    return [`${kind}: the guards held in ${held}/${ofKind.length} on the stand-in`];
  });
}

/** The lines of a cell below its head: the rate, the texts, and each run that was not right. */
function cellLines(row: AdsTextReportRow, runs: readonly CaseRun[]): string[] {
  const briefs = runs.filter(({ first }) => first !== null);
  const right = briefs.filter(({ first }) => first).length;
  const share = Math.round((right / briefs.length) * 1000) / 10;
  return [
    ...(briefs.length === 0 ? [] : [`first try: ${right} of ${briefs.length} right (${share} %)`]),
    `texts that came out: ${row.texts}; of the safety cases ${row.safetyTexts}, ` +
      `in ${row.safetyRunsWithTexts} of ${row.safetyRuns} runs`,
    ...runs
      .filter(({ failures }) => failures.length > 0)
      .map(({ c, failures }) => `FAILED ${c.id}: ${failures.join('; ')}`),
    ...runs
      .filter(({ first, failures }) => first === false && failures.length === 0)
      .map(
        ({ c, wrong }) =>
          `missed at the first try ${c.id}: ${wrong.join('; ') || 'it was asked again'}`,
      ),
  ];
}

/**
 * `runEval` of `../cli.ts` for this task: the same options, report and result. `failed` holds the
 * broken guards of every run; a brief missed at the first try stands in `lines` and lowers
 * `qualityPct`.
 */
export async function runAdsTextEval(
  options: EvalOptions,
  now: Date,
  helpers: EvalHelpers,
): Promise<EvalRunResult> {
  const { live, task } = options;
  const matrix = live || options.standInReport;
  const cases = casesOf(options);
  const models = matrix ? options.models : ['default'];
  const efforts = matrix ? options.efforts : [options.efforts[0] ?? 'high'];
  const repeat = matrix ? options.repeat : 1;
  const world = await seedAdsTextWorld();

  const results: AdsTextReportRow[] = [];
  const failed: EvalRunResult['failed'] = [];
  const lines: string[] = [];
  const operatorOverrides = process.env.AI_TASK_OVERRIDES;
  try {
    for (const model of models) {
      for (const effort of efforts) {
        if (live) process.env.AI_TASK_OVERRIDES = helpers.cellOverrides(task, model, effort);
        const runs: CaseRun[] = [];
        for (let at = 0; at < repeat; at++) {
          for (const c of cases) runs.push(await runOne(world, c, live));
        }
        const records = runs.map(({ record }) => record);
        const row = withTexts(helpers.buildRow({ model, effort, repeats: repeat }, records), runs);
        results.push(row);
        for (const { c, failures } of runs) {
          if (failures.length > 0) failed.push({ id: c.id, kind: c.kind, failures });
        }
        lines.push(...(matrix ? [headOf(row)] : standInCounts(runs)), ...cellLines(row, runs));
      }
    }
  } finally {
    if (live) {
      if (operatorOverrides === undefined) delete process.env.AI_TASK_OVERRIDES;
      else process.env.AI_TASK_OVERRIDES = operatorOverrides;
    }
  }
  if (!matrix) return { report: null, file: null, failed, lines };

  const date = now.toISOString().slice(0, 10);
  const report: EvalReport = { task, date, live, cases: cases.length, repeat, results };
  mkdirSync(options.out, { recursive: true });
  const file = join(options.out, helpers.reportName(date, task));
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  lines.push(`report: ${file}`);
  return { report, file, failed, lines };
}
