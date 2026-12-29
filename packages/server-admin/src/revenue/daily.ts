// The daily reading of what companies paid (step TAB2S05d): the part `revenue` of the fleet tick.
// Once a day it goes over the events of Stripe that say that money moved, newest first, and gives
// each to `revenueOfEvent`, as the webhook does. So what the webhook missed is stored a day later.
// Events, not invoices: only an event tells of an invoice made long ago and paid yesterday, or of a
// dispute won after months, and Stripe keeps them 30 days, also those that nobody received.
//
// An event that cannot be stored yet (it failed, no company has its subscription, a refund is under
// way) is open: the next pass begins at the oldest open one. When it is 30 days old Stripe has it no
// longer; it is then reported once, by its type and code, and given up.
//
// The cursor `<prefix>.revenue` moves after each event that was worked on, so a tick that ends, or a
// process that is killed, costs at most one event, and doing it again changes nothing. A pass that
// was not finished goes on where it stopped, also on a later day: nothing between its two ends is
// left out. Counts and codes only are kept and answered, no id of a customer.
//
// At its end a pass clears what has had its time: the person of a payment (400 days), and the times
// of deleted signups the baseline no longer reads (`deleted-signups.ts`).
import { authDb, type PlatformApi, platformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { throttledReport } from '@erp/jobs';
import {
  EVENT_STRIPE_MS,
  REVENUE_EVENTS,
  reportError,
  revenueOfEvent,
  type StripeClient,
  stripeClient,
  usesStripeMock,
} from '@erp/server';
import { type CursorDbOption, readCursor, updateCursor } from '../fleet/cursors.ts';
import {
  dayOf,
  FLEET_STOP_MARGIN_MS,
  type FleetPart,
  type FleetPartReport,
  fleetErrorCode,
  STOPPED_FOR_BUDGET,
} from '../fleet/tick.ts';
import { clearDeletedSignups, DELETED_SIGNUP_ROWS } from './deleted-signups.ts';
import { storedInvoices } from './stored.ts';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Every pass reads at least the last 3 days. */
const READ_DAYS = 3;
/** Stripe keeps an event for 30 days. */
const EVENT_DAYS = 30;
/** The person is taken off a row this long after the payment (M15). */
const PERSON_DAYS = 400;
const PERSON_ROWS = 5_000;
const PAGE = 100;

/**
 * No call to Stripe starts with less than this left: what one event may take (`EVENT_STRIPE_MS`)
 * and the tick's margin. A number, because tick.ts imports this file: when it is loaded, the
 * margin may not have its value yet.
 */
export const REVENUE_MIN_LEFT_MS = 7_000;

type StripeEvent = Awaited<ReturnType<StripeClient['events']['list']>>['data'][number];

/**
 * The counts of a pass: events gone over, rows stored, events given up, days nobody read, persons
 * taken off, times of deleted signups cleared.
 */
const COUNTS = ['read', 'added', 'givenUp', 'gap', 'cleared', 'signupsCleared'] as const;

/** The cursor `<prefix>.revenue`: one pass, and the lease of the process that is at it. */
interface RevenueState extends Record<string, unknown>, Record<(typeof COUNTS)[number], number> {
  /** The UTC day the pass began. */
  day: string;
  /** The two ends of the pass; `began` is also when it began. */
  from: string;
  began: string;
  /** The last event done, and its time in seconds. */
  last: { id: string; at: number } | null;
  /** The times (seconds) of the events the pass left open, by `<type> <code>`. */
  open: Record<string, number[]>;
  done: boolean;
  holder: string | null;
  until: string | null;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isTime = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v));

/** The state a cursor holds; null when there is none or a field is of the wrong kind. */
function stateOf(old: Record<string, unknown> | null): RevenueState | null {
  if (!old) return null;
  const { from, began, last, open, done, holder, until } = old;
  if (!isTime(from) || !isTime(began) || typeof done !== 'boolean' || !isObject(open)) return null;
  const times = Object.values(open);
  if (!times.every((t) => Array.isArray(t) && t.every(Number.isSafeInteger))) return null;
  const after = isObject(last) ? { id: last.id, at: last.at } : null;
  if (last !== null && !(typeof after?.id === 'string' && Number.isSafeInteger(after.at))) {
    return null;
  }
  const count = (name: string) => (Number.isSafeInteger(old[name]) ? (old[name] as number) : 0);
  return {
    day: dayOf(new Date(began)),
    from,
    began,
    last: after as RevenueState['last'],
    open: open as RevenueState['open'],
    done,
    read: count('read'),
    added: count('added'),
    givenUp: count('givenUp'),
    gap: count('gap'),
    cleared: count('cleared'),
    signupsCleared: count('signupsCleared'),
    holder: typeof holder === 'string' ? holder : null,
    until: isTime(until) ? until : null,
  };
}

const daysBefore = (now: Date, days: number): number => now.getTime() - days * DAY_MS;

/** The open events of a finished pass that are too old to be read again at `now`. */
const tooOld = (state: RevenueState, now: Date): [string, number[]][] =>
  Object.entries(state.open)
    .map(([key, times]): [string, number[]] => [
      key,
      times.filter((at) => at * 1000 < daysBefore(now, EVENT_DAYS)),
    ])
    .filter(([, times]) => times.length > 0);

/** The pass that begins at `now`, after `before`, the last finished one (null: none ever was). */
function newPass(before: RevenueState | null, now: Date) {
  const oldest = daysBefore(now, EVENT_DAYS);
  let from = oldest;
  let gap = 0;
  let givenUp = 0;
  if (before) {
    const began = Date.parse(before.began);
    const open = Object.values(before.open).flat();
    const first = open.reduce((min, at) => Math.min(min, at * 1000), began - HOUR_MS);
    from = Math.max(oldest, Math.min(first, daysBefore(now, READ_DAYS)));
    gap = Math.max(0, Math.ceil((oldest - began) / DAY_MS));
    givenUp = tooOld(before, now).reduce((sum, [, times]) => sum + times.length, 0);
  }
  return {
    day: dayOf(now),
    from: new Date(from).toISOString(),
    began: now.toISOString(),
    last: null,
    open: {},
    done: false,
    read: 0,
    added: 0,
    givenUp,
    gap,
    cleared: 0,
    signupsCleared: 0,
  };
}

const leaseHeld = (state: RevenueState, now: Date): boolean =>
  state.holder !== null && state.until !== null && Date.parse(state.until) > now.getTime();

/** True when this process can ask Stripe, or a stand-in it was pointed at. */
const hasStripe = (): boolean =>
  Boolean(process.env.STRIPE_SECRET_KEY) ||
  (usesStripeMock() && Boolean(process.env.STRIPE_MOCK_URL));

/** The next events of the pass, newest first. */
async function nextEvents(stripe: StripeClient, { from, began, last }: RevenueState) {
  const list = (lte: number, after: { starting_after?: string }) =>
    stripe.events.list(
      {
        types: [...REVENUE_EVENTS],
        created: { gte: Math.floor(Date.parse(from) / 1000), lte },
        limit: PAGE,
        ...after,
      },
      { timeout: EVENT_STRIPE_MS, maxNetworkRetries: 0 },
    );
  if (!last) return list(Math.floor(Date.parse(began) / 1000), {});
  try {
    return await list(Math.floor(Date.parse(began) / 1000), { starting_after: last.id });
  } catch (error) {
    if ((error as { code?: unknown }).code !== 'resource_missing') throw error;
    // Stripe dropped the last event since (it became 30 days old): go on by its time.
    return list(last.at, {});
  }
}

const invoiceOf = (event: StripeEvent): string | null =>
  event.type === 'invoice.paid' ? (event.data.object.id ?? null) : null;

/** Takes the person off at most `PERSON_ROWS` rows paid before `before`; answers how many. */
async function clearPersons(db: SqlRunner, before: Date): Promise<number> {
  const [row] = await db.query<{ n: number }>(
    `with cleared as (
       update platform.revenue_entries set user_id = null
        where (source, source_id, line) in (
          select source, source_id, line from platform.revenue_entries
           where user_id is not null and paid_at < $1::timestamptz
           order by paid_at limit $2)
       returning 1)
     select count(*)::int as n from cleared`,
    [before.toISOString(), PERSON_ROWS],
  );
  return row?.n ?? 0;
}

/** The daily reading of revenue from Stripe; see the top of this file. */
export function revenuePart(
  deps: { stripe?: StripeClient; platform?: PlatformApi } & CursorDbOption = {},
): FleetPart {
  return {
    name: 'revenue',
    async run(ctx) {
      if (!deps.stripe && !hasStripe()) {
        return { ran: false, units: 0, detail: { skipped: 'no_stripe' } };
      }
      const name = `${ctx.cursorPrefix}.revenue`;
      const due = (state: RevenueState | null) => !state?.done || state.day < dayOf(ctx.now);
      if (!due(stateOf(await readCursor(name, deps)))) return { ran: false, units: 0 };
      // The time it needs is checked before the claim.
      if (ctx.left() < REVENUE_MIN_LEFT_MS) {
        return { ran: false, units: 0, detail: { stopped: STOPPED_FOR_BUDGET } };
      }
      const holder = newId();
      const until = new Date(ctx.now.getTime() + ctx.left() + 60_000).toISOString();
      const claimed = await updateCursor<RevenueState>(
        name,
        (old) => {
          const found = stateOf(old);
          if (!due(found) || (found && leaseHeld(found, ctx.now))) return null;
          const pass = found && !found.done ? found : newPass(found, ctx.now);
          return { ...pass, holder, until };
        },
        deps,
      );
      if (!claimed) return { ran: false, units: 0 };
      const state = claimed.value;
      const before = stateOf(claimed.old);
      for (const [key] of before?.done ? tooOld(before, ctx.now) : []) {
        const [type, code] = key.split(' ');
        throttledReport(
          reportError,
          `revenue:given-up:${key}`,
          new Error(`revenue: ${type} could not be stored for ${EVENT_DAYS} days (${code})`),
          { requestId: 'fleet' },
        );
      }

      const stripe = deps.stripe ?? stripeClient();
      const db = deps.db ?? authDb('admin');
      const revenue = {
        stripe,
        platform: deps.platform ?? platformApi('admin'),
        db: authDb('admin'),
      };
      let units = 0;
      const report = (more: FleetPartReport['detail'] = {}): FleetPartReport => ({
        ran: true,
        units,
        detail: {
          read: state.read,
          added: state.added,
          open: Object.values(state.open).flat().length,
          givenUp: state.givenUp,
          cleared: state.cleared,
          signupsCleared: state.signupsCleared,
          ...(state.gap > 0 ? { gap: state.gap } : {}),
          done: state.done ? 1 : 0,
          ...more,
        },
      });
      /** Writes the state; false when another process took the pass over (our lease ran out). */
      const save = async (lease: Pick<RevenueState, 'holder' | 'until'>): Promise<boolean> =>
        (await updateCursor<RevenueState>(
          name,
          (old) => (stateOf(old)?.holder === holder ? { ...state, ...lease } : null),
          deps,
        )) !== null;
      const release = () => save({ holder: null, until: null });
      const pause = async () => {
        await release();
        return report({ stopped: STOPPED_FOR_BUDGET });
      };

      try {
        for (;;) {
          if (ctx.left() < REVENUE_MIN_LEFT_MS) return await pause();
          const page = await nextEvents(stripe, state);
          const stored = await storedInvoices(db, page.data.map(invoiceOf));
          for (const event of page.data) {
            const skip = stored.has(invoiceOf(event));
            if (!skip) {
              if (ctx.left() < REVENUE_MIN_LEFT_MS) return await pause();
              let code: string | null = null;
              try {
                const result = await revenueOfEvent(revenue, event);
                state.added += result?.added ?? 0;
                if (result?.skipped === 'unknown_company' || result?.skipped === 'not_final') {
                  code = result.skipped;
                }
              } catch (error) {
                code = fleetErrorCode(error);
              }
              if (code !== null) {
                const key = `${event.type} ${code}`;
                state.open[key] = [...(state.open[key] ?? []), event.created];
              }
              units++;
            }
            state.last = { id: event.id, at: event.created };
            state.read++;
            // An event that was skipped cost nothing: the next write takes it along.
            if (!skip && !(await save({ holder, until }))) return report({ stopped: 'lease' });
          }
          if (!page.has_more || page.data.length === 0) break;
        }

        // The reading is whole. An error from here on ends the pass too (what is cleared here is
        // cleared a day later): it must not keep the reading of the next day from beginning.
        state.done = true;
        const before400 = new Date(daysBefore(ctx.now, PERSON_DAYS));
        const clearings = [
          { count: 'cleared', most: PERSON_ROWS, clear: () => clearPersons(db, before400) },
          {
            count: 'signupsCleared',
            most: DELETED_SIGNUP_ROWS,
            clear: () => clearDeletedSignups(db, ctx.now),
          },
        ] as const;
        for (const { count, most, clear } of clearings) {
          let cleared: number;
          do {
            if (ctx.left() < FLEET_STOP_MARGIN_MS) {
              state.done = false;
              return await pause();
            }
            cleared = await clear();
            state[count] += cleared;
          } while (cleared === most);
        }
      } catch (error) {
        // The cursor stays at the last event done; the next tick goes on there.
        await release();
        throw error;
      }
      await release();
      return report();
    },
  };
}
