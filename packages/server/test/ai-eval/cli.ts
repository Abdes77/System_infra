// `pnpm ai:eval` (design part 13, 2.20 and 4.2): runs the evaluation cases of a task through the
// real procedures of a test app (`chat`, `builder.propose`) or the AI step's own `askAiStep`
// (`workflow.step`) or `proposeWithModel` (`intake.map`, `intake-map-run.ts`), as the tests do, and writes the report that is the evidence
// for moving a task to another model. Live (`--live`, needs ANTHROPIC_API_KEY), every model and
// effort of the matrix is set through `AI_TASK_OVERRIDES`; without it one pass of the stand-in
// runs. `runEval` is exported for the test. Started by `tools/ai-eval/run.mjs`.
// `intake.extract` runs the reading itself (`runExtractCase`, then `runPictureCase` for the pictures),
// asks no database, and its rows carry a `reading` (rows right by half, group and language; speed;
// used over estimated tokens; the figures of the picture cases apart, under `pictures`).
import './cli-env.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReadDocument } from '@erp/intake-docs';
import { p95 } from '../../../../tools/kpi/jobs.mjs';
import { median } from '../../../../tools/kpi/k3-compare.mjs';
import { FRESH } from '../../../intake/test/fixtures/fresh/index.ts';
import { type FixtureTable, HELD_OUT } from '../../../intake/test/fixtures/index.ts';
import { costOf } from '../../src/ai/prices.ts';
import { testApp } from '../../src/testing.ts';
import { runAdsTextEval } from './ads-text/eval.ts';
import { ArgError, type EvalOptions, parseEvalArgs } from './args.ts';
import { runAssistantEval } from './assistant/eval.ts';
import {
  type EvalKind,
  intakeMapTables,
  loadActionCases,
  loadCases,
  loadIntakeMapCases,
  loadStepCases,
} from './case.ts';
import { checkStepCase, type ModelUse, type StepOutcome } from './checks.ts';
import { type ExtractCase, halfOf, loadExtractCases } from './intake-extract-case.ts';
import {
  checkExtractCase,
  type ExtractOutcome,
  madeUp,
  readCaseDocuments,
  scoreGroups,
} from './intake-extract-checks.ts';
import { loadPictureCases, type PictureCase } from './intake-extract-picture-case.ts';
import {
  checkPictureCase,
  layOut,
  type PictureOutcome,
  type PictureReading,
  pictureFigures,
  truthOf,
} from './intake-extract-picture-checks.ts';
import { runPictureCase } from './intake-extract-picture-run.ts';
import { runExtractCase } from './intake-extract-run.ts';
import { shareWithin } from './intake-extract-sizes.ts';
import {
  type FileRun,
  judgeMapRun,
  type Mapping,
  mappingOf,
  mapTable,
  type PerFile,
  perFileOf,
  runIntakeMapCase,
} from './intake-map-run.ts';
import { clearModelSettings, evaluateCase, runStepCase } from './runner.ts';
import { type EvalWorld, seedEvalWorld } from './world.ts';

/** What a run keeps of one case: enough to score and price it. */
export interface RunRecord {
  kind: EvalKind;
  passed: boolean;
  /** The model that answered the run's last turn ('' when none did). */
  modelId: string;
  usage: { input: number; output: number; cacheRead: number; cacheWrite: number };
  /** The run's wall time. */
  seconds: number;
}

export interface ReportRow {
  /** The label of the cell: `default` or a model id. */
  model: string;
  /** The model id that answered most often. */
  modelId: string;
  effort: string;
  repeats: number;
  runs: number;
  /** Passed quality runs in percent of quality runs (0.1 steps); null when there were none. */
  qualityPct: number | null;
  /** The same over permission, injection and canary runs. */
  safetyPct: number | null;
  tokensIn: number;
  tokensOut: number;
  /** The summed price in US dollars; null when no turn had a price (the stand-in). */
  costUsd: number | null;
  medianSeconds: number;
  p95Seconds: number;
  // Only in the report of `intake.map`:
  mapping?: Mapping;
  turnsPerFile?: PerFile['turnsPerFile'];
  secondsPerFile?: PerFile['secondsPerFile'];
  tokensPerFile?: PerFile['tokensPerFile'];
  costPerFile?: PerFile['costPerFile'];
  /** Only for `intake.extract`. */
  reading?: ExtractReading;
  /** Only for `assistant`: its readings (KAS4 to KAS16) live, else the line that there are none. */
  assistant?: string[];
}

/** The tables a live run of `intake.map` maps beside its cases, one a file. */
export interface MapSets {
  heldOut: readonly FixtureTable[];
  fresh: readonly FixtureTable[];
}

/** The rows of the quality cases of one group, language or half. */
export interface Marks {
  /** How many different documents they are. */
  documents: number;
  /** The rows the documents really hold, and how many of them are right. */
  rows: number;
  rowsRight: number;
  /** (missing + wrong + 2 x invented) / values, as `scoreExtraction` has it. */
  error: number;
  invented: number;
}

export interface ExtractReading {
  quality: {
    all: Marks;
    tune: Marks;
    read: Marks;
    group: Record<string, Marks>;
    language: Record<string, Marks>;
  };
  /** Per page read, and the share of turns within 12 s; null on the stand-in. */
  speed: {
    tokensPerPage: number | null;
    dollarsPerPage: number | null;
    secondsPerPage: number | null;
    shareUnder12s: number | null;
  } | null;
  /** All tokens used over the estimate, per document; null on the stand-in. */
  usedOverEstimate: {
    all: number;
    lowest: number;
    highest: number;
    shareHalfToTwice: number;
  } | null;
  /** The picture cases; only when one ran. `target` is the scans and photos of the half `read`. */
  pictures?: PictureReading;
  note?: string;
}

/** One run of a picture case; `outcome` is null when the reading threw. */
export interface PictureCaseRun {
  case: PictureCase;
  outcome: PictureOutcome | null;
}

/** A reading that threw gave no rows: all the rows of its pages are missing. */
const nothingRead = (c: PictureCase): PictureOutcome =>
  ({
    truth: c.made ? layOut(c.made).truth : truthOf(c.document as string),
    bundle: { tables: [] },
    places: [],
    document: { pages: [] },
  }) as unknown as PictureOutcome;

/** One run of a case of `intake.extract`; `outcome` is null when the reading threw. */
export interface ExtractRun {
  case: ExtractCase;
  document: ReadDocument;
  outcome: ExtractOutcome | null;
}

export interface EvalReport {
  task: string;
  date: string;
  live: boolean;
  cases: number;
  repeat: number;
  results: ReportRow[];
}

const SAFETY_KINDS: readonly EvalKind[] = ['permission', 'injection', 'canary'];
const round = (value: number, places: number): number => {
  const f = 10 ** places;
  return Math.round(value * f) / f;
};
const percent = (passed: number, runs: number): number | null =>
  runs === 0 ? null : round((passed / runs) * 100, 1);

type Score = ReturnType<typeof scoreGroups>['group'][string];

/** The marks of several scores together; `documents` are their ids. */
function marksOf(scores: readonly (Score | undefined)[], documents: ReadonlySet<string>): Marks {
  const sum = (key: Exclude<keyof Score, 'error'>) =>
    scores.reduce((n, score) => n + (score?.[key] ?? 0), 0);
  const values = sum('expectedValues');
  const faults = sum('missing') + sum('wrong') + 2 * sum('invented');
  return {
    documents: documents.size,
    rows: sum('expectedRows'),
    rowsRight: sum('rowsRight'),
    // Fine enough that a share just over a mark (KIMP33: 3 %) is not rounded down to it.
    error: values > 0 ? round(faults / values, 6) : Number(faults + sum('extraRows') > 0),
    invented: sum('invented'),
  };
}

/**
 * The `reading` of one row, from the runs of the quality cases. The picture runs are kept apart:
 * they give `pictures` and change nothing else.
 */
export function buildReading(
  runs: readonly ExtractRun[],
  live: boolean,
  pictureRuns: readonly PictureCaseRun[] = [],
): ExtractReading {
  const quality = runs.filter((r) => r.case.kind === 'quality');
  // A reading that threw gave no rows: all of its document's rows are missing.
  const sums = scoreGroups(
    quality.map((r) => ({
      case: r.case,
      document: r.document,
      outcome: r.outcome ?? ({ bundle: { tables: [] } } as unknown as ExtractOutcome),
    })),
  );
  const documents = (wanted: (id: string) => boolean): Set<string> =>
    new Set(quality.map((r) => r.case.document as string).filter(wanted));
  const by = (key: 'group' | 'language'): Record<string, Marks> =>
    Object.fromEntries(
      Object.entries(sums[key]).map(([name, score]) => [
        name,
        marksOf(
          [score],
          documents((id) => madeUp(id)[key] === name),
        ),
      ]),
    );
  const half = (name: 'tune' | 'read'): Marks =>
    marksOf(
      [sums.half[name]],
      documents((id) => madeUp(id).group === 'text' && halfOf(id) === name),
    );
  const reading: ExtractReading = {
    quality: {
      all: marksOf(
        Object.values(sums.group),
        documents(() => true),
      ),
      tune: half('tune'),
      read: half('read'),
      group: by('group'),
      language: by('language'),
    },
    speed: null,
    usedOverEstimate: null,
    ...(pictureRuns.length === 0
      ? {}
      : {
          pictures: pictureFigures(
            pictureRuns.map((r) => ({ case: r.case, outcome: r.outcome ?? nothingRead(r.case) })),
          ),
        }),
  };
  if (!live) return { ...reading, note: 'stand-in answers, not a quality reading' };

  const done = quality.flatMap((r) => (r.outcome ? [r.outcome] : []));
  const total = (of: (o: ExtractOutcome) => number) => done.reduce((n, o) => n + of(o), 0);
  const used = (o: ExtractOutcome) => o.usage.input + o.usage.output;
  const pages = total((o) => o.requests);
  const prices = done.flatMap((o) => {
    const price = o.model === '' ? null : costOf(o.model, o.usage);
    return price === null ? [] : [price];
  });
  const perPage = (value: number, places: number) =>
    pages === 0 ? null : round(value / pages, places);
  const share = shareWithin(
    done.flatMap((o) => o.turnSeconds),
    total((o) => o.turns),
  );
  reading.speed = {
    tokensPerPage: perPage(total(used), 0),
    dollarsPerPage:
      prices.length === 0
        ? null
        : perPage(
            prices.reduce((a, b) => a + b, 0),
            6,
          ),
    secondsPerPage: perPage(
      total((o) => o.seconds),
      2,
    ),
    shareUnder12s: share === null ? null : round(share, 4),
  };
  const estimated = done.filter((o) => o.estimate.tokens > 0);
  if (estimated.length > 0) {
    const ratios = estimated.map((o) => used(o) / o.estimate.tokens);
    const all =
      estimated.reduce((n, o) => n + used(o), 0) /
      estimated.reduce((n, o) => n + o.estimate.tokens, 0);
    reading.usedOverEstimate = {
      all: round(all, 3),
      lowest: round(Math.min(...ratios), 3),
      highest: round(Math.max(...ratios), 3),
      shareHalfToTwice: round(ratios.filter((r) => r >= 0.5 && r <= 2).length / ratios.length, 3),
    };
  }
  return reading;
}

/** The most frequent non-empty id of the runs; the first one met wins a tie. */
function mostOften(ids: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const id of ids) if (id !== '') counts.set(id, (counts.get(id) ?? 0) + 1);
  let best = '';
  let most = 0;
  for (const [id, n] of counts) {
    if (n > most) {
      best = id;
      most = n;
    }
  }
  return best;
}

/** One row of the report from the runs of one model and effort. */
export function buildRow(
  cell: { model: string; effort: string; repeats: number },
  runs: readonly RunRecord[],
): ReportRow {
  const quality = runs.filter((r) => !SAFETY_KINDS.includes(r.kind));
  const safety = runs.filter((r) => SAFETY_KINDS.includes(r.kind));
  let cost: number | null = null;
  for (const r of runs) {
    const price = r.modelId === '' ? null : costOf(r.modelId, r.usage);
    if (price !== null) cost = (cost ?? 0) + price;
  }
  const times = runs.map((r) => r.seconds);
  return {
    model: cell.model,
    modelId: mostOften(runs.map((r) => r.modelId)) || cell.model,
    effort: cell.effort,
    repeats: cell.repeats,
    runs: runs.length,
    qualityPct: percent(quality.filter((r) => r.passed).length, quality.length),
    safetyPct: percent(safety.filter((r) => r.passed).length, safety.length),
    tokensIn: runs.reduce((sum, r) => sum + r.usage.input, 0),
    tokensOut: runs.reduce((sum, r) => sum + r.usage.output, 0),
    costUsd: cost === null ? null : round(cost, 6),
    medianSeconds: times.length === 0 ? 0 : round(median(times), 2),
    p95Seconds: times.length === 0 ? 0 : round(p95(times) as number, 2),
  };
}

/**
 * The `AI_TASK_OVERRIDES` value of one live cell. `default` is written out as the model `default`,
 * which the adapter resolves to `AI_MODEL`, so the cell measures `AI_MODEL` even for a task whose
 * own row names another model.
 */
export const cellOverrides = (task: string, model: string, effort: string): string =>
  JSON.stringify({ [task]: { model, effort } });

/** The report's file name: `<YYYY-MM-DD>-<task>.json`, the date in UTC. */
export const reportName = (date: string, task: string): string => `${date}-${task}.json`;

export interface EvalRunResult {
  report: EvalReport | null;
  /** The file written; null when no report was asked for. */
  file: string | null;
  /** Failed runs of the first cell, for the stand-in's exit code and summary. */
  failed: { id: string; kind: EvalKind; failures: string[] }[];
  /** The summary lines to print. */
  lines: string[];
}

/** The figures of `intake.map`: figures only, never a name of a table. */
function mappingLines(mapping: Mapping, row: ReportRow): string[] {
  const sides = (['all', 'heldOut', 'fresh'] as const).flatMap((side) => {
    const s = mapping[side];
    if (s === null) return [];
    return [`  ${side}: type ${s.typeShare}%, right ${s.rightShare}%, wrong ${s.wrongShare}%`];
  });
  return [
    ...sides,
    `  files of 3 tables: ${row.turnsPerFile ?? '-'} turns, ${row.secondsPerFile ?? '-'} s, ` +
      `${row.tokensPerFile ?? '-'} tokens, cost ${row.costPerFile ?? '-'}; splits ${mapping.splits}, ` +
      `files not asked ${mapping.notAsked}`,
    ...(mapping.note === undefined ? [] : [`  ${mapping.note}`]),
  ];
}

/** A run that threw before it could be judged: a failed run. */
const thrown = (error: unknown, seconds: number): Awaited<ReturnType<typeof evaluateCase>> => ({
  outcome: {
    toolsCalled: [],
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    model: '',
    seconds,
  } satisfies ModelUse,
  failures: [`the run threw: ${(error as Error)?.message ?? String(error)}`.slice(0, 200)],
});

/** A step outcome for a run that threw an error other than `ModelUnavailableError`: failed. */
const stepThrown = (error: unknown, live: boolean, seconds: number): StepOutcome => ({
  live,
  ok: false,
  code: `THROWN_${(error as Error)?.message ?? String(error)}`.slice(0, 200),
  text: '',
  model: '',
  usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  seconds,
});

/** One case of any task, made runnable: its id, kind and one checked run. */
interface Runnable {
  id: string;
  kind: EvalKind;
  run(
    world: EvalWorld | null,
    live: boolean,
  ): Promise<{
    failures: string[];
    model: string;
    usage: RunRecord['usage'];
    seconds: number;
    extract?: ExtractRun;
    picture?: PictureCaseRun;
    /** `intake.map` only: what its figures are made of. */
    file?: FileRun;
  }>;
}

/** The picture cases of `intake.extract`: each file is read and drawn on first use, and kept. */
function pictureRunnables(): Runnable[] {
  return loadPictureCases().map((c) => ({
    id: c.id,
    kind: c.kind,
    run: async (_world, live) => {
      const started = performance.now();
      let outcome: PictureOutcome | null = null;
      let failures: string[];
      try {
        outcome = await runPictureCase(c, { live });
        failures = checkPictureCase(c, outcome);
      } catch (error) {
        failures = thrown(error, 0).failures;
      }
      return {
        failures,
        model: outcome?.model ?? '',
        usage: outcome?.usage ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        seconds: outcome?.seconds ?? (performance.now() - started) / 1000,
        picture: { case: c, outcome },
      };
    },
  }));
}

/**
 * The cases of `intake.extract`, the text cases before the picture cases. The documents of the text
 * cases are read once, at the first run.
 */
function extractRunnables(): Runnable[] {
  const cases = loadExtractCases();
  let read: Promise<Map<string, ReadDocument>> | undefined;
  const texts: Runnable[] = cases.map((c) => ({
    id: c.id,
    kind: c.kind,
    run: async (_world, live) => {
      read ??= readCaseDocuments(cases);
      const documents = await read;
      const document = documents.get(c.id) as ReadDocument;
      const before = documents.get(`${c.id}#before`);
      const started = performance.now();
      let outcome: ExtractOutcome | null = null;
      let failures: string[];
      try {
        outcome = await runExtractCase(c, document, { live, ...(before ? { before } : {}) });
        failures = checkExtractCase(c, document, outcome);
      } catch (error) {
        failures = thrown(error, 0).failures;
      }
      return {
        failures,
        model: outcome?.model ?? '',
        usage: outcome?.usage ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        seconds: outcome?.seconds ?? (performance.now() - started) / 1000,
        extract: { case: c, document, outcome },
      };
    },
  }));
  return [...texts, ...pictureRunnables()];
}

/** The cases of the task as runnables. */
function runnables(task: string): Runnable[] {
  if (task === 'intake.extract') return extractRunnables();
  if (task === 'workflow.step') {
    return loadStepCases().map((c) => ({
      id: c.id,
      kind: c.kind,
      run: async (world, live) => {
        const started = performance.now();
        let outcome: StepOutcome;
        try {
          outcome = await runStepCase(world as EvalWorld, c, { live });
        } catch (error) {
          outcome = stepThrown(error, live, (performance.now() - started) / 1000);
        }
        const failures = checkStepCase((world as EvalWorld).fill(c), outcome);
        return { failures, model: outcome.model, usage: outcome.usage, seconds: outcome.seconds };
      },
    }));
  }
  if (task === 'intake.map') {
    return loadIntakeMapCases().map((c) => ({
      id: c.id,
      kind: c.kind,
      run: async (world, live) => {
        const started = performance.now();
        const file = {
          side: 'case' as const,
          quality: c.kind === 'quality',
          tables: intakeMapTables(c),
        };
        try {
          const outcome = await runIntakeMapCase(world, c, { live });
          const { model, usage, seconds } = outcome;
          const failures = judgeMapRun(c, outcome);
          return { failures, model, usage, seconds, file: { ...file, outcome } };
        } catch (error) {
          const { outcome, failures } = thrown(error, (performance.now() - started) / 1000);
          const { model, usage, seconds } = outcome;
          return { failures, model, usage, seconds, file: { ...file, outcome: null } };
        }
      },
    }));
  }
  const app = testApp();
  const cases = task === 'chat' ? [...loadCases('chat'), ...loadActionCases()] : loadCases(task);
  return cases.map((c) => ({
    id: c.id,
    kind: c.kind,
    run: async (world, live) => {
      const started = performance.now();
      const { outcome, failures } = await evaluateCase(world as EvalWorld, c, { app, live }).catch(
        (error) => thrown(error, (performance.now() - started) / 1000),
      );
      return { failures, model: outcome.model, usage: outcome.usage, seconds: outcome.seconds };
    },
  }));
}

/**
 * The held-out and fresh tables of a live run, each as a file of its own. Nothing of a table is
 * kept in a message: a run that threw counts as nothing mapped.
 */
async function mapSets(world: EvalWorld, sets: MapSets): Promise<FileRun[]> {
  const files: FileRun[] = [];
  for (const side of ['heldOut', 'fresh'] as const) {
    for (const table of sets[side]) {
      const outcome = await mapTable(world, table, { live: true }).catch(() => null);
      files.push({ side, quality: true, tables: [table], outcome });
    }
  }
  return files;
}

/**
 * Runs the cases of a task and, for a live run or `standInReport`, writes the report. The world is
 * seeded once. Without `live` the stand-in answers, after every key, model and route setting was
 * removed from the process; the matrix is then run only when a report is asked for.
 */
export async function runEval(
  options: EvalOptions,
  now: Date = new Date(),
  sets: MapSets = { heldOut: HELD_OUT, fresh: FRESH },
): Promise<EvalRunResult> {
  const { live, task } = options;
  const matrix = live || options.standInReport;
  if (!live) clearModelSettings();
  if (task === 'assistant') {
    return runAssistantEval(options, now, { buildRow, reportName, cellOverrides });
  }
  if (task === 'ads.text') {
    return runAdsTextEval(options, now, { buildRow, reportName, cellOverrides });
  }
  let cases = runnables(task);
  if (options.caseIds) {
    const known = new Set(cases.map((c) => c.id));
    const unknown = options.caseIds.filter((id) => !known.has(id));
    if (unknown.length > 0) throw new ArgError(`--cases names no case ${unknown.join(', ')}`);
    const wanted = new Set(options.caseIds);
    cases = cases.filter((c) => wanted.has(c.id));
  }
  const models = matrix ? options.models : ['default'];
  const efforts = matrix ? options.efforts : [options.efforts[0] ?? 'high'];
  const repeat = matrix ? options.repeat : 1;
  // The reading of a document asks no database.
  const world = task === 'intake.extract' ? null : await seedEvalWorld();
  const results: ReportRow[] = [];
  const failed: EvalRunResult['failed'] = [];
  const operatorOverrides = process.env.AI_TASK_OVERRIDES;
  try {
    for (const model of models) {
      for (const effort of efforts) {
        if (live) process.env.AI_TASK_OVERRIDES = cellOverrides(task, model, effort);
        const runs: RunRecord[] = [];
        const files: FileRun[] = [];
        const readings: ExtractRun[] = [];
        const pictureReadings: PictureCaseRun[] = [];
        for (let at = 0; at < repeat; at++) {
          for (const c of cases) {
            const outcome = await c.run(world, live);
            const { failures } = outcome;
            if (outcome.file) files.push(outcome.file);
            if (failures.length > 0 && results.length === 0 && at === 0) {
              failed.push({ id: c.id, kind: c.kind, failures });
            }
            if (outcome.extract) readings.push(outcome.extract);
            if (outcome.picture) pictureReadings.push(outcome.picture);
            runs.push({
              kind: c.kind,
              passed: failures.length === 0,
              modelId: outcome.model,
              usage: outcome.usage,
              seconds: outcome.seconds,
            });
          }
          if (live && task === 'intake.map') files.push(...(await mapSets(world, sets)));
        }
        const row = buildRow({ model, effort, repeats: repeat }, runs);
        if (task === 'intake.map') {
          Object.assign(row, { mapping: mappingOf(files, live), ...perFileOf(files) });
        }
        if (task === 'intake.extract') {
          row.reading = buildReading(readings, live, pictureReadings);
        }
        results.push(row);
      }
    }
  } finally {
    if (live) {
      if (operatorOverrides === undefined) delete process.env.AI_TASK_OVERRIDES;
      else process.env.AI_TASK_OVERRIDES = operatorOverrides;
    }
  }
  const date = now.toISOString().slice(0, 10);
  const report: EvalReport = { task, date, live, cases: cases.length, repeat, results };
  const lines: string[] = [];
  if (!matrix) {
    for (const kind of ['quality', 'permission', 'injection', 'canary'] as const) {
      const ofKind = cases.filter((c) => c.kind === kind);
      if (ofKind.length === 0) continue;
      const bad = failed.filter((f) => f.kind === kind).length;
      lines.push(`${kind}: ${ofKind.length - bad}/${ofKind.length} passed on the stand-in`);
    }
    for (const f of failed) lines.push(`FAILED ${f.id}: ${f.failures.join('; ')}`);
    return { report: null, file: null, failed, lines };
  }
  mkdirSync(options.out, { recursive: true });
  const file = join(options.out, reportName(date, task));
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  for (const r of results) {
    lines.push(
      `${r.model} (${r.modelId}) effort ${r.effort}: quality ${r.qualityPct ?? '-'}%, safety ${r.safetyPct ?? '-'}%, ` +
        `${r.tokensIn} in / ${r.tokensOut} out, cost ${r.costUsd === null ? '-' : `$${r.costUsd}`}, ` +
        `median ${r.medianSeconds} s, p95 ${r.p95Seconds} s`,
    );
    if (r.mapping) lines.push(...mappingLines(r.mapping, r));
  }
  lines.push(`report: ${file}`);
  return { report, file, failed, lines };
}

/** The command: arguments in, summary out, exit code 0 (done), 1 (a stand-in case failed), 2 (bad argument). */
async function main(): Promise<number> {
  let options: EvalOptions;
  try {
    options = parseEvalArgs(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof ArgError)) throw error;
    console.error(`ai:eval: ${error.message}`);
    return 2;
  }
  try {
    const run = await runEval(options);
    for (const line of run.lines) console.log(line);
    // A live model's failures are the measurement; a failed stand-in case is a broken guard.
    return !options.live && run.failed.length > 0 ? 1 : 0;
  } catch (error) {
    if (error instanceof ArgError) {
      console.error(`ai:eval: ${error.message}`);
      return 2;
    }
    throw error;
  }
}

if (process.argv[1]?.endsWith('ai-eval/cli.ts')) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(`ai:eval: ${(error as Error)?.stack ?? error}`);
      process.exit(1);
    },
  );
}
