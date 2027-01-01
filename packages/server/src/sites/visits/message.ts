// What a page tells of a visit, read from the fields of `POST /_s/v` (track TWS3, step TWS3S07;
// autobuild/SPEC.md "Contracts of this track", Q45.305, Q45.311). Everything here is a stranger's
// input: only ids, the events of a closed form and the two parts of the source are taken; no other
// field is read and nothing is logged. Pure: no database and no clock.
import type { BeaconSource } from '@erp/db';
import { BEACON, eventOf, KEY_PATTERN } from '@erp/site';
import { isHostname } from '../../domain.ts';
import type { FormValues } from '../door/request.ts';
import { cutLanding, LANDING_MAX } from '../visitor.ts';

/** One message, ready to be a row but for the site, the visitor and the time. */
export interface BeaconMessage {
  versionId: string;
  pageKey: string;
  /** Only events of a known form, in the order sent; empty: there is nothing to write. */
  events: string[];
  /** The source as sent, for a visitor with advertising; null: the cut one is kept. */
  whole: BeaconSource | null;
  cut: BeaconSource | null;
}

const VERSION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/**
 * Path and query as `location` has them: one slash in front, printable ASCII, no fragment. Anything
 * else could name a host, ours or a stranger's, and is kept cut only.
 */
const PATH_AND_QUERY = /^\/(?![/\\])[\x21\x22\x24-\x7e]*$/;

/** The value of a field sent exactly once. */
export const only = (body: FormValues, name: string): string | null =>
  body[name]?.length === 1 ? (body[name][0] ?? null) : null;

/**
 * The host name of the referring address, which is all that is ever kept of it; null for none, for an
 * IP address and for a name of the site's own.
 */
export function referrerHost(ref: string | null, own: readonly string[]): string | null {
  if (ref === null) return null;
  let url: URL;
  try {
    url = new URL(ref);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const name = url.hostname.replace(/\.$/, '');
  // An IPv4 address is written with digits and dots here, and no address is ever kept.
  if (!isHostname(name) || /^[0-9.]+$/.test(name)) return null;
  return own.includes(name) ? null : name;
}

/**
 * The message in a form body, or null when it is none of ours: it names no one version (a UUID in
 * lower case) and page. `marketing`: whether the visitor has advertising; `hosts`: names of the
 * site, which are no referrer.
 */
export function readMessage(
  body: FormValues,
  visitor: { marketing: boolean; hosts: readonly string[] },
): BeaconMessage | null {
  const versionId = only(body, 'v');
  const pageKey = only(body, 'p');
  if (versionId === null || !VERSION.test(versionId)) return null;
  if (pageKey === null || !KEY_PATTERN.test(pageKey)) return null;
  const events = (body.e ?? []).slice(0, BEACON.events).filter((text) => eventOf(text) !== null);
  const message: BeaconMessage = { versionId, pageKey, events, whole: null, cut: null };
  if (!events.includes('view')) return message;

  const sent = only(body, 'from');
  const from = sent === null || sent.includes('\0') || /\p{Surrogate}/u.test(sent) ? null : sent;
  const ref = referrerHost(only(body, 'ref'), visitor.hosts);
  const cut = cutLanding(from);
  if (cut === null && ref === null) return message;
  message.cut = { from: cut, ref };
  const asSent = from === null || (from.length <= LANDING_MAX && PATH_AND_QUERY.test(from));
  if (visitor.marketing && asSent) message.whole = { from, ref };
  return message;
}
