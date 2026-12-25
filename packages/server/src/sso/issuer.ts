// Whose people can have an account behind an OpenID Connect issuer. No claim and no field of the
// discovery document says so; the few certain shapes are recognised here and everything else is
// `unknown`: there an address counts as proved only when the provider says so (`email_verified`) or
// the workspace's administrator has stated that only the company's people can sign in through the
// application (`oidc.companyOnly`). Pure: no request, no database. The rule that uses it is
// `./oidc.ts`; what an unproved address may still do is `./identity.ts`.
import { parseUrl } from '@erp/egress';

/**
 * - `google`: accounts of every organisation and of nobody's; the claim `hd` names the organisation.
 * - `shared`: anybody can have an account; no statement changes that.
 * - `own`: one organisation's own, by its shape or by the administrator's statement.
 * - `unknown`: nothing is known of it.
 */
export type OidcIssuerKind = 'google' | 'shared' | 'own' | 'unknown';

/** The directory that holds every personal Microsoft account; `consumers` is its other name. */
const PERSONAL_DIRECTORY = '9188040d-6c67-4c5b-b112-36a304b66dad';

/** Issuers where anybody can have an account, by host. */
const SHARED_HOSTS = new Set(['appleid.apple.com', 'gitlab.com']);

const MICROSOFT_HOST = 'login.microsoftonline.com';
/** Microsoft's addresses for more than one directory, as they are typed. */
const MICROSOFT_OPEN = /^\/(common|organizations|consumers)(\/|$)/i;
const MICROSOFT_DIRECTORY = /^\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\/v2\.0\/?$/i;
/** An Okta organisation: one label in front of Okta's domain. */
const OKTA_HOST = /^[a-z0-9-]+\.(okta|oktapreview|okta-emea)\.com$/;

/** Whether the issuer is one directory of its own: no pattern of many, not the personal accounts. */
export const isOneDirectory = (issuer: string): boolean =>
  !issuer.includes('{') && !issuer.toLowerCase().includes(PERSONAL_DIRECTORY);

/**
 * The kind of `issuer`: for a sign-in the one of the discovery document (`consumers` shows itself
 * only there), for a setting the stored text. `verifiedDomains`: those of the workspace.
 */
export function issuerKind(
  issuer: string,
  known: { verifiedDomains: readonly string[]; companyOnly?: boolean },
): OidcIssuerKind {
  const url = parseUrl(issuer);
  if (url !== null) {
    const host = url.hostname.replace(/\.$/, '');
    if (host === 'accounts.google.com') return 'google';
    // The shared ones first: whatever is said or verified, they stay shared.
    if (!isOneDirectory(issuer) || SHARED_HOSTS.has(host)) return 'shared';
    if (host === MICROSOFT_HOST) {
      if (MICROSOFT_OPEN.test(url.pathname)) return 'shared';
      if (MICROSOFT_DIRECTORY.test(url.pathname)) return 'own';
    }
    if (OKTA_HOST.test(host)) return 'own';
    if (known.verifiedDomains.some((d) => host === d || host.endsWith(`.${d}`))) return 'own';
  }
  return known.companyOnly ? 'own' : 'unknown';
}

/**
 * Whether Google's `hd` names one of the workspace's verified domains: the domain itself, nothing
 * below it. Plain ASCII before it is lowered, as `domainOfAddress` (./domains.ts).
 */
export const isAccountOf = (hd: unknown, verifiedDomains: readonly string[]): boolean =>
  typeof hd === 'string' &&
  /^[A-Za-z0-9.-]+$/.test(hd) &&
  verifiedDomains.includes(hd.toLowerCase());
