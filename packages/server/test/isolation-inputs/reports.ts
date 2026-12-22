// Isolation inputs of `reports.*` (docs/design/part-10.md 4.3 and section 5, T10B). Every swapped
// id is one tenant B's owner could use in B, so a refusal is the tenant boundary's:
// - `reports.export` takes the world's report page (`reportPageId`, a page of the tenant alone
//   with the date variables `from` and `to`, a `report.table` and a `report.export`): B's page in
//   place of A's is `NOT_FOUND`. The valid call queues one more output of A's owner (the world
//   has three; the limit of 10 counts prints and exports together).
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'reports.export': {
    input: (t) => ({
      pageId: t.reportPageId,
      vars: { from: '2026-01-01', to: null },
      format: 'xlsx',
      lang: 'en',
      timeZone: 'Europe/Paris',
    }),
    swap: { reportPageId: 'reportPageId' },
  },
};
