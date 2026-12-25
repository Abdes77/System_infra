// The job `advertising.business-profile` (Q41.2305): it finds the tenant's location at Google with the
// tenant's own sign-in and reads its facts into `tenant.ads_business_profiles`. It runs once a day
// for every tenant with the key and when an admin asks; `states.ts` says when a try is due and what a
// result makes of the row.
//
// Every write is one `update` of the row as it was read (`store.ts`), so a run killed at any moment
// or made twice leaves the old row or the new one. Before each request after the first the row is
// read again: a run whose row was removed or changed meanwhile ends, and after another sign-in it
// begins anew. No transaction is open while Google is asked.
//
// Time: a run has 20 seconds (`RUN_LIMIT_MS`). No request begins later than `LAST_START_MS` after the
// run did; the renewal of the token and the request have limits of their own, and `WRITING_MS` stay for
// writing. What is left goes on in the next slice (`again`).
//
// A write of a run that goes on uses `commitChange(ctx.db, ...)`; the last one uses `ctx.commit`, which
// records the event as done in the same transaction: a retry that is killed there is not made twice.
//
// Audit rows, events and errors hold states and codes, never a text of the profile.
import type { Json, JsonObject } from '@erp/config';
import { type Change, commitChange, platformApi } from '@erp/db';
import { enqueueJob, type JobContext, type JobResult } from '@erp/jobs';
import { callConnector } from '../../connectors/index.ts';
import {
  ANOTHER_SIGN_IN,
  addPage,
  failed,
  type Listing,
  later,
  listed,
  listingOf,
  nextPage,
  type Outcome,
  type Page,
  type PageRequest,
  paused,
  type ReadLocation,
  type RetryPayload,
  read,
  retryOf,
  signedInAgain,
  startsAt,
} from './states.ts';
import { profileStands, readProfile, type StoredProfile, updateProfile } from './store.ts';

export const BUSINESS_PROFILE_JOB = 'advertising.business-profile';
/** The action of the audit rows and the topic of the events: `{ state, code? }`. */
export const BUSINESS_PROFILE_READ = 'advertising.business_profile.read';
/** No request begins later than this after the run did. */
export const LAST_START_MS = 2_000;
/** What stays of a run for writing. */
export const WRITING_MS = 2_000;

interface Run {
  ctx: JobContext;
  clock: () => Date;
  started: Date;
  retry: RetryPayload | null;
  /** The tenant's keys that are on. */
  features: readonly string[];
  row: StoredProfile;
}

/** The row is not as this run read it: nothing was written. */
class RowMoved extends Error {}

const sameRow = (a: StoredProfile, b: StoredProfile): boolean =>
  a.version === b.version && a.createdAt === b.createdAt;

/** An error of PostgreSQL can quote the row: only its code goes on. */
function withoutText(error: unknown): unknown {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code !== 'string' || !/^[0-9A-Z]{5}$/.test(code)) return error;
  return Object.assign(new Error(`${BUSINESS_PROFILE_JOB}: a write failed (${code})`), { code });
}

/** Writes an outcome in one transaction; `RowMoved` when the row is no longer as it was read. */
async function write(run: Run, outcome: Outcome): Promise<void> {
  const { ctx, row } = run;
  const { set, code, retry } = outcome;
  const refuseWhenCutOff = () => {
    if (ctx.signal.aborted) throw new Error(`${BUSINESS_PROFILE_JOB}: cut off`);
  };
  refuseWhenCutOff();
  const detail: JsonObject = { state: set?.state ?? row.state, ...(code ? { code } : {}) };
  const change: Change<void> = {
    actor: ctx.actor,
    action: BUSINESS_PROFILE_READ,
    object: { kind: 'business_profile', id: row.connectionId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const stands = await (set === null ? profileStands(tx, row) : updateProfile(tx, row, set));
      if (!stands) throw new RowMoved();
      if (retry) {
        await enqueueJob(tx, BUSINESS_PROFILE_JOB, { ...retry.payload }, { runAt: retry.at });
      }
      refuseWhenCutOff();
    },
    audit: () => detail,
    events: () => [{ topic: BUSINESS_PROFILE_READ, payload: detail }],
  };
  try {
    await (outcome.again === undefined ? ctx.commit(change) : commitChange(ctx.db, change));
  } catch (error) {
    throw withoutText(error);
  }
  if (set !== null) run.row = { ...row, version: row.version + 1 };
}

/** Writes what a run ends with, when there is something, and says when it goes on. */
async function end(run: Run, outcome: Outcome): Promise<JobResult> {
  if (outcome.set !== null || outcome.retry) await write(run, outcome);
  return outcome.again === undefined ? undefined : { again: { afterSeconds: outcome.again } };
}

/** Lists and reads until the try has ended or the slice is over. */
async function makeTry(run: Run): Promise<JobResult> {
  const { ctx, clock } = run;
  let listing: Listing | null = null;
  for (let first = true; ; first = false) {
    let anotherSignIn = false;
    if (!first) {
      const now = await readProfile(ctx.db);
      if (now === null || !sameRow(now, run.row)) return undefined;
      // Any other time, not only a later one: it is the database's, which may run behind `clock`.
      anotherSignIn =
        now.connectedAt !== null && now.connectedAt.getTime() !== run.row.connectedAt?.getTime();
      run.row = now;
    }
    const { row } = run;
    if (anotherSignIn || signedInAgain(row, row.connectedAt)) {
      await write(run, ANOTHER_SIGN_IN);
      listing = null;
      continue;
    }
    const over = listing && listed(listing, clock());
    if (over) {
      const result = await end(run, over);
      if (over.again === undefined) return result;
      listing = null;
      continue;
    }

    const began = clock();
    if (began.getTime() - run.started.getTime() > LAST_START_MS) {
      return listing ? end(run, paused(listing)) : { again: { afterSeconds: 1 } };
    }
    const list: Listing = listing ?? listingOf(row);
    // A listing that is not over has a next page.
    const request =
      row.locationId === null
        ? (nextPage(list.cursor) as PageRequest)
        : { operation: 'get_location', input: { location: row.locationId } };
    const result = await callConnector(ctx.db, ctx.actor, {
      connectionId: row.connectionId,
      ...request,
      source: 'schedule',
      idempotencyKey: `${ctx.idempotencyKey}:${began.getTime()}`,
      features: run.features,
    });
    if (!result.ok) return end(run, failed(row, result, run.retry, clock()));
    const since = later(began, row.connectedAt) as Date;
    const output: Json = result.output;
    if (row.locationId !== null) {
      return end(run, read(row, output as unknown as ReadLocation, since, clock()));
    }
    listing = addPage(list, output as unknown as Page, since);
  }
}

/** The handler of `advertising.business-profile`. */
export async function readBusinessProfile(
  ctx: JobContext,
  clock: () => Date = () => new Date(),
): Promise<JobResult> {
  const started = clock();
  const row = await readProfile(ctx.db);
  if (row === null) return undefined;
  const retry = retryOf(ctx.event?.payload);
  if (!signedInAgain(row, row.connectedAt)) {
    const at = startsAt(row, retry, started);
    if (at === null) return undefined;
    const wait = at.getTime() - started.getTime();
    if (wait > 0) return { again: { afterSeconds: Math.ceil(wait / 1_000) } };
  }
  const features = (await platformApi().tenant_runtime(ctx.tenantId))?.features ?? [];
  const run: Run = { ctx, clock, started, retry, features, row };
  try {
    return await makeTry(run);
  } catch (error) {
    if (!(error instanceof RowMoved)) throw error;
    const now = await readProfile(ctx.db);
    if (now === null || !sameRow(now, run.row)) return undefined;
    // The row stands, so somebody signed in while Google was asked: whose answer it was is not known.
    run.row = now;
    await write(run, ANOTHER_SIGN_IN);
    return { again: { afterSeconds: 1 } };
  }
}
