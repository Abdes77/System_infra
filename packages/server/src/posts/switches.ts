// Whether staff stopped posting (track TPO1, docs/design/part-58.md section 10, Q58.109; migration
// 5800): for everybody, for one network or for one company, asked before every request to a network.
// Whatever is not a clear "no, not switched off", read less than ten seconds ago, counts as off: an
// error, a database that hangs, a strange answer. An old answer is never used in the place of a
// missing one.
import { type PostNetworkKey, platformApi } from '@erp/db';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '../middleware/report.ts';

/** For how long an answer is used, counted from the start of its read. */
const USED_MS = 10_000;
/** How long a read may take, counted from its start; an answer that comes later counts for nobody. */
const WAIT_MS = 2_000;

interface Read {
  /** The start of the read by the two clocks. */
  readonly wall: number;
  readonly steady: number;
  /** Settles within `WAIT_MS` and never rejects; true: off. */
  readonly off: Promise<boolean>;
}
/**
 * The last read of each company and network, the oldest start first. One without a usable answer goes
 * as soon as it has ended, so that the next call reads again; one that hangs stays until it is
 * `USED_MS` old, and until then nobody starts another beside it.
 */
const reads = new Map<string, Read>();

/**
 * Whether less than `ms` passed since the start of a read. Both clocks have to say so: the wall clock
 * can be set back, and the monotonic one can stand still while the process is frozen.
 */
function isWithin({ wall, steady }: Pick<Read, 'wall' | 'steady'>, ms: number): boolean {
  const byWall = Date.now() - wall;
  const bySteady = performance.now() - steady;
  return byWall >= 0 && byWall < ms && bySteady >= 0 && bySteady < ms;
}

/** A code safe to log: short and made of plain characters. */
function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : 'unknown';
}

/** For our own log, by a code alone: with the database away every read fails, and nothing is sent. */
function reportUnread(code: string, error?: unknown): void {
  throttledReport(
    reportError,
    `posts.switch:${code}`,
    reportableError(error, `posts: the switch was not read, so nothing is sent (${code})`),
    { requestId: 'posts.switch' },
  );
}

function begin(key: string, tenantId: string, network: PostNetworkKey): Read {
  const start = { wall: Date.now(), steady: performance.now() };
  const off = new Promise<boolean>((answer) => {
    const timer = setTimeout(() => {
      reportUnread('late');
      answer(true);
    }, WAIT_MS);
    const ask = async (): Promise<unknown> => platformApi().post_switch(tenantId, network);
    /** Without a usable answer; a read that began meanwhile keeps its place. */
    const forget = (): void => {
      if (reads.get(key) === read) reads.delete(key);
      answer(true);
    };
    ask()
      .then(
        (said) => {
          if (typeof said === 'boolean' && isWithin(start, WAIT_MS)) answer(said);
          else forget();
        },
        (error: unknown) => {
          forget();
          reportUnread(codeOf(error), error);
        },
      )
      .finally(() => clearTimeout(timer));
  });
  const read: Read = { ...start, off };
  return read;
}

/**
 * Whether posting is off for this company on this network (true: off). It never rejects, and says no
 * reason: a call that finds it off is `not_sent` with `switched_off`, no channel turns and nobody is
 * told. Off holds for taking a post back too.
 *
 * **The ten seconds within which a switch holds run to the moment the request leaves.** So whoever
 * sends asks this last, after the state of the channel and the reservation of its cost, and waits for
 * nothing between the answer and the request.
 *
 * An answer is used for less than ten seconds from the start of its read. Those who ask during a read
 * share it, and nobody waits longer than two seconds.
 */
export async function isPostingOff(tenantId: string, network: PostNetworkKey): Promise<boolean> {
  const key = `${network}:${tenantId}`;
  const last = reads.get(key);
  if (last && isWithin(last, USED_MS)) return last.off;
  for (const [old, read] of reads) {
    if (isWithin(read, USED_MS)) break;
    reads.delete(old);
  }
  reads.delete(key);
  const read = begin(key, tenantId, network);
  reads.set(key, read);
  return read.off;
}
