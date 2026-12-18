// `pnpm ai-evals compare <run.json> <baseline.json>`: compares a saved run file with a saved live
// baseline and exits with the verdict's code (0 passed, 1 failed, 3 incomplete; 2 for a usage or
// file error). No network, no model, no other command: running the evaluation itself is the
// caller's (TEVL2).
import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';

import { DEFAULT_THRESHOLDS } from './grade/rubric.ts';
import { compareBaseline, loadBaseline } from './run/baseline.ts';
import { readRunFile } from './run/files.ts';
import { decideVerdict, type Verdict } from './run/verdict.ts';

export const USAGE =
  'Usage: pnpm ai-evals compare <run.json> <baseline.json> [--max-overall-drop n] [--max-criterion-drop n]';

/** Exit code of a usage or file error. */
export const USAGE_EXIT = 2;

class UsageError extends Error {}

interface CompareArgs {
  readonly runFile: string;
  readonly baselineFile: string;
  readonly maxOverallDrop: number;
  readonly maxCriterionDrop: number;
}

function parseCompare(args: readonly string[]): CompareArgs {
  const files: string[] = [];
  let maxOverallDrop = DEFAULT_THRESHOLDS.maxOverallDrop;
  let maxCriterionDrop = DEFAULT_THRESHOLDS.maxCriterionDrop;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (arg === '--max-overall-drop' || arg === '--max-criterion-drop') {
      const text = args[index + 1];
      const value = text === undefined ? Number.NaN : Number(text);
      if (text === undefined || text.trim() === '' || !Number.isFinite(value) || value < 0) {
        throw new UsageError(`${arg} needs a number of at least 0.`);
      }
      if (arg === '--max-overall-drop') maxOverallDrop = value;
      else maxCriterionDrop = value;
      index += 1;
    } else if (arg.startsWith('--')) {
      throw new UsageError(`Unknown option ${arg}.`);
    } else {
      files.push(arg);
    }
  }
  const [runFile, baselineFile] = files;
  if (runFile === undefined || baselineFile === undefined || files.length > 2) {
    throw new UsageError('compare needs a run file and a baseline file.');
  }
  return { runFile, baselineFile, maxOverallDrop, maxCriterionDrop };
}

export interface CliOutput {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

const consoleOutput: CliOutput = {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
};

function printVerdict(verdict: Verdict, print: (line: string) => void): void {
  print(verdict.headline);
  for (const reason of verdict.reasons) print(`  ${reason}`);
  for (const note of verdict.notes) print(`  Note: ${note}`);
}

async function compare(args: CompareArgs, output: CliOutput): Promise<number> {
  const run = await readRunFile(args.runFile);
  const rubric = {
    version: run.rubricVersion,
    criteria: Object.keys(run.summary.criteria).map((id) => ({ id })),
  };
  const baseline = await loadBaseline(args.baselineFile, rubric);
  if (baseline === null) {
    output.err(`No baseline at ${args.baselineFile}.`);
    return USAGE_EXIT;
  }
  const comparison =
    run.mode === 'live'
      ? compareBaseline({
          baseline,
          scenarios: run.scenarios,
          rubric,
          thresholds: {
            maxOverallDrop: args.maxOverallDrop,
            maxCriterionDrop: args.maxCriterionDrop,
          },
        })
      : null;
  const verdict = decideVerdict({
    mode: run.mode,
    summary: run.summary,
    scenarios: run.scenarios,
    comparison,
    baselineStatus: comparison === null ? 'skipped' : 'compared',
  });
  if (comparison !== null && comparison.overall !== null) {
    output.out(
      `Compared ${comparison.compared} scenarios with baseline ${comparison.baselineRunId}: overall ${comparison.overall.baseline.toFixed(2)} then, ${comparison.overall.current.toFixed(2)} now.`,
    );
  }
  printVerdict(verdict, output.out);
  return verdict.exitCode;
}

/** Runs the command with `argv` (without node and the script). Returns the exit code. */
export async function main(argv: readonly string[], output = consoleOutput): Promise<number> {
  const [command, ...rest] = argv;
  try {
    if (command !== 'compare') {
      throw new UsageError(
        command === undefined ? 'Name a command.' : `Unknown command ${command}.`,
      );
    }
    return await compare(parseCompare(rest), output);
  } catch (error) {
    if (error instanceof UsageError) {
      output.err(error.message);
      output.err(USAGE);
      return USAGE_EXIT;
    }
    const code = (error as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT') {
      const path = (error as NodeJS.ErrnoException).path ?? '';
      output.err(`No such file: ${path}.`);
      return USAGE_EXIT;
    }
    // A run file or baseline outside its schema (`EvalConfigError`, `BaselineError`), or unreadable.
    output.err(error instanceof Error ? error.message : 'The comparison failed.');
    return USAGE_EXIT;
  }
}

async function isEntry(): Promise<boolean> {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  const real = await realpath(resolve(entry)).catch(() => resolve(entry));
  return real === import.meta.filename;
}

if (await isEntry()) {
  process.exitCode = await main(process.argv.slice(2));
}
