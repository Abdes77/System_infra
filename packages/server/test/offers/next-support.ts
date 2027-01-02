// A company that can go on with a next offer (TOF1S09b), with plans and offers of the test's own: it is on
// an offer without a card, as its signup left it, and its admin is the billing user.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { testApp } from '../../src/testing.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { seedPlan } from '../request-path/support.ts';

const DAY_MS = 86_400_000;
export const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

export async function planOf(features: string[], limits: Record<string, number>): Promise<string> {
  const key = await seedPlan(features);
  await sql('update platform.plans set limits = $2::jsonb where key = $1', [
    key,
    JSON.stringify(limits),
  ]);
  return key;
}

export interface OfferOfTest {
  planKey: string;
  days: number | null;
  card?: boolean;
  next?: string;
  seats?: number;
  kinds?: string[];
  featuresOff?: string[];
  title?: Record<string, string>;
  /** The line of `plan_prices` it names as its own price. */
  price?: string;
}
export async function offer(o: OfferOfTest): Promise<string> {
  const id = newId();
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, days, card_required, features_off, limits, record_types, title,
        next_family, price_id, created_by)
     values ($1::uuid, 'campaign', $2, $3, $4::int, $5, $6::text[], $7::jsonb, $8::text[], $9::jsonb,
             $10::uuid, $11::uuid, $1::uuid)`,
    [
      id,
      `next-${id.slice(-12)}`,
      o.planKey,
      o.days,
      o.card ?? false,
      o.featuresOff ?? [],
      JSON.stringify(o.seats === undefined ? {} : { seats: o.seats }),
      o.kinds ?? null,
      o.title ? JSON.stringify(o.title) : null,
      o.next ?? null,
      o.price ?? null,
    ],
  );
  return id;
}

/** `ends`: days from now its offer ends; null: it has no end. */
export async function putOnOffer(
  tenantId: string,
  billingUserId: string,
  offerId: string,
  ends: number | null,
): Promise<void> {
  await sql(
    `insert into platform.tenant_billing
       (tenant_id, billing_user_id, trial_offer_id, trial_ends_at, updated_at)
     values ($1::uuid, $2::uuid, $3::uuid, $4::timestamptz, now())
     on conflict (tenant_id) do update
       set billing_user_id = excluded.billing_user_id, trial_offer_id = excluded.trial_offer_id,
           trial_ends_at = excluded.trial_ends_at, offer_taken_at = null, past_due_since = null`,
    [tenantId, billingUserId, offerId, ends === null ? null : new Date(Date.now() + ends * DAY_MS)],
  );
  await sql('delete from platform.trial_uses where tenant_id = $1::uuid', [tenantId]);
  await sql(
    `insert into platform.trial_uses (id, offer_id, email_hash, card_required, tenant_id, no_end, created_at)
     values ($1::uuid, $2::uuid, $1::text, false, $3::uuid, $4, now() - interval '20 days')`,
    [newId(), offerId, tenantId, ends === null],
  );
}

/** What staff say of `billing.offers` for this company: on, off, or nothing, so that its plan decides. */
export async function staffSay(tenantId: string, on: boolean | null): Promise<void> {
  await sql(
    `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update
       set features = (platform.tenant_overrides.features - 'billing.offers') || $2::jsonb`,
    [tenantId, JSON.stringify(on === null ? {} : { 'billing.offers': on })],
  );
}

/**
 * Five people of a workspace with records, on `present`. The feature comes from that offer's plan alone, as staff
 * set it up, so it is gone once the next offer is taken unless that one's plan has it too.
 */
export async function companyBefore(present: string, ends: number | null): Promise<Workspace> {
  const [row] = await sql('select plan_key from platform.trial_offers where id = $1::uuid', [
    present,
  ]);
  const ws = await crmWorkspace(String(row?.plan_key));
  await putOnOffer(ws.tenantId, ws.members.admin.userId, present, ends);
  return ws;
}

/** The next request of a member to a server that kept nothing of the company. */
export const as = (ws: Workspace, role: keyof Workspace['members'] = 'admin') =>
  testApp().as(ws.members[role].session, ws.host);

/** All that taking an offer may write of a company and of these offers, as text. */
export async function rowsOf(tenantId: string, offers: readonly string[]): Promise<unknown> {
  return sql(
    `select (select to_jsonb(t) from platform.tenants t where t.id = $1::uuid)::text as tenant,
            (select to_jsonb(b) from platform.tenant_billing b where b.tenant_id = $1::uuid)::text as billing,
            (select to_jsonb(o) from platform.tenant_overrides o where o.tenant_id = $1::uuid)::text as given,
            (select jsonb_agg(u.id order by u.id) from platform.trial_uses u
              where u.tenant_id = $1::uuid)::text as used,
            (select jsonb_agg(jsonb_build_array(f.id, f.uses) order by f.id)
               from platform.trial_offers f where f.id = any($2::uuid[]))::text as uses`,
    [tenantId, offers],
  );
}

export interface AuditRow {
  action: string;
  detail: Record<string, unknown>;
}
/** The audit rows of the company with this action, oldest first. */
export const audited = (tenantId: string, action: string): Promise<AuditRow[]> =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(
      `select action, detail from tenant.audit_log
        where tenant_id = $1::uuid and action = $2 order by id`,
      [tenantId, action],
    );
    await c.query('rollback');
    return rows as unknown as AuditRow[];
  });

export const issueOf = (answer: { data: unknown }): unknown => {
  const { code, data } = answer.data as { code?: string; data?: { issues?: unknown[] } };
  return data?.issues?.[0] ?? { code, data };
};
