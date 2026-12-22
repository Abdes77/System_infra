// The lead notification of TikTok (Q41.917): whether it comes from TikTok, and which leads to
// fetch. The address that receives it is open to anybody, so `verify` says yes to one form only,
// that of the page about leads (doc 1806817494948930): the header X-Open-Signature, HMAC-SHA256
// with the app secret over the raw bytes, in lower-case hex. `read` is for a body that `verify`
// has passed; it takes ids and nothing of what a person answered.
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { at, idAt, listAt, readJson, textAt } from './answer.ts';
import type { WireLeadHook } from './wire.ts';

const HEADER = 'x-open-signature';
const SIGNATURE = /^[0-9a-f]{64}$/;

type Route = NonNullable<ReturnType<WireLeadHook['read']>>[number];

const verify: WireLeadHook['verify'] = (headers, body, secret) => {
  // With an empty key anybody could sign.
  if (secret === '' || !Object.hasOwn(headers, HEADER)) return false;
  const given = headers[HEADER];
  if (typeof given !== 'string' || !SIGNATURE.test(given)) return false;
  const right = bytesToHex(hmac(sha256, utf8ToBytes(secret), body));
  // Constant in time: both are 64 characters and all 64 are always compared, so the time does not
  // tell where the first difference is. (The time of the HMAC grows with the body, which the
  // sender knows; what is refused above depends only on what the sender sent.)
  let differs = 0;
  for (let i = 0; i < right.length; i++) differs |= right.charCodeAt(i) ^ given.charCodeAt(i);
  return differs === 0;
};

/** The id under `key`; undefined for none. TikTok writes 0 where there is none. */
function idOf(entry: unknown, key: string): string | undefined {
  const id = idAt(entry, key);
  return id === undefined || /^0+$/.test(id) ? undefined : id;
}

const read: WireLeadHook['read'] = (body) => {
  let value: unknown;
  try {
    // readJson keeps every digit of an id. It throws for no JSON and for nesting too deep to read.
    value = readJson(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch {
    return null;
  }
  const entries = at(value, 'object') === 1 ? listAt(value, 'entry') : undefined;
  if (entries === undefined) return null;

  const routes = new Map<string, Route>();
  for (const entry of entries) {
    // Leads from direct messages are out of scope.
    if (textAt(entry, 'lead_source') === 'DIRECT_MESSAGE') continue;
    const leadId = idOf(entry, 'id');
    const accountId = idOf(entry, 'advertiser_id');
    const routeKind = accountId === undefined ? 'form' : 'account';
    const routeId = accountId ?? idOf(entry, 'page_id');
    // All or nothing, so that the caller can log the call: a lead left out would go unnoticed.
    if (leadId === undefined || routeId === undefined) return null;
    const key = `${routeKind} ${routeId}`;
    const route = routes.get(key);
    if (route === undefined) routes.set(key, { routeKind, routeId, leadIds: [leadId] });
    else route.leadIds.push(leadId);
  }
  return [...routes.values()];
};

export const leadHook: WireLeadHook = { verify, read };
