// One read of each of many tenants, for a staff answer about all of them (`templates.versions`,
// `upgrades.candidates`): a tenant whose read fails stops nobody, and it is said, in the answer and in a
// report, so that nobody takes it for a tenant that has nothing.
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '@erp/server';
import { fleetErrorCode } from '../fleet/budget.ts';

/** How many tenants are read at once. */
const BATCH = 8;

export interface ReadEach<T, V> {
  read: { tenant: T; value: V }[];
  /** Those whose read failed, in the order given. */
  unread: T[];
}

/**
 * Reads every tenant, `BATCH` at a time, both lists in the order given. What failed is reported once for
 * each code of an error, with how many tenants it was and the id of the first; `call` names who asked.
 */
export async function readEach<T extends { id: string }, V>(
  call: string,
  tenants: readonly T[],
  read: (tenant: T) => Promise<V>,
): Promise<ReadEach<T, V>> {
  const all: ReadEach<T, V> = { read: [], unread: [] };
  const failures = new Map<string, { error: unknown; first: string; count: number }>();
  for (let i = 0; i < tenants.length; i += BATCH) {
    const batch = tenants.slice(i, i + BATCH);
    const answers = await Promise.allSettled(batch.map(async (tenant) => read(tenant)));
    for (const [n, tenant] of batch.entries()) {
      const answer = answers[n] as PromiseSettledResult<V>;
      if (answer.status === 'fulfilled') {
        all.read.push({ tenant, value: answer.value });
        continue;
      }
      all.unread.push(tenant);
      const code = fleetErrorCode(answer.reason);
      const known = failures.get(code);
      if (known) known.count += 1;
      else failures.set(code, { error: answer.reason, first: tenant.id, count: 1 });
    }
  }
  for (const [code, { error, first, count }] of failures) {
    const message = `${call}: ${count} of ${tenants.length} tenants could not be read (${code}), first ${first}`;
    console.error(message);
    throttledReport(reportError, `${call}:${code}`, reportableError(error, message), {
      requestId: call,
    });
  }
  return all;
}
