/**
 * How long the feature key has been away (track TADY, Q41.518), and the end of collection that
 * follows from it: money we can no longer spend for a tenant is not kept for ever.
 *
 * The ledger remembers when the key went and when it came back, by rows of 0 that change no total:
 * `key_off:<time>` and `key_on:<time>`. The time is in the key, by the clock of this track, since
 * `created_at` is that of the database.
 */
import type { TenantDb, TenantWriteTx } from '@erp/db';
import { DAY_MS } from './amounts.ts';
import {
  bookEntry,
  type FundingRow,
  ledgerOf,
  lockFunding,
  type Reader,
  readFunding,
} from './book.ts';
import { changeFunds, type FundsDeps, fundsActor, fundsOn } from './deps.ts';
import { windDown } from './stop.ts';

/** A key that is away for so long without a break ends collection. */
const KEY_OFF_DAYS = 7;

type MarkerNote = 'key_off' | 'key_on';

interface Marker {
  note: MarkerNote;
  at: Date;
}

// Staff can write any note, so a marker is known by its key. Two of the same moment: the later row.
const NEWEST = `select split_part(source_key, ':', 1) as "note",
    substr(source_key, strpos(source_key, ':') + 1) collate "C" as "at"
  from tenant.ads_funds
  where tenant_id = $1::uuid and kind = 'adjusted'
    and split_part(source_key, ':', 1) in ('key_off', 'key_on')
  order by "at" desc, id desc limit 1`;

async function newestMarker(db: Reader): Promise<Marker | null> {
  const [row] = await db.query<{ note: MarkerNote; at: string }>(NEWEST, [db.tenantId]);
  return row ? { note: row.note, at: new Date(row.at) } : null;
}

/** Books a marker of this moment, in the currency of the tenant's money; without one there is none. */
async function bookMarker(
  tx: TenantWriteTx,
  note: MarkerNote,
  { currency }: FundingRow,
  now: Date,
): Promise<void> {
  const inCurrency = (await ledgerOf(tx)).currency ?? currency;
  if (inCurrency === null) return;
  await bookEntry(tx, {
    sourceKey: `${note}:${now.toISOString()}`,
    kind: 'adjusted',
    mediaMinor: 0,
    feeMinor: 0,
    taxMinor: 0,
    currency: inCurrency,
    accountId: null,
    day: null,
    chargeId: null,
    note,
  });
}

/** With the key: remembers that it is back, once, when it was away. */
export async function noteKeyOn(db: TenantDb, clock: () => Date): Promise<void> {
  if ((await db.read(newestMarker))?.note !== 'key_off') return;
  await changeFunds(db, fundsActor(), {
    action: 'advertising.funds.key_on_noted',
    apply: async (tx) => {
      const funding = await lockFunding(tx);
      if ((await newestMarker(tx))?.note === 'key_off') {
        await bookMarker(tx, 'key_on', funding, clock());
      }
    },
  });
}

/** What the absence of the key asks for now; null: nothing. */
function stepOf(
  { renew, agreedAt }: FundingRow,
  newest: Marker | null,
  now: Date,
): 'note' | 'end' | null {
  // Collection has ended already, and what is left has its day.
  if (!renew) return null;
  if (newest?.note !== 'key_off') return 'note';
  // An order given since then shows that the key was back, also when no run saw it.
  const since = Math.max(newest.at.getTime(), agreedAt?.getTime() ?? 0);
  return now.getTime() - since >= KEY_OFF_DAYS * DAY_MS ? 'end' : null;
}

/**
 * Without the key: remembers since when, and ends collection once it has been away for 7 days, as a
 * person's stop does. True when it ended now; the caller then settles the voids with Stripe.
 */
export async function endAfterKeyOff(
  db: TenantDb,
  clock: () => Date,
  deps: FundsDeps,
): Promise<boolean> {
  const step = await db.read(async (tx) => {
    const funding = await readFunding(tx);
    return funding && stepOf(funding, await newestMarker(tx), clock());
  });
  // Asked again, since what the run did before this may have taken a while.
  if (!step || (await fundsOn(db.tenantId, deps))) return false;

  // Decided again under the lock: a new order or another worker may have come first.
  const isStill = async (tx: TenantWriteTx, funding: FundingRow, now: Date) =>
    stepOf(funding, await newestMarker(tx), now) === step;
  if (step === 'note') {
    await changeFunds(db, fundsActor(), {
      action: 'advertising.funds.key_off_noted',
      apply: async (tx) => {
        const funding = await lockFunding(tx);
        const now = clock();
        if (await isStill(tx, funding, now)) await bookMarker(tx, 'key_off', funding, now);
      },
    });
    return false;
  }
  const events = await changeFunds(db, fundsActor(), {
    action: 'advertising.funds.key_off_ended',
    apply: async (tx) => {
      const funding = await lockFunding(tx);
      const now = clock();
      return (await isStill(tx, funding, now)) ? windDown(tx, now, 30) : [];
    },
    audit: (written) => ({ ended: written.length > 0 }),
    events: (written) => written,
  });
  return events.length > 0;
}
