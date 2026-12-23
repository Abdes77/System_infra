// Helper of the suites `pnpm test:replica` runs on the real standby (tools/db/replica.mjs).
import { reportingState } from '../src/index.ts';
import { setReportingProbeForTests } from '../src/testing.ts';

/** How long `caughtUp` waits for the standby. */
export const CATCH_UP_MS = 30_000;

/** Polls `reportingState('main')` (a fresh check each time) until usable with lag 0. */
export async function caughtUp(): Promise<void> {
  const deadline = Date.now() + CATCH_UP_MS;
  let last: Awaited<ReturnType<typeof reportingState>> | undefined;
  while (Date.now() < deadline) {
    setReportingProbeForTests(null);
    last = await reportingState('main');
    if (last.usable && last.lagSeconds === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`the standby did not catch up within 30 s: ${JSON.stringify(last)}`);
}
