// The process of ./entry-worker.ts, as the tests start, use and end it.
import { type ChildProcess, fork } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EntryRun, LeadSide } from './lead-support.ts';

/** A seam of `sites.entry`, or one of `sites.entries.tell`. */
export type EntrySeam = 'a' | 'b' | 'c' | 'd' | 'read' | 'told' | 'end';
export interface RunOrder {
  tenantId: string;
  killAt: EntrySeam | null;
}
export type RunReport =
  | { ready: true }
  | { runs: { job: string; ref: string | null; outcome: string }[] }
  | { error: string };

/** The argument of a process that has the jobs of the entries alone. */
export const ENTRIES_ALONE = '--entries-alone';

const root = fileURLToPath(new URL('../../../../..', import.meta.url));
const file = fileURLToPath(new URL('./entry-worker.ts', import.meta.url));

export class EntryRunner {
  /** The signal that ended the process; null when it ended by itself. */
  readonly ended: Promise<NodeJS.Signals | null>;
  #output = '';
  #take: ((report: RunReport) => void) | null = null;
  #lost: ((error: Error) => void) | null = null;

  private constructor(readonly process: ChildProcess) {
    const keep = (chunk: Buffer): void => {
      this.#output += chunk.toString('utf8');
    };
    process.stdout?.on('data', keep);
    process.stderr?.on('data', keep);
    process.on('message', (report) => this.#take?.(report as RunReport));
    this.ended = new Promise((resolve) => {
      process.once('exit', (_code, signal) => {
        resolve(signal);
        this.#lost?.(new Error(`the second process ended (${signal}):\n${this.#output}`));
      });
    });
  }

  static async start({ alone = false }: { alone?: boolean } = {}): Promise<EntryRunner> {
    const runner = new EntryRunner(
      fork(file, alone ? [ENTRIES_ALONE] : [], {
        cwd: root,
        env: { ...process.env, TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json') },
        execArgv: ['--import', 'tsx'],
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      }),
    );
    await runner.#answer();
    return runner;
  }

  #answer(): Promise<RunReport> {
    return new Promise<RunReport>((resolve, reject) => {
      this.#take = resolve;
      this.#lost = reject;
    }).finally(() => {
      this.#take = null;
      this.#lost = null;
    });
  }

  /** Runs what is due for the workspace in that process; its runs of `sites.entry`. One at a time. */
  async run({ t }: Pick<LeadSide, 't'>): Promise<EntryRun[]> {
    const answer = this.#answer();
    this.process.send({ tenantId: t.tenantId, killAt: null } satisfies RunOrder);
    const report = await answer;
    if (!('runs' in report)) throw new Error(JSON.stringify(report));
    return report.runs
      .filter(({ job }) => job === 'sites.entry')
      .map(({ ref, outcome }) => ({ ref, outcome }));
  }

  /** The same, and the process is dead at `seam`. */
  async dieAt({ t }: Pick<LeadSide, 't'>, seam: EntrySeam): Promise<void> {
    this.process.send({ tenantId: t.tenantId, killAt: seam } satisfies RunOrder);
    const signal = await this.ended;
    if (signal !== 'SIGKILL') throw new Error(`not killed (${signal}):\n${this.#output}`);
  }

  async kill(): Promise<void> {
    if (this.process.exitCode === null && this.process.signalCode === null) {
      this.process.kill('SIGKILL');
    }
    await this.ended;
  }
}
