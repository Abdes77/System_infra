// The client address of a request, read in one of three ways; the options of all come from the
// environment, read per call. `clientIp` is for the per-address limits of the open routes only
// (`route-limiter.ts`): it always finds some address. `trustedClientIp` is for access decisions
// (the network allow-list, through `clientAddress` of `../network.ts`): only the configured
// source, no fallback. `countedClientIp` is for the limits of the sign-in and the trials per
// network (through `countedAddress` of `../network.ts`). `clientIp` is ported from the owner's repository
// (`apps/web/src/server/widget/http.ts`, see THIRD_PARTY.md).

/** Which hop of the forwarding chain is the client: deployment settings, never tenant settings. */
export interface ClientIpOptions {
  /** A header the edge sets to the client address and overwrites (`CLIENT_IP_HEADER`). */
  readonly header?: string | null;
  /** Proxies that append to `x-forwarded-for` (`TRUSTED_PROXY_HOPS`, 1 to 5; 1 on Vercel). */
  readonly trustedHops?: number;
}

/** The longest address kept; a longer header value is cut. */
const MAX_ADDRESS_LENGTH = 64;

/** The most proxies that may append to `x-forwarded-for`, as the source's schema bounds it. */
const MAX_TRUSTED_HOPS = 5;

/** A header name as the source's schema accepts it (`CLIENT_IP_HEADER`). */
const HEADER_NAME = /^[a-z0-9-]{2,64}$/;

/**
 * Headers every proxy appends to, so their first entry is whatever the client sent: never an
 * edge header (`x-forwarded-for`, and `forwarded` of RFC 7239; docs/DECISIONS.md).
 */
const APPENDED_HEADERS: ReadonlySet<string> = new Set(['x-forwarded-for', 'forwarded']);

/**
 * A hop count of 1 to 5, else the default 1. A larger count would point left of the entries the
 * proxies wrote, at an address the client chose (docs/DECISIONS.md, TOBX closing repair).
 */
function boundedHops(hops: number | undefined): number {
  return hops !== undefined && Number.isInteger(hops) && hops >= 1 && hops <= MAX_TRUSTED_HOPS
    ? hops
    : 1;
}

/**
 * The edge header's name in lower case, or null when it is not a header name `Headers.get`
 * accepts, or is `x-forwarded-for` or `forwarded` (whose leftmost entry the client chooses).
 */
function edgeHeader(header: string | null | undefined): string | null {
  const name = (header ?? '').trim().toLowerCase();
  return HEADER_NAME.test(name) && !APPENDED_HEADERS.has(name) ? name : null;
}

/**
 * `TRUSTED_PROXY_HOPS` and `CLIENT_IP_HEADER`, read per call. A hop count that is not a whole
 * number from 1 to 5 is the default (1); a header name outside `[a-z0-9-]{2,64}`, or
 * `x-forwarded-for` or `forwarded`, is ignored.
 */
function clientIpOptionsFromEnv(): ClientIpOptions {
  const raw = (process.env.TRUSTED_PROXY_HOPS ?? '').trim();
  return {
    header: edgeHeader(process.env.CLIENT_IP_HEADER),
    // One digit 1 to 5 only: `2.5`, `2abc`, `0`, `6` or a 20-digit number counts as the default.
    ...(/^[1-5]$/.test(raw) ? { trustedHops: Number(raw) } : {}),
  };
}

const nonEmpty = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === '' ? null : trimmed;
};

/** The trimmed entries of `x-forwarded-for`, blank ones included; several headers are one list. */
const forwardedEntries = (headers: Headers): string[] =>
  (headers.get('x-forwarded-for') ?? '').split(',').map((entry) => entry.trim());

/**
 * The client's address, or null when the request carries none. Entries of `x-forwarded-for` are
 * appended hop by hop, so only the last `trustedHops` were written by proxies of this deployment;
 * anything to their left is whatever the client sent, and a script could pick a fresh one per
 * request. The client is therefore the entry `trustedHops` from the right (1 on Vercel alone,
 * which overwrites what the client sent; 2 behind a CDN that appends too). When the edge sets a
 * header of its own (`cf-connecting-ip`), `CLIENT_IP_HEADER` names it and it wins. Too few
 * entries for the hops configured means the request did not come through the expected proxies:
 * the nearest entry (the last, written by the proxy in front of the app) is used, never one the
 * client wrote further left. The hops are 1 to 5 and the header a valid name other than
 * `x-forwarded-for` and `forwarded`, else the default; `x-real-ip` is the last resort.
 */
export function clientIp(
  request: Request,
  options: ClientIpOptions = clientIpOptionsFromEnv(),
): string | null {
  const header = edgeHeader(options.header);
  const fromEdge = header === null ? null : nonEmpty(request.headers.get(header)?.split(',')[0]);
  const chain = forwardedEntries(request.headers).filter((entry) => entry.length > 0);
  const hops = boundedHops(options.trustedHops);
  const forwarded =
    chain.length === 0 ? null : chain[chain.length < hops ? chain.length - 1 : chain.length - hops];
  const ip = fromEdge ?? nonEmpty(forwarded) ?? nonEmpty(request.headers.get('x-real-ip'));
  return ip === null ? null : ip.slice(0, MAX_ADDRESS_LENGTH);
}

/**
 * The address an access decision may rest on, as the header wrote it, or null. With
 * `CLIENT_IP_HEADER` set, the value of that header alone: a list there means a proxy appended
 * instead of overwriting, which proves nothing. Otherwise the entry of `x-forwarded-for` that is
 * `TRUSTED_PROXY_HOPS` from the right; blank entries keep their place, and a chain shorter than
 * the hops gives none. Never `x-real-ip` as a fallback, never an entry the client can have
 * written. A value longer than an address can be is none, not cut.
 */
export function trustedClientIp(
  request: Pick<Request, 'headers'>,
  options: ClientIpOptions = clientIpOptionsFromEnv(),
): string | null {
  const header = edgeHeader(options.header);
  let entry: string | undefined;
  if (header === null) {
    const chain = forwardedEntries(request.headers);
    entry = chain[chain.length - boundedHops(options.trustedHops)];
  } else {
    const values = (request.headers.get(header) ?? '').split(',');
    entry = values.length === 1 ? values[0] : undefined;
  }
  const ip = nonEmpty(entry);
  return ip === null || ip.length > MAX_ADDRESS_LENGTH ? null : ip;
}

/**
 * The address a sign-in limit counts by, as the header wrote it, or null: `trustedClientIp`, and,
 * when no edge header is configured, the last entry of a chain shorter than the hops. The nearest
 * proxy wrote that one, so the request came past the outer proxies, and it is still no entry the
 * client wrote. Never `x-real-ip`, which a client can send itself where no proxy sets it.
 */
export function countedClientIp(
  request: Pick<Request, 'headers'>,
  options: ClientIpOptions = clientIpOptionsFromEnv(),
): string | null {
  const trusted = trustedClientIp(request, options);
  if (trusted !== null || edgeHeader(options.header) !== null) return trusted;
  const short = forwardedEntries(request.headers).length < boundedHops(options.trustedHops);
  return short ? trustedClientIp(request, { trustedHops: 1 }) : null;
}
