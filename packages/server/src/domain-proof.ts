// A name of a customer's own that changes hands (keeper's repairs 19; docs/THREAT_MODEL.md, row
// PD-10). That a name belongs to the workspace asking for it is otherwise proven by the hosting
// alone, which looks at where the name points: a DNS record a former customer left behind would
// prove it for anybody. So a name another workspace of ours held before, also one deleted since, is
// given to a new one only while a TXT record stands beside it whose value is that workspace's own.
// A name nobody held before needs nothing of this, nor does a workspace that takes its own back. The
// free address of a website is held the same way; nobody can prove one, so it is never given on.
//
// `platform.hostname_holds` (migration 2090) knows the names by a keyed hash only. The key is
// derived from `HOSTNAME_HASH_KEY`, or from `AUTH_SECRET` where that is empty; the database never
// sees it. A changed key forgets every name held before, except those connected now, which the
// periodic check notes again (docs/RUNBOOK.md, "Device copies: AUTH_SECRET rotation").
//
// The lookup follows the hosting adapter: with HOSTING_API_TOKEN set it asks DNS, without it a mock
// answers from fixtures (none: no record), so tests and a local run ask nobody.
import { createHmac, hkdfSync } from 'node:crypto';
import { platformApi } from '@erp/db';
import type { DnsRecord } from './adapters/hosting.ts';
import { scrubError } from './adapters/scrub.ts';
import { authSecret } from './auth-secret.ts';
import { dnsTxtResolver } from './email/dmarc.ts';

/** The label the record stands at, before the name. */
const PROOF_LABEL = '_workspace-proof';
const PROOF_PREFIX = 'workspace-proof=';

/**
 * The name was held by another workspace before and the record that proves it is not there: nothing
 * was given. `record` is what to create.
 */
export class DomainProofError extends Error {
  constructor(readonly record: DnsRecord) {
    super('domains: the name was held before and is not proven');
    this.name = 'DomainProofError';
  }
}

/** HMAC-SHA256 in hex under a key of its own per purpose. */
function keyed(purpose: 'hold' | 'proof', parts: readonly string[]): string {
  const secret = (process.env.HOSTNAME_HASH_KEY ?? '').trim() || authSecret();
  const key = Buffer.from(hkdfSync('sha256', secret, 'erp-hostname', `v1|${purpose}`, 32));
  return createHmac('sha256', key).update(JSON.stringify(parts)).digest('hex');
}

/** The hash `platform.hostname_holds` knows a name by. */
export const hostnameHash = (hostname: string): string => keyed('hold', [hostname]);

/** The TXT record by which the tenant proves the name; no other tenant or name has its value. */
export const proofRecord = (tenantId: string, hostname: string): DnsRecord => ({
  type: 'TXT',
  name: `${PROOF_LABEL}.${hostname}`,
  value: `${PROOF_PREFIX}${keyed('proof', [tenantId.toLowerCase(), hostname]).slice(0, 40)}`,
});

let mockTxt: Readonly<Record<string, readonly string[]>> = {};
/** Replaces the TXT records the mock lookup finds, by record name (tests). */
export function setMockTxtRecords(next: Readonly<Record<string, readonly string[]>>): void {
  mockTxt = next;
}

/** The TXT values at `name`; none when there is no record or DNS does not answer. */
async function txtAt(name: string): Promise<string[]> {
  if (!process.env.HOSTING_API_TOKEN) return [...(mockTxt[name] ?? [])];
  try {
    return (await dnsTxtResolver()(name)).map((strings) => strings.join('').trim());
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code !== 'ENOTFOUND' && code !== 'ENODATA') {
      console.error('domains: the proof of a name could not be looked up', scrubError(error));
    }
    return [];
  }
}

/**
 * Notes that the tenant holds the name: from now on another tenant needs the proof for it. `asOf` is
 * when the name was seen to be the tenant's, for a caller that acts on a row it read before.
 */
export async function holdName(tenantId: string, hostname: string, asOf?: Date): Promise<void> {
  await platformApi().hostname_hold(tenantId, hostnameHash(hostname), asOf);
}

/** The record the tenant still has to create before it may have the name; null: none. */
export async function missingProof(tenantId: string, hostname: string): Promise<DnsRecord | null> {
  if (!(await platformApi().hostname_held_by_other(tenantId, hostnameHash(hostname)))) return null;
  const record = proofRecord(tenantId, hostname);
  return (await txtAt(record.name)).includes(record.value) ? null : record;
}
