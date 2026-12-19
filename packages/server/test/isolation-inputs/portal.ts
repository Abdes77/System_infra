// Isolation inputs of the portal contract (T20AS14, docs/design/part-20.md 4.3 and 5.2): the
// procedures `createPortalApp` serves under `/api/rpc` of a portal host, called by
// isolation/portal.test.ts through `portalApp().as(portalSession, portalHost)` as the tenant's
// signed-in portal user (`portalActiveUserId`). Neither takes an id: each is the valid call as A's
// portal user, which answers nothing of B, and the call with A's portal session on B's portal host.
// Exported as `portalProcedures`, not `procedures`: procedures.test.ts takes every `procedures`
// entry for a path of the tenant contract.
import type { ProcedureInputs } from './types.ts';

export const portalProcedures: ProcedureInputs = {
  'portal.me': { input: () => undefined, swap: {} },
  // The name the world gave A's portal user: the call writes and leaves it as it was.
  'portal.profileSet': { input: (t) => ({ name: `${t.subdomain} portal member` }), swap: {} },
};
