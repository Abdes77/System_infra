// Companies, offers and subscriptions for the tests of `trials.running` and `trials.offers.figures`
// (TOF3S01), stored row by row in a database of their own: both read over all companies, and other
// test files make trials in the shared database at the same time.
import { type AuthDb, authDb } from '@erp/db';
import { newTenantId as uuid } from '@erp/db/testing';
import type { ScratchPlatform } from '../staff-roles/scratch.ts';

export { uuid };

export interface Company {
  name?: string;
  plan?: string;
  status?: 'active' | 'closed';
  /** Hours from now of the end of a trial without a card; an ISO time as it is; absent: none. */
  trialEnds?: number | string | null;
  offer?: string | null;
  /** Days since a payment failed. */
  pastDue?: number;
  /** No row in `tenant_billing` at all. */
  noBilling?: boolean;
}
export interface Subscription {
  status: string;
  /** Hours from now of the end of the trial with a card; null: Stripe named none. */
  trialEnds?: number | null;
  /** Hours from now at which its period began. */
  began?: number | null;
}
export interface Offer {
  family?: string;
  offered?: boolean;
  days?: number | null;
  card?: boolean;
  title?: Record<string, string> | null;
  status?: 'draft' | 'active' | 'ended';
  maxUses?: number;
}

export const PLAN = 'figures-plan';
const HOUR = 3_600_000;
const at = (hours: number | string | null | undefined): string | null =>
  typeof hours === 'string' || hours == null
    ? (hours ?? null)
    : new Date(Date.now() + hours * HOUR).toISOString();

export function figuresData(db: ScratchPlatform) {
  const admin: AuthDb = db.admin;
  const migrator = authDb('migrator', db.env);
  const sql = <T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params: unknown[] = [],
  ) => migrator.query(text, params) as Promise<T[]>;

  return {
    admin,
    sql,
    /** The plan, and a database that takes new companies (a new platform has none). */
    async base(): Promise<void> {
      await sql(`insert into platform.plans (key, name) values ($1, 'Figures')`, [PLAN]);
      await sql(
        `insert into platform.databases (id, region, note, accepts_new) values ('main', 'eu', 'figures', true)
         on conflict (id) do update set accepts_new = true, state = 'active'`,
      );
    },
    async company(c: Company = {}): Promise<string> {
      const id = uuid();
      const label = `fig${id.replaceAll('-', '').slice(-16)}`;
      await sql(
        `insert into platform.tenants (id, subdomain, name, plan_key, status, database_id)
         values ($1::uuid, $2, $3, $4, $5, 'main')`,
        [id, label, c.name ?? label, c.plan ?? PLAN, c.status ?? 'active'],
      );
      await sql(
        `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, $2, $2, now())`,
        [id, label],
      );
      if (!c.noBilling) {
        await sql(
          `insert into platform.tenant_billing
             (tenant_id, trial_ends_at, trial_offer_id, past_due_since)
           values ($1::uuid, $2::timestamptz, $3::uuid, now() - $4::int * interval '1 day')
           on conflict (tenant_id) do update set trial_ends_at = excluded.trial_ends_at,
             trial_offer_id = excluded.trial_offer_id, past_due_since = excluded.past_due_since`,
          [id, at(c.trialEnds), c.offer ?? null, c.pastDue ?? null],
        );
      }
      return id;
    },
    async subscription(tenantId: string, s: Subscription): Promise<string> {
      const id = uuid();
      await sql(
        `insert into auth.subscription
           (id, plan, reference_id, status, trial_start, trial_end, period_start)
         values ($1::uuid, $2, $3::uuid, $4, $5::timestamptz, $6::timestamptz, $5::timestamptz)`,
        [
          id,
          PLAN,
          tenantId,
          s.status,
          at(s.began === undefined ? -24 : s.began),
          at(s.trialEnds === undefined ? 240 : s.trialEnds),
        ],
      );
      return id;
    },
    async offer(o: Offer = {}): Promise<string> {
      const id = uuid();
      await sql(
        `insert into platform.trial_offers
           (id, scope, code, plan_key, days, card_required, family, offered, title, status, created_by,
            max_uses)
         values ($1::uuid, 'campaign', $2, $3, $4::int, $5, $6::uuid, $7, $8::text::jsonb, $9, $1::uuid,
                 $10::int)`,
        [
          id,
          `fig-${id.slice(-12)}`,
          PLAN,
          o.days === undefined ? 14 : o.days,
          o.card ?? false,
          o.family ?? '00000000-0000-0000-0000-000000000000',
          o.offered ?? true,
          o.title ? JSON.stringify(o.title) : null,
          o.status ?? 'active',
          o.maxUses ?? null,
        ],
      );
      return id;
    },
    /** A row of `trial_uses`: the company began on this version, or took it later. */
    used: (offerId: string, tenantId: string | null, card = false) =>
      sql(
        `insert into platform.trial_uses (id, offer_id, email_hash, card_required, tenant_id)
         values ($1::uuid, $2::uuid, $3, $4, $5::uuid)`,
        [uuid(), offerId, uuid(), card, tenantId],
      ),
    /** `heldFor`: hours from now until which its payment page holds a place. */
    async signup(
      offerId: string | null,
      tenantId: string | null = null,
      status = 'started',
      heldFor?: number,
    ) {
      const id = uuid();
      await sql(
        `insert into platform.signups
           (id, email, company_name, subdomain, plan_key, seats, status, tenant_id, trial_offer_id,
            offer_held_until)
         values ($1::uuid, $2, 'Figures', $3, $4, 1, $5, $6::uuid, $7::uuid, $8::timestamptz)`,
        [
          id,
          `${id}@example.test`,
          `fig-${id.slice(-12)}`,
          PLAN,
          status,
          tenantId,
          offerId,
          at(heldFor),
        ],
      );
    },
  };
}
export type FiguresData = ReturnType<typeof figuresData>;
