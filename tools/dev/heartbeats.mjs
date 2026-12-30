// When the workers of a local stack (tools/dev/stack.mjs) are up. They listen on no port; the sign that
// one takes jobs is its first heartbeat, a row of `jobs.workers` that it writes before its first job
// (packages/jobs/src/lane.ts). Until then the Operations page of the admin app shows no worker.
import postgres from 'postgres';
import { JSON_TYPES } from '../../packages/db/src/json-types.ts';
import { sleep } from './lib.mjs';

/** How long the first heartbeats may take, counted from the call. */
const LIMIT_MS = 60_000;
const EVERY_MS = 250;

/**
 * Resolves once every one of `workers` (`{ name, kind, since }`) has written a heartbeat to the tenant
 * database `url` (as `erp_dispatch`): a row of its kind whose process started at `since` or later, in
 * milliseconds of this machine's clock, so that rows of an earlier stack do not count. Rejects after
 * `limitMs` with the names of those that wrote none.
 */
export async function firstHeartbeats(url, workers, { limitMs = LIMIT_MS } = {}) {
  let missing = [...workers];
  if (missing.length === 0) return;
  const until = performance.now() + limitMs;
  const sql = postgres(url, {
    max: 1,
    connect_timeout: 5,
    // So that a statement that waits for a lock does not outlast the limit by much.
    connection: { statement_timeout: 5_000 },
    onnotice: () => {},
    types: JSON_TYPES,
  });
  try {
    for (;;) {
      let failed = '';
      try {
        const beaten = await sql`
          select kind, max(started_at) as started from jobs.workers group by kind`;
        const started = new Map(beaten.map((row) => [row.kind, row.started.getTime()]));
        missing = missing.filter(({ kind, since }) => !(started.get(kind) >= since));
      } catch (error) {
        // A database that is not up yet; its code is told when it stays so.
        failed = ` (${error.code ?? error.name})`;
      }
      if (missing.length === 0) return;
      if (performance.now() >= until) {
        const names = missing.map(({ name }) => name).join(', ');
        throw new Error(`no first heartbeat within ${limitMs / 1000} s from: ${names}${failed}`);
      }
      await sleep(EVERY_MS);
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}
