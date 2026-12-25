// The times offered to a booking caller (step TSCH2S05a2; autobuild/SPEC.md Q37.58):
// `tenant.schedule_offers`, one row per caller and slot. `booking-callers.ts` books only a slot
// with an unexpired row of the same kind and key. Kind and key are always matched together: a
// key means nothing without its kind. The key is a secret's hash or a person's id, so it goes
// into this table only, never into an audit row, an event or an error.
import { type Actor, commitChange, type TenantDb } from '@erp/db';

/** To whom times are offered: the check of migration 3732 gives the form of each key. */
export interface OfferCaller {
  kind: 'inbox_lead' | 'website_visitor' | 'user';
  /** The conversation's id, the hash of the visitor's token, or the user's id. */
  key: string;
}

const HOUR_MS = 3_600_000;
/** How long an offer may be booked. */
export const OFFER_LIFE_MS: Readonly<Record<OfferCaller['kind'], number>> = {
  inbox_lead: 7 * 24 * HOUR_MS,
  website_visitor: 24 * HOUR_MS,
  user: 24 * HOUR_MS,
};
/** The most expired rows of the tenant one write deletes. */
export const EXPIRED_BATCH = 200;

// In the order of the slot ids, so two writes of one caller lock the rows in the same order.
const KEEP = `insert into tenant.schedule_offers
    (tenant_id, caller_kind, caller_key, slot_id, expires_at)
  select $1::uuid, $2, $3, slot_id, $5::timestamptz
    from unnest($4::text[]) as offered(slot_id) order by slot_id
  on conflict (tenant_id, caller_kind, caller_key, slot_id) do update
    set expires_at = greatest(tenant.schedule_offers.expires_at, excluded.expires_at)`;
// After KEEP, and never waiting for a row another write holds: no deadlock between two writes.
const FORGET = `with expired as materialized (
    select caller_kind, caller_key, slot_id from tenant.schedule_offers
     where tenant_id = $1::uuid and expires_at <= $2::timestamptz
     order by expires_at limit $3 for update skip locked)
  delete from tenant.schedule_offers o using expired e
   where o.tenant_id = $1::uuid and o.caller_kind = e.caller_kind
     and o.caller_key = e.caller_key and o.slot_id = e.slot_id`;

/**
 * Keeps the slots as offered to the caller for the kind's life from `now`, in one change (audit
 * and event `schedule.offer`: the kind and the count only) that also deletes expired offers of
 * the tenant. Nothing is written when every slot is kept already with over half its life left.
 */
export async function keepOffers(
  db: TenantDb,
  actor: Actor,
  caller: OfferCaller,
  slotIds: readonly string[],
  now: Date,
): Promise<void> {
  const life = OFFER_LIFE_MS[caller.kind];
  const ids = [...new Set(slotIds)];
  const [kept] = await db.read((tx) =>
    tx.query<{ n: number }>(
      `select count(*)::int as n from tenant.schedule_offers
        where tenant_id = $1::uuid and caller_kind = $2 and caller_key = $3
          and slot_id = any($4::text[]) and expires_at > $5::timestamptz`,
      [tx.tenantId, caller.kind, caller.key, ids, new Date(now.getTime() + life / 2).toISOString()],
    ),
  );
  if (kept?.n === ids.length) return;
  const detail = { kind: caller.kind, count: ids.length };
  await commitChange(db, {
    actor,
    action: 'schedule.offer',
    object: { kind: 'schedule_offers', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const expiresAt = new Date(now.getTime() + life).toISOString();
      await tx.query(KEEP, [tx.tenantId, caller.kind, caller.key, ids, expiresAt]);
      await tx.query(FORGET, [tx.tenantId, now.toISOString(), EXPIRED_BATCH]);
    },
    audit: () => detail,
    events: () => [{ topic: 'schedule.offer', payload: detail }],
  });
}

/** Whether the slot was offered to this caller, kind and key, and the offer has not expired. */
export async function isOffered(
  db: TenantDb,
  caller: OfferCaller,
  slotId: string,
  now: Date,
): Promise<boolean> {
  const rows = await db.read((tx) =>
    tx.query(
      `select 1 from tenant.schedule_offers
        where tenant_id = $1::uuid and caller_kind = $2 and caller_key = $3 and slot_id = $4
          and expires_at > $5::timestamptz`,
      [tx.tenantId, caller.kind, caller.key, slotId, now.toISOString()],
    ),
  );
  return rows.length > 0;
}
