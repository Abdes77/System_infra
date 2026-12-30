// The child processes of `node tools/kpi/revenue.mjs` (KTB 10): generated histories (revenue-histories.ts)
// against the real webhook, daily reading and deletion, with a stand-in of Stripe for each history. Always
// started as `node --import tsx tools/kpi/revenue-run.ts <mode> <json>` with an environment that names the
// measurement's own database, and refused with any other. Modes:
//
//   prepare {fault}                  checks the name of the fault, stores `RATES` and the plan
//   play    {seeds, cuts, atOnce}    plays the histories, `atOnce` side by side; those of `cuts` have one
//                                    delivery that is cut off at a write
//   compare {seeds, fault}           after every history was played: all stored rows, and the value of every
//                                    unit, against the generated ones
//
// Each prints one line `RESULT <json>`.
import { performance } from 'node:perf_hooks';
import { type Random, seeded } from '../../packages/ads-signals/test/random.ts';
import { newId } from '../../packages/db/src/id.ts';
import { type PlatformApi, platformApi, type RevenueEntry } from '../../packages/db/src/index.ts';
import { withConn } from '../../packages/db/src/testing.ts';
import { resetReportThrottle } from '../../packages/jobs/src/testing.ts';
import type { Rate } from '../../packages/money/src/index.ts';
import { onBillingEvent, REVENUE_EVENTS } from '../../packages/server/src/billing/index.ts';
import { countedMinor, entriesOfUnit } from '../../packages/server/src/billing/revenue-window.ts';
import { createStripeClient, type StripeClient } from '../../packages/server/src/index.ts';
import { referenceRateOn } from '../../packages/server/src/money/rates.ts';
import { readCursor } from '../../packages/server-admin/src/fleet/cursors.ts';
import { runFleetTick } from '../../packages/server-admin/src/fleet/tick.ts';
import { deleteTenant } from '../../packages/server-admin/src/procedures/delete.ts';
import { revenuePart } from '../../packages/server-admin/src/revenue/index.ts';
import { startStripeMock } from '../stripe-mock/server.mjs';
import { isMain } from './lib.mjs';
import { assertOwnDatabase } from './revenue.mjs';
import {
  type Expected,
  expectedOf,
  expectedWith,
  FAULTS,
  type History,
  historyOf,
  RATES,
} from './revenue-histories.ts';

const PLAN = 'revenue_kpi';
/** What a tick may take, as the staff worker gives it. */
const TICK_MS = 20_000;
/** A pass that needs more ticks than this does not get on. */
const MAX_TICKS = 5000;

// ---------- a delivery that is cut off ----------

class CutOff extends Error {
  readonly code = 'KPI_CUT_OFF';
}

/**
 * The platform, whose `write`-th write from `arm()` on throws, once: before it was made, or after (the
 * answer was lost). The functions here are those the webhook writes with.
 */
export function cutting(platform: PlatformApi, write: number, isAfter: boolean) {
  let left: number | null = null;
  let made = false;
  const cut = async <T>(run: () => Promise<T>): Promise<T> => {
    if (left === null || made || --left > 0) return run();
    made = true;
    if (isAfter) await run();
    throw new CutOff('cut off by the measurement');
  };
  const wrapped: PlatformApi = {
    ...platform,
    revenue_put: (rows) => cut(() => platform.revenue_put(rows)),
    billing_event_begin: (id, token) => cut(() => platform.billing_event_begin(id, token)),
    billing_event_finish: (id, token) => cut(() => platform.billing_event_finish(id, token)),
    billing_event_applied: (id, about) => cut(() => platform.billing_event_applied(id, about)),
    billing_event_done: (id, token, note) =>
      cut(() => platform.billing_event_done(id, token, note)),
    billing_subscription_save: (row, how) =>
      cut(() => platform.billing_subscription_save(row, how)),
    billing_clock_save: (...args) => cut(() => platform.billing_clock_save(...args)),
  };
  return {
    platform: wrapped,
    arm: () => {
      left ??= write;
    },
    made: () => made,
  };
}

// ---------- one history ----------

export interface Played {
  seed: number;
  ms: number;
  /** Errors nobody planted: the daily reading would hide them. */
  problems: string[];
  /** True when a delivery was cut off. */
  cut: boolean;
  /** Rows stored by the webhook and by the daily reading. */
  webhook: number;
  daily: number;
}

type Company = History['companies'][number];

/** The company as provisioning leaves it: tenant, organization, subscription and signup. */
async function setUp(company: Company): Promise<void> {
  const name = company.subscription.replace('sub_', '');
  await withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    await c.query(
      `insert into platform.tenants
         (id, name, subdomain, status, region, database_id, plan_key, created_at)
       select $1::uuid, $2, $2, 'active', d.region, d.id, $3, $4::timestamptz
         from platform.databases d where d.id = 'main'`,
      [company.key, name, PLAN, company.signedUpAt],
    );
    await c.query(
      `insert into auth.organization (id, name, slug, created_at, stripe_customer_id)
       values ($1::uuid, $2, $2, $3::timestamptz, $4)`,
      [company.key, name, company.signedUpAt, `cus_${name}`],
    );
    await c.query(
      `insert into auth.subscription
         (id, plan, reference_id, stripe_customer_id, stripe_subscription_id, status)
       values ($1::uuid, $2, $3::uuid, $4, $5, 'active')`,
      [newId(), PLAN, company.key, `cus_${name}`, company.subscription],
    );
    await c.query(
      `insert into platform.signups
         (id, email, user_id, company_name, subdomain, plan_key, seats, status, tenant_id, created_at)
       values ($1::uuid, 'kpi@example.test', $2::uuid, $3, $3, $4, 1, 'provisioned', $5::uuid,
               $6::timestamptz)`,
      [newId(), company.person, name, PLAN, company.key, company.signedUpAt],
    );
    await c.query('commit');
  });
}

async function plant(url: string, stripe: History['stripe']): Promise<void> {
  const { invoicePayments, ...others } = stripe;
  const res = await fetch(`${url}/mock/objects`, {
    method: 'POST',
    body: JSON.stringify({ ...others, invoice_payments: invoicePayments }),
  });
  if (!res.ok) throw new Error(`the stand-in refused the objects: ${await res.text()}`);
}

/** The reading of the moment `now`, tick after tick until its pass is done. */
async function readDaily(
  now: string,
  prefix: string,
  stripe: StripeClient,
  random: Random,
  played: Played,
): Promise<void> {
  // In one reading of three a tick has time for one event or a few, so that a pass takes many.
  const step = random.chance(33) ? random.between(1000, 2200) : 0;
  let spent = 0;
  const clock = () => {
    spent += step;
    return performance.now() + spent;
  };
  const parts = [revenuePart({ stripe })];
  for (let ticks = 0; ; ticks++) {
    if (ticks === MAX_TICKS) throw new Error(`the reading of ${now} does not end`);
    const summary = await runFleetTick({
      budgetMs: TICK_MS,
      now: new Date(now),
      clock,
      cursorPrefix: prefix,
      parts,
    });
    if (summary.errors.length > 0) {
      played.problems.push(`the reading of ${now} failed: ${summary.errors.join(', ')}`);
      return;
    }
    const detail = summary.parts.revenue?.detail;
    // A second reading on one day has nothing to do.
    if (detail === undefined) return;
    if (detail.done !== 1) continue;
    played.daily += Number(detail.added);
    const cursor = await readCursor(`${prefix}.revenue`);
    for (const key of Object.keys((cursor?.open ?? {}) as Record<string, unknown>)) {
      const [type, code] = key.split(' ');
      if (code === 'unknown_company' || code === 'not_final') continue;
      played.problems.push(`the reading of ${now} could not store ${type} (${code})`);
    }
    return;
  }
}

async function play(seed: number, isCut: boolean): Promise<Played> {
  const from = performance.now();
  const history = historyOf(seed);
  const played: Played = { seed, ms: 0, problems: [], cut: false, webhook: 0, daily: 0 };
  // Choices of this file alone: the history stays the one of its seed.
  const random = seeded(seed + 1_000_000_007);
  const events = new Map(history.stripe.events.map((e) => [e.id, e]));
  const companies = new Map(history.companies.map((c) => [c.key, c]));
  const prefix = `kpi_h${seed}`;

  const mock = await startStripeMock({ port: 0 });
  try {
    await plant(mock.url, history.stripe);
    // Stripe knows the subscription of every invoice, also before the company has a row of it and
    // after the company was deleted. Its metadata names nobody, so no event makes that row.
    for (const { subscription: id } of history.companies) {
      mock.state.subscriptions.set(id, {
        id,
        object: 'subscription',
        status: 'active',
        customer: id.replace('sub_', 'cus_'),
        metadata: {},
        items: { object: 'list', data: [] },
      });
    }
    const stripe = createStripeClient({ mockUrl: mock.url });
    stripe.on('request', ({ method, path }: { method: string; path: string }) => {
      if (method !== 'GET') played.problems.push(`a write to Stripe: ${method} ${path}`);
    });

    const real = platformApi();
    const counting: PlatformApi = {
      ...real,
      revenue_put: async (rows) => {
        const put = await real.revenue_put(rows);
        played.webhook += put.added;
        return put;
      },
    };
    const isMoney = (d: History['deliveries'][number] | undefined): boolean =>
      d !== undefined && 'event' in d && REVENUE_EVENTS.includes(events.get(d.event)?.type ?? '');

    const queue = [...history.deliveries];
    const places = queue.flatMap((d, i) => (isMoney(d) ? [i] : []));
    // One of the next three writes from a delivery of the first half on. Each such delivery writes at least
    // once (it takes and records its event), so with fewer left than three the write is one of the first.
    const place = random.below(Math.ceil(places.length / 2));
    const armAt = isCut ? places[place] : undefined;
    const write = random.between(1, Math.min(3, places.length - place));
    const cut = cutting(counting, write, random.chance(50));
    let at = 0;
    for (let next = queue.shift(); next !== undefined; next = queue.shift(), at++) {
      if ('company' in next) {
        const company = companies.get(next.company);
        if (!company) throw new Error(`no company ${next.company}`);
        await setUp(company);
      } else if ('delete' in next) {
        await deleteTenant(next.delete, undefined, {
          cancelSubscriptions: false,
          revenue: stripe,
        });
      } else if ('daily' in next) {
        await readDaily(next.daily, prefix, stripe, random, played);
      } else {
        const event = events.get(next.event);
        if (!event) throw new Error(`no event ${next.event}`);
        if (at === armAt) cut.arm();
        const wasMade = cut.made();
        const unplanted: string[] = [];
        // Of the same failure only the first is reported within some minutes.
        resetReportThrottle();
        try {
          await onBillingEvent(event, {
            stripe,
            platform: cut.platform,
            report: (error) => {
              unplanted.push(error instanceof Error ? error.message : String(error));
            },
          });
        } catch (error) {
          unplanted.push(error instanceof Error ? error.message : String(error));
        }
        if (cut.made() && !wasMade) {
          played.cut = true;
          // It comes again later than the 300 seconds that a cut-off run holds its event for.
          await withConn('migrator', 'platform', (c) =>
            c.query(
              `update platform.billing_event_claims
                  set claimed_at = claimed_at - interval '301 seconds' where event_id = $1`,
              [event.id],
            ),
          );
          // Stripe sends it again after some other deliveries, or the daily reading has to find it.
          if (random.chance(50)) queue.splice(random.below(4), 0, next);
        } else {
          played.problems.push(...unplanted.map((why) => `${event.type} ${event.id}: ${why}`));
        }
      }
    }
  } finally {
    await mock.close();
  }
  played.ms = performance.now() - from;
  return played;
}

// ---------- the comparison ----------

export interface StoredRow extends Omit<RevenueEntry, 'amountMinor'> {
  sourceId: string;
  line: string;
  /** As the database writes it. */
  amount: string;
}
type Values = Readonly<Record<string, number | null>>;

/** What differs between what is stored and what is right, in words; empty when nothing does. */
export function differencesOf(
  stored: { rows: readonly StoredRow[]; values: Values },
  expected: Expected,
  companies: readonly Company[],
): string[] {
  const keyed = (rows: readonly StoredRow[]) =>
    new Map(rows.map((r) => [`${r.source} ${r.sourceId} ${r.line}`, r]));
  const byKey = new Map(companies.map((c) => [c.key, c]));
  const right = keyed(
    expected.rows.map((row) => {
      const company = byKey.get(row.company);
      if (!company) throw new Error(`a row of no company: ${row.company}`);
      return {
        source: row.source,
        sourceId: row.sourceId,
        line: row.line,
        tenantId: company.deletedAt === null ? company.key : null,
        userId: company.person,
        signedUpAt: company.signedUpAt,
        amount: String(row.amountMinor),
        currency: row.currency,
        paidAt: row.paidAt,
        periodFrom: row.periodFrom,
        periodTo: row.periodTo,
      };
    }),
  );
  const have = keyed(stored.rows);
  const found: string[] = [];
  for (const [key, row] of right) {
    const mine = have.get(key);
    if (!mine) {
      found.push(`${key}: missing (${row.amount} ${row.currency})`);
      continue;
    }
    for (const field of Object.keys(row) as (keyof StoredRow)[]) {
      if (mine[field] === row[field]) continue;
      found.push(`${key}: ${field} is ${mine[field]}, not ${row[field]}`);
    }
  }
  for (const [key, row] of have) {
    if (!right.has(key)) found.push(`${key}: not expected (${row.amount} ${row.currency})`);
  }
  for (const [unit, value] of Object.entries(expected.values)) {
    const mine = stored.values[unit];
    if (mine !== value) found.push(`the value of ${unit} is ${mine}, not ${value}`);
  }
  return found;
}

/** All rows of the table by the seed of their history; -1 for those of none. */
async function storedRows(): Promise<Map<number, StoredRow[]>> {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select source, source_id, line, tenant_id::text, user_id::text, signed_up_at,
              amount_minor::text, currency, paid_at, period_from, period_to
         from platform.revenue_entries`,
    ),
  );
  const iso = (time: unknown): string => (time as Date).toISOString();
  const bySeed = new Map<number, StoredRow[]>();
  for (const r of rows) {
    const sourceId = String(r.source_id);
    const seed = Number(/^(?:in|re|du)_h(\d+)c/.exec(sourceId)?.[1] ?? -1);
    const row: StoredRow = {
      source: r.source as StoredRow['source'],
      sourceId,
      line: String(r.line),
      tenantId: r.tenant_id as string | null,
      userId: r.user_id as string | null,
      signedUpAt: r.signed_up_at === null ? null : iso(r.signed_up_at),
      amount: String(r.amount_minor),
      currency: String(r.currency),
      paidAt: iso(r.paid_at),
      periodFrom: iso(r.period_from),
      periodTo: iso(r.period_to),
    };
    bySeed.set(seed, [...(bySeed.get(seed) ?? []), row]);
  }
  return bySeed;
}

/** What each unit is worth, read and counted as the product does it. */
async function valuesOf(platform: PlatformApi, history: History): Promise<Values> {
  const values: Record<string, number | null> = {};
  for (const unit of history.units) {
    const person = unit.unit.startsWith('user:') ? unit.unit.slice('user:'.length) : null;
    const read = await platform.revenue_of(
      person === null ? [] : [person],
      person === null ? [unit.unit] : [],
    );
    const entries = entriesOfUnit(read, unit);
    const rates = new Map<string, Rate | null>();
    for (const { currency, paidAt } of entries) {
      const day = paidAt.slice(0, 10);
      const name = `${currency} ${day}`;
      if (rates.has(name)) continue;
      rates.set(name, await referenceRateOn(platform, currency, unit.currency, day));
    }
    values[unit.unit] = countedMinor(
      entries,
      unit,
      (currency, day) => rates.get(`${currency} ${day}`) ?? null,
    );
  }
  return values;
}

export interface Compared {
  rows: number;
  units: number;
  /** What differs from the right answer, by history. */
  differences: { seed: number; found: string[] }[];
  /** Rows of no history that was played. */
  stray: string[];
  /** For each fault asked for: the histories whose stored rows or values are not its answer. */
  faults: Record<string, number>;
  /** The histories that differ from the answer of any of them. */
  faulty: number;
}

/** `all`, a name of `FAULTS`, or none. */
export function faultsOf(fault: string | undefined): readonly string[] {
  if (fault === undefined) return [];
  if (fault === 'all') return FAULTS;
  if (!FAULTS.includes(fault)) {
    throw new Error(`no fault "${fault}"; there are: all, ${FAULTS.join(', ')}`);
  }
  return [fault];
}

async function compare(seeds: readonly number[], fault: string | undefined): Promise<Compared> {
  const names = faultsOf(fault);
  const bySeed = await storedRows();
  const platform = platformApi('admin');
  const result: Compared = {
    rows: 0,
    units: 0,
    differences: [],
    stray: [],
    faults: Object.fromEntries(names.map((name) => [name, 0])),
    faulty: 0,
  };
  for (const seed of seeds) {
    const history = historyOf(seed);
    const rows = bySeed.get(seed) ?? [];
    bySeed.delete(seed);
    const stored = { rows, values: await valuesOf(platform, history) };
    result.rows += rows.length;
    result.units += history.units.length;
    const found = differencesOf(stored, expectedOf(history), history.companies);
    if (found.length > 0) result.differences.push({ seed, found });
    let isFaulty = false;
    for (const name of names) {
      const wrong = expectedWith(history, name);
      if (differencesOf(stored, wrong, history.companies).length === 0) continue;
      result.faults[name] = (result.faults[name] ?? 0) + 1;
      isFaulty = true;
    }
    if (isFaulty) result.faulty++;
  }
  result.stray = [...bySeed.values()].flat().map((r) => `${r.source} ${r.sourceId} ${r.line}`);
  return result;
}

// ---------- the modes ----------

async function prepare(fault: string | undefined): Promise<void> {
  faultsOf(fault);
  const rates = Object.entries(RATES).flatMap(([day, of]) =>
    Object.entries(of).map(([currency, rate]) => ({ day, currency, rate })),
  );
  await withConn('migrator', 'platform', async (c) => {
    await c.query(`insert into platform.plans (key, name) values ($1, 'Revenue')`, [PLAN]);
    await c.query(
      `insert into platform.fx_rates (provider, day, base, currency, rate)
       select 'ecb', x.day::date, 'EUR', x.currency, x.rate::numeric
         from jsonb_to_recordset($1::jsonb) x(day text, currency text, rate text)`,
      [JSON.stringify(rates)],
    );
  });
}

async function playAll(config: {
  seeds: number[];
  cuts: number[];
  atOnce: number;
}): Promise<Played[]> {
  const waiting = [...config.seeds];
  const cuts = new Set(config.cuts);
  const done: Played[] = [];
  await Promise.all(
    Array.from({ length: config.atOnce }, async () => {
      for (let seed = waiting.shift(); seed !== undefined; seed = waiting.shift()) {
        try {
          done.push(await play(seed, cuts.has(seed)));
        } catch (error) {
          throw new Error(`history ${seed} could not be played`, { cause: error });
        }
      }
    }),
  );
  return done;
}

async function main(): Promise<unknown> {
  assertOwnDatabase(process.env);
  const [, , mode, json = '{}'] = process.argv;
  const config = JSON.parse(json);
  if (mode === 'prepare') return prepare(config.fault);
  if (mode === 'play') return playAll(config);
  if (mode === 'compare') return compare(config.seeds, config.fault);
  throw new Error(`no mode "${mode}"`);
}

if (isMain(import.meta.url)) {
  try {
    console.log(`RESULT ${JSON.stringify((await main()) ?? null)}`);
    // The pools of the database would keep the process some seconds longer.
    process.exit(0);
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}
