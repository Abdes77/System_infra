// The portal's request limits (docs/design/part-20.md 2.18, track T20C) over the one limiter of the
// API (`limits/rate.ts`): every request about a tenant whose portal is on draws on the tenant's
// bucket (`rate.tenant`), and a procedure call of a known subject also on the subject's
// (`rate.portal`, charged in `rpc.ts`). `enforce` answers `429 RATE_LIMITED`; `observe` refuses
// nothing and counts `over.rate.tenant` and `over.rate.portal`.
//
// A link request (`isLinkRequest`, track T20D) can be sent by anyone, so it has buckets of its own
// in place of the tenant's, and they act in every mode: one of the tenant and the client address
// (`rate.links`), a ceiling over all link requests of the tenant (`rate.linksTenant`) and, once the
// link's row is read, one of the link (`rate.perLink`). The address is a part of a key in memory
// and goes nowhere else.
import { fairUseOf } from '@erp/config';
import type { Context, MiddlewareHandler } from 'hono';
import {
  type ChargeAlwaysInput,
  chargeAlways,
  chargeRate,
  type RateSubject,
  rateKey,
  rateLimitedResponse,
  setRateHeaders,
} from '../limits/rate.ts';
import { clientIp } from '../middleware/client-ip.ts';
import { addressKey } from '../middleware/route-limiter.ts';
import type { PortalEnv, PortalSubject } from './context.ts';

/** The header that carries the token of a public link. */
export const PORTAL_LINK_HEADER = 'x-portal-link';

/** Where the header counts: `PORTAL_RPC_PREFIX` of `rpc.ts`, which imports this file. */
const LINK_PATHS = '/api/rpc/';

/**
 * Whether a request is a link request: a path under `/api/rpc/` and the header `x-portal-link`,
 * whatever its value and whatever cookie comes with it. On every other path the header means nothing.
 */
export function isLinkRequest(request: Request): boolean {
  return (
    request.headers.has(PORTAL_LINK_HEADER) && new URL(request.url).pathname.startsWith(LINK_PATHS)
  );
}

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

/** Charges buckets that act in every mode; the `429` answer when one is empty, else null. */
async function alwaysRefusal(
  c: Context<PortalEnv>,
  input: Omit<ChargeAlwaysInput, 'scope'>,
): Promise<Response | null> {
  const refused = await chargeAlways(c, { scope: 'portal', ...input });
  return refused ? rateLimitedResponse(c, refused, c.get('requestId')) : null;
}

/** The bucket of a tenant's link requests from one address; those without an address share one. */
export function linkAddressKey(tenantId: string, request: Request): string {
  const ip = clientIp(request);
  return JSON.stringify([tenantId, 'links', ip === null ? null : addressKey(ip)]);
}

/** The bucket of all link requests of a tenant. */
export function linkCeilingKey(tenantId: string): string {
  return JSON.stringify([tenantId, 'linksTenant']);
}

/**
 * Charges a request for its tenant, once: `rate.tenant`, or for a link request the two buckets in
 * its place, before anything is read about the link. The ceiling is looked at first, so once it is
 * empty no new address enters the store; it is drawn on last, so an address that is refused does
 * not use it up.
 */
export async function portalTenantRefusal(
  c: Context<PortalEnv>,
  charge: { tenantId: string; limits: PortalCharge['limits'] },
): Promise<Response | null> {
  if (!isLinkRequest(c.req.raw)) return portalRateRefusal(c, charge);
  const fair = fairUseOf(charge.limits);
  const ceiling = { key: linkCeilingKey(charge.tenantId), perMinute: fair.rateLinksTenant };
  return alwaysRefusal(c, {
    forTenant: charge.tenantId,
    buckets: [
      { ...ceiling, how: 'peek' },
      { key: linkAddressKey(charge.tenantId, c.req.raw), perMinute: fair.rateLinks },
      ceiling,
    ],
  });
}

/**
 * Charges the bucket of one link (`rate.perLink`), for the caller that has read the link's row. Its
 * state is in the headers of its own refusal only: on any other answer it would tell a link that
 * exists from a token nobody ever had.
 */
export async function portalLinkRefusal(
  c: Context<PortalEnv>,
  charge: { tenantId: string; limits: PortalCharge['limits']; linkId: string },
): Promise<Response | null> {
  const subject = portalRateSubject({ kind: 'link', id: charge.linkId });
  return alwaysRefusal(c, {
    buckets: [
      {
        key: rateKey(charge.tenantId, subject),
        perMinute: fairUseOf(charge.limits).ratePerLink,
        headers: 'refusal',
      },
    ],
  });
}

/**
 * The stage after the gate and usage: charges the tenant (`portalTenantRefusal`) for every request
 * the gate let through, before any body or session is read, and sets the `RateLimit-*` headers on
 * the answer (those of the bucket with the least left, a subject charged later included).
 */
export function portalRateStage(): MiddlewareHandler<PortalEnv> {
  return async (c, next) => {
    const tenant = c.get('host').tenant;
    if (!tenant) return next();
    const refused = await portalTenantRefusal(c, {
      tenantId: tenant.id,
      limits: c.get('runtime').limits,
    });
    if (refused) return refused;
    await next();
    setRateHeaders(c.req.raw, c.res.headers);
  };
}
