// Taking an upgrade in waves back from customers (QU19.5), without React. The server takes the
// first 100 upgraded customers by id and leaves a refused one upgraded, so calling it until nothing
// is left would meet the same refusals again and could end before the rest was tried. So every
// matching customer is read first, and then each is named in exactly one call. Nothing here looks
// at the `left` of an answer, and no call names a wave: the server refuses wave 0.
import type { RolloutRollbackResult, RolloutTargetEntry } from '@erp/api-contract-admin';

/** The most customers the server takes in one call. */
export const TAKE_BACK_MAX = 100;
/** While something else holds the upgrade, the same call is sent this often again. */
export const BUSY_REPEATS = 3;
export const BUSY_WAIT_MS = 10_000;

export type Customer = Pick<RolloutTargetEntry, 'tenantId' | 'name' | 'subdomain'>;

export interface TakeBackProgress {
  /** Every customer that was found; null while they are read. */
  total: number | null;
  /** The customers of the calls that have answered. */
  done: number;
  /** The server's sum. */
  rolledBack: number;
  /** Each customer the server refused, once, with its code. */
  refused: (Customer & { code: string })[];
  /** Something else holds the upgrade; the same call is sent again. */
  waiting: boolean;
}

export interface TakeBackEnd extends TakeBackProgress {
  /**
   * `finished`: every customer was asked for. `busy` and `running`: the server refused the call.
   * `unread`: the customers could not be read, no call was sent. `failed`: a call did not answer,
   * so its customers may have been taken back. `stopped`: `signal`. `staff`: `sameStaff` refused,
   * so the rest was not asked for.
   */
  end: 'finished' | 'busy' | 'running' | 'unread' | 'failed' | 'stopped' | 'staff';
}

const reasonOf = (error: unknown): unknown =>
  (error as { data?: { reason?: unknown } } | null)?.data?.reason;

export async function takeBack({
  list,
  sameStaff,
  rollback,
  wait,
  onProgress,
  signal,
}: {
  /** One page of the matching upgraded customers. */
  list: (cursor?: string) => Promise<{ items: readonly Customer[]; nextCursor: string | null }>;
  /** Throws unless whoever confirmed is signed in still; asked before each call. */
  sameStaff: () => Promise<void>;
  rollback: (tenantIds: string[]) => Promise<RolloutRollbackResult>;
  /** Resolves after `ms`, or as soon as `signal` is aborted. */
  wait: (ms: number, signal: AbortSignal) => Promise<void>;
  onProgress: (progress: TakeBackProgress) => void;
  signal: AbortSignal;
}): Promise<TakeBackEnd> {
  let now: TakeBackProgress = {
    total: null,
    done: 0,
    rolledBack: 0,
    refused: [],
    waiting: false,
  };
  const tell = (next: Partial<TakeBackProgress>) => {
    now = { ...now, ...next };
    onProgress(now);
  };
  const ended = (end: TakeBackEnd['end']): TakeBackEnd => ({ ...now, waiting: false, end });

  tell({});
  const customers = new Map<string, Customer>();
  try {
    let cursor: string | null = null;
    do {
      if (signal.aborted) return ended('stopped');
      const page: Awaited<ReturnType<typeof list>> = await list(cursor ?? undefined);
      for (const customer of page.items) customers.set(customer.tenantId, customer);
      cursor = page.nextCursor;
    } while (cursor !== null);
  } catch {
    return ended('unread');
  }
  const ids = [...customers.keys()];
  tell({ total: ids.length });

  for (let from = 0; from < ids.length; from += TAKE_BACK_MAX) {
    const part = ids.slice(from, from + TAKE_BACK_MAX);
    let answer: RolloutRollbackResult | null = null;
    for (let repeats = 0; answer === null; repeats += 1) {
      if (signal.aborted) return ended('stopped');
      try {
        await sameStaff();
      } catch {
        return ended('staff');
      }
      if (signal.aborted) return ended('stopped');
      try {
        answer = await rollback(part);
      } catch (error) {
        const reason = reasonOf(error);
        if (reason === 'rollout_running') return ended('running');
        if (reason !== 'rollout_busy') return ended('failed');
        if (repeats === BUSY_REPEATS) return ended('busy');
        tell({ waiting: true });
        await wait(BUSY_WAIT_MS, signal);
      }
    }
    tell({
      waiting: false,
      done: now.done + part.length,
      rolledBack: now.rolledBack + answer.rolledBack,
      refused: [
        ...now.refused,
        ...answer.refused.map(({ tenantId, code }) => ({
          ...(customers.get(tenantId) ?? { tenantId, name: null, subdomain: null }),
          code,
        })),
      ],
    });
  }
  return ended('finished');
}
