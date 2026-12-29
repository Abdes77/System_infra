// T06DS03: the child processes of `pnpm kpi:meter` (tools/kpi/meter.mjs). Always started as
// `node --import tsx tools/kpi/meter-worker.ts <mode> <json>` (never through the `tsx` command, whose
// wrapper process would take a SIGKILL meant for this one), with the connection URLs of the
// measurement's own database. Modes:
//
//   seed  {"mockUrl","plans":[{key,limits}],"tenants":[{kind,plan,limits}]}: plans with a metered price
//         `<key>.ai` at the stand-in, and one active tenant per entry that pays there; `restricted`
//         ones are 20 days past due. Prints `MK_TENANTS [{tenantId,customerId}]`, in the order given.
//         Writes no use: that is the harness's.
//   run   {"mockUrl","now","pageSize","tenantId","kill","fault"}: prints `MK_READY`, waits for a line on
//         stdin, then calls the product's `meterReportJob` as the cron route does (a new budget of
//         20 s each call, `now` 50 s later each time) until no pass is open, and prints
//         `MK_RUN {looks,tenants,events,from,to}`. With `kill` {point,tenantId,month} it sends itself
//         SIGKILL at that point, after a line `MK_KILL {...}` written synchronously:
//           claim    `meter_claim` answered a pending total for the tenant and month
//           send     the stand-in answered the tenant's event; the job has not seen the answer
//           store    the job calls `meter_reported` for it; the database has not been asked
//           middle   the job is done with the tenant, which is neither first nor last of its page
//           between  the job asks for the page after a full one that ended with the tenant
//         The faults "late-limits" and "no-notes" are the harness's own. With `fault` "design-order" the job gets a platform that never stores what is under way, so
//         it works in the order of docs/design/part-06.md 4.4: send `used - allowance - reported`,
//         store afterwards.
import { writeSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import Stripe from 'stripe';
import { newId } from '../../packages/db/src/id.ts';
import { type PlatformApi, platformApi } from '../../packages/db/src/index.ts';
import { newTenantId, withConn } from '../../packages/db/src/testing.ts';
import {
  METER_AFTER_CURSOR,
  METER_LOOK_EVERY_MS,
  type MeterReportOptions,
  meterReportJob,
  meterReportMemory,
} from '../../packages/server/src/billing/meter-job.ts';
import type { Budget } from '../../packages/server/src/cron.ts';
import { CRON_BUDGET_MS } from '../../packages/server/src/routes/cron.ts';

export type KillPoint = 'claim' | 'send' | 'store' | 'middle' | 'between';
export interface Kill {
  point: KillPoint;
  tenantId: string;
  /** `YYYY-MM`; of claim, send and store. */
  month?: string;
}
interface RunConfig {
  mockUrl: string;
  now: number;
  pageSize: number;
  tenantId: string;
  kill?: Kill;
  fault?: 'design-order' | 'late-limits' | 'no-notes';
}
interface SeedConfig {
  mockUrl: string;
  plans: { key: string; limits: Record<string, unknown> }[];
  tenants: { kind: string; plan: string; limits: Record<string, unknown> | null }[];
}

/** A pass that needs more calls than this does not end. */
const MAX_LOOKS = 60;

const say = (line: string) => writeSync(1, `${line}\n`);

const node = Stripe.createNodeHttpClient();
/** The SDK's own client; `after` runs when an answer arrived and before the SDK sees it. */
class WatchedClient extends Stripe.HttpClient {
  readonly #after: (call: string, body: string) => void;
  constructor(after: (call: string, body: string) => void) {
    super();
    this.#after = after;
  }
  override getClientName(): string {
    return 'watched';
  }
  override async makeRequest(...args: Parameters<Stripe.HttpClient['makeRequest']>) {
    const answer = await node.makeRequest(...args);
    if (answer.getStatusCode() < 300) {
      this.#after(`${args[3]} ${args[2].split('?')[0]}`, decodeURIComponent(String(args[5] ?? '')));
    }
    return answer;
  }
}

function clientOf(mockUrl: string, after: (call: string, body: string) => void = () => {}): Stripe {
  const url = new URL(mockUrl);
  return new Stripe('sk_test_kpi_meter', {
    host: url.hostname,
    port: Number(url.port),
    protocol: 'http',
    httpClient: new WatchedClient(after),
    maxNetworkRetries: 0,
    telemetry: false,
  });
}

// ---------- seed ----------

async function seed(config: SeedConfig): Promise<void> {
  const stripe = clientOf(config.mockUrl);
  const post = async (path: string, body?: unknown): Promise<void> => {
    const res = await fetch(`${config.mockUrl}${path}`, {
      method: 'POST',
      redirect: 'manual',
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (res.status >= 400) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  };
  for (const { key } of config.plans) {
    await post('/mock/prices', { lookup_key: `${key}.ai`, unit_amount: 7, usage_type: 'metered' });
  }
  const seat = (await stripe.prices.list({ lookup_keys: ['standard'] })).data[0]?.id as string;
  const out: { tenantId: string; customerId: string }[] = [];
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.billing_policy
         (key, name, grace_days, shut_days, trial_readonly_days, reminder_days, trial_reminder_days)
       values ('kpi_meter', 'KM1-T06D', 14, 30, 30, '{0,3,7,12}', '{7,1}')`,
    );
    for (const { key, limits } of config.plans) {
      await c.query('insert into platform.plans (key, name, limits) values ($1, $1, $2::jsonb)', [
        key,
        JSON.stringify(limits),
      ]);
    }
    for (const t of config.tenants) {
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        line_items: [{ price: seat, quantity: 2 }],
        success_url: 'https://app.erp.test/done',
      });
      await post(`/checkout/${session.id}/pay`);
      const paid = await stripe.checkout.sessions.retrieve(session.id);
      const customerId = paid.customer as string;
      const id = newTenantId();
      await c.query('begin');
      await c.query(
        `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
         values ($1::uuid, 'KM', $2, 'active', 'eu', 'main', $3)`,
        [id, `km${id.replaceAll('-', '').slice(-20)}`, t.plan],
      );
      await c.query(
        `insert into platform.tenant_overrides (tenant_id, limits, billing_policy)
         values ($1::uuid, $2::jsonb, 'kpi_meter')`,
        [id, JSON.stringify(t.limits ?? {})],
      );
      await c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since)
         values ($1::uuid, now() - make_interval(days => $2::int))`,
        [id, t.kind === 'restricted' ? 20 : null],
      );
      await c.query(
        `insert into auth.organization (id, name, slug, created_at)
         values ($1::uuid, 'KM', $2, now())`,
        [id, `km-${id}`],
      );
      await c.query(
        `insert into auth.subscription (id, plan, reference_id, stripe_customer_id,
                                        stripe_subscription_id, status, period_start)
         values ($1::uuid, 'standard', $2::uuid, $3, $4, 'active', now() - interval '1 day')`,
        [newId(), id, customerId, paid.subscription as string],
      );
      await c.query('commit');
      out.push({ tenantId: id, customerId });
    }
  });
  say(`MK_TENANTS ${JSON.stringify(out)}`);
}

// ---------- run ----------

/**
 * The order of docs/design/part-06.md 4.4: nothing is stored before the event is sent. The claim
 * answers what the row says now, so the job sends `used - allowance - reported` and stores after it.
 */
export function designOrder(platform: PlatformApi): PlatformApi {
  const reported = new Map<string, number>();
  return {
    ...platform,
    async meter_due(limit, after) {
      const rows = await platform.meter_due(limit, after);
      for (const r of rows) reported.set(`${r.tenantId}:${r.month}`, r.reported);
      return rows;
    },
    async meter_claim(tenantId, _metric, month, total, customerId) {
      const done = reported.get(`${tenantId}:${month}`) ?? 0;
      const pending = total > done ? total : null;
      return {
        reported: done,
        pending,
        customerId: pending === null ? null : customerId,
        stale: false,
        otherCustomer: false,
      };
    },
  };
}

/** Ends this process at once; nothing after it runs, not even a `finally`. */
function die(kill: Kill, seen: Record<string, unknown>): never {
  say(`MK_KILL ${JSON.stringify({ ...kill, ...seen })}`);
  process.kill(process.pid, 'SIGKILL');
  for (;;) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
}

async function run(config: RunConfig): Promise<void> {
  const { kill, fault } = config;
  let events = 0;
  let tenants = 0;
  let page: string[] = [];
  /** The last thing that happened, for the harness to check a kill against. */
  let last = 'start';

  const at = (point: KillPoint, tenantId: string, month?: string): boolean =>
    kill !== undefined &&
    kill.point === point &&
    kill.tenantId === tenantId &&
    (month === undefined || kill.month === month.slice(0, 7));

  const real = platformApi();
  const inner = fault === 'design-order' ? designOrder(real) : real;
  const platform: PlatformApi = {
    ...inner,
    async meter_due(limit, after) {
      if (after && page.length === limit && page.at(-1) === after && at('between', after)) {
        die(kill as Kill, { last, position: page.length - 1, page: page.length });
      }
      const rows = await inner.meter_due(limit, after);
      page = [...new Set(rows.map((r) => r.tenantId))];
      return rows;
    },
    async meter_claim(...args) {
      const claim = await inner.meter_claim(...args);
      last = 'claimed';
      if (claim && claim.pending !== null && at('claim', args[0], args[2])) {
        die(kill as Kill, { last });
      }
      return claim;
    },
    async meter_reported(...args) {
      if (at('store', args[0], args[2])) die(kill as Kill, { last: `${last}, store called` });
      await inner.meter_reported(...args);
      last = 'stored';
    },
    async job_cursor_set(name, cursor) {
      await inner.job_cursor_set(name, cursor);
      if (name !== METER_AFTER_CURSOR || !page.includes(cursor)) return;
      tenants += 1;
      last = 'tenant done';
      const position = page.indexOf(cursor);
      if (position > 0 && position < page.length - 1 && at('middle', cursor)) {
        die(kill as Kill, { last, position, page: page.length });
      }
    },
  };
  const stripe = clientOf(config.mockUrl, (call, body) => {
    if (call !== 'POST /v1/billing/meter_events') return;
    events += 1;
    last = 'sent';
    if (kill && at('send', kill.tenantId) && body.includes(`${kill.tenantId}:${kill.month}:`)) {
      die(kill, { last });
    }
  });

  let now = config.now;
  const job = meterReportJob({
    now: () => new Date(now),
    platform,
    // The tools and the server resolve the types of one Stripe package twice.
    stripe: stripe as unknown as NonNullable<MeterReportOptions['stripe']>,
    memory: meterReportMemory(),
    pageSize: config.pageSize,
  });

  // Loaded and connected before the start, so two processes really work at once.
  await real.job_cursor_get(METER_AFTER_CURSOR);
  const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
  say('MK_READY');
  await lines.next();

  const from = Date.now();
  for (let looks = 1; looks <= MAX_LOOKS; looks++) {
    const started = Date.now();
    const budget: Budget = {
      remainingMs: () => Math.max(0, CRON_BUDGET_MS - (Date.now() - started)),
      expired: () => Date.now() - started >= CRON_BUDGET_MS,
    };
    await job.run(config.tenantId, budget);
    if (!(await real.job_cursor_get(METER_AFTER_CURSOR))) {
      say(`MK_RUN ${JSON.stringify({ looks, tenants, events, from, to: Date.now() })}`);
      return;
    }
    now += METER_LOOK_EVERY_MS;
  }
  throw new Error(`the pass did not end within ${MAX_LOOKS} calls`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2] ?? '';
  const config = JSON.parse(process.argv[3] ?? '{}');
  try {
    if (mode === 'seed') await seed(config);
    else if (mode === 'run') await run(config);
    else throw new Error(`unknown mode "${mode}"`);
    process.exit(0);
  } catch (error) {
    console.error(
      `meter-worker ${mode}: ${error instanceof Error ? (error.stack ?? error.message) : error}`,
    );
    process.exit(1);
  }
}
