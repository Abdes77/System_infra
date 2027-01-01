// The command-line arguments of `pnpm ai:eval` (design part 13, 2.20 and 4.2), shared by the plain
// node launcher (`tools/ai-eval/run.mjs`, which checks them before anything starts) and `cli.ts`.
// Imports nothing but the task list, so the launcher can load it without the server.
import { parseArgs } from 'node:util';
import { AI_EFFORTS, AI_TASKS, type AiEffort, type AiTask } from '../../src/ai/tasks.ts';

export interface EvalOptions {
  task: AiTask;
  /** True: the configured model answers (needs `ANTHROPIC_API_KEY`). */
  live: boolean;
  /** Model ids; `default` is `AI_MODEL`. */
  models: string[];
  efforts: AiEffort[];
  /** How many times each case runs per model and effort. */
  repeat: number;
  /** The folder a report is written to. */
  out: string;
  /** Only these cases (default: all of the task). */
  caseIds?: string[];
  /** The test switch: run the stand-in and write a report as a live run would. */
  standInReport: boolean;
}

/** A bad argument: the message is the one line the command prints. */
export class ArgError extends Error {}

const list = (value: string, name: string): string[] => {
  const items = value.split(',').map((s) => s.trim());
  if (items.length === 0 || items.some((s) => s === '')) {
    throw new ArgError(`${name} must be a comma list without empty entries, got "${value}"`);
  }
  return items;
};

/** The options of the argument list; throws `ArgError` with one line for a bad argument. */
export function parseEvalArgs(argv: readonly string[]): EvalOptions {
  let values: ReturnType<typeof read>;
  try {
    values = read(argv);
  } catch (error) {
    throw new ArgError(`bad argument: ${(error as Error).message.split('\n')[0]}`);
  }
  const task = values.task;
  if (task === undefined) throw new ArgError(`--task is required (${AI_TASKS.join(', ')})`);
  if (!(AI_TASKS as readonly string[]).includes(task)) {
    throw new ArgError(`--task must be one of ${AI_TASKS.join(', ')}, got "${task}"`);
  }
  const efforts = list(
    values.efforts ?? (task === 'assistant' ? 'high,medium' : 'high'),
    '--efforts',
  );
  for (const effort of efforts) {
    if (!(AI_EFFORTS as readonly string[]).includes(effort)) {
      throw new ArgError(`--efforts entries must be ${AI_EFFORTS.join(', ')}, got "${effort}"`);
    }
  }
  const repeat = Number(values.repeat ?? '1');
  if (!Number.isInteger(repeat) || repeat < 1 || repeat > 1000) {
    throw new ArgError(`--repeat must be a whole number from 1 to 1000, got "${values.repeat}"`);
  }
  const live = values.live === true;
  const standInReport = values['stand-in-report'] === true;
  if (live && standInReport) throw new ArgError('--live and --stand-in-report exclude each other');
  const out = values.out ?? 'docs/ai-eval';
  if (out === '') throw new ArgError('--out must not be empty');
  return {
    task: task as AiTask,
    live,
    models: list(values.models ?? 'default', '--models'),
    efforts: efforts as AiEffort[],
    repeat,
    out,
    ...(values.cases === undefined ? {} : { caseIds: list(values.cases, '--cases') }),
    standInReport,
  };
}

function read(argv: readonly string[]) {
  return parseArgs({
    args: [...argv],
    strict: true,
    allowPositionals: false,
    options: {
      task: { type: 'string' },
      live: { type: 'boolean' },
      models: { type: 'string' },
      efforts: { type: 'string' },
      repeat: { type: 'string' },
      out: { type: 'string' },
      cases: { type: 'string' },
      'stand-in-report': { type: 'boolean' },
    },
  }).values;
}
