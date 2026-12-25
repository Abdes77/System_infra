// The portal's request limits (docs/design/part-20.md 2.18, track T20C) over the one limiter of the
// API (`limits/rate.ts`): every request about a tenant whose portal is on draws on the tenant's
// bucket (`rate.tenant`), and a procedure call of a known subject also on the subject's
// (`rate.portal`, charged in `rpc.ts`). `enforce` answers `429 RATE_LIMITED`; `observe` refuses
// nothing and counts `over.rate.tenant` and `over.rate.portal`.
import type { Context, MiddlewareHandler } from 'hono';
import {
  chargeRate,
  type RateSubject,
  rateLimitedResponse,
  setRateHeaders,
} from '../limits/rate.ts';
import type { PortalEnv, PortalSubject } from './context.ts';

/** The marker of each kind of subject in its bucket's id, so a user and a link never share one. */
const SUBJECT_MARK = { user: 'u', link: 'l' } as const satisfies Record<
  PortalSubject['kind'],
  string
>;

/** The bucket of a portal user (`u:<id>`) or of a public link (`l:<id>`, T20D). */
export function portalRateSubject(subject: PortalSubject): RateSubject {
  return { kind: 'portal', id: `${SUBJECT_MARK[subject.kind]}:${subject.id}` };
}

/** What a request of a portal host is charged to. */
export interface PortalCharge {
  tenantId: string;
  /** The tenant's limits after the billing state (`portalRuntimeReader`). */
  limits: Readonly<Record<string, number>>;
  /** Who acts, once known. */
  subject?: PortalSubject;
}

/**
 * Charges a request (`chargeRate`: the tenant once per request, then the subject): the
 * `429 RATE_LIMITED` answer when a bucket refused it, else null.
 */
export async function portalRateRefusal(
  c: Context<PortalEnv>,
  charge: PortalCharge,
): Promise<Response | null> {
  const refused = await chargeRate(c, {
    tenantId: charge.tenantId,
    limits: charge.limits,
    subject: charge.subject && portalRateSubject(charge.subject),
  });
  return refused ? rateLimitedResponse(c, refused, c.get('requestId')) : null;
}

/**
 * The stage after the gate and usage: charges the tenant's bucket for every request the gate let
 * through, before any body or session is read, and sets the `RateLimit-*` headers on the answer
 * (those of the bucket with the least left, a subject charged later included).
 */
export function portalRateStage(): MiddlewareHandler<PortalEnv> {
  return async (c, next) => {
    const tenant = c.get('host').tenant;
    if (!tenant) return next();
    const refused = await portalRateRefusal(c, {
      tenantId: tenant.id,
      limits: c.get('runtime').limits,
    });
    if (refused) return refused;
    await next();
    setRateHeaders(c.req.raw, c.res.headers);
  };
}
