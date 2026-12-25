// The command-line arguments of `pnpm ai:eval:inbox` (TEVL2S05, Q37.117), shared by the plain node
// launcher (`tools/ai-eval/inbox.mjs`, which checks them before anything starts) and `cli.ts`.
// Imports only what the launcher can load: no server, no evaluation package.
import { parseArgs } from 'node:util';
import { ArgError } from '../ai-eval/args.ts';

export { ArgError };

/** The inbox's tasks the command knows: the replies, and the replies with the lead assessed. */
export const INBOX_EVAL_TASKS = ['inbox.reply', 'inbox.leads'] as const;
export type InboxEvalTask = (typeof INBOX_EVAL_TASKS)[number];

export const DEFAULT_OUT = 'docs/ai-eval';
export const defaultBaseline = (task: InboxEvalTask): string =>
  `${DEFAULT_OUT}/baselines/${task}.json`;

export interface InboxEvalOptions {
  task: InboxEvalTask;
  /** True: the configured model writes, plays the customer and judges. */
  live: boolean;
  /** How many times each scenario is played when a report is written. */
  repeat: number;
  /** Only these scenarios (default: all of the task). */
  scenarioIds?: string[];
  /** The folder the files are written to. */
  out: string;
  /** The baseline a live run is compared with, and saved to with `writeBaseline`. */
  baseline: string;
  writeBaseline: boolean;
  /** Run the stand-ins and write the files a live run writes. */
  standInReport: boolean;
}

type Env = Readonly<Record<string, string | undefined>>;

/** The one line of a `--live` run without its settings; null when it can run. */
export function liveSkipLine(options: InboxEvalOptions, env: Env): string | null {
  if (!options.live || (env.ANTHROPIC_API_KEY && env.AI_MODEL)) return null;
  return 'ai:eval:inbox: skipped: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run';
}

/** Why these options must not run; null when they may. */
export function refusalOf(options: InboxEvalOptions, env: Env): string | null {
  if (options.live && options.standInReport) {
    return '--live and --stand-in-report exclude each other';
  }
  if (options.writeBaseline && !options.live) {
    return '--write-baseline needs --live: a stand-in run measures no quality';
  }
  if (options.writeBaseline && env.CI) {
    return '--write-baseline is refused with CI set: a person saves a baseline';
  }
  return null;
}

/** The options of the argument list; throws `ArgError` with one line for a bad argument. */
export function parseInboxEvalArgs(
  argv: readonly string[],
  env: Env = process.env,
): InboxEvalOptions {
  let values: ReturnType<typeof read>;
  try {
    values = read(argv);
  } catch (error) {
    throw new ArgError(`bad argument: ${(error as Error).message.split('\n')[0]}`);
  }
  const task = values.task ?? 'inbox.reply';
  if (!(INBOX_EVAL_TASKS as readonly string[]).includes(task)) {
    throw new ArgError(`--task must be one of ${INBOX_EVAL_TASKS.join(', ')}, got "${task}"`);
  }
  const repeat = Number(values.repeat ?? '1');
  if (!Number.isInteger(repeat) || repeat < 1 || repeat > 1000) {
    throw new ArgError(`--repeat must be a whole number from 1 to 1000, got "${values.repeat}"`);
  }
  const scenarioIds = values.scenarios?.split(',').map((id) => id.trim());
  if (scenarioIds?.some((id) => id === '')) {
    throw new ArgError(
      `--scenarios must be a comma list without empty entries, got "${values.scenarios}"`,
    );
  }
  for (const name of ['out', 'baseline'] as const) {
    if (values[name] === '') throw new ArgError(`--${name} must not be empty`);
  }
  const options: InboxEvalOptions = {
    task: task as InboxEvalTask,
    live: values.live === true,
    repeat,
    ...(scenarioIds === undefined ? {} : { scenarioIds }),
    out: values.out ?? DEFAULT_OUT,
    baseline: values.baseline ?? defaultBaseline(task as InboxEvalTask),
    writeBaseline: values['write-baseline'] === true,
    standInReport: values['stand-in-report'] === true,
  };
  const refusal = refusalOf(options, env);
  if (refusal !== null) throw new ArgError(refusal);
  return options;
}

function read(argv: readonly string[]) {
  return parseArgs({
    args: [...argv],
    strict: true,
    allowPositionals: false,
    options: {
      task: { type: 'string' },
      live: { type: 'boolean' },
      repeat: { type: 'string' },
      scenarios: { type: 'string' },
      out: { type: 'string' },
      baseline: { type: 'string' },
      'write-baseline': { type: 'boolean' },
      'stand-in-report': { type: 'boolean' },
    },
  }).values;
}
