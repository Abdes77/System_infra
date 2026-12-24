// TADYS14a: the worker process of `node tools/kpi/ads-funds.mjs`, always started as
//   node --import tsx tools/kpi/ads-funds-worker.ts <stand-in url> [--die-at <point> --after <n> --from <ms>]
// with the connection URLs of the measure's own database (never through the `tsx` command, whose
// wrapper would take the SIGKILL). It runs the product's own functions and decides nothing.
//
// stdin: one command per line, `{ id, op, now, ... }` (`OPS`); many run at the same time. stdout:
//   `READY`                          it takes commands
//   `ANSWER {id, value | error}`     a command ended
//   `ALARM {code, invoiceId}`        the product raised an alarm
//   `FOREIGN <invoice id>`           a history adds a line to this invoice
//   `AT {point, id, tenantId}`       with `--die-at`: a command stands at the point for the n+1st
//        time any did since `--from`, and never goes on. The measure then kills the process with SIGKILL, so the
//        product died there and everything else that ran dies wherever it was.
// The point is taken from the command line and given to the product as `deps.at`; no product code
// knows of it. The sample in the tests runs `createFundsWorker` in its own process, with an error
// in the place of the kill.
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import type Stripe from 'stripe';
import { newId } from '../../packages/db/src/id.ts';
import {
  type Actor,
  getTenantDb,
  setTransactionLimitMs,
  type TenantDb,
} from '../../packages/db/src/index.ts';
import { createTestTenant, grantTenantFeature } from '../../packages/db/src/testing.ts';
import { lockFunding, saveFunding } from '../../packages/server/src/advertising/funds/book.ts';
import { unpaidCharges } from '../../packages/server/src/advertising/funds/charges.ts';
import {
  FUNDS_FEATURE,
  type FundsDeps,
  type FundsPoint,
} from '../../packages/server/src/advertising/funds/deps.ts';
import {
  setBudget,
  setFeeOverride,
  setFundsAlarm,
  stopFunds,
} from '../../packages/server/src/advertising/funds/index.ts';
import { runFunds } from '../../packages/server/src/advertising/funds/job.ts';
import { bookSpend } from '../../packages/server/src/advertising/funds/spend.ts';
import {
  createAuth,
  findOrCreateUser,
  provisionOrganization,
} from '../../packages/server/src/auth/index.ts';
import { createStripeClient } from '../../packages/server/src/billing/index.ts';
import { testApp } from '../../packages/server/src/testing.ts';
import {
  change,
  jobContext,
  SWEDEN,
  setCustomer,
} from '../../packages/server/test/advertising/funds/support.ts';
import { APP_HOST, seedPlan, unique } from '../../packages/server/test/request-path/support.ts';

export const CURRENCY = 'EUR';
/** The one advertising account of a tenant. */
const ACCOUNT = 'act_1';

export interface Member {
  tenantId: string;
  userId: string;
  customer: string;
}

/** What happens to the draft of an ask while it is made. */
export type Trouble =
  /** Somebody deletes the draft at Stripe, or adds a line of their own to it. */
  | { kind: 'deleted' | 'line' }
  /** The customer gets credit that covers all of the invoice but so many minor units. */
  | { kind: 'credit'; shortMinor: number };

export interface AskInput extends Member {
  /** Each is asked for while the charge of the one before it is under way. */
  budgets: number[];
  /** Where the first ask stands while the next ones run. */
  hold: 'opened' | 'paid' | null;
  trouble: Trouble | null;
  /**
   * The job runs while the first ask stands here (of several asks: at `hold`). From `claimed` on
   * both run at once.
   */
  beside: FundsPoint | null;
}
export interface AskAnswer {
  /** Whether the first ask stood at `hold` while the others ran to their end. */
  held: boolean;
  /** Whether the job ran while the first ask stood. */
  beside: boolean;
  /** The draft that was deleted or changed. */
  spoiled: { chargeId: string; invoiceId: string } | null;
}

export interface Arm {
  point: FundsPoint;
  /** How often the point is passed before. */
  after: number;
  /** Not before this time of the measure's clock (ms). */
  from: number;
}

export interface FundsWorkerOptions {
  stripeUrl: string;
  webhookSecret?: string;
  arm?: Arm | null;
  /** Called once, when a command stands at the armed point. What it returns is awaited there. */
  onPoint?(at: { point: FundsPoint; id: number; tenantId: string }): Promise<never>;
  /** Called before a line of somebody else is added to a draft. */
  onForeignLine?(invoiceId: string): void;
  /** In the sample nothing kills the process: whatever still runs ends at its next point. */
  isDead?(): boolean;
}

type Command = { id: number; op: string; now: number } & Record<string, unknown>;

const noPoint = (): Promise<never> => new Promise(() => {});

/** Stops `first` at the point it names; `reached` ends when it is there, or was never there. */
function holdAt(point: FundsPoint | null) {
  let arrive = (_: boolean) => {};
  let go = () => {};
  const reached = new Promise<boolean>((resolve) => {
    arrive = resolve;
  });
  const released = new Promise<void>((resolve) => {
    go = resolve;
  });
  let isPassed = false;
  return {
    reached,
    go: () => go(),
    /** The held call ended without having been there. */
    end: () => arrive(false),
    async at(now: FundsPoint) {
      if (now !== point || isPassed) return;
      isPassed = true;
      arrive(true);
      await released;
    },
  };
}

/** The product with the stand-in as its Stripe: `run` does one command. */
export function createFundsWorker({
  stripeUrl,
  webhookSecret,
  arm = null,
  onPoint = noPoint,
  onForeignLine = () => {},
  isDead = () => false,
}: FundsWorkerOptions) {
  const stripe = createStripeClient({ mockUrl: stripeUrl });
  let clock = Date.now();
  let passed = 0;
  let isArmed = arm !== null;

  /** `id` 0: an event, whose command the product does not know. */
  async function passPoint(point: FundsPoint, id: number, tenantId: string): Promise<void> {
    if (isDead()) throw new Error('the worker is dead');
    if (!isArmed || point !== arm?.point || clock < arm.from) return;
    passed += 1;
    if (passed <= arm.after) return;
    isArmed = false;
    await onPoint({ point, id, tenantId });
  }
  const depsOf = (id: number, tenantId: string, before?: FundsDeps['at']): FundsDeps => ({
    stripe,
    ...(webhookSecret && { webhookSecret }),
    now: () => new Date(clock),
    at: async (point) => {
      await before?.(point);
      await passPoint(point, id, tenantId);
    },
  });

  // Events reach the whole app, as Stripe sends them.
  let app: ReturnType<typeof testApp> | null = null;
  let planKey: Promise<string> | null = null;

  const actorOf = ({ userId }: Member): Actor => ({ userId, staffId: null, requestId: newId() });

  async function setUp(feeBp: number): Promise<Member> {
    planKey ??= seedPlan(['core']);
    const { tenantId, host } = await createTestTenant({ planKey: await planKey });
    const userId = await findOrCreateUser(`${unique('kadfunds')}@example.test`);
    await provisionOrganization(tenantId, 'Funds measure', userId, undefined, host);
    const customer = (await stripe.customers.create({ address: SWEDEN })).id;
    await setCustomer(tenantId, customer);
    await grantTenantFeature(tenantId, FUNDS_FEATURE);
    const saved = await fetch(`${stripeUrl}/mock/customers/${customer}/cards`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    if (!saved.ok) throw new Error(`the stand-in saved no card: ${saved.status}`);
    const db = getTenantDb(tenantId);
    const staff = { userId: null, staffId: newId(), requestId: newId() };
    await setFeeOverride(db, staff, feeBp);
    await change(db, async (tx) => {
      await lockFunding(tx);
      await saveFunding(tx, { currency: CURRENCY });
    });
    return { tenantId, userId, customer };
  }

  /** Does what the history says to the draft, once, at the point where it fits. */
  function troubleAt(db: TenantDb, { customer, trouble }: AskInput, answer: AskAnswer) {
    let isDone = trouble === null;
    return async (point: FundsPoint): Promise<void> => {
      if (isDone || !trouble) return;
      if (point !== (trouble.kind === 'credit' ? 'line_fee' : 'stored')) return;
      isDone = true;
      const [charge] = await db.read((tx) => unpaidCharges(tx));
      const invoiceId = charge?.stripeInvoiceId;
      // Another try has finished it: there is no draft to spoil, and the verdict says what came of it.
      if (!charge || !invoiceId) return;
      if (trouble.kind === 'credit') {
        const invoice = await stripe.invoices.retrieve(invoiceId);
        const { balance } = (await stripe.customers.retrieve(customer)) as Stripe.Customer;
        await stripe.customers.createBalanceTransaction(customer, {
          amount: trouble.shortMinor - invoice.total - balance,
          currency: CURRENCY.toLowerCase(),
        });
        return;
      }
      if (trouble.kind === 'deleted') await stripe.invoices.del(invoiceId);
      else {
        onForeignLine(invoiceId);
        await stripe.invoiceItems.create({
          customer,
          invoice: invoiceId,
          amount: 700,
          currency: CURRENCY.toLowerCase(),
          description: 'Added by hand',
        });
      }
      answer.spoiled = { chargeId: charge.id, invoiceId };
    };
  }

  async function ask(id: number, input: AskInput): Promise<AskAnswer> {
    const db = getTenantDb(input.tenantId);
    const answer: AskAnswer = { held: false, beside: false, spoiled: null };
    const spoil = troubleAt(db, input, answer);
    const [budget, ...later] = input.budgets;
    const set = async (budgetMinor: number, at?: FundsDeps['at']) => {
      const deps = depsOf(id, input.tenantId, at);
      const result = await setBudget(db, actorOf(input), { budgetMinor, currency: CURRENCY }, deps);
      if (!result.ok) throw new Error(`setBudget: ${result.reason}`);
    };
    /**
     * The budgets from `i` on, each while the one before it is held: the first at `hold`, the next
     * where it has just voided the charge before its own.
     */
    async function askLater(i: number): Promise<void> {
      const next = later[i];
      if (next === undefined) return;
      const hold = holdAt(i + 1 < later.length ? 'void_marked' : null);
      const running = set(next, hold.at).finally(hold.end);
      running.catch(() => {});
      if (i + 1 < later.length) await hold.reached;
      try {
        await askLater(i + 1);
      } finally {
        hold.go();
      }
      await running;
    }
    if (budget === undefined) throw new Error('ask: no budget');
    const hold = holdAt(later.length > 0 ? input.hold : input.beside);
    const running = set(budget, async (point) => {
      await spoil(point);
      await hold.at(point);
    }).finally(hold.end);
    running.catch(() => {});
    const isHeld = (later.length > 0 || input.beside !== null) && (await hold.reached);
    try {
      if (isHeld && input.beside) {
        const running = job(id, input);
        // Claimed and nothing made yet: both go on at once, and both look for the draft.
        if (later.length === 0 && input.beside === 'claimed') hold.go();
        await running;
        answer.beside = true;
      }
      await askLater(0);
      answer.held = isHeld && later.length > 0;
    } finally {
      hold.go();
    }
    await running;
    return answer;
  }

  /** The job for the tenant, with its continuations, as the runner starts them. */
  async function job(id: number, { tenantId }: Member): Promise<{ runs: number }> {
    const db = getTenantDb(tenantId);
    for (let runs = 1; runs <= 50; runs += 1) {
      if (!(await runFunds(jobContext(db), depsOf(id, tenantId)))) return { runs };
    }
    throw new Error('the job never ends');
  }

  /** Books this share of what is left as the spending of a day; answers the amount. */
  async function spend({ tenantId, day, share }: Member & { day: string; share: number }) {
    const db = getTenantDb(tenantId);
    const spendMinor = await change(db, async (tx) => {
      const [row] = await tx.query<{ left: string }>(
        `select coalesce(sum(media_minor), 0)::text as "left" from tenant.ads_funds
          where tenant_id = $1::uuid`,
        [tenantId],
      );
      const minor = Math.max(0, Math.floor(Number(row?.left) * share));
      await bookSpend(tx, { accountId: ACCOUNT, day, spendMinor: minor, currency: CURRENCY });
      return minor;
    });
    return { spendMinor };
  }

  async function deliver({ payload, headers }: { payload: string; headers: HeadersInit }) {
    const url = `https://${APP_HOST}/api/auth/stripe/webhook`;
    app ??= testApp({ auth: createAuth({ billing: depsOf(0, '') }) });
    const res = await app.fetch(new Request(url, { method: 'POST', headers, body: payload }));
    return { status: res.status };
  }

  return {
    async run(command: Command): Promise<unknown> {
      const { id, op, now } = command;
      clock = now;
      const input = command as unknown as Member;
      switch (op) {
        case 'setUp':
          return setUp(command.feeBp as number);
        case 'ask':
          return ask(id, command as unknown as AskInput);
        case 'job':
          return job(id, input);
        case 'stop':
          return stopFunds(
            getTenantDb(input.tenantId),
            actorOf(input),
            { refundNow: command.refundNow === true },
            depsOf(id, input.tenantId),
          );
        case 'spend':
          return spend(command as never);
        case 'event':
          return deliver(command as never);
        default:
          throw new Error(`unknown command ${op}`);
      }
    },
  };
}

function argOf(name: string): string | undefined {
  const at = process.argv.indexOf(name);
  return at < 0 ? undefined : process.argv[at + 1];
}

async function main(): Promise<void> {
  const stripeUrl = process.argv[2];
  if (!stripeUrl) throw new Error('usage: ads-funds-worker.ts <stand-in url> [--die-at <point>]');
  setTransactionLimitMs(30_000); // a worker's transaction limit, as `pnpm worker`
  const point = argOf('--die-at') as FundsPoint | undefined;
  const say = (line: string) => process.stdout.write(`${line}\n`);
  const worker = createFundsWorker({
    stripeUrl,
    arm: point
      ? { point, after: Number(argOf('--after') ?? 0), from: Number(argOf('--from') ?? 0) }
      : null,
    onPoint(at) {
      say(`AT ${JSON.stringify(at)}`);
      return noPoint();
    },
    onForeignLine: (invoiceId) => say(`FOREIGN ${invoiceId}`),
  });
  setFundsAlarm(({ code, invoiceId }) => say(`ALARM ${JSON.stringify({ code, invoiceId })}`));
  say('READY');
  for await (const line of createInterface({ input: process.stdin })) {
    const command = JSON.parse(line) as Command;
    void worker.run(command).then(
      (value) => say(`ANSWER ${JSON.stringify({ id: command.id, value: value ?? null })}`),
      (error) => {
        const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
        say(`ANSWER ${JSON.stringify({ id: command.id, error: text })}`);
      },
    );
  }
  // The measure closed stdin, or died: nothing of it may stay.
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
