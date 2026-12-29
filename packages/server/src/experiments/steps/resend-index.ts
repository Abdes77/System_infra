// The step `resend-index` of the hourly job (../tenant-tick.ts): a move stands without its index row
// (../index-row.ts), so the rows of the open tests and of those moved lately are written again. All
// pages in one run: the queue keeps no cursor, so a continuation would begin at the first page
// again, for ever. A run that was cut is made good by the next hour's.
import { resendIndexRows } from '../index-row.ts';
import type { TenantTickStep } from '../tenant-tick.ts';
import { resendSince } from '../work.ts';

const PAGE = 500;
/** The step ends after this long: the others need their share of the 20 seconds of a run. */
const RUN_MS = 8_000;

/** `forMs` is another time for a test. */
export function resendIndexStep({ forMs = RUN_MS }: { forMs?: number } = {}): TenantTickStep {
  return {
    name: 'resend-index',
    async run({ db, signal: run }, now) {
      const signal = AbortSignal.any([run, AbortSignal.timeout(forMs)]);
      // The open tests first, which are all that is asked for from `now` on; then every one.
      for (const since of [now, resendSince(now)]) {
        let after: string | null = null;
        do {
          if (signal.aborted) return { again: false };
          const page: Awaited<ReturnType<typeof resendIndexRows>> = await resendIndexRows(db, {
            since,
            limit: PAGE,
            signal,
            ...(after === null ? {} : { after }),
          });
          after = page.next;
        } while (after !== null);
      }
      return { again: false };
    },
  };
}
