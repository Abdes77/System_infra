// Q41.1023: LinkedIn's notification that a lead arrived. Anyone can send to our address, so nothing
// in a body counts before `verify` said yes. Neither function throws.
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { idOf } from './ids.ts';
import { isObject, readJson } from './json.ts';
import type { WireLeadHook } from './wire.ts';

const HEADER = 'x-li-signature';
/** Stands before the raw body in what LinkedIn signs, and not in the header. */
const PREFIX = 'hmacsha256=';

/** The time depends on the length alone, not on where the texts differ. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let different = 0;
  for (let i = 0; i < a.length; i += 1) different |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return different === 0;
}

export const leadHook: WireLeadHook = {
  verify: (headers, body, secret) => {
    try {
      // Everybody knows the signature an empty secret gives.
      if (typeof secret !== 'string' || secret === '') return false;
      const sent = Object.entries(headers).filter(([name]) => name.toLowerCase() === HEADER);
      const signature: unknown = sent[0]?.[1];
      // Twice, in two cases of its name: nobody can say which one LinkedIn sent.
      if (sent.length !== 1 || typeof signature !== 'string') return false;
      if (!/^[0-9a-f]{64}$/.test(signature)) return false;
      const signed = concatBytes(utf8ToBytes(PREFIX), body);
      return sameText(signature, bytesToHex(hmac(sha256, utf8ToBytes(secret), signed)));
    } catch {
      return false;
    }
  },
  read: (body) => {
    const json = readJson(body);
    const told = json.ok && isObject(json.value) ? json.value : {};
    if (told.type !== 'LEAD_ACTION' || !isObject(told.owner)) return null;
    // Leads that came without an ad belong to an organization.
    const routeId = idOf(told.owner.sponsoredAccount, 'sponsoredAccount');
    if (routeId === null) return null;
    if (told.leadAction === 'DELETED') return [{ routeKind: 'account', routeId, leadIds: [] }];
    const lead = idOf(told.leadGenFormResponse, 'leadGenFormResponse');
    return lead === null ? null : [{ routeKind: 'account', routeId, leadIds: [lead] }];
  },
};
