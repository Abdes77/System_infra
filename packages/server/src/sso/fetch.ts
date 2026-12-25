// The outgoing calls of OpenID Connect sign-on (docs/design/part-12.md 2.16, step T12ES06a). A
// tenant chooses the issuer, so every request `openid-client` makes (discovery, token, key set)
// goes through the gate for outgoing calls (`../adapters/egress.ts`): public addresses only, port
// 443, no redirect, 10 seconds. `ssoFetch(issuer)` is the library's `customFetch` (fact S1 of
// docs/research/company-sign-on.md): it may call the issuer's host and, once the issuer's
// discovery document was read, the hosts of the endpoints the document names. No client secret,
// header or body of a call reaches a message or a log line.
import type { EgressPolicy, EgressRequest } from '@erp/egress';
import * as client from 'openid-client';
import { egress } from '../adapters/egress.ts';
import { isHostname } from '../domain.ts';
import { isOneDirectory } from './issuer.ts';

/** The time one call may take. */
export const SSO_FETCH_TIMEOUT_MS = 10_000;

const DISCOVERY_PATH = '/.well-known/openid-configuration';
/** The endpoints the server itself calls; the authorization endpoint is the browser's. */
const CALLED_ENDPOINTS = ['token_endpoint', 'jwks_uri', 'userinfo_endpoint'] as const;
/** Statuses a `Response` may not carry a body with. */
const NO_BODY = new Set([204, 205, 304]);

const policyFor = (hosts: Iterable<string>): EgressPolicy => ({
  hosts: [...hosts],
  ports: [443],
  maxRedirects: 0,
  timeoutMs: SSO_FETCH_TIMEOUT_MS,
});

/** The host of an address, or null. Never a pattern: `*` in a host would widen the policy. */
function hostOf(value: unknown): string | null {
  if (typeof value !== 'string' || !URL.canParse(value)) return null;
  const host = new URL(value).hostname;
  return isHostname(host) ? host : null;
}

function bodyOf(body: client.FetchBody): EgressRequest['body'] {
  if (body === undefined || body === null) return undefined;
  if (typeof body === 'string' || body instanceof Uint8Array) return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  throw new TypeError('ssoFetch does not send a stream');
}

/** The hosts of the endpoints a discovery document names; none when it does not parse. */
function namedHosts(document: Uint8Array): string[] {
  let meta: unknown;
  try {
    meta = JSON.parse(new TextDecoder().decode(document));
  } catch {
    return [];
  }
  if (typeof meta !== 'object' || meta === null) return [];
  return CALLED_ENDPOINTS.map((name) => hostOf((meta as Record<string, unknown>)[name])).filter(
    (host): host is string => host !== null,
  );
}

/**
 * The `customFetch` of `openid-client` for one issuer (one per configuration: it remembers the
 * hosts of the discovery document it read). A refused call throws the gate's `EgressError`.
 */
export function ssoFetch(issuer: string): client.CustomFetch {
  const home = hostOf(issuer);
  if (home === null) throw new TypeError('ssoFetch needs an issuer address with a hostname');
  const hosts = new Set([home]);
  return async (url, options) => {
    options.signal?.throwIfAborted();
    const body = bodyOf(options.body);
    const res = await egress().request(
      {
        method: options.method as EgressRequest['method'],
        url,
        headers: options.headers,
        ...(body === undefined ? {} : { body }),
      },
      policyFor(hosts),
    );
    const target = new URL(url);
    if (
      options.method === 'GET' &&
      res.status === 200 &&
      target.hostname === home &&
      target.pathname.endsWith(DISCOVERY_PATH)
    ) {
      for (const host of namedHosts(res.body)) hosts.add(host);
    }
    return new Response(NO_BODY.has(res.status) ? null : new Uint8Array(res.body), {
      status: res.status,
      headers: res.headers,
    });
  };
}

/** Whether the server may call `value` (https, port 443, a host the gate allows); no call is made. */
function callable(value: unknown): boolean {
  const host = hostOf(value);
  return host !== null && egress().check(value as string, policyFor([host])).ok;
}

const isHttps = (value: unknown): boolean =>
  typeof value === 'string' && URL.canParse(value) && new URL(value).protocol === 'https:';

/**
 * Whether the discovery document names one issuer. Microsoft's addresses for every directory
 * (`/common/v2.0`, `/organizations/v2.0`) name a pattern, `…/{tenantid}/v2.0`, and the library then
 * accepts a token of any directory. The admin of any directory can write any address into its
 * `email` claim, so such a token proves nothing about a tenant's verified domain. The address for
 * personal accounts (`/consumers/v2.0`) names one directory, which holds them all: refused too.
 */
export const namesOneIssuer = (config: client.Configuration): boolean =>
  isOneDirectory(config.serverMetadata().issuer);

/**
 * Whether the issuer's discovery works: the document is read through the gate, names the issuer
 * itself (one issuer, `namesOneIssuer`), and has the endpoints a sign-in needs, those the server
 * calls at addresses the gate allows. No client secret is involved. An address of the discovery
 * document in place of the issuer is refused: the library would then not compare the issuer. Why it
 * failed is not told (a tenant's admin must not learn what the network of the platform answers).
 */
export async function discoveryWorks(issuer: string, clientId: string): Promise<boolean> {
  try {
    const server = new URL(issuer);
    // The parsed address, as the library looks at it: a backslash in `issuer` is a slash there.
    if (server.href.includes('/.well-known/')) return false;
    const config = await client.discovery(server, clientId, undefined, client.None(), {
      [client.customFetch]: ssoFetch(issuer),
      timeout: SSO_FETCH_TIMEOUT_MS / 1000,
    });
    const meta = config.serverMetadata();
    return (
      namesOneIssuer(config) &&
      isHttps(meta.authorization_endpoint) &&
      callable(meta.token_endpoint) &&
      callable(meta.jwks_uri)
    );
  } catch {
    return false;
  }
}
