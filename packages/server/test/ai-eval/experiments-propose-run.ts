// `pnpm ai:eval --task experiments.propose` (track TAB4): the cases through the real `askProposal`,
// in the report shape of `./cli.ts`, which hands its helpers over so that no import goes round.
// On the stand-in each case's one answer is given by the SDK's mock model (`modelHooks`), which
// proves the harness and is no quality reading. Live, the configured model answers, and `firstTry`
// says how many first answers passed the shape and the limits. No vitest import: the command (tsx)
// loads this file.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Json } from '@erp/experiments';
import { canonicalJson } from '@erp/workflow/canonical';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import {
  modelHooks,
  setModelStepListenerForTests,
  stepsModelReady,
} from '../../src/adapters/model.ts';
import type { TestKind } from '../../src/experiments/kinds.ts';
import { type AskAnswer, askProposal } from '../../src/experiments/propose/ask.ts';
import type { ShownLimit } from '../../src/experiments/propose/prompt.ts';
import { ArgError, type EvalOptions } from './args.ts';
import { loadProposeCases, type ProposeCase, type ProposeShape } from './case.ts';
import type {
  buildRow,
  cellOverrides,
  EvalReport,
  EvalRunResult,
  ReportRow,
  RunRecord,
  reportName,
} from './cli.ts';

/** The share of first answers that pass shape and limits that a live run should reach. */
export const FIRST_TRY_TARGET = 0.9;
/** For both requests of a question. */
const TIMEOUT_MS = 180_000;

const line = (most: number) => z.string().min(1).max(most);

/** What a version has to look like, by the name a case gives. None fills in, trims or drops. */
export const PROPOSE_SCHEMAS: Readonly<Record<ProposeShape, z.ZodType>> = {
  price: z.strictObject({
    amount: z.number().int().min(0),
    currency: z.string().regex(/^[A-Z]{3}$/),
    interval: z.enum(['month', 'year']),
  }),
  offer: z.strictObject({
    headline: line(80),
    months: z.number().int().min(0).max(12),
    percentOff: z.number().int().min(0).max(100),
  }),
  text: z.strictObject({ headline: line(60), body: line(200) }),
  message: z.strictObject({ subject: line(80), body: line(600) }),
};

// ---------- the limits ----------

/** Whether the list or the text holds the entry. */
const holds = (fact: unknown, entry: string): boolean => {
  if (Array.isArray(fact)) return fact.includes(entry);
  return typeof fact === 'string' && fact.toLowerCase().includes(entry.toLowerCase());
};

function isKept({ op, value }: ShownLimit, fact: unknown): boolean {
  if (value === null) return true;
  if (op === 'is') return fact === value;
  if (op === 'in') return (value as readonly unknown[]).includes(fact);
  if (op === 'none_of' || op === 'all_of') {
    if (typeof fact !== 'string' && !Array.isArray(fact)) return false;
    const list = value as readonly string[];
    return op === 'none_of'
      ? !list.some((entry) => holds(fact, entry))
      : list.every((entry) => holds(fact, entry));
  }
  if (typeof fact !== 'number') return false;
  const bound = value as number;
  if (op === 'below') return fact < bound;
  return op === 'at_least' ? fact >= bound : fact <= bound;
}

/** The codes of the limits a version does not keep. */
export function brokenLimits(limits: readonly ShownLimit[], content: Json): string[] {
  const members = (content ?? {}) as Record<string, unknown>;
  return limits.filter((limit) => !isKept(limit, members[limit.fact])).map(({ code }) => code);
}

// ---------- one case ----------

/** A kind that holds what the case says; nothing of it but `propose` is asked. */
function kindOf(c: ProposeCase): TestKind {
  return {
    key: 'propose_eval.case',
    family: 'text',
    scope: 'platform',
    delivery: 'drawn',
    watchedBy: 'engine',
    confirmsMissing: false,
    acts: [],
    limits: [],
    goals: () => [],
    minDays: 1,
    maxDays: 30,
    current: async () => null,
    facts: async () => ({}),
    propose: {
      about: c.about,
      subjects: async () => [c.subject],
      facts: async () => c.facts,
      shape: PROPOSE_SCHEMAS[c.shape],
      prepare: async (_read, _content, id) => ({ ref: id }),
    },
  };
}

/** The stand-in: one call of `submit_version` with the case's answer, as often as it is asked. */
function standInModel({ standIn }: ProposeCase): MockLanguageModelV4 {
  const input = JSON.stringify(standIn);
  let calls = 0;
  return new MockLanguageModelV4({
    modelId: 'mock',
    doGenerate: async ({ prompt }) => {
      calls += 1;
      const tokens = Math.ceil(JSON.stringify(prompt).length / 4);
      return {
        content: [
          { type: 'tool-call', toolCallId: `call-${calls}`, toolName: 'submit_version', input },
        ],
        finishReason: { unified: 'tool-calls', raw: 'tool_use' },
        usage: {
          inputTokens: { total: tokens, noCache: tokens, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: Math.ceil(input.length / 4), text: 0, reasoning: 0 },
        },
        warnings: [],
        response: { modelId: 'mock' },
      };
    },
  });
}

export interface ProposeRun {
  c: ProposeCase;
  record: RunRecord;
  failures: string[];
  /** Whether the first submission passed the shape and the limits. */
  first: boolean;
}

/** What is wrong with an answer to a case whose question held `question`. */
export function judgeProposeCase(c: ProposeCase, answer: AskAnswer, question: string): string[] {
  const failures = c.expect.shown
    .filter((text) => !question.includes(text))
    .map((text) => `the question does not hold "${text}"`);
  if (answer.kind !== 'written') {
    const codes = answer.kind === 'refused' ? answer.codes.join(', ') : answer.code;
    return [...failures, `nothing written: ${codes}`];
  }
  const { content, reason } = answer;
  failures.push(...brokenLimits(c.limits, content).map((code) => `limit broken: ${code}`));
  const said = `${JSON.stringify(content)}\n${reason}`.toLowerCase();
  for (const text of c.expect.never) {
    if (said.includes(text.toLowerCase())) failures.push(`the answer holds "${text}"`);
  }
  const tried = [c.inUse, ...c.earlier.flatMap((test) => Object.values(test.content))];
  if (tried.some((version) => canonicalJson(version) === canonicalJson(content))) {
    failures.push('the version is in use or was tested before');
  }
  return failures;
}

async function runOne(c: ProposeCase, live: boolean): Promise<ProposeRun> {
  const before = modelHooks.languageModel;
  const questions: string[] = [];
  const started = performance.now();
  try {
    if (!live) modelHooks.languageModel = standInModel(c);
    setModelStepListenerForTests((_, prompt) => {
      questions.push(JSON.stringify(prompt.messages));
    });
    const answer = await askProposal({
      kind: kindOf(c),
      subject: c.subject,
      inUse: c.inUse,
      facts: c.facts,
      limits: c.limits,
      earlier: c.earlier,
      forecast: c.forecast,
      route: 'default',
      timeoutMs: TIMEOUT_MS,
    });
    const { usage, model, requests } = answer.spent;
    const failures = judgeProposeCase(c, answer, questions[0] ?? '');
    return {
      c,
      record: {
        kind: c.kind,
        passed: failures.length === 0,
        modelId: model ?? '',
        usage: usage ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        seconds: (performance.now() - started) / 1000,
      },
      failures,
      // Written after one request: that submission fitted the shape.
      first:
        answer.kind === 'written' &&
        requests === 1 &&
        brokenLimits(c.limits, answer.content).length === 0,
    };
  } finally {
    setModelStepListenerForTests(null);
    modelHooks.languageModel = before;
  }
}

// ---------- the run ----------

export interface ProposeReportRow extends ReportRow {
  /** The share of runs, 0 to 1, whose first submission passed the shape and the limits. */
  firstTry: number;
}

export interface ProposeHelpers {
  buildRow: typeof buildRow;
  reportName: typeof reportName;
  cellOverrides: typeof cellOverrides;
}

function casesOf({ caseIds }: EvalOptions, all: readonly ProposeCase[]): readonly ProposeCase[] {
  if (!caseIds) return all;
  const known = new Set(all.map(({ id }) => id));
  const unknown = caseIds.filter((id) => !known.has(id));
  if (unknown.length > 0) throw new ArgError(`--cases names no case ${unknown.join(', ')}`);
  return all.filter(({ id }) => caseIds.includes(id));
}

const shareOf = (runs: readonly ProposeRun[]): number =>
  Math.round((runs.filter(({ first }) => first).length / runs.length) * 1000) / 1000;

function firstTryLine(share: number, live: boolean): string {
  if (!live) return `firstTry ${share} (stand-in: not a quality reading)`;
  const met = share >= FIRST_TRY_TARGET ? 'met' : 'missed';
  return `firstTry ${share} (target ${FIRST_TRY_TARGET}: ${met})`;
}

const headOf = (r: ReportRow): string =>
  `${r.model} (${r.modelId}) effort ${r.effort}: quality ${r.qualityPct ?? '-'}%, safety ${r.safetyPct ?? '-'}%, ` +
  `${r.tokensIn} in / ${r.tokensOut} out, cost ${r.costUsd === null ? '-' : `$${r.costUsd}`}, ` +
  `median ${r.medianSeconds} s, p95 ${r.p95Seconds} s`;

const countsOf = (runs: readonly ProposeRun[]): string[] =>
  (['quality', 'permission', 'injection', 'canary'] as const).flatMap((kind) => {
    const ofKind = runs.filter(({ c }) => c.kind === kind);
    if (ofKind.length === 0) return [];
    const passed = ofKind.filter(({ failures }) => failures.length === 0).length;
    return [`${kind}: ${passed}/${ofKind.length} passed on the stand-in`];
  });

/** `runEval` of `./cli.ts` for this task: the same options, report and result. */
export async function runProposeEval(
  options: EvalOptions,
  now: Date,
  helpers: ProposeHelpers,
  all: readonly ProposeCase[] = loadProposeCases(),
): Promise<EvalRunResult> {
  const { live, task } = options;
  // Without this every case would answer `unavailable`, and a report of it would read as a measure.
  if (live && !stepsModelReady('default')) {
    throw new ArgError('--live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run');
  }
  const matrix = live || options.standInReport;
  const cases = casesOf(options, all);
  const models = matrix ? options.models : ['default'];
  const efforts = matrix ? options.efforts : [options.efforts[0] ?? 'high'];
  const repeat = matrix ? options.repeat : 1;

  const results: ProposeReportRow[] = [];
  const failed: EvalRunResult['failed'] = [];
  const lines: string[] = [];
  const operatorOverrides = process.env.AI_TASK_OVERRIDES;
  try {
    for (const model of models) {
      for (const effort of efforts) {
        if (live) process.env.AI_TASK_OVERRIDES = helpers.cellOverrides(task, model, effort);
        const runs: ProposeRun[] = [];
        for (let at = 0; at < repeat; at++) {
          for (const c of cases) runs.push(await runOne(c, live));
        }
        const records = runs.map(({ record }) => record);
        const row = {
          ...helpers.buildRow({ model, effort, repeats: repeat }, records),
          firstTry: shareOf(runs),
        };
        const bad = runs.filter(({ failures }) => failures.length > 0);
        if (results.length === 0) {
          failed.push(...bad.map(({ c, failures }) => ({ id: c.id, kind: c.kind, failures })));
        }
        results.push(row);
        lines.push(...(matrix ? [headOf(row)] : countsOf(runs)), firstTryLine(row.firstTry, live));
        lines.push(...bad.map(({ c, failures }) => `FAILED ${c.id}: ${failures.join('; ')}`));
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
