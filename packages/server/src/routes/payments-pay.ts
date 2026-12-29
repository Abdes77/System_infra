// `GET /api/pay/:token` (autobuild/SPEC.md Q45.904): the payer's browser opens the address of
// `preparePayment` on the tenant's own host and is sent on to the payment page at the provider, or
// reads in a sentence why there is none (../tenant-payments/pay-page.ts). The rules are
// ../tenant-payments/open.ts.
//
// The hostname alone names the tenant: never the app host and never a preview tenant. Every
// request is counted for its sender before the token is looked at, so guesses count too (the
// door's `countDoor`, over all processes; what it cannot count gets a `503`), and every refusal of
// the token is the same `404`. No session is read and no cookie is set. The token is in
// the address: `privatePathStage` gives every answer its headers, and a log line or a reported
// error names the route by its pattern (`PAY_ROUTE`), never the token, the address or the page.
import { createHmac, hkdfSync } from 'node:crypto';
import { isDbUnavailable, isWriteHeldUp, TenantBusyError, WrongRegionError } from '@erp/db';
import { scrubError } from '../adapters/scrub.ts';
import { authSecret } from '../auth/instance.ts';
import { platformAppHost, resolveWorkspace } from '../domain.ts';
import { clientIp } from '../middleware/client-ip.ts';
import { fail } from '../middleware/errors.ts';
import { hostingRefusal, logDatabaseMismatch } from '../middleware/hosting.ts';
import { addressKey } from '../middleware/route-limiter.ts';
import type { WindowRule } from '../sites/door/index.ts';
import { openPayment, PAY_ROUTE } from '../tenant-payments/open.ts';
import { type PayPage, payPage } from '../tenant-payments/pay-page.ts';
import { isPayToken } from '../tenant-payments/pay-token.ts';
import { countStranger } from '../tenant-payments/seams.ts';
import type { RouteModule } from './types.ts';

const RETRY_SECONDS = 5;
/** What one sender may ask of one tenant, over all processes. */
const STRANGER_RULE: WindowRule = { window: 60, max: 60 };
/**
 * The most requests of one sender, at all tenants together, that one process counts at once. The
 * door lets 100 statements wait in a process: one sender does not take them all.
 */
const COUNTING_AT_ONCE = 10;
const counting = new Map<string, number>();
/**
 * Who counts as one there: an IPv6 sender by the /48 around its /64, because one rented server can
 * hold a whole /48 and would take ten turns with each of its networks. Kept in memory only.
 */
function turnsOf(request: Request): string {
  const address = addressKey(clientIp(request) ?? '');
  return address.endsWith('::/64') ? address.split(':', 3).join(':') : address;
}
/** The label the key of the senders is derived under; the UTC day follows. */
const STRANGER_KEY_INFO = 'erp.pay_stranger/v1';

/**
 * What a request is counted under: the tenant and its sender, whose address is in it only as an
 * HMAC with a key of the day. Senders without an address share one count. The door hashes the key
 * again before it reaches its table; this HMAC keeps the address out of the key itself, whatever
 * counts it.
 */
export function strangerKey(tenantId: string, request: Request, now = Date.now()): string {
  const info = `${STRANGER_KEY_INFO}/${new Date(now).toISOString().slice(0, 10)}`;
  const key = Buffer.from(hkdfSync('sha256', authSecret(), Buffer.alloc(0), info, 32));
  const sender = addressKey(clientIp(request) ?? '');
  return `pay:${tenantId}:${createHmac('sha256', key).update(sender).digest('base64url')}`;
}

/** What a request gets instead of its page: too many, or nobody counts. Null: go on. */
async function refusedSender(
  tenantId: string,
  request: Request,
  requestId: string,
): Promise<Pick<PayPage, 'why' | 'status' | 'retryAfter'> | null> {
  try {
    const key = strangerKey(tenantId, request);
    const sender = turnsOf(request);
    const inHand = counting.get(sender) ?? 0;
    if (inHand >= COUNTING_AT_ONCE) return { why: 'busy', status: 429, retryAfter: RETRY_SECONDS };
    counting.set(sender, inHand + 1);
    try {
      const { allowed, retryAfter } = await countStranger(key, STRANGER_RULE);
      if (allowed) return null;
      return { why: 'busy', status: 429, retryAfter: retryAfter ?? STRANGER_RULE.window };
    } finally {
      const left = (counting.get(sender) ?? 1) - 1;
      if (left === 0) counting.delete(sender);
      else counting.set(sender, left);
    }
  } catch (error) {
    // Nobody is let through uncounted.
    console.error(`${PAY_ROUTE}: request ${requestId}: the counter: ${scrubError(error)}`);
    return { why: 'unavailable', status: 503, retryAfter: RETRY_SECONDS };
  }
}

/**
 * The error as it is reported: under the route's pattern, with the frames of its own stack. A
 * connection failure of the database stays one, so that the app answers it as everywhere (503).
 */
function namedError(error: unknown, withoutToken: (text: string) => string): Error {
  const message = error instanceof Error ? error.message : String(error);
  const named = new Error(`${PAY_ROUTE}: ${withoutToken(message)}`);
  const frames = error instanceof Error ? error.stack?.match(/^\s+at .+$/gm) : null;
  if (frames) named.stack = [`${named.name}: ${named.message}`, ...frames].join('\n');
  if (isDbUnavailable(error)) {
    const { code, syscall, severity } = error as Record<'code' | 'syscall' | 'severity', unknown>;
    Object.assign(named, { code, syscall, severity });
  }
  return named;
}

export const paymentsPayRoute: RouteModule = {
  name: 'payments-pay',
  stage: 'host',
  mount(app) {
    app.get(PAY_ROUTE, async (c) => {
      const host = c.get('host');
      const requestId = c.get('requestId');
      const token = c.req.param('token');
      const page = (p: Omit<PayPage, 'acceptLanguage'>) =>
        payPage({ ...p, acceptLanguage: c.req.header('accept-language') ?? null });
      try {
        if (host.tenant === null || host.hostname === platformAppHost()) {
          return fail(c, 'NOT_FOUND');
        }
        // Read again, by the hostname only: a preview tenant may have taken its place in `host`.
        const own = await resolveWorkspace(host.hostname);
        if (own?.status !== 'active' || own.tenantId !== host.tenant.id) {
          return fail(c, 'NOT_FOUND');
        }
        // No way back in this one: whose payment it is, if any, is not looked up.
        const refused = await refusedSender(own.tenantId, c.req.raw, requestId);
        if (refused !== null) return page({ ...refused, cancelUrl: null });

        const opened = await openPayment(own.tenantId, token, { requestId });
        if (opened.kind === 'not_found') return fail(c, 'NOT_FOUND');
        if (opened.kind === 'redirect') {
          return new Response(null, { status: 303, headers: { location: opened.location } });
        }
        const { why, cancelUrl } = opened;
        return why === 'unavailable'
          ? page({ why, cancelUrl, status: 503, retryAfter: RETRY_SECONDS })
          : page({ why, cancelUrl, status: 200 });
      } catch (error) {
        // A database another region serves: the app answers it as an unknown host.
        if (error instanceof WrongRegionError) throw error;
        if (error instanceof TenantBusyError) {
          const { retryAfterSeconds: retryAfter } = error;
          return page({ why: 'busy', status: 429, cancelUrl: null, retryAfter });
        }
        // The tenant's database is being moved or restored: the same address works later.
        const moving = hostingRefusal(error);
        if (moving !== null) {
          const { retryAfterSeconds: retryAfter } = moving;
          return page({ why: 'unavailable', status: 503, cancelUrl: null, retryAfter });
        }
        // The swap of a tenant restore held the change up until its time was over. Nothing was
        // stored, and the next opening gets the same page.
        if (isWriteHeldUp(error)) {
          const retryAfter = RETRY_SECONDS;
          return page({ why: 'unavailable', status: 503, cancelUrl: null, retryAfter });
        }
        // Nothing below is given the token except to hash it; this holds should that change.
        const withoutToken = (text: string) =>
          isPayToken(token) ? text.replaceAll(token, ':token') : text;
        console.error(`${PAY_ROUTE}: request ${requestId}: ${withoutToken(scrubError(error))}`);
        // A database that is not the one it was routed to: the line of its ids, as everywhere.
        // The app cannot write it, because the error it gets has another name.
        logDatabaseMismatch(error);
        // The app answers 500, or 503 for a lost database, and reports it.
        throw namedError(error, withoutToken);
      }
    });
  },
};
