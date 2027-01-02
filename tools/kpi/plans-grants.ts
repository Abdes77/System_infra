// TOF3S07: the child process of `tools/kpi/plans-grants.mjs`. Started as `node --import tsx
// tools/kpi/plans-grants.ts {"companies":200}` with the connection URLs of the measurement's own database and a
// fake inbox. Every company pays €9.00 for each of its users and is given another price by staff: every second
// one a higher, the others a lower. Their periods end between 10 and 29 days later, so some are told of the
// higher price less than 14 days before. The sweep is stopped for every row after each of its parts and run
// again an hour later, while the companies are told and while the prices are changed; two periods go by.
//
// Prints `KOF6_RESULT {"stops": n, "companies": [{higher, days, mails, bills, expected, between}]}`: the amount
// of the two bills, what they have to be by the days alone, and how many bills, credits and prorations arose
// beside them.
import { platformApi } from '../../packages/db/src/index.ts';
import { withConn } from '../../packages/db/src/testing.ts';
import { resetJobs } from '../../packages/jobs/src/testing.ts';
import { registerServerJobs } from '../../packages/server/src/index.ts';
import {
  buys,
  freeCompany,
  giveLine,
  HOUR,
  mailsSince,
  moneyOf,
  nextBill,
  type Payer,
  type SweepHow,
  sweepGrants,
  untilEndIn,
} from '../../packages/server/test/billing/grant-support.ts';
import { linedPlan } from '../../packages/server/test/billing/price-lines.ts';
import { billingRig, ensureStandardPlan } from '../../packages/server/test/billing/support.ts';

const DAY = 24 * HOUR;
const LANES = 8;
const [PAID, HIGHER, LOWER] = [900, 1200, 700];

type Api = ReturnType<typeof platformApi>;
/** Where the sweep is stopped: a function of the platform, before its work or after it. */
type Stop = [name: keyof Api, after: boolean] | 'answer_lost' | 'no_job' | null;
const WHILE_TOLD: Stop[] = [
  ['tenant_prices_due', true],
  ['tenant_price_get', false],
  ['tenant_price_telling', false],
  ['tenant_price_telling', true],
  'no_job',
  ['tenant_price_told', false],
  ['tenant_price_told', true],
];
const WHILE_CHANGED: Stop[] = [
  ['tenant_prices_due', true],
  ['tenant_price_may_change', false],
  ['tenant_price_may_change', true],
  'answer_lost',
  ['billing_subscription_save', false],
  ['billing_subscription_save', true],
  ['tenant_price_applied', false],
  ['tenant_price_applied', true],
];

async function inLanes<T>(items: readonly T[], work: (item: T, n: number) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: LANES }, async () => {
      for (let n = next++; n < items.length; n = next++) await work(items[n] as T, n);
    }),
  );
}

interface Company {
  c: Payer;
  higher: boolean;
  users: number;
  /** So many days before the end of its period it was told. */
  days: number;
  since: number;
  before: ReturnType<typeof moneyOf>;
  bills: number[];
  between: number;
}

async function main(config: { companies: number }): Promise<void> {
  const rig = await billingRig();
  process.env.STRIPE_SECRET_KEY = '';
  process.env.STRIPE_MOCK_URL = rig.mock.url;
  // What fails on purpose is not worth a line each.
  console.error = () => {};
  try {
    await ensureStandardPlan();
    resetJobs();
    registerServerJobs();
    const plan = await linedPlan(rig, 'kof6');
    const now = await plan.sell({ amountMinor: PAID });
    const [higher, lower] = [
      await plan.ready({ amountMinor: HIGHER }),
      await plan.ready({ amountMinor: LOWER }),
    ];
    const all: Company[] = [];
    await inLanes(Array.from({ length: config.companies }), async (_, n) => {
      const users = 1 + (n % 3);
      const c = await buys(rig, await freeCompany(rig, plan, null), now, { seats: users });
      // Never the 14th day itself: what it is then depends on the hour.
      const days = [10, 12, 13, 16, 18, 21, 25, 29][(n >> 1) % 8] as number;
      await untilEndIn(rig, c, days * DAY);
      const isHigher = n % 2 === 0;
      const line = isHigher ? higher : lower;
      const since = Date.now();
      await giveLine(c.tenantId, line, { subscription: c.id, was: now });
      const before = moneyOf(rig, c.id);
      all.push({ c, higher: isHigher, users, days, since, before, bills: [], between: 0 });
    });
    const own = all.map(({ c }) => c.tenantId);

    const real = platformApi();
    const howOf = (stop: Stop): SweepHow => {
      if (stop === null || stop === 'answer_lost') return {};
      if (stop === 'no_job') return { jobs: false };
      const [name, after] = stop;
      const dies = async (...args: never[]) => {
        const answer = after
          ? await (real[name] as (...a: never[]) => Promise<unknown>)(...args)
          : null;
        // Nothing was handed out: then the sweep has come to its end.
        if (Array.isArray(answer) && answer.length === 0) return answer;
        throw new Error('stopped');
      };
      // Once the mail is out the sweep mails itself: so that it is stopped there, no job runs beside it.
      return { platform: { [name]: dies }, jobs: name !== 'tenant_price_told' };
    };
    const { subscriptions } = rig.stripe;
    const update = subscriptions.update.bind(subscriptions);
    /** Runs the sweep until it is handed nothing more; then an hour goes by. */
    const sweepAll = async (stop: Stop) => {
      if (stop === 'answer_lost') {
        subscriptions.update = (async (...args: Parameters<typeof update>) => {
          const answer = await update(...args);
          if (args[1]?.proration_behavior === 'none') throw new Error('stopped');
          return answer;
        }) as typeof update;
      }
      try {
        for (;;) {
          const handed = await sweepGrants(rig, own, howOf(stop)).then(
            (swept) => swept.handed,
            () => 1,
          );
          if (handed === 0) break;
        }
      } finally {
        subscriptions.update = update;
      }
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `update platform.tenant_prices set claimed_at = claimed_at - interval '61 minutes'`,
        ),
      );
    };
    const noted = async () => {
      for (const one of all) {
        const { bills, pending, balance } = moneyOf(rig, one.c.id);
        const more = bills.length - one.before.bills.length - one.bills.length;
        one.between = Math.max(one.between, more + pending + Math.abs(balance));
      }
    };

    for (const stop of [...WHILE_TOLD, null]) await sweepAll(stop);
    for (const stop of [...WHILE_CHANGED, null]) await sweepAll(stop);
    await noted();
    for (let period = 0; period < 2; period += 1) {
      for (const left of [9 * DAY, 47 * HOUR]) {
        await inLanes(all, async ({ c }) => untilEndIn(rig, c, left));
        for (const stop of [...WHILE_CHANGED, null]) await sweepAll(stop);
        await noted();
      }
      await inLanes(all, async (one) => {
        const { paid, prorations } = await nextBill(rig, one.c);
        one.bills.push(paid);
        one.between += prorations;
      });
      await noted();
    }

    const companies = await Promise.all(
      all.map(async (one) => {
        const to = one.higher ? HIGHER : LOWER;
        const first = one.higher && one.days < 14 ? PAID : to;
        return {
          higher: one.higher,
          days: one.days,
          mails: (await mailsSince(one.c.email, one.since)).length,
          bills: one.bills,
          expected: [first * one.users, to * one.users],
          between: one.between,
        };
      }),
    );
    const stops = WHILE_TOLD.length + WHILE_CHANGED.length;
    console.log(`KOF6_RESULT ${JSON.stringify({ stops, companies })}`);
  } finally {
    await rig.close();
  }
}

await main(JSON.parse(process.argv[2] ?? '{}'));
process.exit(0);
