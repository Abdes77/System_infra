// Taking over the price a plan is sold at today, by its lookup key, as the plan's first line
// (TOF2S03b; docs/design/part-42.md 3.3). The next customer pays what the last one did: the line is
// written only when it says exactly what the Stripe price says. At Stripe nothing is changed, and the
// lookup key stays where it is: the subscriptions of today are recognised by it.
import { type AuthDb, type PlanPrice, platformApiIn } from '@erp/db';
import { newId } from '@erp/db/id';
import { reportableError, throttledReport } from '@erp/jobs';
import {
  compareWithLine,
  priceObjectOf,
  priceView,
  reportError,
  type StripeClient,
} from '@erp/server';
import { scrubError } from '@erp/server/adapters';
import {
  addLine,
  modeNow,
  PriceError,
  type PriceToMake,
  planNamed,
  readPrice,
  readyLine,
  type WriteLine,
} from './make.ts';

/** The price as staff saw it before they said yes. */
export interface SeenPrice {
  /** In the minor units of `@erp/money`. */
  amountMinor: number;
  currency: string;
  interval: 'month' | 'year';
}

const TAXES = ['exclusive', 'inclusive'] as const;

/** What the plan is sold at now, asked of Stripe at this moment: its id, and the line that says it. */
async function soldNow(stripe: StripeClient, planKey: string, seen: SeenPrice) {
  const found = await priceObjectOf(stripe, planKey, { fresh: true });
  const price = found && (await readPrice(stripe, found.id));
  const view = priceView(planKey, price);
  // A line cannot say a price of nothing.
  if (!price || !view || view.unitAmount < 1) throw new PriceError('no_price');
  const currency = view.currency.toUpperCase();
  if (
    view.unitAmount !== seen.amountMinor ||
    currency !== seen.currency.toUpperCase() ||
    view.interval !== seen.interval
  ) {
    throw new PriceError('seen_differs');
  }
  const tax = TAXES.find((t) => t === price.tax_behavior);
  if (!tax) throw new PriceError('tax_unspecified');
  // Made for a line of ours that was not finished: it is that line's.
  if (price.metadata?.planPriceId) throw new PriceError('price_exists');
  const line: PriceToMake = {
    id: newId(),
    planKey,
    currency,
    amountMinor: view.unitAmount,
    interval: view.interval,
    tax,
  };
  return { price, line };
}

const HOLD_STARTED = 'select platform_api.plan_price_hold_started($1::uuid)';
/** Another line of the plan that was ever in use in this mode. */
const OTHER_USED = `select 1 from platform.plan_prices
  where plan_key = $1::text and livemode = $2::bool and id <> $3::uuid and used_from is not null
  limit 1`;

/**
 * Gives the line once more to the signups that began at its price, now that the takeover is there. A
 * signup written in a transaction that was still open while the takeover's ran was not seen by it, and
 * committed without a line; the function takes only signups that have none. The takeover has happened:
 * nothing here is thrown. A line taken out of use since then gives nothing. Nor is anything given once
 * another line of the plan was put in use: a signup without a line may have been shown that one, and it
 * asks for its price itself. The plan's row is locked as in the takeover, so that no line is put in use
 * while this looks. Each of these two ends is one line in the server's log and no error, so that somebody
 * can find out that signups of that moment may be without a line. Any other failure is logged and
 * reported. Each of these lines has the plan's key and the line's id only.
 */
async function holdStartedSince(db: AuthDb, line: PlanPrice): Promise<void> {
  const gaveNothing = (why: string) =>
    console.error(
      `prices: the plan ${line.planKey} was taken over, and its line ${line.id} was not given to signups written meanwhile: ${why}`,
    );
  try {
    const otherUsed = await db.transaction(async (tx) => {
      await planNamed(tx, line.planKey, true);
      const other = await tx.query(OTHER_USED, [line.planKey, line.livemode, line.id]);
      if (other.length > 0) return true;
      await tx.query(HOLD_STARTED, [line.id]);
      return false;
    });
    if (otherUsed) gaveNothing('another line of the plan was put in use since');
  } catch (error) {
    if (error instanceof Error && error.message === 'PRICE_NOT_IN_USE') {
      gaveNothing('it is no longer in use');
      return;
    }
    const message = `prices: the plan ${line.planKey} was taken over, and the signups written meanwhile were not given its line ${line.id}`;
    console.error(message, scrubError(error));
    throttledReport(reportError, `prices.adopt:${line.id}`, reportableError(error, message), {
      requestId: 'prices.adopt',
    });
  }
}

/**
 * Takes the price over: the line, without a creator, in use, and given to every signup and trial that
 * began at it, in one transaction. Refused once a line of the plan was ever in use in this mode; one
 * that was only made is no hindrance and stays as it is. A price a line cannot say in full (by use, in a
 * second currency, with a part of our smallest unit) is `price_differs`. After that transaction the
 * signups are looked through a second time (`holdStartedSince`); one that commits later still is
 * without a line, and whoever wrote it asks for the price again.
 *
 * The plan's row is locked `for no key update`, never `for update`: the foreign key of a signup or a
 * company takes `for key share` on it and must pass. `provision_tenant` locks the signup's row and
 * then writes the company; the takeover holds the plan and then waits for that signup's row
 * (`plan_price_hold_started`). With `for update` each would wait for the other.
 */
export async function adoptPrice(
  db: AuthDb,
  stripe: StripeClient,
  planKey: string,
  seen: SeenPrice,
  by: WriteLine,
): Promise<PlanPrice> {
  const livemode = modeNow();
  const refuseTaken = async (tx: Parameters<typeof platformApiIn>[0]) => {
    const { everInUse } = await platformApiIn(tx).plan_prices_in_use(planKey, livemode);
    if (everInUse) throw new PriceError('taken_over');
  };
  await planNamed(db, planKey);
  await refuseTaken(db);
  const sold = await soldNow(stripe, planKey, seen);
  const taken = await db.transaction(async (tx) => {
    await planNamed(tx, planKey, true);
    // Again, under the lock: of two at once the second sees the line of the first.
    await refuseTaken(tx);
    const added = await addLine(tx, sold.line, livemode, null);
    if (compareWithLine(added, sold.price) !== 'ok') throw new PriceError('price_differs');
    await readyLine(tx, added.id, sold.price.id);
    await tx.query('select id from platform_api.plan_price_use($1::uuid)', [added.id]);
    await tx.query(HOLD_STARTED, [added.id]);
    const line = await platformApiIn(tx).plan_price_get(added.id);
    if (!line) throw new Error(`prices: the line ${added.id} is not there`);
    await by.written?.(tx, line, false);
    return line;
  });
  await holdStartedSince(db, taken);
  return taken;
}
