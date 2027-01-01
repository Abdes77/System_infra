// `plans.prices` and `plans.price*` (TOF2S04; docs/design/part-42.md 3.3, Q42.212): staff read the
// prices of a plan (`tenants.read`), and make one, take over today's, put one in use and stop one
// (`plans.write`). The work at Stripe is that of `../prices`; here are the input, who came first, and the
// staff's log.
//
// Two at once: every answer has a `version` of the plan and its lines, and a write names the one it was
// decided on. It is compared under the lock on the plan's row, in the transaction that writes:
// `CONFLICT`, `stale`. The lock is `for no key update`, as in `../prices/adopt.ts` and for its reason: a
// signup or a new company takes `for key share` on the plan and must pass.
//
// The log: one `platform.staff_audit` row per request that ends well, in the transaction of the change.
// No transaction is open while Stripe is asked.
import type { PlanPriceLine, PlanPrices } from '@erp/api-contract-admin';
import { type AuthDb, authDb, type PlanPrice, type SqlRunner } from '@erp/db';
import {
  type BillingMode,
  billingMode,
  checkLine,
  type LineCheck,
  priceObjectOf,
  priceView,
  stripeClient,
} from '@erp/server';
import { scrubError } from '@erp/server/adapters';
import { f } from '@erp/settings-registry';
import { tenantsOfPlan } from '../auth/plan-tenants.ts';
import { adoptPrice, makePrice, PriceError, type PriceErrorCode } from '../prices/index.ts';
import { pricesVersion } from '../row-version.ts';
import type { AdminContext } from './base.ts';
import { impl } from './base.ts';
import { conflict, existing, type Issue, PLAN_KEY, readPlan, refuse } from './plans.ts';

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
/** The currencies `@erp/money` knows, in capitals, and a whole number of 1 or more of its minor units. */
const PRICE = f.money({ min: 1 }).schema;
/** An answer waits this long for Stripe; what was not said by then is `not_answered`. */
const STRIPE_WAIT_MS = 5_000;
/** Prices asked about at the same moment: far below the requests a second Stripe allows. */
const CHECKS_AT_ONCE = 8;

// ---- what is stored ----

interface StoredLine extends PlanPrice {
  createdAt: Date;
  usedUntil: Date | null;
}
interface StoredPrices {
  saleCurrency: string | null;
  lines: StoredLine[];
  /** Of exactly this plan and these lines. */
  version: string;
}
type LineRow = {
  id: string;
  plan_key: string;
  seller: string;
  seller_name: string;
  livemode: boolean;
  currency: string;
  amount_minor: string | number;
  interval: PlanPrice['interval'];
  tax: PlanPrice['tax'];
  stripe_price_id: string | null;
  in_use: boolean;
  created_at: Date;
  used_from: Date | null;
  used_until: Date | null;
};

/** The plan's prices of both modes, the newest first; `without` leaves one line out. Null: no such plan. */
async function storedPrices(
  conn: SqlRunner,
  key: string,
  without?: string,
): Promise<StoredPrices | null> {
  const plan = await readPlan(key, conn);
  if (!plan) return null;
  const [sale] = await conn.query<{ sale_currency: string | null }>(
    'select sale_currency from platform.plans where key = $1::text',
    [key],
  );
  const rows = await conn.query<LineRow>(
    `select l.id::text as id, l.plan_key, l.seller, s.name as seller_name, l.livemode, l.currency,
            l.amount_minor, l."interval", l.tax, l.stripe_price_id, l.in_use, l.created_at,
            l.used_from, l.used_until
       from platform.plan_prices l
       join platform.sellers s on s.key = l.seller
      where l.plan_key = $1::text
      order by l.created_at desc, l.id desc`,
    [key],
  );
  const lines = rows
    .filter((r) => r.id !== without)
    .map((r) => ({
      id: r.id,
      planKey: r.plan_key,
      seller: r.seller,
      sellerName: r.seller_name,
      livemode: r.livemode,
      currency: r.currency,
      amountMinor: Number(r.amount_minor),
      interval: r.interval,
      tax: r.tax,
      stripePriceId: r.stripe_price_id,
      inUse: r.in_use,
      createdAt: r.created_at,
      usedFrom: r.used_from,
      usedUntil: r.used_until,
    }));
  return {
    saleCurrency: sale?.sale_currency ?? null,
    lines,
    version: pricesVersion(plan.version, lines),
  };
}

/** Locks the plan's row until the transaction ends, then reads its prices. */
async function lockedPrices(errors: unknown, tx: SqlRunner, key: string): Promise<StoredPrices> {
  await tx.query('select 1 from platform.plans where key = $1::text for no key update', [key]);
  const stored = await storedPrices(tx, key);
  if (!stored) refuse(errors, [{ path: 'key', code: 'unknown_plan' }]);
  return stored as StoredPrices;
}

// ---- the answer ----

/** What `work` says within the time an answer waits for Stripe, else `late`. */
export async function inTime<T>(work: Promise<T>, late: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(late), STRIPE_WAIT_MS);
  });
  try {
    return await Promise.race([work, wait]);
  } finally {
    clearTimeout(timer);
  }
}

/** Stripe's word on every line of the present mode that has a price there, by the line's id. */
async function checksOf(
  lines: readonly StoredLine[],
  mode: BillingMode | null,
): Promise<ReadonlyMap<string, LineCheck>> {
  const checks = new Map<string, LineCheck>();
  const waiting = lines.filter((l) => mode?.livemode === l.livemode && l.stripePriceId !== null);
  for (const line of waiting) checks.set(line.id, 'not_answered');
  let late = false;
  const ask = async () => {
    for (let line = waiting.shift(); line && !late; line = waiting.shift()) {
      const check = await checkLine(line);
      // The answer that waited no longer has gone out with the map as it was.
      if (!late) checks.set(line.id, check);
    }
  };
  const all = Promise.all(Array.from({ length: CHECKS_AT_ONCE }, ask)).then(() => true);
  late = !(await inTime(all, false));
  return checks;
}

type Today = Pick<PlanPrices, 'today' | 'todayProblem'>;
const NO_TODAY: Today = { today: null, todayProblem: null };
const TAXES = ['exclusive', 'inclusive'] as const;

/** True once a line of the mode was in use: from then on the lookup key is never asked again. */
const everInUse = (lines: readonly StoredLine[], mode: BillingMode): boolean =>
  lines.some((l) => l.livemode === mode.livemode && l.usedFrom !== null);

const stripeFailed = (error: unknown): boolean =>
  error instanceof stripeClient().errors.StripeError;

/** What the plan is sold at by its lookup key, as `adoptPrice` compares it with what staff saw. */
async function todayOf(key: string): Promise<Today> {
  try {
    const price = await priceObjectOf(stripeClient(), key, { fresh: true });
    if (!price) return NO_TODAY;
    const view = priceView(key, price);
    if (!view) return { today: null, todayProblem: 'not_readable' };
    return {
      today: {
        amountMinor: view.unitAmount,
        currency: view.currency.toUpperCase(),
        interval: view.interval,
        tax: TAXES.find((tax) => tax === price.tax_behavior) ?? 'unspecified',
      },
      todayProblem: null,
    };
  } catch (error) {
    if (stripeFailed(error)) return { today: null, todayProblem: 'not_answered' };
    throw error;
  }
}

const stateOf = (line: StoredLine): PlanPriceLine['state'] => {
  if (line.stripePriceId === null) return 'making';
  if (line.inUse) return 'in_use';
  return line.usedFrom === null ? 'ready' : 'stopped';
};

/**
 * How many published offers of the plan name each line, by the line's id: one version of an offer is the
 * offered one, so each counts once. An earlier version sells to nobody new.
 */
async function offersOf(conn: SqlRunner, key: string): Promise<ReadonlyMap<string, number>> {
  const rows = await conn.query<{ id: string; offers: number }>(
    `select price_id::text as id, count(*)::int as offers
       from platform.trial_offers
      where plan_key = $1::text and status = 'active' and offered and price_id is not null
      group by price_id`,
    [key],
  );
  return new Map(rows.map((row) => [row.id, row.offers]));
}

/** The prices of the plan as they are now: what `plans.prices` and every write answer. */
async function pricesOf(errors: unknown, key: string): Promise<PlanPrices> {
  const db = authDb('admin');
  const mode = billingMode();
  const stored = await storedPrices(db, key);
  if (!stored) refuse(errors, [{ path: 'key', code: 'unknown_plan' }]);
  const { saleCurrency, lines, version } = stored as StoredPrices;
  const asksToday = mode !== null && !everInUse(lines, mode);
  const [tenants, offers, checks, today] = await Promise.all([
    tenantsOfPlan(db, key),
    offersOf(db, key),
    checksOf(lines, mode),
    asksToday
      ? inTime<Today>(todayOf(key), { today: null, todayProblem: 'not_answered' })
      : NO_TODAY,
  ]);
  return {
    key,
    mode,
    saleCurrency,
    version,
    ...today,
    unnoted: tenants.unnoted,
    lines: lines.map((line) => ({
      id: line.id,
      seller: { key: line.seller, name: line.sellerName },
      livemode: line.livemode,
      currency: line.currency,
      amountMinor: line.amountMinor,
      interval: line.interval,
      tax: line.tax,
      state: stateOf(line),
      createdAt: line.createdAt.toISOString(),
      usedFrom: line.usedFrom?.toISOString() ?? null,
      usedUntil: line.usedUntil?.toISOString() ?? null,
      tenantCount: tenants.on.get(line.id) ?? 0,
      offers: offers.get(line.id) ?? 0,
      check: checks.get(line.id) ?? null,
    })),
  };
}

// ---- the writes ----

/** The errors of `../prices` that are about one field of the input. */
const OF_A_FIELD: Partial<Record<PriceErrorCode, Issue>> = {
  unknown_plan: { path: 'key', code: 'unknown_plan' },
  currency_not_supported: { path: 'currency', code: 'currency_not_supported' },
};

/**
 * Says an error of `../prices` or of Stripe as an answer: `not_answered`, the same again can end well;
 * `stripe_refused`, Stripe does not take what was asked, and will not the next time. Stripe's own words
 * go to the log of the server only. Any other error is thrown as it is.
 */
function refuseFor(errors: unknown, key: string, error: unknown): never {
  if (error instanceof PriceError) {
    const issue = OF_A_FIELD[error.code];
    if (issue) refuse(errors, [issue]);
    conflict(errors, error.code);
  }
  if (stripeFailed(error)) {
    console.error(`plans: Stripe failed for a price of the plan ${key}`, scrubError(error));
    const refused = error instanceof stripeClient().errors.StripeInvalidRequestError;
    conflict(errors, refused ? 'stripe_refused' : 'not_answered');
  }
  throw error;
}

/** The line in use where this one would be: of its seller, mode, currency and interval. */
function inUseBeside(lines: readonly StoredLine[], line: PlanPrice) {
  const found = lines.find(
    (l) =>
      l.inUse &&
      l.seller === line.seller &&
      l.livemode === line.livemode &&
      l.currency === line.currency &&
      l.interval === line.interval,
  );
  return found ? { lineId: found.id, amountMinor: found.amountMinor, tax: found.tax } : null;
}
type InUse = ReturnType<typeof inUseBeside>;

/** The row of the staff's log, in the transaction of the change. */
const log = (
  audit: AdminContext['audit'],
  tx: SqlRunner,
  line: PlanPrice,
  change: { before: InUse; after: InUse; repeated?: true; changed?: false },
): Promise<void> =>
  audit.record(tx, {
    target: `plan:${line.planKey}`,
    detail: {
      lineId: line.id,
      amountMinor: line.amountMinor,
      currency: line.currency,
      interval: line.interval,
      tax: line.tax,
      livemode: line.livemode,
      ...change,
    },
  });

/** The mode of this server; without a key nothing is written. */
function modeOrRefuse(errors: unknown): BillingMode {
  const mode = billingMode();
  if (!mode) conflict(errors, 'payments_not_set_up');
  return mode;
}

const keyIssues = (key: string): Issue[] =>
  PLAN_KEY.test(key) ? [] : [{ path: 'key', code: 'invalid_key' }];
const idIssues = (id: string): Issue[] =>
  UUID.test(id) ? [] : [{ path: 'id', code: 'invalid_id' }];
function priceIssues(amount: number, currency: string): Issue[] {
  const wrong = new Set(
    PRICE.safeParse({ amount, currency }).error?.issues.map((issue) => issue.path[0]),
  );
  return [
    ...(wrong.has('currency') ? [{ path: 'currency', code: 'unknown_currency' }] : []),
    ...(wrong.has('amount') ? [{ path: 'amountMinor', code: 'out_of_range' }] : []),
  ];
}

export const plansPrices = impl.plans.prices.handler(async ({ input, errors }) => {
  refuse(errors, keyIssues(input.key));
  return pricesOf(errors, input.key);
});

/**
 * The staff's database as `makePrice` gets it: each of its transactions first locks the plan and, while
 * the line is not there, compares the version. So the line is written only on the prices staff saw, and
 * of two with one version the second waits, then finds the first one's line and is `stale`, before
 * Stripe is asked. Once the line is there nothing is compared: to go on with it puts nothing in use.
 */
function onlyOn(errors: unknown, input: { key: string; id: string; version: string }): AuthDb {
  const db = authDb('admin');
  return {
    query: (text, params) => db.query(text, params),
    transaction: (fn) =>
      db.transaction(async (tx) => {
        const { lines, version } = await lockedPrices(errors, tx, input.key);
        if (version !== input.version && !lines.some((line) => line.id === input.id)) {
          conflict(errors, 'stale');
        }
        return fn(tx);
      }),
  };
}

export const plansPriceMake = impl.plans.priceMake.handler(async ({ input, context, errors }) => {
  const { key, expectedVersion, ...terms } = input;
  const id = input.id.toLowerCase();
  refuse(errors, [
    ...keyIssues(key),
    ...idIssues(id),
    ...priceIssues(input.amountMinor, input.currency),
  ]);
  try {
    await makePrice(
      onlyOn(errors, { key, id, version: expectedVersion }),
      stripeClient(),
      { ...terms, id, planKey: key },
      {
        staffId: context.staff.staffId,
        written: async (tx, line, repeated) => {
          const stored = await storedPrices(tx, key);
          const inUse = inUseBeside(stored?.lines ?? [], line);
          await log(context.audit, tx, line, {
            before: inUse,
            after: inUse,
            ...(repeated ? { repeated } : {}),
          });
        },
      },
    );
  } catch (error) {
    refuseFor(errors, key, error);
  }
  return pricesOf(errors, key);
});

export const plansPriceAdopt = impl.plans.priceAdopt.handler(async ({ input, context, errors }) => {
  const { key, seen, expectedVersion } = input;
  refuse(errors, keyIssues(key));
  const db = authDb('admin');
  try {
    await adoptPrice(db, stripeClient(), key, seen, {
      staffId: context.staff.staffId,
      // Under the lock on the plan; the line is there by now, so what staff saw is the prices without it.
      written: async (tx, line) => {
        const before = await storedPrices(tx, key, line.id);
        if (before?.version !== expectedVersion) conflict(errors, 'stale');
        const after = { lineId: line.id, amountMinor: line.amountMinor, tax: line.tax };
        await log(context.audit, tx, line, { before: null, after });
      },
    });
  } catch (error) {
    // Somebody else took it over since: to whoever looks at the prices of before, that is `stale`.
    if (error instanceof PriceError && error.code === 'taken_over') {
      const now = await storedPrices(db, key);
      if (now?.version !== expectedVersion) conflict(errors, 'stale');
    }
    refuseFor(errors, key, error);
  }
  return pricesOf(errors, key);
});

/** The line of the plan, in the mode of this server; refused otherwise. */
async function lineToMove(
  errors: unknown,
  input: { key: string; id: string },
): Promise<{ line: StoredLine; lines: StoredLine[]; mode: BillingMode }> {
  const id = input.id.toLowerCase();
  refuse(errors, [...keyIssues(input.key), ...idIssues(id)]);
  await existing(errors, input.key);
  const mode = modeOrRefuse(errors);
  const lines = (await storedPrices(authDb('admin'), input.key))?.lines ?? [];
  const line = lines.find((l) => l.id === id);
  if (!line) refuse(errors, [{ path: 'id', code: 'unknown_price' }]);
  if (line?.livemode !== mode.livemode) conflict(errors, 'other_mode');
  return { line: line as StoredLine, lines, mode };
}

/** Puts the line in or out of use, on the prices staff saw, with its row in the log. */
async function moveLine(
  errors: unknown,
  audit: AdminContext['audit'],
  line: StoredLine,
  expectedVersion: string,
  move: 'plan_price_use' | 'plan_price_stop',
): Promise<void> {
  await authDb('admin').transaction(async (tx) => {
    const now = await lockedPrices(errors, tx, line.planKey);
    if (now.version !== expectedVersion) conflict(errors, 'stale');
    await tx.query(`select id from platform_api.${move}($1::uuid)`, [line.id]);
    const then = await storedPrices(tx, line.planKey);
    const [before, after] = [
      inUseBeside(now.lines, line),
      inUseBeside(then?.lines ?? [], line),
    ] as const;
    // In use already, or not in use: the request ended well and changed nothing, and the row says so.
    const same = before?.lineId === after?.lineId;
    await log(audit, tx, line, { before, after, ...(same ? { changed: false } : {}) });
  });
}

export const plansPriceUse = impl.plans.priceUse.handler(async ({ input, context, errors }) => {
  const { line, lines, mode } = await lineToMove(errors, input);
  if (line.stripePriceId === null) conflict(errors, 'not_ready');
  const check = await checkLine(line);
  if (check !== 'ok') conflict(errors, check === 'not_answered' ? 'not_answered' : 'price_differs');
  // Whoever began at today's price would otherwise be asked for the new one. Once a line was in use this
  // is over for good, so it holds under the lock too.
  if (!everInUse(lines, mode)) {
    let today: Awaited<ReturnType<typeof priceObjectOf>> = null;
    try {
      today = await priceObjectOf(stripeClient(), line.planKey, { fresh: true });
    } catch (error) {
      refuseFor(errors, line.planKey, error);
    }
    if (today) conflict(errors, 'take_over_first');
  }
  await moveLine(errors, context.audit, line, input.expectedVersion, 'plan_price_use');
  return pricesOf(errors, line.planKey);
});

export const plansPriceStop = impl.plans.priceStop.handler(async ({ input, context, errors }) => {
  const { line } = await lineToMove(errors, input);
  await moveLine(errors, context.audit, line, input.expectedVersion, 'plan_price_stop');
  return pricesOf(errors, line.planKey);
});
