// The report job `billing-meter` (docs/design/part-06.md 4.4, as completed by
// autobuild/archive/T06D/steps/T06D-contract.md sections 2 and 5; Q6.49, Q6.51): once an hour the AI use beyond
// the allowance goes to Stripe, to the tenant's own customer, each token once.
//
// What makes the sum right is in the database, not here: `meter_claim` stores the total an event
// reports up to before the event is sent, and until `meter_reported` closed it every process gets
// the same total, so the same value under the same identifier. A process may end between any two
// awaits, and two may run at once. The cursors only save work.
//
// The cron route calls `run(tenantId, budget)` for every job and tenant within one budget; as
// `billingAdvanceJob` this job is the installation's, ignores `tenantId`, and takes one small slice
// a cron call. It touches platform rows and Stripe only, never a tenant's database, so the
// deployments of all regions share its pass and its cursors, as they share the rates' (`fxFetchJob`):
//   * it looks at the cursors at most every 50 s, and only with 6 s of budget left; before that
//     nothing is read. Beside the time of that look its memory holds the ids of the meter and the
//     prices the open pass has found, so that a slow Stripe does not use up every slice on them,
//     for an hour at most: a pass that stays open for longer asks again, as a new pass would;
//   * the cursor `billing.meter.after` is empty when no pass is open, else the last tenant a pass
//     is done with (the zero uuid at its start). A look that finds it set goes on from there,
//     whichever process began the pass; one that finds it empty begins a pass when the last began
//     an hour ago (`billing.meter`). The pass ends on an empty page of `meter_due`;
//   * every look that works on a pass notes plans and allowances first (`meter_open`), and in the
//     last hour of a UTC month every look does: the month is billed by the allowance noted last. A
//     change of the limits is noted when it is made (triggers of 0670), not by these looks;
//   * before each request to Stripe it checks that 4 s of budget and part of its 5 s slice are left.
//     Without, the slice ends where it stands, and the next look comes back to the same tenant. One
//     that ends before it is done with any tenant is logged (`meter.slow`). No request is waited for
//     longer than those 4 s, whatever the client does in them (it repeats one whose connection was
//     closed): the slice overruns its time by one request at most, and the cron call's budget never.
//
// A tenant whose Stripe calls fail is logged and passed over until the next pass. When already the
// meter cannot be asked for (no key, Stripe down) no tenant could be reported, so the slice ends
// and the pass stays open for the next look. A failure of a platform function is thrown to the
// cron route, which reports it. No log line holds an amount or a customer id.
import { type MeterClaim, type MeterDue, type PlatformApi, platformApi } from '@erp/db';
import type Stripe from 'stripe';
import type { Budget, CronJob } from '../cron.ts';
import {
  ensureMeteredItem,
  findMeter,
  meteredPrice,
  meterSum,
  reportMeterEvent,
  stripeClient,
} from './stripe.ts';

export const METER_REPORT_JOB = 'billing-meter';
/** The start of the last pass. */
export const METER_CURSOR = 'billing.meter';
/** The last tenant the open pass is done with; empty: no pass is open. */
export const METER_AFTER_CURSOR = 'billing.meter.after';
/** The event name of the Stripe meter. */
export const METER_EVENT = 'ai_tokens';
/** A pass begins at most once in this time, across all processes. */
export const METER_EVERY_MS = 3_600_000;
/** A process looks at the cursors at most once in this time. */
export const METER_LOOK_EVERY_MS = 50_000;
/** A slice with less budget left does not start. */
export const METER_MIN_BUDGET_MS = 6_000;
/** The most one slice takes; the request under way at its end may still finish. */
export const METER_SLICE_MS = 5_000;
/** No request to Stripe starts with less budget left, and none is waited for longer. */
export const METER_CALL_MS = 4_000;
/** The tenants one call of `meter_due` lists. */
export const METER_PAGE = 200;

/** `billing.meter.after` while an open pass is not done with any tenant yet. */
const FIRST = '00000000-0000-0000-0000-000000000000';

/** What a pass has found at Stripe. Only what is there: what is missing is asked for again. */
interface PassIds {
  /** The pass: its start, as `billing.meter` has it. */
  readonly pass: string;
  /** When this process began to keep them, ms. */
  readonly since: number;
  meter: string | null;
  /** The metered prices, by plan. */
  readonly prices: Map<string, Pick<Stripe.Price, 'id' | 'recurring'>>;
}

/** What one process remembers between runs. */
export interface MeterReportMemory {
  /** When this process last looked at the cursors, ms. */
  lastLookAt: number | null;
  /** What it found for the pass it last worked on. */
  ids?: PassIds | undefined;
}

/** A fresh, empty process memory. */
export function meterReportMemory(): MeterReportMemory {
  return { lastLookAt: null };
}

const processMemory = meterReportMemory();

export interface MeterReportOptions {
  /** The clock that spaces the looks and the passes; default the real time. */
  now?: () => Date;
  /** The clock of the events' timestamps; default the real time. */
  clock?: () => Date;
  /** The platform functions; default `platformApi()`. */
  platform?: PlatformApi;
  /** Default: `stripeClient()`. */
  stripe?: Stripe;
  /** The process memory; default the module's own. */
  memory?: MeterReportMemory;
  /** The tenants of a page; default `METER_PAGE`. */
  pageSize?: number;
  /** How long one request to Stripe is waited for, ms; default `METER_CALL_MS`. */
  callMs?: number;
}

/** What a slice did. */
export interface MeterReportResult {
  /** It began a pass (else it went on with an open one). */
  began: boolean;
  /** It ended the pass. */
  ended: boolean;
  /** The tenants it is done with, those passed over after a failure included. */
  tenants: number;
  /** The events Stripe took, repeats included. */
  events: number;
  /** The tenants passed over after a failure (logged; tried again in the next pass). */
  failed: number;
}

/** A request the job no longer waits for. It may still arrive, as one whose answer got lost. */
class CallLate extends Error {
  readonly code = 'call_timeout';
}

/** The slice is used up: no further request may start. */
class SliceOver extends Error {}

/** A request to Stripe that failed, with a code that is safe to log. */
class CallFailed extends Error {
  readonly code: string;
  constructor(cause: unknown) {
    super('billing: a meter request failed', { cause });
    this.code = codeOf(cause);
  }
}

/** A code safe to log: short and made of plain characters. */
function codeOf(error: unknown): string {
  const { code, type } = (error ?? {}) as { code?: unknown; type?: unknown };
  for (const word of [code, type]) {
    if (typeof word === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(word)) return word;
  }
  return 'error';
}

/** Whether `at` is in the last hour of a UTC month. */
const inLastHour = (at: Date): boolean =>
  new Date(at.getTime() + METER_EVERY_MS).getUTCMonth() !== at.getUTCMonth();

const recent = (at: number, t: number, within: number): boolean => Math.abs(t - at) < within;

/** What `call` answers, waited for at most `ms`. */
function inTime(call: Promise<unknown>, ms: number): Promise<unknown> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CallLate()), ms);
  });
  return Promise.race([call, late]).finally(() => clearTimeout(timer));
}

/**
 * `target` with `check` called before each of its methods, those of nested objects included, and
 * the answer of each waited for at most `ms`.
 */
function checked<T extends object>(target: T, check: () => void, ms: number): T {
  return new Proxy(target, {
    get(of, name) {
      const value: unknown = Reflect.get(of, name, of);
      // The error classes are compared with, not called.
      if (name === 'errors') return value;
      if (typeof value === 'function') {
        return (...args: unknown[]) => {
          check();
          const answer: unknown = Reflect.apply(value, of, args);
          return answer instanceof Promise ? inTime(answer, ms) : answer;
        };
      }
      return typeof value === 'object' && value !== null ? checked(value, check, ms) : value;
    },
  });
}

/** The first second of the UTC month that begins on `month` (`YYYY-MM-DD`), and of the next one. */
function boundsOf(month: string): { from: number; to: number } {
  const from = new Date(`${month}T00:00:00Z`);
  const to = Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1);
  return { from: from.getTime() / 1000, to: to / 1000 };
}

/** The rows of `meter_due`, one group per tenant, in their order. */
function byTenant(rows: readonly MeterDue[]): Map<string, MeterDue[]> {
  const groups = new Map<string, MeterDue[]>();
  for (const row of rows) {
    const group = groups.get(row.tenantId);
    if (group) group.push(row);
    else groups.set(row.tenantId, [row]);
  }
  return groups;
}

/** The work of one slice on the tenants' rows. */
class Slice {
  readonly #platform: PlatformApi;
  readonly #stripe: { stripe: Stripe };
  readonly #clock: () => Date;
  readonly #check: () => void;
  readonly #result: MeterReportResult;
  readonly #ids: PassIds;
  /** The plans without a usable price, this slice. */
  readonly #unpriced = new Map<string, 'meter.no_price' | 'meter.wrong_meter'>();
  readonly #logged = new Set<string>();

  constructor(
    platform: PlatformApi,
    stripe: Stripe,
    clock: () => Date,
    check: () => void,
    result: MeterReportResult,
    ids: PassIds,
    callMs: number,
  ) {
    this.#platform = platform;
    this.#stripe = { stripe: checked(stripe, check, callMs) };
    this.#clock = clock;
    this.#check = check;
    this.#result = result;
    this.#ids = ids;
  }

  /** The id of the meter; null without an active one. */
  async findMeter(): Promise<string | null> {
    this.#ids.meter ??= await this.#ask(() => findMeter(METER_EVENT, this.#stripe));
    return this.#ids.meter;
  }

  /** Everything due for one tenant, the previous month's row first. */
  async tenant(rows: readonly MeterDue[], meterId: string): Promise<void> {
    for (const row of rows) {
      let { reported } = row;
      if (row.pending !== null) {
        // `reported` as the total: a claim that could store a new one here is not wanted.
        const settled = await this.#send(row, meterId, await this.#claim(row, reported));
        if (settled === null) continue;
        reported = settled;
      }
      const due = row.owed > reported;
      if (!due && (row.itemKnown || !row.live)) continue;
      const item = await this.#item(row, meterId);
      if (item === 'wrong_customer') {
        console.error('meter.wrong_customer', { tenantId: row.tenantId });
        return;
      }
      if (item === 'wrong_interval') {
        console.error('meter.wrong_interval', { tenantId: row.tenantId, planKey: row.planKey });
        continue;
      }
      if (item === 'no_price' || !due) continue;
      // Without time for the event nothing new is claimed.
      this.#check();
      await this.#send(row, meterId, await this.#claim(row, row.owed));
    }
  }

  /** Logs `event` of a plan once a slice. */
  #once(event: 'meter.no_price' | 'meter.wrong_meter', planKey: string): void {
    const key = `${event}:${planKey}`;
    if (this.#logged.has(key)) return;
    this.#logged.add(key);
    console.error(event, { planKey });
  }

  /** A failure of Stripe as `CallFailed`, told apart from one of the database. */
  async #ask<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      throw error instanceof SliceOver ? error : new CallFailed(error);
    }
  }

  #claim(row: MeterDue, total: number): Promise<MeterClaim | null> {
    return this.#platform.meter_claim(row.tenantId, row.metric, row.month, total, row.customerId);
  }

  /**
   * The metered item the row's use is billed through: there, or not to be had (logged). A row that
   * is not live keeps the item with the price it has, so its use is not rated by a newer plan;
   * without a price of its own plan only the item known to be that plan's will do.
   */
  async #item(
    row: MeterDue,
    meterId: string,
  ): Promise<'ok' | 'no_price' | 'wrong_interval' | 'wrong_customer'> {
    const { planKey, live } = row;
    const { prices } = this.#ids;
    if (!prices.has(planKey) && !this.#unpriced.has(planKey)) {
      const price = await this.#ask(() => meteredPrice(`${planKey}.ai`, meterId, this.#stripe));
      if (price === null) this.#unpriced.set(planKey, 'meter.no_price');
      else if (price === 'wrong_meter') this.#unpriced.set(planKey, 'meter.wrong_meter');
      else prices.set(planKey, price);
    }
    const missing = this.#unpriced.get(planKey) ?? 'meter.no_price';
    const price = prices.get(planKey) ?? null;
    if (price === null && (live || !row.itemKnown)) {
      this.#once(missing, planKey);
      return 'no_price';
    }
    const { subscriptionId, customerId } = row;
    const outcome = await this.#ask(() =>
      ensureMeteredItem({ subscriptionId, customerId, meterId, price, keep: !live }, this.#stripe),
    );
    if (outcome === 'wrong_customer' || outcome === 'wrong_interval') return outcome;
    if (outcome === 'no_price') {
      this.#once(missing, planKey);
      return outcome;
    }
    if (live && !row.itemKnown) {
      const itemFor = `${subscriptionId}:${planKey}`;
      await this.#platform.meter_item_noted(row.tenantId, row.metric, row.month, itemFor);
    }
    return 'ok';
  }

  /**
   * Sends what is under way for the row and closes it. Everything about the event comes from the
   * claim's answer, never from the row, which another process may have overtaken. Answers the
   * total that is reported now; null when that cannot be told (logged; the total stays for
   * staff) or the row is gone.
   */
  async #send(row: MeterDue, meterId: string, claim: MeterClaim | null): Promise<number | null> {
    if (!claim) return null;
    const { reported, pending, customerId, stale, otherCustomer } = claim;
    if (pending === null || customerId === null) return reported;
    const { tenantId, metric, month } = row;
    const { from, to } = boundsOf(month);
    let arrived = false;
    if (stale) {
      // The identifier may be forgotten: Stripe's own sum tells whether the event was counted. It
      // is one customer's, so it tells nothing when a part of `reported` went to another one.
      const sum = otherCustomer
        ? null
        : await this.#ask(() => meterSum({ meterId, customerId, from, to }, this.#stripe));
      if (sum === null || (sum !== pending && sum !== reported)) {
        console.error('meter.unresolved', { tenantId, month });
        return null;
      }
      arrived = sum === pending;
    }
    if (!arrived) {
      const now = Math.floor(this.#clock().getTime() / 1000);
      await this.#ask(() =>
        reportMeterEvent(
          {
            eventName: METER_EVENT,
            customerId,
            value: pending - reported,
            identifier: `${tenantId}:${month.slice(0, 7)}:${reported}`,
            timestamp: Math.min(Math.max(now, from), to - 1),
          },
          this.#stripe,
        ),
      );
      this.#result.events += 1;
    }
    await this.#platform.meter_reported(tenantId, metric, month, pending);
    return pending;
  }
}

/**
 * One slice of the report, unless there is nothing to do yet (then `null`): too soon after this
 * process's last look, too little budget, or no pass open and none due. `budget` is the cron
 * call's; its clock also measures the slice.
 */
export async function runMeterReport(
  budget: Budget,
  opts: MeterReportOptions = {},
): Promise<MeterReportResult | null> {
  const memory = opts.memory ?? processMemory;
  const start = (opts.now?.() ?? new Date()).getTime();
  // Before any await: two overlapping runs of one process cannot both pass.
  if (memory.lastLookAt !== null && recent(memory.lastLookAt, start, METER_LOOK_EVERY_MS)) {
    return null;
  }
  const budgetAtStart = budget.remainingMs();
  if (budgetAtStart < METER_MIN_BUDGET_MS) return null;
  memory.lastLookAt = start;

  const platform = opts.platform ?? platformApi();
  const isOver = (): boolean => {
    const left = budget.remainingMs();
    return left < METER_CALL_MS || budgetAtStart - left >= METER_SLICE_MS;
  };
  const clock = opts.clock ?? (() => new Date());
  const result: MeterReportResult = {
    began: false,
    ended: false,
    tenants: 0,
    events: 0,
    failed: 0,
  };

  let after = (await platform.job_cursor_get(METER_AFTER_CURSOR)) || '';
  let pass = (await platform.job_cursor_get(METER_CURSOR)) ?? '';
  if (after === '') {
    const last = Date.parse(pass);
    if (Number.isFinite(last) && recent(last, start, METER_EVERY_MS)) {
      // After midnight nothing is noted for the old month any more, and `meter_due` reckons it by
      // the allowance noted last: one raised since the month's last pass must be seen before.
      if (inLastHour(clock())) await platform.meter_open();
      return null;
    }
    // The open pass first: a process that ends between the two leaves a pass to go on with, not
    // an hour without one.
    after = FIRST;
    await platform.job_cursor_set(METER_AFTER_CURSOR, after);
    pass = new Date(start).toISOString();
    await platform.job_cursor_set(METER_CURSOR, pass);
    result.began = true;
  }
  // Also at each look that goes on with an open pass: `meter_due` reckons by the allowance noted
  // last, so use that a raised allowance or another plan covers since then would be billed, and
  // what is reported is never taken back. And the process that began the pass may have ended
  // before this call.
  await platform.meter_open();

  // Kept for this pass, and for an hour at most: a pass that a slow Stripe keeps open for longer
  // must not go on with a meter or a price that was replaced meanwhile.
  if (memory.ids?.pass !== pass || !recent(memory.ids.since, start, METER_EVERY_MS)) {
    memory.ids = { pass, since: start, meter: null, prices: new Map() };
  }
  const slice = new Slice(
    platform,
    opts.stripe ?? stripeClient(),
    clock,
    () => {
      if (isOver()) throw new SliceOver();
    },
    result,
    memory.ids,
    opts.callMs ?? METER_CALL_MS,
  );
  const doneWith = async (tenantId: string): Promise<void> => {
    after = tenantId;
    result.tenants += 1;
    await platform.job_cursor_set(METER_AFTER_CURSOR, tenantId);
  };
  const endPass = async (): Promise<MeterReportResult> => {
    await platform.job_cursor_set(METER_AFTER_CURSOR, '');
    memory.ids = undefined;
    result.ended = true;
    return result;
  };
  /** The slice is used up, at `tenantId`. */
  const stop = (tenantId?: string): MeterReportResult => {
    if (result.tenants === 0) console.error('meter.slow', ...(tenantId ? [{ tenantId }] : []));
    return result;
  };

  while (!isOver()) {
    const rows = await platform.meter_due(opts.pageSize ?? METER_PAGE, after);
    if (rows.length === 0) return endPass();
    let meterId: string | null;
    try {
      meterId = await slice.findMeter();
    } catch (error) {
      if (!(error instanceof CallFailed)) return stop();
      console.error('meter.failed', { code: error.code });
      return result;
    }
    if (meterId === null) {
      console.error('meter.no_meter');
      return endPass();
    }
    for (const [tenantId, ofTenant] of byTenant(rows)) {
      // Tenants that need no request (their plan has no price) take time as well.
      if (isOver()) return stop(tenantId);
      try {
        await slice.tenant(ofTenant, meterId);
      } catch (error) {
        if (error instanceof SliceOver) return stop(tenantId);
        if (!(error instanceof CallFailed)) {
          // A failing platform function. Passed over all the same, so that one tenant cannot keep
          // the pass from the others; with the database gone, this fails too.
          await doneWith(tenantId).catch(() => {});
          throw error;
        }
        result.failed += 1;
        console.error('meter.failed', { tenantId, code: error.code });
      }
      await doneWith(tenantId);
    }
  }
  return stop();
}

/** The cron entry of the report; `tenantId` is ignored (the job is the installation's). */
export function meterReportJob(opts: MeterReportOptions = {}): CronJob {
  return {
    name: METER_REPORT_JOB,
    perDeployment: true,
    async run(_tenantId, budget) {
      await runMeterReport(budget, opts);
    },
  };
}
