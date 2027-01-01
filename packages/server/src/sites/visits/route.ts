// `POST /_s/v`: takes what a page tells of a visit (track TWS3, step TWS3S07; autobuild/SPEC.md
// Q45.303, Q45.305, Q45.307, Q45.318). Only from a visitor who may be tracked, and it puts one row
// into the working table `tenant.site_beacons`; everything else is let go with nothing stored and the
// same 204, so that the answer tells nothing and a visitor's page never waits or shows an error for a
// figure. 400, 403 and 413 say only that the request is no message of ours.
//
// The order: form and origin; who the visitor is; the limits of the visitor, of the address, of the
// networks around it and of the site, each counted only while the one before holds, all in this
// process (the address stands in memory only); the message; `insertBeacon`, which looks at the
// visitor's row again under its lock.
import { getTenantDb, insertBeacon, isDbUnavailable, TenantBusyError } from '@erp/db';
import { BEACON } from '@erp/site';
import { clientIp } from '../../middleware/client-ip.ts';
import { createMemoryRateLimiter } from '../../middleware/route-limiter.ts';
import { refusalOf } from '../consent/answers.ts';
import { withCookies } from '../consent/routes.ts';
import { standingOf } from '../consent/visitors.ts';
import { isFormPost, isFromHost, readForm } from '../door/request.ts';
import { senderOf } from '../door/sender.ts';
import { kindOf } from '../door/table.ts';
import { resolveSiteHost, type SiteRef } from '../host.ts';
import type { SiteRoute } from '../serve.ts';
import { type BeaconMessage, readMessage } from './message.ts';

/** The most a request may announce; a message of 40 events and a source is far below. */
const MAX_ANNOUNCED_BYTES = 8 * 1024;
/** How long the body may take to arrive. */
const BODY_MS = 5_000;
/**
 * The most messages of an address a minute: an office behind one address. The route counts it for
 * each host; `room` counts it for the site, which may have several names.
 */
const ADDRESS_LIMIT = { windowSeconds: 60, max: 600 } as const;

/**
 * The database ended the change, for another one or for the time it took: nothing of it was done. Of
 * one that fell silent in the middle (`NO_ANSWER`) nobody knows, and the script does not send it again.
 */
const ENDED: readonly unknown[] = [
  '40P01',
  '40001',
  '55P03',
  '57014',
  'TRANSACTION_TIMEOUT',
  'NO_ANSWER',
];
const notDone = (error: unknown): boolean =>
  isDbUnavailable(error) || ENDED.includes((error as { code?: unknown } | null)?.code);

const bare = (status: number): Response =>
  new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
/** Taken, or let go: nobody can tell. */
const taken = (): Response => bare(204);

/** The routes with another clock, reader, writer or time for a body, for the tests. */
export function visitRoutes(
  deps: {
    now?: () => number;
    standing?: typeof standingOf;
    insert?: typeof insertBeacon;
    bodyMs?: number;
  } = {},
): readonly SiteRoute[] {
  const now = deps.now ?? Date.now;
  const standing = deps.standing ?? standingOf;
  const insert = deps.insert ?? insertBeacon;

  const limiter = (max: number) => createMemoryRateLimiter({ max, windowSeconds: 60, now });
  const visitors = limiter(BEACON.perMinute);
  const addresses = limiter(ADDRESS_LIMIT.max);
  const lines = limiter(BEACON.networkPerMinute.line);
  const blocks = limiter(BEACON.networkPerMinute.block);
  const sites = limiter(BEACON.sitePerMinute);

  /** Counts one message; false: above a limit. What a network is refused is not the site's. */
  function room(request: Request, site: SiteRef, visitorId: string): boolean {
    const at = `${site.tenantId}/${site.siteId}`;
    if (!visitors.hit(`${at}/${visitorId}`).allowed) return false;
    const { address, networks } = senderOf(clientIp(request));
    if (!addresses.hit(`${at}/${address}`).allowed) return false;
    if (networks !== null) {
      if (!lines.hit(`${at}/${networks.line}`).allowed) return false;
      if (!blocks.hit(`${at}/${networks.block}`).allowed) return false;
    }
    return sites.hit(at).allowed;
  }

  /** A referrer that is another name of this very site is none. */
  async function withoutOwnName(site: SiteRef, message: BeaconMessage): Promise<BeaconMessage> {
    const ref = message.cut?.ref ?? null;
    if (ref === null) return message;
    const found = (await resolveSiteHost(ref))?.site;
    if (found?.tenantId !== site.tenantId || found.siteId !== site.siteId) return message;
    const { whole, cut } = message;
    // Without a landing address there is no source left.
    if (!cut || cut.from === null) return { ...message, whole: null, cut: null };
    return { ...message, whole: whole && { ...whole, ref: null }, cut: { ...cut, ref: null } };
  }

  async function take(request: Request, site: SiteRef & { mainHost: string }): Promise<Response> {
    const who = await standing(request, site);
    if (who.state === 'none') return taken();
    if (who.state === 'ask') {
      return Response.json({ do: 'ask' }, { headers: { 'Cache-Control': 'no-store' } });
    }
    /** Everything was taken back: the cookie ends and the refusal is set. */
    const gone = () => withCookies(taken(), refusalOf(new Date(now())), null);
    if (who.state === 'gone') return gone();
    const { id, marketing } = who.visitor;
    if (!room(request, site, id)) return taken();

    const form = await readForm(request, deps.bodyMs ?? BODY_MS);
    if (form === 'too_large') return bare(413);
    if (form === 'bad_request') return bare(400);
    const read = readMessage(form.body, { marketing, hosts: [site.host, site.mainHost] });
    if (read === null) return bare(400);
    if (read.events.length === 0) return taken();
    const message = await withoutOwnName(site, read);
    const written = await insert(getTenantDb(site.tenantId), [
      { siteId: site.siteId, visitorId: id, at: new Date(now()), ...message },
    ]);
    return written === 0 ? gone() : taken();
  }

  return [
    {
      method: 'POST',
      path: '/_s/v',
      needs: 'live',
      feature: 'sites.tracking',
      limit: ADDRESS_LIMIT,
      async handle(request, site) {
        if (!isFormPost(request)) return bare(400);
        if (!isFromHost(request, site.host)) return bare(403);
        if (Number(request.headers.get('content-length')) > MAX_ANNOUNCED_BYTES) return bare(413);
        try {
          return await take(request, site);
        } catch (error) {
          // The company's cap on database work: a page view is not worth waiting for.
          if (error instanceof TenantBusyError) return taken();
          if (!notDone(error)) throw error;
          // A database that does not answer is never "gone": no cookie changes.
          console.error('sites.visit_undone', { siteId: site.siteId, error: kindOf(error) });
          return bare(503);
        }
      },
    },
  ];
}
