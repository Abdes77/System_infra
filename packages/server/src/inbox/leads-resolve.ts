// Lead resolution of the inbox (docs/design/part-36.md 13 L2; autobuild/SPEC.md QINB.92). Every
// channel identity belongs to one lead, the person. A new identity finds its lead by the keys its
// channel proves (the email channel's sender address; the test channel's `email` and `phone`
// fields; WhatsApp's phone; the widget's start form), normalized: an address in
// lower case, a phone number in E.164 by `libphonenumber-js` (MIT). One lead found: that lead;
// none: a new lead id and the command id of its record, written on the identity before the record
// exists (design D3: ids first, so a retry creates the record once); several: the most recently
// active one, and the count says so. Keys never come from the text of a message: what the
// assessment finds there is stored apart (`source = 'conversation'`, `leads/match.ts`), never names
// the lead of an identity and is no proof anywhere. The other leads that hold one of the
// identity's keys are answered in `others`; the ingest suggests to merge them (design 13 L5).
//
// A key a website visitor typed is no proof (`UNPROVEN_KEY_CHANNELS`; review repair F-1). It may put
// the visitor on the lead of the person who proved it, for the members to see, and never the other
// way round: an identity of a proving channel finds its lead through the keys of proving identities
// only, and which of several leads is the most recently active is judged by them too. So nobody is
// put on a lead a visitor made, nor on one a visitor's keys bridge to; the person who writes after
// the visitor has a lead of their own, and joining the two is a suggestion for a member
// (`unverified_channel_key`, `leads/match.ts`).
//
// An email address is weaker than a phone number the provider verified: a message is put on the lead
// of the address it would be answered at, and anybody can write any address there. Such mail joins the
// lead as before, for the members to see; but the address counts as verified, which merges two leads
// without a member, only once a message of it proved its sender (`verifiedIdentitySql`, TINB4S08c).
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
import { CHANNEL_KINDS, type ChannelKind, type NormalizedInbound } from './channels/contract.ts';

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
 * The key kinds the provider of each channel verifies (QINB.65): what the channel proves
 * (`PROVEN_KEY_KINDS`), and nothing on a channel of `UNPROVEN_KEY_CHANNELS`, the one list this is
 * built from. The test channel stands in for email and WhatsApp: its sender fields are signed with
 * the tenant's own channel secret. Only a key verified on both sides merges two leads without a
 * member, and an email channel's only for an identity that `verifiedIdentitySql` holds of.
 */
export const VERIFIED_KEY_KINDS: Readonly<Record<ChannelKind, readonly LeadKeyKind[]>> =
  Object.fromEntries(
    CHANNEL_KINDS.map((kind) => [
      kind,
      UNPROVEN_KEY_CHANNELS.includes(kind) ? [] : PROVEN_KEY_KINDS[kind],
    ]),
  ) as Record<ChannelKind, readonly LeadKeyKind[]>;

/**
 * An SQL condition: the row `identity` of `tenant.inbox_identities` is of a channel that proves its
 * keys. By the kind stored on it (3616), so it holds after the channel was removed; a row from
 * before has its channel's, and one with neither is of a channel removed before the website chat
 * existed.
 */
export const provenIdentitySql = (identity: string): string =>
  `${identityKindSql(identity)}
   not in (${UNPROVEN_KEY_CHANNELS.map((kind) => `'${kind}'`).join(', ')})`;

/** The channel kind of the row `identity` of `tenant.inbox_identities`, as SQL; '' when unknown. */
const identityKindSql = (identity: string): string =>
  `coalesce(${identity}.channel_kind,
     (select ck.kind from tenant.inbox_channels ck
       where ck.tenant_id = ${identity}.tenant_id and ck.id = ${identity}.channel_id), '')`;

/**
 * An SQL condition: the row `identity` of `tenant.inbox_identities` is an email address. One of an
 * unknown kind (its channel was removed before 3616) counts as one: it may be, and nothing proved it.
 */
export const emailIdentitySql = (identity: string): string =>
  `${identityKindSql(identity)} in ('email', '')`;

/**
 * An SQL condition: the row `message` of `tenant.inbox_messages` is an email the person of its
 * conversation is proven to have sent. The one reading of `sender_proven` (`email/sender-proof.ts`):
 * before the message has its place (`seq`) the column does not say yet whose conversation it is in.
 */
export const provenMailSql = (message: string): string =>
  `(${message}.direction = 'in' and ${message}.sender_proven is true and ${message}.seq is not null)`;

/** An SQL condition: an email of the conversation of the row `thread` (a thread's or a message's) is proven. */
export const provenThreadSql = (thread: string): string =>
  `exists (select 1 from tenant.inbox_messages pm
            where pm.tenant_id = ${thread}.tenant_id
              and pm.conversation_id = ${thread}.conversation_id and ${provenMailSql('pm')})`;

/**
 * An SQL condition: the row `message` of `tenant.inbox_messages` is an email somebody else than the
 * person of its conversation may have written, because whoever knows a Message-ID of theirs can write
 * into it (TINB4S08f): it came from another address (`other_sender`), or it proves no sender in a
 * conversation whose person has written one that does. The one definition of a stranger: the AI does
 * nothing at such a message's word (`ai/reply/job.ts`), and no assessment hears it (`unheardMail`). A
 * conversation in which nobody proved anything and one address alone writes (a contact form, a mailbox
 * whose provider's word is not believed) has none.
 */
export const strangerMailSql = (message: string): string =>
  `(${message}.direction = 'in' and (${message}.other_sender is true
      or ${message}.sender_proven is not true and ${provenThreadSql(message)}))`;

/**
 * An SQL condition: the row `identity` of `tenant.inbox_identities` is a person whose address is
 * verified. As `provenIdentitySql`, and an email address only with an email that proved its sender. It
 * says which keys merge without a member and whose emails count (`lead-scope.ts`), never which lead a
 * message is put on.
 */
export const verifiedIdentitySql = (identity: string): string =>
  `(${provenIdentitySql(identity)} and (not ${emailIdentitySql(identity)}
      or exists (select 1 from tenant.inbox_threads pt
                  where pt.tenant_id = ${identity}.tenant_id and pt.identity_id = ${identity}.id
                    and ${provenThreadSql('pt')})))`;

/**
 * An SQL condition: the key of the row `key` of `tenant.inbox_identity_keys` is only what a website
 * visitor, the row `identity`, typed: no verified person of the same lead gave it too, by their channel
 * or in what they wrote. So nobody takes a person's own address from them by typing it.
 */
export const typedKeySql = (key: string, identity: string): string =>
  `(not ${provenIdentitySql(identity)} and not exists (
      select 1 from tenant.inbox_identity_keys vk
        join tenant.inbox_identities vi
          on vi.tenant_id = vk.tenant_id and vi.id = vk.identity_id and vi.lead_id = vk.lead_id
       where vk.tenant_id = ${key}.tenant_id and vk.kind = ${key}.kind and vk.value = ${key}.value
         and vk.lead_id = ${key}.lead_id and ${verifiedIdentitySql('vi')}))`;

/** Whether the identity is verified (`verifiedIdentitySql`) by what is stored of it. */
export async function isVerified(tx: TenantWriteTx, identityId: string): Promise<boolean> {
  const [row] = await tx.query(
    `select 1 from tenant.inbox_identities i
      where i.tenant_id = $1::uuid and i.id = $2::uuid and ${verifiedIdentitySql('i')}`,
    [tx.tenantId, identityId],
  );
  return row !== undefined;
}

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
  return normalizeKeys(PROVEN_KEY_KINDS[kind], keys);
}

/** The keys of the `allowed` kinds, normalized, each once, sorted; what is no key is dropped. */
export function normalizeKeys(
  allowed: readonly LeadKeyKind[],
  keys: readonly LeadKey[],
): LeadKey[] {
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

/** Takes the transaction-scoped advisory locks of `names`, in a fixed order (no deadlock). */
export async function lockAll(tx: TenantWriteTx, names: readonly string[]): Promise<void> {
  for (const name of [...new Set(names)].sort()) {
    await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [name]);
  }
}

/** The identity being resolved: its id and the lead it already has, if any. */
export interface LeadIdentity {
  id: string;
  leadId: string | null;
}

/** Another lead that holds one of the keys, with the strongest key it shares. */
export interface OtherLead {
  leadId: string;
  /** The kind of that key; email before phone when both are as strong. */
  keyKind: LeadKeyKind;
  /** Where the other lead has the key from: its channel, or only what was written to us. */
  source: 'channel' | 'conversation';
  /**
   * True when the key is verified there (`verifiedIdentitySql`) and this side's channel verifies its
   * kind (`VERIFIED_KEY_KINDS`). Whether an email of this side is proven is the caller's to add.
   */
  verified: boolean;
}

/** A lead that holds one of the keys, and whether the key may name the lead of a new identity. */
export interface LeadHolder extends OtherLead {
  /**
   * True when a key a channel gave the lead may join the identity: one the lead has proven, or any
   * when this identity's channel does not verify it itself (a website visitor joins the lead of the
   * key they typed, also their own from before). So who proves a key never lands on the lead of a
   * visitor who typed it before.
   */
  joins: boolean;
}

/** The most other leads one call answers (the strongest key first, then the oldest lead). */
export const OTHER_LEADS_MAX = 20;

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
  /** The other leads that hold one of `keys`, each once, at most `OTHER_LEADS_MAX`. */
  others: OtherLead[];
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
 * has a lead keeps it; else the lead its keys name (several: one named by a proven key first,
 * then the most recently active); else a new lead id with the command id of its record. Only a key a
 * channel gave (`source = 'channel'`) names a lead, and for an identity of a proving channel only
 * one proven on the other side too (`LeadHolder.joins`); any other key only puts its lead into
 * `others`. Writes the lead on the identity (`lead_id`, `lead_type_id`, and `lead_command_id` for a
 * new lead) and stores the identity's normalized keys with the lead. `keys` are those the channel
 * proves (`provenKeys`); keys of a kind `channel` does not prove are dropped. Never reads another
 * tenant: every statement is of `db.tenantId`.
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
  const holders = await leadsHolding(db, normalized, VERIFIED_KEY_KINDS[channel.kind], leadId);
  if (leadId === null) {
    const found = holders.filter((holder) => holder.joins);
    candidates = found.length;
    if (found[0]) {
      leadId = found[0].leadId;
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
      `insert into tenant.inbox_identity_keys (tenant_id, kind, value, identity_id, lead_id, source)
       values ($1::uuid, $2, $3, $4::uuid, $5::uuid, 'channel')
       on conflict (tenant_id, kind, value, identity_id)
         do update set lead_id = coalesce(tenant.inbox_identity_keys.lead_id, excluded.lead_id),
                       source = 'channel'`,
      [db.tenantId, key.kind, key.value, identity.id, leadId],
    );
  }
  return {
    leadId,
    leadTypeId,
    created,
    leadCommandId,
    candidates,
    keys: normalized,
    others: otherLeads(holders, leadId),
  };
}

/** The bound lead type id of the tenant's inbox (`tenant.inbox_settings`). */
export async function boundLeadType(db: TenantWriteTx): Promise<string> {
  const [row] = await db.query<{ type_id: string | null }>(
    `select bindings -> 'lead' ->> 'typeId' as type_id
       from tenant.inbox_settings where tenant_id = $1::uuid`,
    [db.tenantId],
  );
  if (!row?.type_id) throw new LeadTypeUnboundError();
  return row.type_id;
}

/**
 * Every lead but `except` that holds one of the normalized `keys`, once, with the strongest key it
 * shares: one verified on both sides (its kind is in `verifiedHere`, a channel gave it to the lead,
 * and the identity there is verified), then one a channel gave, then one found in a
 * conversation; email before phone. Leads named by a proven key first, then the most recently
 * active (by the conversations of proving identities, then by any), then by id, so the order is
 * fixed. `except`: the lead the identity has, which is most often the only one, so a person's
 * further messages cost no more than the look-up of the keys.
 */
export async function leadsHolding(
  db: TenantWriteTx,
  keys: readonly LeadKey[],
  verifiedHere: readonly LeadKeyKind[],
  except: string | null,
): Promise<LeadHolder[]> {
  if (keys.length === 0) return [];
  const rows = await db.query<{
    lead_id: string;
    kind: LeadKeyKind;
    source: OtherLead['source'];
    verified: boolean;
    joins: boolean;
  }>(
    `select h.lead_id, h.kind, h.source, h.verified, h.joins
       from (select distinct on (k.lead_id) k.lead_id, k.kind, k.source,
                    k.verified and k.kind = any ($4::text[]) as verified,
                    bool_or(k.source = 'channel' and (k.proven or k.kind <> all ($4::text[])))
                      over (partition by k.lead_id) as joins,
                    bool_or(k.proven) over (partition by k.lead_id) as proven
               from (select ik.lead_id, ik.kind, ik.source,
                            ik.source = 'channel' and ${provenIdentitySql('i')} as proven,
                            ik.source = 'channel' and ${verifiedIdentitySql('i')} as verified
                       from tenant.inbox_identity_keys ik
                       join tenant.inbox_identities i
                         on i.tenant_id = ik.tenant_id and i.id = ik.identity_id
                      where ik.tenant_id = $1::uuid and ik.lead_id is not null
                        and ik.lead_id is distinct from $5::uuid
                        and (ik.kind, ik.value) in (select * from unnest($2::text[], $3::text[]))
                    ) k
              order by k.lead_id, k.verified and k.kind = any ($4::text[]) desc, k.source = 'channel' desc, k.kind) h
       left join tenant.inbox_lead_state s
         on s.tenant_id = $1::uuid and s.lead_id = h.lead_id
      order by h.proven desc,
               (select max(t.last_message_at)
                  from tenant.inbox_identities p
                  join tenant.inbox_threads t on t.tenant_id = $1::uuid and t.identity_id = p.id
                 where p.tenant_id = $1::uuid and p.lead_id = h.lead_id
                   and ${provenIdentitySql('p')}) desc nulls last,
               s.last_message_at desc nulls last, h.lead_id`,
    [db.tenantId, keys.map((k) => k.kind), keys.map((k) => k.value), [...verifiedHere], except],
  );
  return rows.map((r) => ({
    leadId: r.lead_id,
    keyKind: r.kind,
    source: r.source,
    verified: r.verified,
    joins: r.joins,
  }));
}

/**
 * The `holders` that are not `leadId`: the strongest key first, then the oldest lead (ids sort by
 * time), so a repeat answers the same ones; at most `OTHER_LEADS_MAX`, because any number of
 * website visitors may type one address.
 */
export function otherLeads(holders: readonly LeadHolder[], leadId: string): OtherLead[] {
  const rank = (o: OtherLead) => (o.verified ? 0 : o.source === 'channel' ? 1 : 2);
  return holders
    .filter((holder) => holder.leadId !== leadId)
    .sort((a, b) => rank(a) - rank(b) || (a.leadId < b.leadId ? -1 : 1))
    .slice(0, OTHER_LEADS_MAX)
    .map(({ joins: _joins, ...other }) => other);
}
