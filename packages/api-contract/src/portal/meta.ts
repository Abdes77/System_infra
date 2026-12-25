// The `meta` every procedure of the portal API carries (docs/design/part-20.md 4.3) and the one
// builder portal procedures start from, so none can be written without a feature key, an access
// rule and an effect. The portal API (`@erp/server/portal`, `portal/rpc.ts`) reads it per path.
import type { FeatureKey } from '@erp/config';
import { oc } from '@orpc/contract';
import { ERRORS } from '../errors.ts';

/**
 * Who may call a portal procedure: `session`, a signed-in portal user; `session-or-link`, a
 * portal user or whoever sends the token of a public link in the header `x-portal-link`, for `read`
 * procedures only (a link writes nothing); `none`, anyone on the portal host, but no link request.
 */
export const PORTAL_ACCESS = ['session', 'session-or-link', 'none'] as const;
export type PortalAccess = (typeof PORTAL_ACCESS)[number];

/** What a portal procedure does; in the read-only stage only `read` procedures answer. */
export const PORTAL_EFFECTS = ['read', 'change'] as const;
export type PortalEffect = (typeof PORTAL_EFFECTS)[number];

export interface PortalProcedureMeta {
  /** A key of `FEATURES`; a tenant without it gets `NOT_FOUND`, like an unknown path. */
  feature: FeatureKey;
  access: PortalAccess;
  effect: PortalEffect;
}

/** The start of every portal procedure: its meta and the error codes of `errors.ts`. */
export function portalProcedure(meta: PortalProcedureMeta) {
  return oc.$meta<PortalProcedureMeta>(meta).errors(ERRORS);
}
