// The websites this platform makes itself (docs/design/part-45.md D1; Q45.1114). None of them is ever
// read: what an automation wrote there would come back as a fact that proves itself. Whoever asks for
// a reading or does one asks here first, before the gate for outgoing calls and before the list of
// public pages, so that the refusal has its own code; the gate refuses the same domain itself
// (`self_host`), which also covers a link, a redirect, a sitemap, a style sheet and a picture.
//
// Only the domain they all live under is known here, `SITES_DOMAIN`. A tenant's own domain that shows
// a website of ours is known to the hosts of the websites (track TWS1, `isOwnSite` of ../sites/host.ts),
// which does not exist yet: whichever of the two tracks is merged second makes this function call it.
import { normalizeHost, sitesDomainFromEnv } from '@erp/egress';

/** The code of a source that is a website of this platform. */
export const OWN_SITE = 'own_site';

/**
 * Whether a host, in any case, with a final dot or a port, is one of our own websites: `SITES_DOMAIN`
 * or a host under it. The variable is read at each call; empty, nothing is ours.
 */
export async function isOwnSite(host: string): Promise<boolean> {
  const domain = sitesDomainFromEnv();
  if (domain === null) return false;
  const asked = normalizeHost(host.trim().replace(/:\d*$/, ''));
  return asked === domain || asked.endsWith(`.${domain}`);
}
