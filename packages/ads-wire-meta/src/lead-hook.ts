// Meta's notification about new leads (Q41.725). It arrives on an open address, so nothing in it
// counts before `verify` said yes, and neither function ever throws, whatever is sent.
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { hexToBytes, isBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { part } from './answers.ts';
import { readJson } from './json.ts';
import type { WireLeadHook } from './wire.ts';

const HEADER = 'x-hub-signature-256';

/** Looks at every byte, so that the time taken does not tell how many of them fit. */
const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.reduce((diff, byte, i) => diff | (byte ^ (b[i] ?? 0)), a.length ^ b.length) === 0;

/** An id as its digits. Ids have 64 bits at most, so a longer number is none. */
function idOf(value: unknown): string | null {
  const id = typeof value === 'number' ? String(value) : value;
  return typeof id === 'string' && /^\d{1,20}$/.test(id) ? id : null;
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export const leadHook: WireLeadHook = {
  /** Over the raw bytes: Meta signs its own way of writing the JSON, which reading would lose. */
  verify(headers, body, secret) {
    const header = part(headers, HEADER);
    const signature = typeof header === 'string' ? /^sha256=([0-9a-f]{64})$/.exec(header)?.[1] : '';
    // Anyone can sign with an empty secret.
    if (!signature || typeof secret !== 'string' || secret.trim() === '' || !isBytes(body)) {
      return false;
    }
    return sameBytes(hmac(sha256, utf8ToBytes(secret), body), hexToBytes(signature));
  },

  /** A lead or Page whose id cannot be read is left out; the others still count. */
  read(body) {
    let json: unknown;
    try {
      json = readJson(body);
    } catch {
      return null;
    }
    if (part(json, 'object') !== 'page') return null;
    const pages = new Map<string, Set<string>>();
    for (const entry of listOf(part(json, 'entry'))) {
      // The entry's id says which Page the notification is about, not `value.page_id`.
      const page = idOf(part(entry, 'id'));
      if (page === null) continue;
      for (const change of listOf(part(entry, 'changes'))) {
        const lead = idOf(part(change, 'value', 'leadgen_id'));
        if (part(change, 'field') !== 'leadgen' || lead === null) continue;
        const leads = pages.get(page) ?? new Set();
        pages.set(page, leads.add(lead));
      }
    }
    if (pages.size === 0) return null;
    return [...pages].map(([routeId, leads]) => ({
      routeKind: 'page',
      routeId,
      leadIds: [...leads],
    }));
  },
};
