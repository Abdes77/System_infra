// Helpers of the tests of the report job (`meter.test.ts`): a world of its own per case, with a
// stand-in for Stripe, tenants planted in the shared test database, and the job's platform narrowed
// to them (docs/HOWTO.md "Write a test that runs beside the whole suite"):
//   * `meter_due` answers only the world's tenants, in full pages of them;
//   * the cursors have names of their own, so no other run of the job moves them;
//   * `meter_open` is the real one. It may open rows of other files' tenants, as any run of the
//     job does, and other files may call it: a case that takes the overage away while the use
//     grows changes the limit first.
// Two things a test cannot move are moved the other way round:
//   * the month: `monthEnds` moves a tenant's rows, its use and what the stand-in holds of it one
//     month back, identifiers included (the database's clock decides what the running month is);
//   * the end of a process: `Points` stops a run for good between two awaits. Its promise never
//     settles, so nothing after the point happens, not even a `finally`.

import { type PlatformApi, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { newTenantId, withConn } from '@erp/db/testing';
import Stripe from 'stripe';
import { startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import {
  type MeterReportOptions,
  type MeterReportResult,
  meterReportMemory,
  runMeterReport,
} from '../../src/billing/index.ts';
import type { Budget } from '../../src/cron.ts';

export const HOUR = 3_600_000;
export const MINUTE = 60_000;
/** A budget that never runs out. */
export const FULL_BUDGET: Budget = { remainingMs: () => 20_000, expired: () => false };

type Limits = Record<string, unknown>;
/** Overage on, an allowance of 100 tokens a month. */
export const ON: Limits = { 'ai.overage': 1, 'ai.tokens_month': 100 };

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** The first day of the UTC month `back` months ago, `YYYY-MM-DD`. */
export function monthOf(back = 0): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1))
    .toISOString()
    .slice(0, 10);
}
/** The first second of the UTC month `back` months ago. */
export const startOf = (back = 0): number => Date.parse(`${monthOf(back)}T00:00:00Z`) / 1000;

export interface MeterTenant {
  id: string;
  plan: string;
  customer: string;
  subscription: string;
}

/** Everything one process waits for, counted: `reach` is called before and after each await. */
export class Points {
  /** The points passed or reached so far, by name. */
  readonly seen: string[] = [];
  readonly #stopAt: number | string;
  #reached = () => {};
  #release = () => {};
  /** Settles when the process stands at its point. */
  readonly reached = new Promise<void>((done) => {
    this.#reached = done;
  });
  readonly #released = new Promise<void>((done) => {
    this.#release = done;
  });

  /** `stopAt`: the number of the point, or its name (its first occurrence). */
  constructor(stopAt: number | string) {
    this.#stopAt = stopAt;
  }

  async reach(name: string): Promise<void> {
    const at = this.seen.push(name) - 1;
    if (at !== this.#stopAt && !(name === this.#stopAt && this.seen.indexOf(name) === at)) return;
    this.#reached();
    await this.#released;
  }

  /** Lets a process that was only slow go on. */
  release(): void {
    this.#release();
  }
}

const node = Stripe.createNodeHttpClient();
class HookedClient extends Stripe.HttpClient {
  readonly #before: (call: string) => Promise<void> | void;
  readonly #after: (call: string) => Promise<void> | void;
  constructor(
    before: (call: string) => Promise<void> | void,
    after: (call: string) => Promise<void> | void = () => {},
  ) {
    super();
    this.#before = before;
    this.#after = after;
  }
  override getClientName(): string {
    return 'hooked';
  }
  override async makeRequest(...args: Parameters<Stripe.HttpClient['makeRequest']>) {
    const call = `${args[3]} ${args[2].split('?')[0]}`;
    await this.#before(call);
    const answer = await node.makeRequest(...args);
    await this.#after(call);
    return answer;
  }
}

/** One world: a stand-in, tenants, cursors and the clock that spaces the passes. */
export async function meterWorld() {
  const mock = await startStripeMock({ port: 0 });
  const prefix = `test-${newId()}:`;
  const real = platformApi();
  const tenants: MeterTenant[] = [];
  const plans: string[] = [];
  /** Every request the job sent, `<METHOD> <path>`. */
  const requests: string[] = [];
  /** The job's clock, ms. */
  const time = { t: Date.now() };

  const own = (id: string) => tenants.some((t) => t.id === id);
  const platform: PlatformApi = {
    ...real,
    job_cursor_get: (name) => real.job_cursor_get(prefix + name),
    job_cursor_set: (name, cursor) => real.job_cursor_set(prefix + name, cursor),
    async meter_due(limit, after) {
      const all = (await real.meter_due(1_000_000, after)).filter((r) => own(r.tenantId));
      const page = [...new Set(all.map((r) => r.tenantId))].slice(0, limit);
      return all.filter((r) => page.includes(r.tenantId));
    },
  };

  const client = (http: Stripe.HttpClient) =>
    new Stripe('sk_test_meter_job', {
      host: '127.0.0.1',
      port: mock.port,
      protocol: 'http',
      httpClient: http,
      maxNetworkRetries: 2,
      telemetry: false,
    });
  /** The stand-in's client of the tests; its requests are not counted. */
  const plain = client(node);
  /** A client of the job; `hook` runs as each request leaves. */
  const stripeWith = (hook: (call: string) => Promise<void> | void = () => {}) =>
    client(
      new HookedClient((call) => {
        requests.push(call);
        return hook(call);
      }),
    );
  const stripe = stripeWith();

  /**
   * The options of a process that stands still at one of `points`. A process that stands still does
   * not see the time go by either, so none of its requests is given up meanwhile.
   */
  function stopping(points: Points): Pick<MeterReportOptions, 'platform' | 'stripe' | 'callMs'> {
    const watched = Object.fromEntries(
      Object.entries(platform).map(([name, fn]) => [
        name,
        async (...args: unknown[]) => {
          await points.reach(`before ${name}`);
          const answer = await (fn as (...a: unknown[]) => Promise<unknown>)(...args);
          await points.reach(`after ${name}`);
          return answer;
        },
      ]),
    ) as unknown as PlatformApi;
    const plainName = (call: string) => call.replace(/(sub|si)_\w+/, ':id');
    return {
      platform: watched,
      callMs: 10 * MINUTE,
      stripe: client(
        new HookedClient(
          (call) => {
            requests.push(call);
            return points.reach(`before ${plainName(call)}`);
          },
          (call) => points.reach(`after ${plainName(call)}`),
        ),
      ),
    };
  }

  async function control<T>(path: string, body: unknown = {}): Promise<T> {
    const res = await fetch(`${mock.url}${path}`, { method: 'POST', body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  }

  /** A new customer with a paid subscription for seats. */
  async function subscribed(): Promise<{ customer: string; subscription: string }> {
    const seats = (await plain.prices.list({ lookup_keys: ['standard'] })).data[0]?.id as string;
    const session = await plain.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: seats, quantity: 2 }],
      success_url: 'https://app.erp.test/done',
    });
    await mock.pay(session.id);
    const paid = await plain.checkout.sessions.retrieve(session.id);
    return { customer: paid.customer as string, subscription: paid.subscription as string };
  }

  /** One run now, by a process that has not looked yet (unless `opts` gives its memory). */
  const run = (
    opts: MeterReportOptions = {},
    budget: Budget = FULL_BUDGET,
  ): Promise<MeterReportResult | null> =>
    runMeterReport(budget, {
      now: () => new Date(time.t),
      platform,
      stripe,
      memory: meterReportMemory(),
      ...opts,
    });

  return {
    mock,
    plain,
    stripe,
    stripeWith,
    platform,
    requests,
    time,
    control,
    stopping,
    run,

    /** An hour later: a whole pass by a new process. */
    async pass(opts: MeterReportOptions = {}): Promise<MeterReportResult> {
      time.t += HOUR + 1_000;
      const result = await run(opts);
      if (!result?.ended) throw new Error('the pass did not end');
      return result;
    },

    /** An hour later: a process that ends at `point`. */
    async dies(point: number | string, opts: MeterReportOptions = {}): Promise<Points> {
      time.t += HOUR + 1_000;
      const points = new Points(point);
      await Promise.race([
        points.reached,
        run({ ...stopping(points), ...opts }).then(() => {
          throw new Error(`the run ended before "${point}"`);
        }),
      ]);
      return points;
    },

    /** A plan, with a metered price `<key>.ai` unless `price` is false. */
    async plan(limits: Limits = ON, price = true): Promise<string> {
      const key = `mj_${newId().replaceAll('-', '').slice(-16)}`;
      await sql('insert into platform.plans (key, name, limits) values ($1, $1, $2::jsonb)', [
        key,
        JSON.stringify(limits),
      ]);
      plans.push(key);
      if (price) {
        await control('/mock/prices', {
          lookup_key: `${key}.ai`,
          unit_amount: 7,
          usage_type: 'metered',
        });
      }
      return key;
    },

    /**
     * A tenant that pays for `plan` at the stand-in and used `use` tokens this month. It was billed
     * beyond the plan's allowance in the previous month too (a row without use, which `rows` leaves
     * out: it was last written at the epoch), so its use counts from the month's start; not so with
     * `first`. It has no row of the running month yet, as at the beginning of every month: the one
     * its own planting opened (the triggers of 0670) is taken away.
     */
    async tenant(plan: string, use = 0, first = false): Promise<MeterTenant> {
      const t: MeterTenant = { id: newTenantId(), plan, ...(await subscribed()) };
      await withConn('migrator', 'platform', async (c) => {
        await c.query('begin');
        await c.query(
          `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
           values ($1::uuid, 'MJ', $2, 'active', 'eu', 'main', $3)`,
          [t.id, `mj${t.id.replaceAll('-', '').slice(-14)}`, plan],
        );
        await c.query('insert into platform.tenant_billing (tenant_id) values ($1::uuid)', [t.id]);
        await c.query(
          `insert into auth.organization (id, name, slug, created_at)
           values ($1::uuid, 'MJ', $2, now())`,
          [t.id, `mj-${t.id}`],
        );
        await c.query(
          `insert into auth.subscription (id, plan, reference_id, stripe_customer_id,
                                          stripe_subscription_id, status, period_start)
           values ($1::uuid, 'standard', $2::uuid, $3, $4, 'active', now() - interval '1 day')`,
          [newId(), t.id, t.customer, t.subscription],
        );
        await c.query('delete from platform.meter_reports where tenant_id = $1::uuid', [t.id]);
        if (!first) {
          await c.query(
            `insert into platform.meter_reports (tenant_id, metric, month, allowance, plan_key, updated_at)
             select $1::uuid, 'ai_tokens', $2::text::date, platform.meter_allowance(p.limits), p.key, 'epoch'
               from platform.plans p
              where p.key = $3 and platform.meter_allowance(p.limits) is not null`,
            [t.id, monthOf(1), plan],
          );
        }
        await c.query('commit');
      });
      tenants.push(t);
      tenants.sort((a, b) => (a.id < b.id ? -1 : 1));
      await this.use(t, use);
      return t;
    },

    /** The world's tenants, in the order of a pass. */
    tenants: (): readonly MeterTenant[] => tenants,

    /** Sets the tenant's use of the month `back` months ago. */
    async use(t: MeterTenant, value: number, back = 0): Promise<void> {
      await sql(
        `insert into platform.usage_daily (tenant_id, day, metric, value)
         values ($1::uuid, $2::text::date, 'ai_tokens', $3::int8)
         on conflict (tenant_id, day, metric) do update set value = excluded.value`,
        [t.id, monthOf(back), value],
      );
    },
    /** Lays limits over the tenant's plan. */
    async limits(t: MeterTenant, limits: Limits): Promise<void> {
      await sql(
        `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, $2::jsonb)
         on conflict (tenant_id) do update set limits = excluded.limits`,
        [t.id, JSON.stringify(limits)],
      );
    },
    async changePlan(t: MeterTenant, plan: string): Promise<void> {
      await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [t.id, plan]);
    },
    /** `days` days past due; null: paid. */
    async pastDue(t: MeterTenant, days: number | null): Promise<void> {
      await sql(
        `update platform.tenant_billing set past_due_since = now() - make_interval(days => $2::int)
          where tenant_id = $1::uuid`,
        [t.id, days],
      );
    },
    /** The product's row names another customer than the subscription has at Stripe. */
    async setCustomer(t: MeterTenant, customer: string): Promise<void> {
      await sql(
        'update auth.subscription set stripe_customer_id = $2 where reference_id = $1::uuid',
        [t.id, customer],
      );
    },
    /** The tenant's subscription is in its trial, or it is paid for. */
    async trial(t: MeterTenant, on: boolean): Promise<void> {
      await sql(
        `update auth.subscription set status = $2, trial_end = now() + interval '5 days'
          where reference_id = $1::uuid`,
        [t.id, on ? 'trialing' : 'active'],
      );
    },
    /** A subscription of another customer, paid now, takes the place of the tenant's. */
    async newSubscription(t: MeterTenant): Promise<void> {
      Object.assign(t, await subscribed());
      await sql(
        `update auth.subscription set stripe_customer_id = $2, stripe_subscription_id = $3
          where reference_id = $1::uuid`,
        [t.id, t.customer, t.subscription],
      );
    },
    /** A day passes over what is pending: Stripe may forget the identifiers. */
    async dayPasses(t: MeterTenant): Promise<void> {
      await sql(
        `update platform.meter_reports set pending_since = pending_since - interval '24 hours'
          where tenant_id = $1::uuid`,
        [t.id],
      );
      await control('/mock/meter-events/forget');
    },

    /** Midnight at the end of the month, for this tenant (see the top of this file). */
    async monthEnds(t: MeterTenant): Promise<void> {
      await withConn('migrator', 'platform', async (c) => {
        await c.query('begin');
        for (const [table, column] of [
          ['meter_reports', 'month'],
          ['usage_daily', 'day'],
        ]) {
          // The oldest month first: no row meets the one before it.
          const rows = await c.query(
            `select distinct ${column}::text as d from platform.${table}
              where tenant_id = $1::uuid order by 1`,
            [t.id],
          );
          for (const { d } of rows) {
            await c.query(
              `update platform.${table} set ${column} = (${column} - interval '1 month')::date
                where tenant_id = $1::uuid and ${column} = $2::text::date`,
              [t.id, d],
            );
          }
        }
        await c.query('commit');
      });
      const back = (month: string): string => {
        const [y, m] = month.split('-').map(Number) as [number, number];
        return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
      };
      const moved = (identifier: string) =>
        identifier.startsWith(t.id)
          ? identifier.replace(/:(\d{4}-\d{2}):/, (_, month: string) => `:${back(month)}:`)
          : identifier;
      for (const event of mock.state.meterEvents) {
        if (event.payload.stripe_customer_id !== t.customer) continue;
        const month = new Date(event.timestamp * 1000).toISOString().slice(0, 7);
        const from = (of: string) => Date.parse(`${of}-01T00:00:00Z`) / 1000;
        const into = event.timestamp - from(month);
        event.timestamp = Math.min(from(back(month)) + into, from(month) - 1);
        event.identifier = moved(event.identifier);
      }
      const known = [...mock.state.meterIdentifiers] as [string, number][];
      mock.state.meterIdentifiers.clear();
      for (const [identifier, at] of known) mock.state.meterIdentifiers.set(moved(identifier), at);
    },

    /** The events the stand-in keeps for the tenant's customer, in order. */
    events: (t: { customer: string }) =>
      (
        mock.state.meterEvents as {
          identifier: string;
          timestamp: number;
          payload: { stripe_customer_id: string; value: string };
        }[]
      ).filter((e) => e.payload.stripe_customer_id === t.customer),
    /** The stand-in's sum for the tenant's customer, of the month `back` months ago. */
    sum(t: { customer: string }, back = 0): number {
      return this.events(t)
        .filter((e) => e.timestamp >= startOf(back) && e.timestamp < startOf(back - 1))
        .reduce((total, e) => total + Number(e.payload.value), 0);
    },
    /** The totals each event started from, as its identifier names them. */
    steps(t: MeterTenant, back = 0): number[] {
      const head = `${t.id}:${monthOf(back).slice(0, 7)}:`;
      return this.events(t)
        .filter((e) => e.identifier.startsWith(head))
        .map((e) => Number(e.identifier.slice(head.length)));
    },
    /** The metered prices on the tenant's subscription, by lookup key. */
    items: (t: MeterTenant): string[] =>
      (mock.state.subscriptions.get(t.subscription) as Stripe.Subscription).items.data
        .filter((i) => i.price.recurring?.usage_type === 'metered')
        .map((i) => i.price.lookup_key as string),
    /** The stored rows: the running month first. */
    async rows(
      t: MeterTenant,
    ): Promise<{ month: string; reported: number; pending: number | null }[]> {
      return (await sql(
        `select month::text as month, reported::float8 as reported, pending::float8 as pending
           from platform.meter_reports
          where tenant_id = $1::uuid and updated_at <> 'epoch' order by month desc`,
        [t.id],
      )) as { month: string; reported: number; pending: number | null }[];
    },
    cursor: (name: string) => platform.job_cursor_get(name),

    async close(): Promise<void> {
      const ids = tenants.map((t) => t.id);
      await withConn('migrator', 'platform', async (c) => {
        for (const [table, column] of [
          ['auth.subscription', 'reference_id'],
          ['auth.organization', 'id'],
          ['platform.usage_daily', 'tenant_id'],
          ['platform.tenant_billing', 'tenant_id'],
          ['platform.tenant_overrides', 'tenant_id'],
          ['platform.meter_reports', 'tenant_id'],
          ['platform.tenants', 'id'],
        ]) {
          await c.query(`delete from ${table} where ${column} = any($1::uuid[])`, [ids]);
        }
        await c.query('delete from platform.plans where key = any($1::text[])', [plans]);
        await c.query('delete from platform.job_cursors where name like $1', [`${prefix}%`]);
      });
      await mock.close();
    },
  };
}

export type MeterWorld = Awaited<ReturnType<typeof meterWorld>>;
