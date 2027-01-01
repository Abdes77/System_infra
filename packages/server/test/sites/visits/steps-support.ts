// What the tests of the steps after the site (step TWS3S10) share: a step to record, and what the
// table holds afterwards.
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { recordSiteStep, type SiteStep } from '../../../src/sites/index.ts';
import { inChange } from '../seams-support.ts';
import { rowsOf } from '../store-support.ts';

type Tenant = Pick<TestTenant, 'tenantId' | 'target'>;

export const stepOf = (over: Partial<SiteStep> = {}): SiteStep => ({
  kind: 'signup',
  sourceId: newId(),
  subjectId: newId(),
  at: '2026-12-31T12:00:00.000Z',
  amount: null,
  ...over,
});
export const PAID = { minor: 49_900, currency: 'SEK' } as const;
export const paymentOf = (subjectId: string, over: Partial<SiteStep> = {}): SiteStep =>
  stepOf({ kind: 'payment', subjectId, amount: PAID, at: '2027-01-31T12:00:00.000Z', ...over });

export const record = (t: Tenant, step: SiteStep) => inChange(t, (tx) => recordSiteStep(tx, step));

export type StepRow = {
  id: string;
  kind: string;
  source_id: string;
  subject_id: string;
  site_id: string | null;
  visitor_id: string | null;
  visit_id: string | null;
  version_id: string | null;
  at: Date;
  amount_minor: string | null;
  currency: string | null;
};
/** The tenant's steps, in the order they were recorded. */
export const stepsIn = (t: Tenant, subjectId?: string): Promise<StepRow[]> =>
  rowsOf<StepRow>(
    t,
    `select s.*, s.amount_minor::text as amount_minor from tenant.site_steps s
      where s.tenant_id = $1::uuid and ($2::uuid is null or s.subject_id = $2::uuid) order by s.id`,
    [t.tenantId, subjectId ?? null],
  );
