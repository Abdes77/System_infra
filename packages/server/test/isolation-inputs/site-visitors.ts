// Isolation inputs of `siteVisitors.*` (TWS3S12). The world gives each tenant's website seven visits of
// ten days ago, on a page named after the tenant, and a visitor whose visit led to `recordId`
// (`seedSiteVisits`). The record type is shared, so B's record is asked for in a type A has.
import type { ProcedureInputs } from './types.ts';

const daysAgo = (days: number): string =>
  new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

export const procedures: ProcedureInputs = {
  'siteVisitors.figures': {
    input: (t) => ({ siteId: t.siteId, from: daysAgo(30), to: daysAgo(0) }),
    swap: { siteId: 'siteId' },
  },
  'siteVisitors.forget': {
    input: (t) => ({ typeId: t.sharedTypeId, recordId: t.recordId }),
    swap: { recordId: 'recordId' },
  },
};
