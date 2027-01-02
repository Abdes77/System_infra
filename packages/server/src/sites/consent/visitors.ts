// Who the visitor of a request is, and what of a visit still holds (track TWS3; autobuild/SPEC.md
// Q45.303, Q45.307). A visitor is a row of `tenant.site_visitors`, found by the SHA-256 of a cookie's
// random value, and only at the site that gave it: tenant and site are part of every question and of
// every kept answer. Two readings: `standingOf` asks the database each time, because "gone" ends a
// cookie; `readVisitor`, for the pages, may use a row found in the last 60 s. What is written down is
// decided by neither, but by `visitorUnderLock`. A database that does not answer is an error, never
// "gone". `register.ts` sets `readVisitor` and `visitorUnderLock` in every process.
import { createHash } from 'node:crypto';
import { getTenantDb, type TenantWriteTx } from '@erp/db';
import { VISITOR_COOKIE } from '@erp/site';
import { parse } from 'hono/utils/cookie';
import { ttlCache } from '../../middleware/cache.ts';
import { doorKeys, mac } from '../door/keys.ts';
import type { SiteRef } from '../host.ts';
import { cutLanding, type SiteVisitor, type VisitorTrace } from '../visitor.ts';
import { asksHere, refusesBySignal } from './here.ts';

export type Basis = 'yes' | 'yes_over_signal' | 'not_asked';

export type VisitorStanding =
  | { state: 'known'; visitor: SiteVisitor; basis: Basis }
  /** No cookie, one that is none of ours, or a signal and a basis other than `yes_over_signal`. */
  | { state: 'none' }
  /** Basis `not_asked`, and the law of where this request comes from asks. */
  | { state: 'ask' }
  /** A well-formed cookie without a row. */
  | { state: 'gone' };

/** How long a found row is kept in one process, and how many are. */
const VISITOR_TTL_MS = 60_000;
const VISITORS_KEPT = 10_000;

interface Found {
  visitor: Readonly<SiteVisitor>;
  basis: Basis;
}
const found = ttlCache<Found>(VISITOR_TTL_MS, () => Date.now(), VISITORS_KEPT);
/**
 * The visitors of whom no kept row counts, because something was taken back. Noted inside the change,
 * so twice as long as a row is kept: a row read just before it ended has then run out too.
 */
const changed = ttlCache<true>(2 * VISITOR_TTL_MS, () => Date.now(), VISITORS_KEPT);
const visitorKey = (site: Pick<SiteRef, 'tenantId' | 'siteId'>, id: string): string =>
  `${site.tenantId}/${site.siteId}/${id}`.toLowerCase();

/** From now on this process asks the database about the visitor each time. */
export function forgetVisitor(site: Pick<SiteRef, 'tenantId' | 'siteId'>, id: string): void {
  changed.set(visitorKey(site, id), true);
}

/** 32 bytes as base64url. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The value of the visitor's cookie, or null when there is none of the right form. */
export function tokenOf(request: Request): string | null {
  const token = parse(request.headers.get('cookie') ?? '', VISITOR_COOKIE)[VISITOR_COOKIE] ?? '';
  return TOKEN.test(token) ? token : null;
}

/** What the database holds of a token: the SHA-256 of its text, in hex. */
export const tokenHash = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

const FIND = `select v.id::text as id, v.basis, v.marketing,
    coalesce((select s.landing from tenant.site_visits s
        where s.tenant_id = v.tenant_id and s.visitor_id = v.id and s.site_id = v.site_id
          and s.landing is not null
        order by s.started_at desc, s.id desc limit 1), v.landing) as landing
  from tenant.site_visitors v
 where v.tenant_id = $1::uuid and v.site_id = $2::uuid and v.token_hash = $3`;

async function find(site: SiteRef, hash: string): Promise<Found | null> {
  const [row] = await getTenantDb(site.tenantId).read((tx) =>
    tx.query<{ id: string; basis: Basis; marketing: boolean; landing: string | null }>(FIND, [
      tx.tenantId,
      site.siteId,
      hash,
    ]),
  );
  if (!row) return null;
  const { id, basis, marketing, landing } = row;
  const landingUrl = marketing ? landing : cutLanding(landing);
  return { visitor: { id, marketing, landingUrl }, basis };
}

/**
 * The visitor whose cookie this request carries, as the database says now, whatever a signal and the
 * place say: whoever answers once more is this visitor, and never gets a second one. Null: no cookie
 * of the right form, or no row (`tokenOf` tells which).
 */
export async function holderOf(
  request: Request,
  site: SiteRef,
): Promise<{ id: string; basis: Basis; marketing: boolean } | null> {
  const token = tokenOf(request);
  const row = token === null ? null : await find(site, tokenHash(token));
  return row && { id: row.visitor.id, basis: row.basis, marketing: row.visitor.marketing };
}

/** `remembered`: a row found less than 60 s ago will do. Who is missing is never kept. */
async function standing(
  request: Request,
  site: SiteRef,
  remembered: boolean,
): Promise<VisitorStanding> {
  const token = tokenOf(request);
  if (token === null) return { state: 'none' };
  const hash = tokenHash(token);
  const key = `${site.tenantId}/${site.siteId}/${hash}`;
  let row = remembered ? found.get(key) : undefined;
  if (row !== undefined && changed.get(visitorKey(site, row.visitor.id))) row = undefined;
  if (row === undefined) {
    // The 60 s run from the question: what it finds may be deleted before the answer is here.
    const asked = Date.now();
    const read = await find(site, hash);
    if (read === null) {
      found.delete(key);
      return { state: 'gone' };
    }
    found.set(key, read, VISITOR_TTL_MS - (Date.now() - asked));
    row = read;
  }
  const { basis, visitor } = row;
  if (refusesBySignal(request) && basis !== 'yes_over_signal') return { state: 'none' };
  if (basis === 'not_asked' && (await asksHere(request, site))) return { state: 'ask' };
  return { state: 'known', visitor: { ...visitor }, basis };
}

/**
 * Who the visitor of a request to `site` is, or why there is none, as the database says now. It
 * rejects when the database does not answer.
 */
export function standingOf(request: Request, site: SiteRef): Promise<VisitorStanding> {
  return standing(request, site, false);
}

/** For `setVisitorReader`: the visitor who is `known`, at most 60 s after the row said so. */
export async function readVisitor(request: Request, site: SiteRef): Promise<SiteVisitor | null> {
  const who = await standing(request, site, true);
  return who.state === 'known' ? who.visitor : null;
}

/**
 * The cookie of the visitor an answer makes: the same again for the same `ticket.command`, and
 * nobody can work it out without our key. Throws without `SITES_SIGNING_KEY`: the door is closed
 * then, and there is no ticket.
 */
export function visitorToken(site: SiteRef, command: string): string {
  const keys = doorKeys();
  if (keys === null) throw new Error('visitorToken needs SITES_SIGNING_KEY');
  return mac(keys.visitor(), [site.tenantId, site.siteId, command]).toString('base64url');
}

/**
 * For `setVisitorNow`: the stricter of what the trace says and what the visitor's row says, with the
 * row locked until the change ends. Who was not asked is told as `unknown`, never as `granted`.
 */
export async function visitorUnderLock(
  tx: TenantWriteTx,
  siteId: string,
  trace: VisitorTrace,
): Promise<VisitorTrace> {
  const { visitorId, landingUrl } = trace;
  if (visitorId === null) return trace;
  const [row] = await tx.query<{ basis: Basis; marketing: boolean }>(
    `select basis, marketing from tenant.site_visitors
      where tenant_id = $1::uuid and site_id = $2::uuid and id = $3::uuid for share`,
    [tx.tenantId, siteId, visitorId],
  );
  if (!row) return { visitorId: null, landingUrl: null, consent: 'denied' };
  if (!row.marketing || trace.consent === 'denied') {
    return { visitorId, landingUrl: cutLanding(landingUrl), consent: 'denied' };
  }
  return row.basis === 'not_asked' ? { ...trace, consent: 'unknown' } : trace;
}
