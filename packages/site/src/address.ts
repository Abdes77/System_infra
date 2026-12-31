// The one judge of an address in a document: a page of the site, or a link that may leave it.
// Whatever it does not know is refused. The check and the renderer both ask it.
import { z } from 'zod';
import { KEY_PATTERN, PHONE_PATTERN, SITE_LIMITS } from './limits.ts';

export type SiteAddress = { kind: 'page'; key: string } | { kind: 'link'; href: string };

// Both slashes must be there and a host after them: `URL` also reads `https:host` and `https:///host`.
const HTTPS = /^https:\/\/[^/]/i;
// White space, control characters, and what could end an attribute or be read as a slash.
// biome-ignore lint/suspicious/noControlCharactersInRegex: these are the characters it refuses
const NOT_IN_HTTPS = /[\s\u0000-\u001f\u007f-\u009f\\"'`<>]/;
const MAILTO = /^mailto:/i;
const TEL = /^tel:/i;

function httpsHref(value: string): string | null {
  if (NOT_IN_HTTPS.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const { protocol, hostname, username, password, href } = url;
  if (protocol !== 'https:' || hostname === '' || username !== '' || password !== '') return null;
  // `URL` undoes escapes in a host, and lets a quote stand there: `https://%22.example.com`.
  return NOT_IN_HTTPS.test(href) ? null : href;
}

/**
 * What an address leads to, or null when it may not be followed. The `href` is the address as it
 * is to be written: that of `https:` in the spelling of `URL`, that of `tel:` without spaces.
 * Whether a page with the key exists is for the caller to say.
 */
export function readAddress(value: string): SiteAddress | null {
  if (typeof value !== 'string' || value.length > SITE_LIMITS.address) return null;
  if (KEY_PATTERN.test(value)) return { kind: 'page', key: value };
  if (HTTPS.test(value)) {
    const href = httpsHref(value);
    return href === null ? null : { kind: 'link', href };
  }
  if (MAILTO.test(value)) {
    // One plain address: `?`, `,` and `%` could add recipients or a text, and are not in the pattern.
    const email = value.slice('mailto:'.length);
    if (email.length > SITE_LIMITS.email || !z.regexes.email.test(email)) return null;
    return { kind: 'link', href: `mailto:${email}` };
  }
  if (TEL.test(value)) {
    const phone = value.slice('tel:'.length);
    if (!PHONE_PATTERN.test(phone)) return null;
    return { kind: 'link', href: `tel:${phone.replaceAll(' ', '')}` };
  }
  return null;
}
