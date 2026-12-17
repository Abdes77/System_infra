// The client address of a request, for the per-address limits of the open routes only
// (`route-limiter.ts`). Ported from the owner's repository (`apps/web/src/server/widget/http.ts`,
// `clientIp`, see THIRD_PARTY.md); the options come from the environment, read per call.

/** Which hop of the forwarding chain is the client: deployment settings, never tenant settings. */
export interface ClientIpOptions {
  /** A header the edge sets to the client address and overwrites (`CLIENT_IP_HEADER`). */
  readonly header?: string | null;
  /** Proxies that append to `x-forwarded-for` (`TRUSTED_PROXY_HOPS`, default 1: Vercel). */
  readonly trustedHops?: number;
}

/** The longest address kept; a longer header value is cut. */
const MAX_ADDRESS_LENGTH = 64;

/**
 * `TRUSTED_PROXY_HOPS` and `CLIENT_IP_HEADER`, read per call. An empty, non-numeric or
 * non-positive hop count is the default (1).
 */
function clientIpOptionsFromEnv(): ClientIpOptions {
  const header = (process.env.CLIENT_IP_HEADER ?? '').trim();
  const raw = (process.env.TRUSTED_PROXY_HOPS ?? '').trim();
  // Digits only: `2.5` or `2abc` is not a whole number and counts as the default.
  const hops = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  return {
    header: header === '' ? null : header,
    ...(Number.isInteger(hops) && hops >= 1 ? { trustedHops: hops } : {}),
  };
}

const nonEmpty = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === '' ? null : trimmed;
};

/**
 * The client's address, or null when the request carries none. Entries of `x-forwarded-for` are
 * appended hop by hop, so only the last `trustedHops` were written by proxies of this deployment;
 * anything to their left is whatever the client sent, and a script could pick a fresh one per
 * request. The client is therefore the entry `trustedHops` from the right (1 on Vercel alone,
 * which overwrites what the client sent; 2 behind a CDN that appends too). When the edge sets a
 * header of its own (`cf-connecting-ip`), `CLIENT_IP_HEADER` names it and it wins. Too few
 * entries for the hops configured means the request did not come through the expected proxies:
 * the nearest entry is used, never one further left. `x-real-ip` is the last resort.
 */
export function clientIp(
  request: Request,
  options: ClientIpOptions = clientIpOptionsFromEnv(),
): string | null {
  const fromEdge =
    options.header === undefined || options.header === null
      ? null
      : nonEmpty(request.headers.get(options.header)?.split(',')[0]);
  const chain = (request.headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const hops = Math.max(1, options.trustedHops ?? 1);
  const forwarded = chain.length === 0 ? null : chain[Math.max(0, chain.length - hops)];
  const ip = fromEdge ?? nonEmpty(forwarded) ?? nonEmpty(request.headers.get('x-real-ip'));
  return ip === null ? null : ip.slice(0, MAX_ADDRESS_LENGTH);
}
