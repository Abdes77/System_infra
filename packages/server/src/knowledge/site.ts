// The website of a knowledge source and the gate policy every call of its crawl uses
// (docs/design/part-37.md M2; autobuild/SPEC.md Q37.5). No database, no network: the address as
// the crawl reads it, and the policy that names the site's own host and its `www.` twin only.
// Redirects are not left to the gate (`maxRedirects: 0`): the crawl follows `Location` itself,
// so every hop is checked by the gate and by the robots.txt of its own host before it is asked.
import type { EgressPolicy } from '@erp/egress';
import { siteHosts } from '@erp/knowledge';

/** A website as the crawl reads it. */
export interface Site {
  /** The start page: `https:`, the host in lower case, no fragment. */
  url: string;
  /** The host of the start page, in lower case (the source's `host`). */
  host: string;
  /** The host without `www.` and its `www.` twin (`siteHosts`): the only hosts the crawl calls. */
  hosts: readonly string[];
}

/** One page answer at most this large (2 MiB). */
export const SITE_MAX_RESPONSE_BYTES = 2_097_152;
/** One call (one hop) waits at most this long. */
export const SITE_TIMEOUT_MS = 5000;

/**
 * The site of an address a person typed: trimmed, `http:` read as `https:`, a bare host name
 * (`example.com/path`) read as `https://example.com/path`, the host in lower case without a
 * trailing dot, the fragment dropped. Null when it is no `http(s)` address with a host. The gate
 * decides whether the result may be called (`egress().check(site.url, sitePolicy(site))`).
 */
export function siteOf(raw: string): Site | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.protocol === 'http:') url.protocol = 'https:';
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (host === '') return null;
  url.hostname = host;
  url.hash = '';
  return { url: url.toString(), host, hosts: siteHosts(host) };
}

/**
 * The gate policy of every call of a site's crawl: its two hosts, port 443, no redirect followed
 * by the gate, 5 s and 2 MiB per call.
 */
export function sitePolicy(site: Site): EgressPolicy {
  return {
    hosts: site.hosts,
    maxRedirects: 0,
    timeoutMs: SITE_TIMEOUT_MS,
    maxResponseBytes: SITE_MAX_RESPONSE_BYTES,
  };
}
