// The billing sweep `billing-advance` (docs/design/part-06.md 4.3 "Background", Q6.38 closing
// part, Q6.43, Q6.44): one entry of the cron list for the whole deployment, never per tenant.
// The cron route calls `run(tenantId, budget)` for every job and tenant each minute, so, as
// `fxFetchJob` (`../money/fx-fetch.ts`), `run` ignores `tenantId` and returns at once when
//   1. another run of this process holds the memory (a claim younger than ten minutes);
//   2. the process memory says a run started, here or in another process, less than ten minutes
//      ago (no database call until then);
//   3. `budget.remainingMs()` is below `BILLING_ADVANCE_MIN_BUDGET_MS`;
//   4. the cursor `billing.advance` holds a start less than ten minutes away (one read; its
//      answer is remembered). Every region has a cursor of its own (`regionCursor`), so the run of
//      one deployment does not silence the other's.
// Otherwise it sets the cursor to its start before any work, so every process skips the next ten
// minutes, then:
//   * `billing_advance(200)` until it returns nothing (platform rows only, so whichever region
//     runs first does it for all): the stored state of every tenant follows the computed one, and a card-less trial whose read-only time is over is closed (only it:
//     a failed payment never closes a tenant). `noteBillingChange()` once per changed tenant, so
//     this process drops its cached tenant states at once;
//   * `billing_notices_claim_region(appRegion(), 200)` until it returns nothing (only notices of
//     tenants this deployment's region serves; each due notice is claimed once,
//     again after an hour without `billing_notice_sent`, three times at most); for each claimed
//     notice one `commitChange` on its tenant (action `billing.notice`, object the tenant, the
//     system actor, the audit detail and the event payload `{ key, kind }`) whose event starts
//     the job `billing.notice` (`../jobs/billing-notice.ts`), which mails it.
//   The job queue skips every job of a closed tenant, so for a tenant whose status is `closed`
//   (a trial closed a moment ago by `billing_advance`) this run also mails the notice itself with
//   the job's own function (`sendBillingNotice`, the same keys). The event is written all the
//   same (a change has one); were the tenant opened again, its job would find the notice no
//   longer holding, and the keys would keep a second mail from going out anyway.
//   * the asking (./ask-end.ts): Stripe is asked about the ends and renewals that are late, and about one
//     page of its list while the pass over it runs. After the notices, so a silent Stripe holds up none.
//     When a subscription turned out to be over, `billing_advance` runs once more, so that its workspace is
//     stored as it is now and told by the next run.
//   * the prices staff gave one company (./price-grant.ts): told by mail first, then put on the subscription for
//     its next period. Last of all, with questions to Stripe of its own.
//   No new batch starts once less than `BILLING_ADVANCE_STOP_BUDGET_MS` is left; what is left
//   waits for the next run (an unsent claim is claimed again after an hour).
// A notice that fails is logged `billing.notice_failed` with its kind and error code and left to
// that repeat; a failure of a platform function is thrown to the cron route, which reports it.
//
// The options take the clock, the platform functions and the memory: a test wraps the platform
// so that only its own tenants' claims are handled, and gives each "process" a memory of its own.
import {
  appRegion,
  type BillingAdvance,
  type BillingNotice,
  commitChange,
  getTenantDb,
  type PlatformApi,
  platformApi,
  regionCursor,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type Stripe from 'stripe';
import type { ClientAuth } from '../auth/types.ts';
import type { Budget, CronJob } from '../cron.ts';
import { BILLING_NOTICE_TOPIC, sendBillingNotice } from '../jobs/billing-notice.ts';
import type { ErrorReporter } from '../middleware/report.ts';
import { askAboutEnds } from './ask-end.ts';
import { noteBillingChange } from './grace.ts';
import { grantPrices, type PricesSwept } from './price-grant.ts';

export const BILLING_ADVANCE_CURSOR = 'billing.advance';
export const BILLING_ADVANCE_JOB = 'billing-advance';
/** The sweep runs at most once in this time, across all processes. */
export const BILLING_ADVANCE_EVERY_MS = 10 * 60 * 1000;
/** A run with less budget left does not start. */
export const BILLING_ADVANCE_MIN_BUDGET_MS = 8_000;
/** No new batch starts with less budget left. */
export const BILLING_ADVANCE_STOP_BUDGET_MS = 3_000;
/** The rows one call of `billing_advance` or `billing_notices_claim_region` takes. */
export const BILLING_ADVANCE_BATCH = 200;
/** The audit action, and the topic of the event, of a claimed notice. */
export const BILLING_NOTICE_ACTION = 'billing.notice';

/** What one process remembers between runs. */
export interface BillingAdvanceMemory {
  /** The start of the last run known to this process (its own or the cursor's), ms. */
  lastRunAt: number | null;
  /** When a run of this memory passed its synchronous guards and has not ended yet, ms. */
  claimedAt: number | null;
}

/** A fresh, empty process memory. */
export function billingAdvanceMemory(): BillingAdvanceMemory {
  return { lastRunAt: null, claimedAt: null };
}

const processMemory = billingAdvanceMemory();

export interface BillingAdvanceOptions {
  /** The clock; default the real time. */
  now?: () => Date;
  /** The platform functions; default `platformApi()`. */
  platform?: PlatformApi;
  /** The process memory; default the module's own. */
  memory?: BillingAdvanceMemory;
  /** The sign-in instance of the members, for the notices this run mails itself (default: shared). */
  auth?: ClientAuth;
  /** The Stripe client the late ends are asked about with; default: `stripeClient()`. */
  stripe?: Stripe;
  /** Told of an end Stripe has not answered about for a day; default: `reportError`. */
  report?: ErrorReporter;
}

/** What a run did. */
export interface BillingAdvanceResult {
  /** The tenants whose stored state moved. */
  advanced: BillingAdvance[];
  /** The notices claimed. */
  claimed: BillingNotice[];
  /** The claimed notices this run handed on (an event; for a closed tenant also the mail). */
  handled: number;
  /** The claimed notices that failed (logged; claimed again after an hour). */
  failed: number;
  /** The questions to Stripe about one subscription. */
  asked: number;
  /** The subscriptions Stripe said are over. */
  ended: number;
  /** What it did about the prices staff gave one company. */
  prices: PricesSwept;
}

/** True when `at` lies less than the pause away from `t`, on either side (clocks differ a little). */
const recent = (at: number, t: number): boolean => Math.abs(t - at) < BILLING_ADVANCE_EVERY_MS;

/** A code safe to log: short and made of plain characters. */
export function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(code) ? code : 'error';
}

/** Hands one claimed notice on: the change with its event, and for a closed tenant the mail. */
async function handOn(
  notice: BillingNotice,
  platform: PlatformApi,
  opts: BillingAdvanceOptions,
): Promise<void> {
  const runtime = await platform.tenant_runtime(notice.tenantId);
  if (!runtime) {
    // The tenant is gone: nothing to mail, and nothing to claim again.
    await platform.billing_notice_sent(notice.tenantId, notice.key);
    return;
  }
  const closed = runtime.status === 'closed';
  const payload = { key: notice.key, kind: notice.kind };
  await commitChange(getTenantDb(notice.tenantId), {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: BILLING_NOTICE_ACTION,
    object: { kind: 'tenant', id: notice.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => payload,
    audit: (result) => result,
    events: (result) => [{ topic: BILLING_NOTICE_TOPIC, payload: result }],
  });
  if (closed) {
    // The job's own function; the real clock decides whether the notice still holds (the
    // option `now` only spaces the runs).
    await sendBillingNotice(notice.tenantId, payload, {
      platform,
      ...(opts.auth ? { auth: opts.auth } : {}),
    });
  }
}

/**
 * One run of the sweep, unless a guard stops it (then `null`). `budget` is the cron call's.
 */
export async function runBillingAdvance(
  budget: Budget,
  opts: BillingAdvanceOptions = {},
): Promise<BillingAdvanceResult | null> {
  const now = opts.now ?? (() => new Date());
  const platform = opts.platform ?? platformApi();
  const memory = opts.memory ?? processMemory;
  const start = now().getTime();
  // Guards 1 to 3, before any await: two overlapping runs of one process cannot both pass.
  if (memory.claimedAt !== null && recent(memory.claimedAt, start)) return null;
  if (memory.lastRunAt !== null && recent(memory.lastRunAt, start)) return null;
  if (budget.remainingMs() < BILLING_ADVANCE_MIN_BUDGET_MS) return null;
  memory.claimedAt = start;
  try {
    const cursorName = regionCursor(BILLING_ADVANCE_CURSOR);
    const cursor = Date.parse((await platform.job_cursor_get(cursorName)) ?? '');
    if (Number.isFinite(cursor) && recent(cursor, start)) {
      memory.lastRunAt = cursor;
      return null;
    }
    await platform.job_cursor_set(cursorName, new Date(start).toISOString());
    memory.lastRunAt = start;

    const result: BillingAdvanceResult = {
      advanced: [],
      claimed: [],
      handled: 0,
      failed: 0,
      asked: 0,
      ended: 0,
      prices: { handed: 0, asked: 0, changed: 0, failed: 0 },
    };
    const low = () => budget.remainingMs() < BILLING_ADVANCE_STOP_BUDGET_MS;
    /** Stores the states of one batch that moved; answers how many. */
    const advance = async (): Promise<number> => {
      const moved = await platform.billing_advance(BILLING_ADVANCE_BATCH);
      result.advanced.push(...moved);
      for (let i = 0; i < moved.length; i += 1) noteBillingChange();
      return moved.length;
    };
    while ((await advance()) > 0) {
      if (low()) return result;
    }
    while (!low()) {
      const claimed = await platform.billing_notices_claim_region(
        appRegion(),
        BILLING_ADVANCE_BATCH,
      );
      if (claimed.length === 0) break;
      result.claimed.push(...claimed);
      for (const notice of claimed) {
        try {
          await handOn(notice, platform, opts);
          result.handled += 1;
        } catch (error) {
          result.failed += 1;
          console.error('billing.notice_failed', { kind: notice.kind, code: codeOf(error) });
        }
      }
    }
    const { stripe, report } = opts;
    const deps = { platform, ...(stripe ? { stripe } : {}), ...(report ? { report } : {}) };
    Object.assign(result, await askAboutEnds(budget, { api: platform, deps, now }));
    if (result.ended > 0 && !low()) await advance();
    result.prices = await grantPrices(budget, { api: platform, deps, auth: opts.auth });
    return result;
  } finally {
    if (memory.claimedAt === start) memory.claimedAt = null;
  }
}

/** The cron entry of the sweep; `tenantId` is ignored (the sweep is the deployment's). */
export function billingAdvanceJob(opts: BillingAdvanceOptions = {}): CronJob {
  return {
    name: BILLING_ADVANCE_JOB,
    perDeployment: true,
    async run(_tenantId, budget) {
      await runBillingAdvance(budget, opts);
    },
  };
}
