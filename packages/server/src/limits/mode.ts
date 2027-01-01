// The two modes of every fair-use limit (docs/design/part-06.md 2.10 and 4.2, track T06C). In
// `observe` nothing is refused and nothing waits: each time a limit would have acted, `over` adds
// the metric `over.<limit key>` for the tenant and today and logs one `limit.over` line. In
// `enforce` the limit acts. The tenant's limit `limits.enforce` (1 or 0) decides; when it is absent
// the environment variable LIMITS_ENFORCE does (`1` enforces; unset or anything else observes).
import { fairUseOf } from '@erp/config';
import { scrubError } from '../adapters/scrub.ts';
import { defaultUsageWriter, type UsageCounters, type UsageWriter } from '../usage.ts';

export type LimitsMode = 'observe' | 'enforce';

/** The mode for a tenant's limits (`ctx.limits`). */
export function limitsMode(
  limits: Readonly<Record<string, number>>,
  env: Readonly<Record<string, string | undefined>> = process.env,
): LimitsMode {
  const own = fairUseOf(limits).limitsEnforce;
  if (own !== null) return own === 1 ? 'enforce' : 'observe';
  return env.LIMITS_ENFORCE === '1' ? 'enforce' : 'observe';
}

/** In a request: the counters of the request and its tenant. */
export interface OverInRequest {
  usage: UsageCounters;
  tenantId: string;
}
/** Outside a request (a job, the database cap): the tenant, with a writer and a clock for tests. */
export interface OverOutside {
  tenantId: string;
  write?: UsageWriter;
  at?: Date;
}

/**
 * A limit would have acted (`key` is the limit key, e.g. `rate.user`), `value` times (default 1;
 * the database cap adds what it counted since the last time at once). Inside a request pass its
 * `UsageCounters`: the metric is written with the request's own `usage_add`. Outside one pass only
 * the tenant: one `usage_add` item for today is written here, and a failed write is logged and
 * swallowed, like `writeUsage` does. The log line holds the tenant id and the key only.
 *
 * No call loses an error: in a request there is no promise, outside one it never rejects. A call
 * that waits for nothing is written `void over(…)` in both forms, since the lint rule on lost
 * promises reads the two forms as one.
 */
export function over(where: OverInRequest, key: string, value?: number): void;
export function over(where: OverOutside, key: string, value?: number): Promise<void>;
export function over(
  where: OverInRequest | OverOutside,
  key: string,
  value = 1,
): void | Promise<void> {
  const metric = `over.${key}`;
  console.log(JSON.stringify({ msg: 'limit.over', tenantId: where.tenantId, key }));
  if ('usage' in where) {
    where.usage.add(metric, value);
    return;
  }
  const day = (where.at ?? new Date()).toISOString().slice(0, 10);
  const write = where.write ?? defaultUsageWriter;
  const item = { tenantId: where.tenantId, day, metric, value };
  return Promise.resolve()
    .then(() => write([item]))
    .catch((error: unknown) => {
      console.error('usage: the write failed and was dropped', scrubError(error));
    });
}
