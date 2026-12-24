// What the tests of the websites' seams (step TWS1S05) share: an outcome to record, a change to
// record it in, and what a tenant's outcomes, events and audit rows hold afterwards.
import {
  AUDIT_LOG_SOURCE,
  commitChange,
  getTenantDb,
  OUTBOX_SOURCE,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { TestTenant } from '@erp/db/testing';
import type { SiteOutcome } from '../../src/sites/index.ts';
import type { MadeSite } from './support.ts';

/** Runs `apply` in a change of the tenant, as a caller of the seams does. */
export const inChange = <T>(
  t: Pick<TestTenant, 'tenantId'>,
  apply: (tx: TenantWriteTx) => Promise<T>,
): Promise<T> =>
  commitChange(getTenantDb(t.tenantId), {
    actor: { userId: null, staffId: null, requestId: 'test-sites-seams' },
    action: 'test.sites.seams',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'test.sites.seams', payload: {} }],
  });

/** A form's lead, from nobody known, without a word on consent. */
export const outcome = (site: MadeSite, over: Partial<SiteOutcome> = {}): SiteOutcome => ({
  siteId: site.siteId,
  versionId: site.versionId,
  pageKey: 'home',
  sectionId: 'contact',
  via: 'form',
  sourceId: newId(),
  kind: 'lead',
  at: '2026-12-01T10:20:30.456Z',
  typeId: newId(),
  recordId: newId(),
  visitorId: null,
  amount: null,
  landingUrl: null,
  consent: 'unknown',
  ...over,
});

export type OutcomeRow = {
  id: string;
  site_id: string;
  version_id: string;
  page_key: string;
  section_id: string;
  via: string;
  source_id: string;
  kind: string;
  at: Date;
  visitor_id: string | null;
  type_id: string | null;
  record_id: string | null;
  lead_type_id: string | null;
  lead_record_id: string | null;
  amount_minor: string | null;
  currency: string | null;
  landing: string | null;
  consent: string;
  state: string;
  customer_at: Date | null;
  customer_minor: string | null;
  customer_currency: string | null;
};

/** The tenant's outcomes, in the order they were made; sums as text. */
export const outcomesOf = (t: Pick<TestTenant, 'tenantId'>): Promise<OutcomeRow[]> =>
  getTenantDb(t.tenantId).read((tx) =>
    tx.query<OutcomeRow>(
      `select o.*, o.amount_minor::text as amount_minor, o.customer_minor::text as customer_minor
         from tenant.site_outcomes o where o.tenant_id = $1::uuid order by o.id`,
      [tx.tenantId],
    ),
  );

export async function outcomeById(
  t: Pick<TestTenant, 'tenantId'>,
  id: string,
): Promise<OutcomeRow> {
  const row = (await outcomesOf(t)).find((r) => r.id === id);
  if (!row) throw new Error('no such outcome');
  return row;
}

/** The topics of the events about one outcome, in the order written; each holds the id alone. */
export async function topicsOf(t: Pick<TestTenant, 'tenantId'>, id: string): Promise<string[]> {
  const rows = await getTenantDb(t.tenantId).read((tx) =>
    tx.query<{ topic: string }>(
      `select o.topic from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.topic like 'site.outcome.%'
          and o.payload = jsonb_build_object('id', $2::text)
        order by o.id`,
      [tx.tenantId, id],
    ),
  );
  return rows.map((r) => r.topic);
}

/** What every event and audit row of the tenant says, as text (without the clocks). */
export async function tracesOf(t: Pick<TestTenant, 'tenantId'>): Promise<string> {
  return getTenantDb(t.tenantId).read(async (tx) => {
    const events = await tx.query(
      `select o.topic, o.payload from ${OUTBOX_SOURCE} o where o.tenant_id = $1::uuid`,
      [tx.tenantId],
    );
    const audit = await tx.query(
      `select a.action, a.object_kind, a.object_id, a.detail from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid`,
      [tx.tenantId],
    );
    if (events.length === 0 || audit.length === 0) throw new Error('nothing was read');
    return JSON.stringify([events, audit]);
  });
}
