// Matching of leads (docs/design/part-36.md 13 L2 and L5; autobuild/SPEC.md QINB.65): when two
// leads may be one person, a row of `tenant.inbox_merge_suggestions` records it, once per pair and
// reason. The reason says how sure it is, and with that who may merge:
//   shared_channel_key      the channels of both sides verify the key (`VERIFIED_KEY_KINDS`): the
//                           only one that is merged without a member (`merge.ts`), and not even it
//                           when a member dismissed the pair (`autoMergeableSql`);
//   unverified_channel_key  a channel gave the key to both, but on at least one side a visitor
//                           only typed it (the widget's start form). When both leads have a proven
//                           person (`leadPeople`), that visitor sits beside one of them and is not
//                           known to be either: the two may be strangers, and a member has to be told
//                           so before joining them (TINB4S04, TINB4S08);
//   conversation_key        one side has the key only from what the customer wrote;
//   member                  a member asked for it.
// An address or number the assessment finds in the conversation is stored as a key of its identity
// with `source = 'conversation'` (`recordConversationKeys`): it suggests, and never names the lead
// of an identity (`resolveLead` reads channel keys only).
//
// Every function runs in the caller's write transaction of one tenant (`TenantWriteTx`), every
// statement names `tx.tenantId`, and no suggestion holds a key's value, only its kind. Nothing is
// queued here.
import type { TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  boundLeadType,
  LEAD_KEY_KINDS,
  type LeadKey,
  type LeadKeyKind,
  leadLockKeys,
  leadsHolding,
  lockAll,
  normalizeKeys,
  type OtherLead,
  otherLeads,
} from '../leads-resolve.ts';

export { VERIFIED_KEY_KINDS } from '../leads-resolve.ts';

/** The job that merges the two leads of a suggestion: `job.inbox.leads.merge { suggestionId }`. */
export const INBOX_LEADS_MERGE_JOB = 'inbox.leads.merge';
/** The job that assesses a lead: `job.inbox.leads.assess { leadId, conversationId?, notAFit? }`. */
export const INBOX_LEADS_ASSESS_JOB = 'inbox.leads.assess';

/**
 * An SQL condition: the row `suggestion` of `tenant.inbox_merge_suggestions` may be merged without a
 * member. Only an open one of a key both channels verified, and never a pair a member dismissed,
 * for whatever reason: what a member refused, a later key does not undo. A row the merge itself
 * dismissed names nobody (`decided_by` null) and does not count.
 */
export const autoMergeableSql = (suggestion: string): string =>
  `(${suggestion}.state = 'open' and ${suggestion}.reason = 'shared_channel_key'
     and not exists (
       select 1 from tenant.inbox_merge_suggestions refused
        where refused.tenant_id = ${suggestion}.tenant_id
          and refused.lead_id = ${suggestion}.lead_id
          and refused.other_lead_id = ${suggestion}.other_lead_id
          and refused.state = 'dismissed' and refused.decided_by is not null))`;

/** Why two leads may be one person (`inbox_merge_suggestions.reason`). */
export type MergeReason =
  | 'shared_channel_key'
  | 'unverified_channel_key'
  | 'conversation_key'
  | 'member';

/** The reason a lead of `ResolvedLead.others` is suggested with. */
export function reasonOf(other: OtherLead): MergeReason {
  if (other.verified) return 'shared_channel_key';
  return other.source === 'channel' ? 'unverified_channel_key' : 'conversation_key';
}

export interface MergePair {
  leadId: string;
  otherLeadId: string;
  reason: MergeReason;
  /** The kind of the shared key; null only for the reason `member`. */
  keyKind: LeadKeyKind | null;
}

/**
 * Writes the suggestion to merge two leads, the pair ordered, and returns its id. Null, and nothing
 * written, when the pair is one lead, when an identity or lead state of this tenant knows only one
 * of them or none, when the pair is merged already, and when it has a suggestion of this reason
 * (also a dismissed one: what a member refused does not come back).
 */
export async function suggestMerge(tx: TenantWriteTx, pair: MergePair): Promise<string | null> {
  if (pair.leadId.toLowerCase() === pair.otherLeadId.toLowerCase()) return null;
  const typeId = await boundLeadType(tx);
  const [row] = await tx.query<{ id: string }>(
    `insert into tenant.inbox_merge_suggestions
       (tenant_id, id, type_id, lead_id, other_lead_id, reason, key_kind)
     select $1::uuid, $2::uuid, $3::uuid, p.lead_id, p.other_lead_id, $6, $7
       from (select least($4::uuid, $5::uuid) as lead_id,
                    greatest($4::uuid, $5::uuid) as other_lead_id) p
      where not exists (
              select 1 from tenant.inbox_merge_suggestions m
               where m.tenant_id = $1::uuid and m.lead_id = p.lead_id
                 and m.other_lead_id = p.other_lead_id and m.state = 'merged')
        and not exists (
              select 1 from unnest(array[p.lead_id, p.other_lead_id]) as l (id)
               where not exists (select 1 from tenant.inbox_lead_state s
                                  where s.tenant_id = $1::uuid and s.lead_id = l.id)
                 and not exists (select 1 from tenant.inbox_identities i
                                  where i.tenant_id = $1::uuid and i.lead_id = l.id))
     on conflict (tenant_id, lead_id, other_lead_id, reason) do nothing
     returning id`,
    [tx.tenantId, newId(), typeId, pair.leadId, pair.otherLeadId, pair.reason, pair.keyKind],
  );
  return row?.id ?? null;
}

export interface ConversationKeys {
  leadId: string;
  /** The identity whose conversation the keys were found in; it must belong to `leadId`. */
  identityId: string;
  /** As written: normalized here, and dropped when they do not normalize. */
  keys: readonly LeadKey[];
}

/**
 * Stores the addresses and numbers found in a conversation as `conversation` keys of its identity,
 * and suggests to merge every other lead that holds one of them (`conversation_key`). A key the
 * identity has already stays as it is, so a channel key stays one; only one whose lead was deleted
 * (`detachGone` of the ingest) gets the identity's new lead. When the identity is not of this
 * lead (any more: a merge moved it) nothing is written. Returns how many keys were new to
 * the lead and the ids of the suggestions written.
 *
 * It takes the same advisory locks of the keys as the ingest, before it reads: call it first in the
 * change, so that a message proving the key at the same moment is not missed and nothing deadlocks.
 */
export async function recordConversationKeys(
  tx: TenantWriteTx,
  input: ConversationKeys,
): Promise<{ stored: number; suggestionIds: string[] }> {
  const { leadId, identityId } = input;
  const keys = normalizeKeys(LEAD_KEY_KINDS, input.keys);
  const suggestionIds: string[] = [];
  if (keys.length === 0) return { stored: 0, suggestionIds };
  await lockAll(tx, leadLockKeys(tx.tenantId, keys));
  // Held until the change ends, so a merge cannot move the identity between this and the keys.
  const identity = await tx.query(
    `select 1 from tenant.inbox_identities
      where tenant_id = $1::uuid and id = $2::uuid and lead_id = $3::uuid for share`,
    [tx.tenantId, identityId, leadId],
  );
  if (identity.length === 0) return { stored: 0, suggestionIds };
  const stored = await tx.query(
    `insert into tenant.inbox_identity_keys (tenant_id, kind, value, identity_id, lead_id, source)
     select $1::uuid, k.kind, k.value, $2::uuid, $3::uuid, 'conversation'
       from unnest($4::text[], $5::text[]) as k (kind, value)
     on conflict (tenant_id, kind, value, identity_id)
       do update set lead_id = excluded.lead_id
        where tenant.inbox_identity_keys.lead_id is null
     returning kind`,
    [tx.tenantId, identityId, leadId, keys.map((k) => k.kind), keys.map((k) => k.value)],
  );
  // Found in a text: nothing here is verified, whatever the other side's channel. Written in the
  // order of the lead ids, as the ingest writes the suggestions of one reason: two changes that
  // suggest the same pairs then wait for each other and never deadlock.
  const others = otherLeads(await leadsHolding(tx, keys, [], leadId), leadId);
  others.sort((x, y) => (x.leadId < y.leadId ? -1 : 1));
  for (const other of others) {
    const id = await suggestMerge(tx, {
      leadId,
      otherLeadId: other.leadId,
      reason: 'conversation_key',
      keyKind: other.keyKind,
    });
    if (id) suggestionIds.push(id);
  }
  return { stored: stored.length, suggestionIds };
}
