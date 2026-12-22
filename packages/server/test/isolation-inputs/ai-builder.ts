// Isolation input of `aiBuilder.propose`: a page proposal on A's own page and draft revision. The
// page id is swapped for tenant B's: it must answer exactly as an unknown id (`VALIDATION` at
// `pageId`, code `not_found`), naming nothing of B. The valid call runs the scripted stand-in
// model (no fixture matches), which proposes nothing; nothing is written either way.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'aiBuilder.propose': {
    input: (t) => ({
      description: 'Add a short welcome text to this page',
      focus: 'page',
      pageId: t.pageId,
      draftRev: t.draftRev,
    }),
    swap: { pageId: 'pageId' },
  },
};
