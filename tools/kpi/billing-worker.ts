// T06BS12: the child processes of `pnpm kpi:billing` (tools/kpi/billing.mjs). Always started as
// `node --import tsx tools/kpi/billing-worker.ts <mode> <json>` (never through the `tsx` command,
// whose wrapper process would take a SIGKILL meant for the worker), with the connection URLs of
// the measurement's own database. Modes:
//
//   kb1     the KB1 rig and the card-less trial signup. Starts the Stripe stand-in (the rig of
//           packages/server/test/billing/support.ts), makes a second and a third plan with prices
//           at the stand-in, a paying tenant on `standard` with `billing.self_service`, signs its
//           owner in and prints `KB_READY {host, cookie, plus, other}`. Then reads commands on
//           stdin, one per line, each answered by one line:
//             change   `billing.change` to the plan `plus`       -> `KB_CHANGED {"at":ms,"status":n}`
//             webhook  a change to `other` made at the stand-in, which sends the app its
//                      `customer.subscription.updated`             -> `KB_CHANGED {"at":ms,"plan":".."}`
//             trial    a card-less trial signup (`signup.start`, the code of the fake inbox,
//                      `signup.verify`, `signup.status` until the hand-off)
//                                                                  -> `KB_TRIAL {"signupMs":..,"provisionMs":..}`
//             exit     closes the stand-in and exits 0.
//   poll    {"host","cookie","feature","timeoutMs"}: one app of its own (a process that never hears
//           of the change: its tenant state is cached as a server's is); one `me.get` that must not
//           show `feature` yet, then `KB_PRIMED`; then a fresh `me.get` each second until the
//           features show `feature` (`KB_SEEN <Date.now()>`) or `timeoutMs` passed (`KB_TIMEOUT`).
//   seed    {"past":[case..],"fresh":[case..]}: one tenant per entry (`billingUserTenant` of the
//           sweep tests: the owner is the person responsible for payment), the billing policy of
//           those tests on all of them, and the billing dates of each `past` tenant's case set now
//           (before the migration statement runs). Prints `KB_TENANTS [{tenantId,userId,email,case,past}]`.
//   sweep   {"waves":[[{"tenantId","case"}..]..]}: reads `run` on stdin; each sets the billing dates
//           of the next wave (if any) and runs `runBillingAdvance` once with one process memory and
//           a test clock that moves ten minutes per run; prints `KB_SWEEP {"n","ran","advanced",
//           "claimed","handled","failed"}`. `exit` ends it.
//   worker  as `pnpm worker` (`registerServerJobs`, `startWorker` as the client role, dispatching),
//           except that `billing.notice` is defined first with a handler that runs the product's
//           `billingNoticeJob` and then prints `KB_DONE <key>`, so the harness knows which process
//           did work. Prints `ready <pid>`; stops on SIGTERM.
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import {
  assertSafeDbRole,
  platformApi,
  setTransactionLimitMs,
} from '../../packages/db/src/index.ts';
import { assertDispatchConfigured } from '../../packages/db/src/queue.ts';
import { withConn } from '../../packages/db/src/testing.ts';
import { defineJob, onEvent, startWorker, stopOnSignal } from '../../packages/jobs/src/index.ts';
import { readFakeInboxSince } from '../../packages/server/src/adapters/email.ts';
import { findOrCreateUser } from '../../packages/server/src/auth/index.ts';
import {
  BILLING_ADVANCE_CURSOR,
  BILLING_ADVANCE_EVERY_MS,
  billingAdvanceMemory,
  runBillingAdvance,
} from '../../packages/server/src/billing/advance-job.ts';
import {
  BILLING_NOTICE_JOB,
  BILLING_NOTICE_TOPIC,
  billingNoticeJob,
  noticeOf,
} from '../../packages/server/src/jobs/billing-notice.ts';
import { registerServerJobs } from '../../packages/server/src/jobs/index.ts';
import { signInAs, testApp } from '../../packages/server/src/testing.ts';
import {
  billingUserTenant,
  FULL_BUDGET,
  platformSql,
  setBilling,
  usePolicy,
} from '../../packages/server/test/billing/advance-support.ts';
import {
  billingRig,
  ensureStandardPlan,
  grantSelfService,
  paidTenant,
  planKeyOf,
  testPlan,
} from '../../packages/server/test/billing/support.ts';
import { APP_HOST, ensureCrmTemplate, unique } from '../../packages/server/test/signup/support.ts';

const DAY = 86_400_000;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const say = (line: string) => console.log(line);

/** The cases of KB3: each sets a tenant's overdue payment, trial end or cancelled subscription relative to now. */
export const CASES = [
  ...Array.from({ length: 14 }, (_, d) => `pd${d}`),
  'restricted',
  'shut',
  'trial7',
  'trial1',
  'trialEnded',
  'closed',
  'ending',
  'endedHeld',
  'endedOpen',
  'ended',
] as const;

/** A cancelled subscription of a case: its last paid day, whether it is over, and its hold (SPEC D6). */
const CANCELLED: Record<string, { endsInDays: number; over: boolean; hold: string | null }> = {
  ending: { endsInDays: 20, over: false, hold: null },
  endedHeld: { endsInDays: -40, over: true, hold: "'infinity'" },
  endedOpen: { endsInDays: -40, over: true, hold: "now() + interval '14 days'" },
  ended: { endsInDays: -3, over: true, hold: null },
};

/** The billing dates of a case at `now`: the policy is 14 days grace, shut after 30, trial read-only 30. */
export function billingOf(
  kase: string,
  now = Date.now(),
): { pastDueSince: Date | null; trialEndsAt: Date | null } {
  const ago = (days: number) => new Date(now - days * DAY - 60_000);
  const pd = /^pd(\d+)$/.exec(kase);
  if (pd) return { pastDueSince: ago(Number(pd[1])), trialEndsAt: null };
  switch (kase) {
    case 'restricted':
      return { pastDueSince: ago(20), trialEndsAt: null };
    case 'shut':
      return { pastDueSince: ago(45), trialEndsAt: null };
    case 'trial7':
      return { pastDueSince: null, trialEndsAt: new Date(now + 6.5 * DAY) };
    case 'trial1':
      return { pastDueSince: null, trialEndsAt: new Date(now + 0.5 * DAY) };
    case 'trialEnded':
      return { pastDueSince: null, trialEndsAt: ago(3) };
    case 'closed':
      return { pastDueSince: null, trialEndsAt: ago(35) };
    default:
      throw new Error(`unknown case "${kase}"`);
  }
}

/** Sets the billing dates of `tenantId` and, for a case of a cancelled one, its subscription and hold. */
async function setCase(tenantId: string, kase: string, now: number): Promise<void> {
  const cancelled = CANCELLED[kase];
  if (!cancelled) return setBilling(tenantId, billingOf(kase, now));
  const end = new Date(now + cancelled.endsInDays * DAY);
  await platformSql(
    `insert into auth.subscription
       (id, plan, reference_id, stripe_subscription_id, status, seats, period_start, period_end,
        cancel_at_period_end, ended_at)
     values (gen_random_uuid(), 'standard', $1::uuid, 'sub_kb_' || $1::text, $2, 1,
             $3::timestamptz - interval '30 days', $3::timestamptz, true, $4::timestamptz)`,
    [tenantId, cancelled.over ? 'canceled' : 'active', end, cancelled.over ? end : null],
  );
  if (!cancelled.hold) return;
  await platformSql(
    `update platform.tenant_billing
        set end_hold_for = $2::timestamptz, end_hold_at = now(), end_hold_until = ${cancelled.hold}
      where tenant_id = $1::uuid`,
    [tenantId, end],
  );
}

/** Lines of stdin, one at a time. */
function commands(): AsyncIterator<string> {
  return createInterface({ input: process.stdin })[Symbol.asyncIterator]();
}

// ---------- kb1 ----------

async function trialSignup(): Promise<{ signupMs: number; provisionMs: number }> {
  await ensureCrmTemplate();
  const plan = unique('kbtrial');
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.plans (key, name, public) values ($1, 'KB card-less trial', true)`,
      [plan],
    );
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key)
       select $1, f.feature_key from platform.plan_features f where f.plan_key = 'standard'`,
      [plan],
    );
    await c.query(
      `insert into platform.trial_offers (id, scope, plan_key, days, card_required, created_by)
       values (gen_random_uuid(), 'plan', $1, 14, false, gen_random_uuid())`,
      [plan],
    );
  });
  const email = `${unique('kbtrial')}@example.test`;
  await findOrCreateUser(email);
  const session = await signInAs(email, APP_HOST);
  const ip = `198.18.${Math.floor(Math.random() * 256)}.${1 + Math.floor(Math.random() * 254)}`;
  const app = testApp();
  const call = async (procedure: string, input: unknown) => {
    const res = await app.fetch(
      new Request(`https://${APP_HOST}/api/rpc/${procedure.split('.').join('/')}`, {
        method: 'POST',
        headers: {
          origin: `https://${APP_HOST}`,
          cookie: session.cookie,
          'content-type': 'application/json',
          'x-forwarded-for': ip,
        },
        body: JSON.stringify({ json: input }),
      }),
    );
    const text = await res.text();
    return { status: res.status, data: (text ? JSON.parse(text).json : undefined) as unknown };
  };
  const t0 = Date.now();
  const started = await call('signup.start', {
    workspaceName: 'KB Trial Ltd',
    subdomain: unique('kbt'),
    seats: 2,
    planKey: plan,
  });
  if (started.status !== 200) throw new Error(`signup.start: ${started.status}`);
  const { signupId, verify } = started.data as { signupId: string; verify?: boolean };
  if (!verify) throw new Error('signup.start did not ask for the code of a card-less trial');
  let code: string | undefined;
  while (!code) {
    const mail = (await readFakeInboxSince(email, t0)).at(-1);
    code = mail?.subject.match(/\b(\d{6})\b/)?.[1];
    if (!code) {
      if (Date.now() - t0 > 30_000) throw new Error('no signup code in the fake inbox');
      await sleep(100);
    }
  }
  const v0 = Date.now();
  const verified = await call('signup.verify', { signupId, code });
  const provisionMs = Date.now() - v0;
  if (verified.status !== 200 || (verified.data as { ok?: boolean })?.ok !== true) {
    throw new Error(`signup.verify: ${verified.status} ${JSON.stringify(verified.data)}`);
  }
  for (;;) {
    const status = await call('signup.status', { signupId });
    if ((status.data as { handoffUrl?: string | null })?.handoffUrl) break;
    if (Date.now() - t0 > 120_000) throw new Error('signup.status gave no hand-off');
    await sleep(100);
  }
  return { signupMs: Date.now() - t0, provisionMs };
}

async function kb1(): Promise<void> {
  const rig = await billingRig();
  process.env.STRIPE_SECRET_KEY = '';
  process.env.STRIPE_MOCK_URL = rig.mock.url;
  try {
    await ensureStandardPlan();
    const plus = await testPlan(rig, 'kbplus', {
      unitAmount: 2500,
      features: ['core', 'builder', 'calendar.view'],
    });
    const other = await testPlan(rig, 'kbother', {
      unitAmount: 2000,
      features: ['core', 'builder', 'records.history'],
    });
    const paid = await paidTenant(rig, 2);
    await grantSelfService(paid.tenantId);
    const owner = await signInAs(paid.ownerEmail, paid.host);
    say(`KB_READY ${JSON.stringify({ host: paid.host, cookie: owner.cookie, plus, other })}`);
    const lines = commands();
    for (;;) {
      const next = await lines.next();
      const command = next.done ? 'exit' : next.value.trim();
      if (command === 'exit') break;
      if (command === 'change') {
        const at = Date.now();
        const res = await testApp()
          .as(owner, paid.host)
          .call('billing.change', {
            planKey: plus,
            seats: 2,
            prorationDate: Math.floor(Date.now() / 1000),
          });
        say(
          `KB_CHANGED ${JSON.stringify({ at, status: res.status, plan: await planKeyOf(paid.tenantId) })}`,
        );
      } else if (command === 'webhook') {
        const sub = await rig.stripe.subscriptions.retrieve(paid.subscriptionId);
        const price = (await rig.stripe.prices.list({ lookup_keys: [other], limit: 1 })).data[0];
        const at = Date.now();
        // A change made at Stripe (portal, dashboard): the stand-in sends the event to the app.
        await rig.stripe.subscriptions.update(paid.subscriptionId, {
          items: [{ id: sub.items.data[0]?.id as string, price: price?.id as string, quantity: 2 }],
          proration_behavior: 'create_prorations',
        });
        say(
          `KB_CHANGED ${JSON.stringify({ at, status: 200, plan: await planKeyOf(paid.tenantId) })}`,
        );
      } else if (command === 'trial') {
        say(`KB_TRIAL ${JSON.stringify(await trialSignup())}`);
      } else {
        throw new Error(`unknown command "${command}"`);
      }
    }
  } finally {
    await rig.close();
  }
}

// ---------- poll ----------

async function poll(config: {
  host: string;
  cookie: string;
  feature: string;
  timeoutMs: number;
}): Promise<void> {
  const app = testApp();
  const features = async (): Promise<string[]> => {
    const res = await app.as({ cookie: config.cookie }, config.host).call('me.get');
    if (res.status !== 200) throw new Error(`me.get answered ${res.status}`);
    return (res.data as { features: string[] }).features;
  };
  if ((await features()).includes(config.feature)) {
    throw new Error(`the tenant has ${config.feature} before the change`);
  }
  say('KB_PRIMED');
  const start = Date.now();
  for (;;) {
    await sleep(1000);
    if ((await features()).includes(config.feature)) {
      say(`KB_SEEN ${Date.now()}`);
      return;
    }
    if (Date.now() - start > config.timeoutMs) {
      say('KB_TIMEOUT');
      return;
    }
  }
}

// ---------- seed ----------

async function seed(config: { past: string[]; fresh: string[] }): Promise<void> {
  const all = [
    ...config.past.map((kase) => ({ kase, past: true })),
    ...config.fresh.map((kase) => ({ kase, past: false })),
  ];
  const out: {
    tenantId: string;
    userId: string;
    email: string;
    case: string;
    past: boolean;
  }[] = [];
  for (let i = 0; i < all.length; i += 10) {
    const batch = all.slice(i, i + 10);
    const made = await Promise.all(batch.map(() => billingUserTenant('kb')));
    for (const [j, t] of made.entries()) {
      const entry = batch[j] as { kase: string; past: boolean };
      out.push({
        tenantId: t.tenantId,
        userId: t.userIds[0] as string,
        email: t.emails[0] as string,
        case: entry.kase,
        past: entry.past,
      });
    }
  }
  await usePolicy(out.map((t) => t.tenantId));
  const now = Date.now();
  for (const t of out.filter((x) => x.past)) await setCase(t.tenantId, t.case, now);
  say(`KB_TENANTS ${JSON.stringify(out)}`);
}

// ---------- sweep ----------

async function sweep(config: { waves: { tenantId: string; case: string }[][] }): Promise<void> {
  const memory = billingAdvanceMemory();
  const cursor = Date.parse((await platformApi().job_cursor_get(BILLING_ADVANCE_CURSOR)) ?? '');
  // The test clock: ten minutes per run, starting after the cursor's value.
  let t = Math.max(Date.now(), Number.isFinite(cursor) ? cursor : 0);
  let n = 0;
  const lines = commands();
  for (;;) {
    const next = await lines.next();
    const command = next.done ? 'exit' : next.value.trim();
    if (command === 'exit') return;
    if (command !== 'run') throw new Error(`unknown command "${command}"`);
    const wave = config.waves[n] ?? [];
    const now = Date.now();
    for (const w of wave) await setCase(w.tenantId, w.case, now);
    n += 1;
    t += BILLING_ADVANCE_EVERY_MS;
    const at = t;
    const result = await runBillingAdvance(FULL_BUDGET, { now: () => new Date(at), memory });
    say(
      `KB_SWEEP ${JSON.stringify({
        n,
        wave: wave.length,
        ran: result !== null,
        advanced: result?.advanced.length ?? 0,
        claimed: result?.claimed.length ?? 0,
        handled: result?.handled ?? 0,
        failed: result?.failed ?? 0,
      })}`,
    );
  }
}

// ---------- worker ----------

async function worker(): Promise<void> {
  setTransactionLimitMs(30000); // a worker's transaction limit, as `pnpm worker`
  await assertSafeDbRole('client');
  assertDispatchConfigured();
  // `billing.notice` first, so `registerServerJobs` keeps this definition (it skips a known job).
  const job = defineJob({
    name: BILLING_NOTICE_JOB,
    queue: 'interactive',
    feature: 'core',
    handler: async (ctx) => {
      await billingNoticeJob(ctx);
      say(`KB_DONE ${noticeOf(ctx.event?.payload)?.key ?? '-'}`);
    },
  });
  onEvent(BILLING_NOTICE_TOPIC, job);
  registerServerJobs();
  const handle = await startWorker({
    role: 'client',
    kind: 'worker',
    queues: ['interactive', 'automation', 'bulk', 'pdf', 'webhooks'],
    dispatch: true,
    build: null,
  });
  stopOnSignal(handle);
  say(`ready ${process.pid}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2] ?? 'worker';
  const config = JSON.parse(process.argv[3] ?? '{}');
  if (mode === 'worker') {
    await worker();
  } else {
    try {
      if (mode === 'kb1') await kb1();
      else if (mode === 'poll') await poll(config);
      else if (mode === 'seed') await seed(config);
      else if (mode === 'sweep') await sweep(config);
      else throw new Error(`unknown mode "${mode}"`);
      process.exit(0);
    } catch (error) {
      console.error(
        `billing-worker ${mode}: ${error instanceof Error ? (error.stack ?? error.message) : error}`,
      );
      process.exit(1);
    }
  }
}
