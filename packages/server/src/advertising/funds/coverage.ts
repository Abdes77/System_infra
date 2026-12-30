/**
 * How many days of a month the tenant's money covers, for lead finding (track TADY, Q41.529). The
 * definition is contract section 17.3; `coveredDays` holds its rules, `paidDays` reads the rows.
 */
import { dayOf, daysIn, monthOf } from './amounts.ts';
import type { Reader } from './book.ts';
import type { ChargeRow } from './charges.ts';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

type Charge = Pick<
  ChargeRow,
  'purpose' | 'state' | 'period' | 'throughMonth' | 'createdAt' | 'paidAt'
>;

/** What decides which days are paid. */
interface Facts {
  isStopped: boolean;
  /** The UTC day staff first put money in; null when what they put in is not above 0. */
  adjustedOn: string | null;
  /** Every charge of the tenant, in the order made. */
  charges: Charge[];
}

/** The days of the month from `day` (`YYYY-MM-DD`) on, that day included. */
function daysFrom(day: string, month: string): number {
  const paidIn = day.slice(0, 7);
  if (paidIn > month) return 0;
  return paidIn < month ? daysIn(month) : daysIn(month) - Number(day.slice(8)) + 1;
}

/** Whether the charge pays for the month; a raise pays for none, it only makes one dearer. */
export function covers(
  { purpose, period, throughMonth }: Pick<ChargeRow, 'purpose' | 'period' | 'throughMonth'>,
  month: string,
): boolean {
  if (purpose === 'renewal') return throughMonth === month;
  return purpose === 'first' && period.slice(0, 7) <= month && month <= throughMonth;
}

function coveredDays({ isStopped, adjustedOn, charges }: Facts, month: string, now: Date): number {
  if (isStopped) return 0;
  if (charges.length === 0) {
    return adjustedOn !== null && month === monthOf(now) ? daysFrom(adjustedOn, month) : 0;
  }
  // The present order begins with the newest `first`, paid or not.
  const newest = charges.findLastIndex(({ purpose }) => purpose === 'first');
  const begun = charges[newest]?.createdAt;
  if (!begun) return 0;
  const counts = ({ purpose, state }: Charge, i: number, paidAt: Date): boolean =>
    i >= newest
      ? // A void renewal's money is in what is left, and makes the next renewal cheaper.
        !(purpose === 'renewal' && state === 'void')
      : // It came after the newest `first` was made, so it went into the present order.
        purpose === 'first' && state === 'void' && paidAt >= begun;
  const days = charges.map((charge, i) => {
    const { paidAt } = charge;
    const isPaidFor = paidAt !== null && covers(charge, month) && counts(charge, i, paidAt);
    return isPaidFor ? daysFrom(dayOf(paidAt), month) : 0;
  });
  return Math.max(...days);
}

// One statement, so that all of it is of one moment. A tenant without a charge has one row.
const FACTS = `select f.stopped_at is not null as "isStopped", a.day as "adjustedOn",
    c.purpose, c.state, c.period, c.through_month as "throughMonth",
    c.created_at as "createdAt", c.paid_at as "paidAt"
  from (select $1::uuid as tenant_id) t
  left join tenant.ads_funding f on f.tenant_id = t.tenant_id
  left join tenant.ads_charges c on c.tenant_id = t.tenant_id
  left join lateral (
    select case when sum(media_minor) > 0 then
        min(coalesce(day, (created_at at time zone 'UTC')::date)) filter (where media_minor > 0)
      end::text as day
    from tenant.ads_funds where tenant_id = t.tenant_id and kind = 'adjusted') a on c.id is null
  order by c.created_at, c.id`;

/**
 * How many of the month's days (UTC, `YYYY-MM`) the money covers, from the day it was there to the
 * end of the month, both included; `of` is the number of days of the month. It locks nothing: a
 * caller that decides by it holds `ads_funding` (`lockFunding`).
 */
export async function paidDays(
  tx: Reader,
  month: string,
  now: Date = new Date(),
): Promise<{ days: number; of: number }> {
  if (!MONTH.test(month)) throw new RangeError('advertising funds: the month is no YYYY-MM');
  const rows = await tx.query(FACTS, [tx.tenantId]);
  const facts: Facts = {
    isStopped: rows[0]?.isStopped === true,
    adjustedOn: (rows[0]?.adjustedOn as string | null | undefined) ?? null,
    charges: rows.filter(({ purpose }) => purpose !== null) as unknown as Charge[],
  };
  return { days: coveredDays(facts, month, now), of: daysIn(month) };
}
