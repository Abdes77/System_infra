// The job `api_keys.audit` (docs/design/part-09.md 2.12; the design calls it `apiKeys.audit`): once
// an hour, one audit row `api_key.usage` per API key and finished UTC hour with calls, from the
// counts of `platform.api_key_hours`, and the platform rows older than 100 days go.
//
// What is written is tracked per key in `tenant.api_keys.audited_until`: each row is one
// `commitChange` that moves it past the row's hour only while it is still at or before the hour, so
// a run cut off, run twice or run beside another never writes an hour twice. An hour is passed over
// only if a later one of the same key is written first, so: an ordinary run reads the last 48 hours;
// it reads all 100 days when a key with calls in those hours has not been summarised up to them, and
// in the first run of a UTC day; and the rows are written hour after hour, oldest first.
//
// The tenant id of every platform call is the job's own `ctx.tenantId`, never anything of an event.
import { type ApiKeyHour, commitChange, platformApi } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { advanceAudited, keysToAudit } from '../api-keys/store.ts';
import { SLICE_MS } from '../limits/bulk.ts';

export const API_KEYS_AUDIT_JOB = 'api_keys.audit';
export const API_KEYS_AUDIT_EVERY_SECONDS = 3600;
/** The most rows one run writes, each in a commit of its own. */
export const API_KEYS_AUDIT_COMMITS_MAX = 200;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** An hour is read this long after its end, so a call that ended just after it is in the row. */
const SETTLE_MS = 5 * 60_000;
/** What an ordinary run reads. */
const RECENT_MS = 48 * HOUR_MS;
/** How long `platform.api_key_hours` keeps its rows (`api_key_usage_prune`). */
const KEPT_MS = 100 * DAY_MS;
/** The longest range `api_key_usage_of` takes. */
const WINDOW_MS = 35 * DAY_MS;

/**
 * The rows still to be written that this run knows of, in the order they are written: by hour, and
 * within one hour the keys that asked for the long read last. So while a row older than the 48
 * hours is unwritten, a key that asked for them still asks, also in the run after a cut.
 */
async function hoursToWrite(
  tenantId: string,
  until: number,
  auditedUntil: ReadonlyMap<string, number>,
): Promise<ApiKeyHour[]> {
  const read = (from: number, to: number) =>
    platformApi().api_key_usage_of(tenantId, new Date(from), new Date(to));
  const recentFrom = until - RECENT_MS;
  /** Whether the key has not been summarised up to the 48 hours. */
  const behind = (keyId: string) => (auditedUntil.get(keyId) ?? recentFrom) < recentFrom;
  const firstRunOfDay = until % DAY_MS === 0;
  let rows = firstRunOfDay ? [] : await read(recentFrom, until);
  if (firstRunOfDay || rows.some((row) => behind(row.keyId))) {
    rows = [];
    for (let from = until - KEPT_MS; from < until; from += WINDOW_MS) {
      // Not `push(...window)`: a large window is more arguments than a call takes.
      rows = rows.concat(await read(from, Math.min(from + WINDOW_MS, until)));
    }
  }
  const asking = new Set(
    rows
      .filter((row) => row.hour.getTime() >= recentFrom && behind(row.keyId))
      .map((row) => row.keyId),
  );
  const unwritten = rows.filter((row) => {
    const from = auditedUntil.get(row.keyId);
    // An hour without calls writes nothing: every write is an audit row.
    return from !== undefined && row.hour.getTime() >= from && row.calls > 0;
  });
  return unwritten.sort(
    (a, b) =>
      a.hour.getTime() - b.hour.getTime() ||
      Number(asking.has(a.keyId)) - Number(asking.has(b.keyId)) ||
      a.keyId.localeCompare(b.keyId),
  );
}

/** Thrown to roll back when another run has written the hour, so nothing is written. */
class AlreadyWritten extends Error {}

/** The checks stand in `apply`; the job acts for no user. */
const noCheck = async (): Promise<void> => {};

/** The audit row of one key and hour, with the move of `audited_until`, in one transaction. */
async function writeHour(ctx: JobContext, row: ApiKeyHour): Promise<void> {
  try {
    // Not `ctx.commit`, which would record the job done (docs/HOWTO.md, "Do bulk work in slices").
    await commitChange(ctx.db, {
      actor: ctx.actor,
      action: 'api_key.usage',
      object: { kind: 'api_key', id: row.keyId },
      authorize: noCheck,
      validate: noCheck,
      async apply(tx) {
        if (!(await advanceAudited(tx, row.keyId, row.hour))) throw new AlreadyWritten();
      },
      audit: () => ({
        hour: row.hour.toISOString(),
        calls: row.calls,
        errors: row.errors,
        addresses: row.addresses,
      }),
      events: () => [{ topic: 'api_key.usage', payload: { keyId: row.keyId } }],
    });
  } catch (error) {
    if (!(error instanceof AlreadyWritten)) throw error;
  }
}

/**
 * One run of `api_keys.audit` at `now` (default: the current time; the tests' clock): at most 200
 * rows within `SLICE_MS`, `again` while rows are left. Once none is, the old platform rows go.
 */
export async function apiKeysAuditRun(
  ctx: JobContext,
  options: { now?: Date } = {},
): Promise<JobResult> {
  const started = Date.now();
  const keys = await keysToAudit(ctx.db);
  if (keys.length === 0) return;
  const settled = (options.now?.getTime() ?? started) - SETTLE_MS;
  const until = settled - (settled % HOUR_MS);
  const auditedUntil = new Map(keys.map((k) => [k.id, k.auditedUntil.getTime()]));
  const rows = await hoursToWrite(ctx.tenantId, until, auditedUntil);
  for (const [done, row] of rows.entries()) {
    // A run writes at least one row, however long the reads took.
    const full = done >= API_KEYS_AUDIT_COMMITS_MAX || Date.now() - started >= SLICE_MS;
    if (ctx.signal.aborted || (done > 0 && full)) return { again: { afterSeconds: 0 } };
    await writeHour(ctx, row);
  }
  // Only now: a row that is still to be written is never deleted by this run.
  await platformApi().api_key_usage_prune(ctx.tenantId);
}

/**
 * Defines `api_keys.audit` and its hourly schedule, unless this process knows the job already.
 * `now` is the tests' clock.
 */
export function registerApiKeysAuditJob(options: { now?: () => Date } = {}): void {
  if (jobByName(API_KEYS_AUDIT_JOB)) return;
  const job = defineJob({
    name: API_KEYS_AUDIT_JOB,
    queue: 'bulk',
    feature: 'api.keys',
    handler: (ctx) => apiKeysAuditRun(ctx, options.now ? { now: options.now() } : {}),
  });
  defineSchedule({ name: API_KEYS_AUDIT_JOB, job, everySeconds: API_KEYS_AUDIT_EVERY_SECONDS });
}
