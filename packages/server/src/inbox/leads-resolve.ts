// Lead resolution of the inbox (docs/design/part-36.md 13 L2; autobuild/SPEC.md QINB.92). Every
// channel identity belongs to one lead, the person. A new identity finds its lead by the keys its
// channel proves (the email channel's sender address; the test channel's `email` and `phone`
// fields; TINB2 adds WhatsApp's phone and the widget's start form), normalized: an address in
// lower case, a phone number in E.164 by `libphonenumber-js` (MIT). One lead found: that lead;
// none: a new lead id and the command id of its record, written on the identity before the record
// exists (design D3: ids first, so a retry creates the record once); several: the most recently
// active one (`inbox_lead_state.last_message_at`), and the count says so (the merge suggestion is
// TINB4's). Keys never come from the text of a message.
//
// The identity-to-person model follows the source's `upsertContact` / `contact_identities` of
// `packages/pipeline/src/ingest/ingest.ts` (owner's repository, see THIRD_PARTY.md); its contact
// is the lead here, and the lookup is by proven keys instead of one identity per contact.
//
// Everything runs in the caller's write transaction of one tenant (`TenantWriteTx`), so no key of
// another tenant is ever seen: every statement names `tx.tenantId` and every table is protected.
// The caller takes the advisory locks of `leadLockKeys` first (the ingest does), so two deliveries
// of one new person at the same time resolve to one lead.
import type { TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import type { ChannelKind, NormalizedInbound } from './channels/contract.ts';

export const LEAD_KEY_KINDS = ['email', 'phone'] as const;
export type LeadKeyKind = (typeof LEAD_KEY_KINDS)[number];

/** A key of a person as a channel gives it, or normalized (`normalizeLeadKeys`). */
export interface LeadKey {
  kind: LeadKeyKind;
  value: string;
}

/**
 * The key kinds each channel proves (design 13 L2 and L6): the email channel the sender's
 * address, WhatsApp the phone number, the widget what the visitor gives in its start form, the
 * test channel its `email` and `phone` fields. Messenger and Instagram prove none.
 */
export const PROVEN_KEY_KINDS: Readonly<Record<ChannelKind, readonly LeadKeyKind[]>> = {
  email: ['email'],
  whatsapp: ['phone'],
  widget: ['email', 'phone'],
  test: ['email', 'phone'],
  messenger: [],
  instagram: [],
};

/**
 * The channels whose keys only join a lead, unproven: the website chat's email and phone are what
 * the visitor typed. What acts without a member in between (the AI's context, its guard, its
 * handover) never crosses such a join: `lead-scope.ts`.
 */
export const UNPROVEN_KEY_CHANNELS: readonly ChannelKind[] = ['widget'];

/**
 * The keys a channel proves for the sender of `message`: from the sender fields the adapter
 * filled from the provider (the email channel's sender address is the identity itself), never
 * from the message text. Not yet normalized.
 */
export function provenKeys(kind: ChannelKind, message: NormalizedInbound): LeadKey[] {
  const kinds = PROVEN_KEY_KINDS[kind];
  const keys: LeadKey[] = [];
  if (kinds.includes('email')) {
    const address = kind === 'email' ? message.sender.externalId : message.sender.email;
    if (address) keys.push({ kind: 'email', value: address });
  }
  if (kinds.includes('phone') && message.sender.phone) {
    keys.push({ kind: 'phone', value: message.sender.phone });
  }
  return keys;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** An email address trimmed and in lower case; null when it is no address. */
export function normalizeEmailKey(value: string): string | null {
  const address = value.trim().toLowerCase();
  return address.length <= 254 && EMAIL.test(address) ? address : null;
}

/**
 * A phone number in E.164 (`+15125550100`); null when it is not a valid international number.
 * `00` before the country code counts as `+`; a number without a country code is no key (the
 * workspace's country is not known here, so a guess could join two people).
 */
export function normalizePhoneKey(value: string): string | null {
  const text = value.trim().replace(/^00/, '+');
  if (!text.startsWith('+')) return null;
  const parsed = parsePhoneNumberFromString(text);
  return parsed?.isValid() ? parsed.number : null;
}

/**
 * The keys a channel of `kind` may prove, normalized, each once, sorted (kind, then value). A key
 * of a kind the channel does not prove, and a value that does not normalize, is dropped.
 */
export function normalizeLeadKeys(kind: ChannelKind, keys: readonly LeadKey[]): LeadKey[] {
  const allowed = PROVEN_KEY_KINDS[kind];
  const seen = new Map<string, LeadKey>();
  for (const key of keys) {
    if (!allowed.includes(key.kind) || typeof key.value !== 'string') continue;
    const value =
      key.kind === 'email' ? normalizeEmailKey(key.value) : normalizePhoneKey(key.value);
    if (value === null) continue;
    seen.set(`${key.kind}\u0000${value}`, { kind: key.kind, value });
  }
  return [...seen.values()].sort((a, b) =>
    a.kind === b.kind
      ? a.value < b.value
        ? -1
        : a.value > b.value
          ? 1
          : 0
      : a.kind < b.kind
        ? -1
        : 1,
  );
}

/** The advisory lock names of normalized keys in one tenant (the ingest locks them first). */
export function leadLockKeys(tenantId: string, keys: readonly LeadKey[]): string[] {
  return keys.map((key) => `inbox.key:${tenantId}:${key.kind}:${key.value}`);
}

/** The identity being resolved: its id and the lead it already has, if any. */
export interface LeadIdentity {
  id: string;
  leadId: string | null;
}

export interface ResolvedLead {
  leadId: string;
  /** The bound lead type id written on the identity. */
  leadTypeId: string;
  /** True when this call made the lead id (no identity nor key knew a lead). */
  created: boolean;
  /** The `commandId` of the lead record's create when `created`, else null. */
  leadCommandId: string | null;
  /** How many leads the keys named (more than 1: the most recently active was taken). */
  candidates: number;
  /** The normalized keys stored for the identity. */
  keys: LeadKey[];
}

/** The identity's lead cannot be resolved because the tenant has no bound lead type. */
export class LeadTypeUnboundError extends Error {
  readonly code = 'inbox_not_bound';
  constructor() {
    super('inbox_not_bound');
    this.name = 'LeadTypeUnboundError';
  }
}

/**
 * Resolves the lead of `identity` in the caller's transaction (design 13 L2): an identity that
 * has a lead keeps it; else the lead its keys name (several: the most recently active); else a
 * new lead id with the command id of its record. Writes the lead on the identity (`lead_id`,
 * `lead_type_id`, and `lead_command_id` for a new lead) and stores the identity's normalized keys
 * with the lead. `keys` are those the channel proves (`provenKeys`); keys of a kind `channel`
 * does not prove are dropped. Never reads another tenant: every statement is of `db.tenantId`.
 */
export async function resolveLead(
  db: TenantWriteTx,
  channel: { id: string; kind: ChannelKind },
  identity: LeadIdentity,
  keys: readonly LeadKey[],
): Promise<ResolvedLead> {
  const normalized = normalizeLeadKeys(channel.kind, keys);
  const leadTypeId = await boundLeadType(db);
  let leadId = identity.leadId;
  let created = false;
  let leadCommandId: string | null = null;
  let candidates = 0;
  if (leadId === null) {
    const found = await leadsOfKeys(db, normalized);
    candidates = found.length;
    if (found[0]) {
      leadId = found[0];
    } else {
      leadId = newId();
      leadCommandId = newId();
      created = true;
    }
    await db.query(
      `update tenant.inbox_identities
          set lead_id = $3::uuid, lead_type_id = $4::uuid, lead_command_id = $5::uuid
        where tenant_id = $1::uuid and id = $2::uuid and lead_id is null`,
      [db.tenantId, identity.id, leadId, leadTypeId, leadCommandId],
    );
  }
  for (const key of normalized) {
    await db.query(
      `insert into tenant.inbox_identity_keys (tenant_id, kind, value, identity_id, lead_id)
       values ($1::uuid, $2, $3, $4::uuid, $5::uuid)
       on conflict (tenant_id, kind, value, identity_id)
         do update set lead_id = coalesce(tenant.inbox_identity_keys.lead_id, excluded.lead_id)`,
      [db.tenantId, key.kind, key.value, identity.id, leadId],
    );
  }
  return { leadId, leadTypeId, created, leadCommandId, candidates, keys: normalized };
}

/** The bound lead type id of the tenant's inbox (`tenant.inbox_settings`). */
async function boundLeadType(db: TenantWriteTx): Promise<string> {
  const [row] = await db.query<{ type_id: string | null }>(
    `select bindings -> 'lead' ->> 'typeId' as type_id
       from tenant.inbox_settings where tenant_id = $1::uuid`,
    [db.tenantId],
  );
  if (!row?.type_id) throw new LeadTypeUnboundError();
  return row.type_id;
}

/** The leads the keys name, the most recently active first (then by id, so the order is fixed). */
async function leadsOfKeys(db: TenantWriteTx, keys: readonly LeadKey[]): Promise<string[]> {
  if (keys.length === 0) return [];
  const rows = await db.query<{ lead_id: string }>(
    `select k.lead_id
       from (select distinct lead_id from tenant.inbox_identity_keys
              where tenant_id = $1::uuid and lead_id is not null
                and (kind, value) in (select * from unnest($2::text[], $3::text[]))) k
       left join tenant.inbox_lead_state s
         on s.tenant_id = $1::uuid and s.lead_id = k.lead_id
      order by s.last_message_at desc nulls last, k.lead_id`,
    [db.tenantId, keys.map((k) => k.kind), keys.map((k) => k.value)],
  );
  return rows.map((r) => r.lead_id);
}
