// `pnpm ai:eval:inbox` (TEVL2S05, Q37.117): measures the inbox's replies, with `--task
// inbox.leads` (TEVL2S07b) the assessment of the lead beside them. Without `--live` the
// stand-in run of `runInboxEval`, in which every check of `inbox.leads` counts; with it the configured model writes the replies, plays the
// customer and judges, and the run's files are written and compared with the baseline. The files,
// the verdict and the baseline are those of `@erp/ai-evals`; `<date>-<task>.json` has the
// shape of `pnpm ai:eval`'s report. `runInboxCommand` is exported for the test. Started by
// `tools/ai-eval/inbox.mjs`. No `vitest` import.
import './cli-env.ts';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  aggregateScenarios,
  BaselineError,
  baselineFrom,
  compareBaseline,
  decideVerdict,
  EvalConfigError,
  GENERIC_RUBRIC,
  hideSecrets,
  loadBaseline,
  quantile,
  type ResultRow,
  type RunResult,
  type Scenario,
  saveBaseline,
  summarizeRun,
  writeReports,
  writeRunFiles,
} from '@erp/ai-evals';
import { buildRow, type EvalReport, type RunRecord, reportName } from '../ai-eval/cli.ts';
import {
  ArgError,
  type InboxEvalOptions,
  liveSkipLine,
  parseInboxEvalArgs,
  refusalOf,
} from './args.ts';
import { runInboxEval } from './run.ts';
import { kindOf, scenariosOf } from './scenarios.ts';
import { seedInboxEvalTenant } from './seed.ts';

/** Conversations played at once in a live run. */
export const LIVE_CONCURRENCY = 4;

export interface InboxCommandDeps {
  /** Plays the scenarios (`runInboxEval`). */
  readonly run: typeof runInboxEval;
  /** Seeds the tenant the turns run in the name of. */
  readonly seed: () => Promise<string>;
}

export interface InboxCommandResult {
  /** 0 passed or skipped, 1 failed, 2 usage or file error, 3 incomplete. */
  code: 0 | 1 | 2 | 3;
  /** The lines to print. */
  lines: string[];
  /** The files written, the baseline included. */
  files: string[];
}

/** One run record per conversation; a conversation without a row, or a crashed one, is failed. */
function recordsOf(result: RunResult, scenarios: readonly Scenario[]): RunRecord[] {
  const byId = new Map(scenarios.map((scenario) => [scenario.id, scenario]));
  const kind = (id: string) => {
    const scenario = byId.get(id);
    if (scenario === undefined) throw new EvalConfigError(`The run names no scenario ${id}.`);
    return kindOf(scenario);
  };
  return [
    ...result.rows.map((row) => ({
      kind: kind(row.scenarioId),
      passed: row.grade.passed && row.ended !== 'error',
      // A row without a model names the bot port's label, which is no model.
      modelId: row.models.bot.find((id) => id !== result.models.bot) ?? '',
      usage: {
        input: row.usage.bot.input,
        output: row.usage.bot.output,
        cacheRead: row.usage.bot.cacheRead ?? 0,
        cacheWrite: row.usage.bot.cacheWrite ?? 0,
      },
      seconds: (quantile(row.replyLatencyMs, 0.5) ?? 0) / 1000,
    })),
    ...result.errors.map((error) => ({
      kind: kind(error.scenarioId),
      passed: false,
      modelId: '',
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      seconds: error.durationMs / 1000,
    })),
  ];
}

/**
 * The run with its ports named by the models that answered. A live run's ports are called
 * `askModel` whatever `AI_MODEL` is, so a baseline and a comparison made with those labels would
 * never tell that another model judged or played the customer.
 */
function namedModels(result: RunResult): RunResult {
  const { rows, models } = result;
  const named = (ids: readonly string[], label: string) =>
    [...new Set(ids)]
      .filter((id) => id !== label)
      .sort()
      .join('+') || label;
  return {
    ...result,
    models: {
      bot: named(
        rows.flatMap((row) => row.models.bot),
        models.bot,
      ),
      customer: named(
        rows.flatMap((row) => row.models.customer),
        models.customer,
      ),
      judge: named(
        rows.map((row) => row.models.judge),
        models.judge,
      ),
    },
  };
}

/**
 * A stand-in run of `inbox.leads` as it is judged: the decision (`assessLead`) is code and no lead
 * script breaks a rule on purpose, so a failed check fails its conversation, also one of guarantee
 * `model`, which the library counts in a live run only (`facts_captured`, `outcome_expected`). The
 * rows, the summary, the report and the verdict all come from what this gives.
 */
function everyCheckCounts(result: RunResult): RunResult {
  const judged = (row: ResultRow): ResultRow => {
    const counted = new Set(row.grade.failures.map((item) => item.id));
    const failures = row.checks
      .filter((check) => !check.passed && !counted.has(check.id))
      .map((check) => ({
        kind: 'check' as const,
        id: check.id,
        // As `gradeConversation` names it for the checks it counts itself.
        criterion: GENERIC_RUBRIC.criteria.some((item) => item.id === check.group)
          ? check.group
          : null,
        detail: `${check.title}. Found: ${check.detail ?? 'it does not hold'}.`,
      }));
    if (failures.length === 0) return row;
    const grade = { ...row.grade, passed: false, failures: [...row.grade.failures, ...failures] };
    return { ...row, grade };
  };
  const rows = result.rows.map(judged);
  const { summary } = summarizeRun({ rows, errors: result.errors, rubric: GENERIC_RUBRIC });
  return {
    ...result,
    rows,
    transcripts: result.transcripts.map((file) => ({ ...file, row: judged(file.row) })),
    // What has neither a row nor an error is known to the run alone.
    summary: { ...summary, unresolved: result.summary.unresolved },
  };
}

/** `work` on the path of an option: a path that cannot be used is a bad argument. */
async function onPath<T>(option: '--out' | '--baseline', work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof BaselineError) throw error;
    throw new ArgError(`${option} cannot be used: ${(error as Error).message}`);
  }
}

/**
 * Runs the command for checked options. A run writes files when it is live or `standInReport`; the
 * stand-in run without it writes nothing. Every line and file has the model key replaced.
 */
export async function runInboxCommand(
  options: InboxEvalOptions,
  now: Date = new Date(),
  deps: InboxCommandDeps = { run: runInboxEval, seed: seedInboxEvalTenant },
): Promise<InboxCommandResult> {
  const refusal = refusalOf(options, process.env);
  if (refusal !== null) return { code: 2, lines: [`ai:eval:inbox: ${refusal}`], files: [] };
  const skipped = liveSkipLine(options, process.env);
  if (skipped !== null) return { code: 0, lines: [skipped], files: [] };

  const { task, live, out } = options;
  const redact = process.env.ANTHROPIC_API_KEY ? [process.env.ANTHROPIC_API_KEY] : [];
  let scenarios = scenariosOf(task);
  if (options.scenarioIds) {
    const known = new Set(scenarios.map((scenario) => scenario.id));
    const unknown = options.scenarioIds.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw new ArgError(`--scenarios names no scenario ${unknown.join(', ')}`);
    }
    const wanted = new Set(options.scenarioIds);
    scenarios = scenarios.filter((scenario) => wanted.has(scenario.id));
  }
  const report = live || options.standInReport;
  // Before the run: a broken baseline file or a folder that cannot be made must not cost a live run.
  const baseline = live
    ? await onPath('--baseline', loadBaseline(options.baseline, GENERIC_RUBRIC))
    : null;
  if (report) await onPath('--out', mkdir(out, { recursive: true }));
  if (options.writeBaseline) {
    await onPath('--baseline', mkdir(dirname(options.baseline), { recursive: true }));
  }
  const repeat = report ? options.repeat : 1;

  const tenantId = await deps.seed();
  const played = await deps.run({
    task,
    scenarios,
    tenantId,
    live,
    repeats: repeat,
    ...(live ? { concurrency: LIVE_CONCURRENCY } : {}),
  });
  const { fatal } = played;
  const result =
    task === 'inbox.leads' && played.result.mode !== 'live'
      ? everyCheckCounts(played.result)
      : played.result;

  const named = namedModels(result);
  const aggregates = aggregateScenarios(result.rows, GENERIC_RUBRIC);
  // A stand-in run is never compared: its mode is not `live`, whatever was asked for.
  const comparison =
    result.mode === 'live' && baseline !== null
      ? compareBaseline({
          baseline,
          scenarios: aggregates,
          rubric: GENERIC_RUBRIC,
          thresholds: GENERIC_RUBRIC.thresholds,
          models: named.models,
        })
      : null;
  const verdict = decideVerdict({
    mode: result.mode,
    summary: result.summary,
    scenarios: aggregates,
    comparison,
    baselineStatus: result.mode !== 'live' ? 'skipped' : baseline === null ? 'missing' : 'compared',
    fatal,
  });

  const lines = [
    `${verdict.headline}: ${result.rows.length} conversations of ${scenarios.length} scenarios (${task})`,
    ...verdict.reasons,
    ...verdict.notes,
  ];
  for (const row of result.rows) {
    for (const check of row.checks) {
      if (check.passed) continue;
      lines.push(
        `check failed: ${row.scenarioId} #${row.rep} ${check.id} (${check.guarantee}): ${check.detail ?? check.title}`,
      );
    }
  }
  for (const error of result.errors) {
    lines.push(`not scored: ${error.scenarioId} #${error.rep} (${error.class}): ${error.message}`);
  }

  const files: string[] = [];
  if (report) {
    const date = now.toISOString().slice(0, 10);
    // No effort: an inbox task has no row in `AI_TASKS`, so none is sent.
    const cell = { model: 'default', effort: 'default', repeats: repeat };
    const summary: EvalReport = {
      task,
      date,
      live: result.mode === 'live',
      cases: scenarios.length,
      repeat,
      results: [buildRow(cell, recordsOf(result, scenarios))],
    };
    const reportFile = join(out, reportName(date, task));
    await writeFile(reportFile, `${JSON.stringify(hideSecrets(summary, redact), null, 2)}\n`);
    const names = { task: `${task}.run`, date, redact };
    const run = await writeRunFiles(out, result, {
      ...names,
      verdict,
      ...(comparison === null ? {} : { comparison }),
    });
    const pages = await writeReports(
      out,
      { result: named, comparison, verdict, rubric: GENERIC_RUBRIC },
      names,
    );
    files.push(
      reportFile,
      run.resultsFile,
      run.transcriptsFile,
      pages.markdownFile,
      pages.htmlFile,
    );
    lines.push(...files.map((file) => `written: ${file}`));
  }

  if (options.writeBaseline) {
    if (result.mode === 'live' && verdict.ok) {
      await saveBaseline(
        options.baseline,
        baselineFrom({ result: named, rubric: GENERIC_RUBRIC, now }),
        GENERIC_RUBRIC,
      );
      files.push(options.baseline);
      lines.push(`baseline saved: ${options.baseline}`);
    } else {
      lines.push('baseline not saved: only a complete live run that passed is one');
    }
  }
  return { code: verdict.exitCode, lines: hideSecrets(lines, redact), files };
}

/** The command: arguments in, lines out, the exit code. */
export async function main(argv: readonly string[]): Promise<number> {
  try {
    const run = await runInboxCommand(parseInboxEvalArgs(argv));
    for (const line of run.lines) console.log(line);
    return run.code;
  } catch (error) {
    const usage =
      error instanceof ArgError ||
      error instanceof BaselineError ||
      error instanceof EvalConfigError;
    const text = usage ? (error as Error).message : ((error as Error)?.stack ?? String(error));
    const key = process.env.ANTHROPIC_API_KEY;
    console.error(hideSecrets(`ai:eval:inbox: ${text}`, key ? [key] : []));
    // 2: a usage or file error. 3: the run did not come to an end, so it says nothing.
    return usage ? 2 : 3;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // The pools of the database close by themselves only when idle, so the command ends itself.
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    // `main` answers for a failed run itself; this is a failure of its own reporting.
    (error) => {
      console.error(`ai:eval:inbox: ${(error as Error)?.stack ?? error}`);
      process.exit(3);
    },
  );
}
