// What of a lead one of its conversations may be answered with (TINB2 merge repair;
// autobuild/reports/TINB2.merge.md point 5). A lead joins every identity whose keys name the same
// person (`leads-resolve.ts`), and the website chat's email and phone are only typed: nobody
// proved them. So a visitor who types V's address is on V's lead, which the members see and
// judge, but the AI has nobody in between: what it is told, what its guard lets pass and what its
// own handover holds end at the conversation's scope.
//
// The scope of a conversation: its identity, and every identity of the same lead reached from it
// over equal keys (`inbox_identity_keys`) in steps where both sides are of a channel that proves
// its keys (any but `UNPROVEN_KEY_CHANNELS`). A website visitor's scope is so the visitor alone, in
// both directions, and a visitor who types A's email and B's phone is no step between A and B
// (nor does `leads-resolve.ts` put the two on one lead). Two proven channels of one person see each
// other.
// A key only written in a conversation (`source = 'conversation'`, `leads/match.ts`) proves nothing:
// it is no step, nor one of the scope's keys (TINB4's merge with TINB2).
//
// One more step, and only a member makes it (TINB4S04): when they merge two leads, whoever is the
// person of each side is written to `tenant.inbox_identity_confirmations` (`leads/merge.ts`), and
// two identities of one lead with a row of the same decision reach each other. A website visitor
// beside a proven person, or one of two visitors, is nobody's confirmed person and stays apart.
//
// A removed channel takes nobody out of a scope: its identities keep its kind (`channel_kind`), so
// a hold or a message there still counts (review repair F-4).
//
// Emails (TINB4S08c). Anybody can write any address into an email, so one is on the lead of a person
// who may not have written it. The members see it there; an assessment of the lead (`leads/job.ts`),
// which nobody reads before it is on the record, hears it only when it proved its sender
// (`inbox_messages.sender_proven`). A lead nobody on which is verified (`verifiedIdentitySql`) has only
// its writer's own emails, and hears them all: `leadProof` says which it is, `leadScope` with
// `provenMail` leaves out the conversations without a proven email, and `unheardMail` names the others
// among messages. The scope a reply reads is not narrowed. A message its adapter marked `automated` (the
// receiving server calls its sender forged) is no word of the person on any lead: no reply turn is told
// of it (`ai/reply/generate.ts`), and `unheardMail` always names it. Nor is what a stranger wrote into
// the person's thread (`strangerMailSql`, TINB4S08f).
//
// Read in the caller's tenant only: every statement names `tx.tenantId`.
import type { TenantDb } from '@erp/db';
import { GET_MANY_IDS_MAX } from '@erp/records';
import { CHANNEL_KINDS, type ChannelKind } from './channels/contract.ts';
import {
  emailIdentitySql,
  type LeadKey,
  provenIdentitySql,
  provenMailSql,
  provenThreadSql,
  strangerMailSql,
  verifiedIdentitySql,
} from './leads-resolve.ts';

/**
 * The identity ids of the scope of a conversation, as a query. Parameters: `$1` the tenant id, `$2`
 * the conversation id.
 */
export const SCOPE_IDENTITIES_SQL = `with recursive scope(id) as (
    select t.identity_id from tenant.inbox_threads t
     where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid
    union
    select other.id
      from scope s
      join tenant.inbox_identities i on i.tenant_id = $1::uuid and i.id = s.id
      join tenant.inbox_identities other on other.tenant_id = $1::uuid and other.lead_id = i.lead_id
     where (${provenIdentitySql('i')} and ${provenIdentitySql('other')} and exists (
       select 1 from tenant.inbox_identity_keys mine
         join tenant.inbox_identity_keys theirs
           on theirs.tenant_id = $1::uuid and theirs.kind = mine.kind and theirs.value = mine.value
          and theirs.identity_id = other.id and theirs.source = 'channel'
        where mine.tenant_id = $1::uuid and mine.identity_id = i.id and mine.source = 'channel'))
        or exists (
       select 1 from tenant.inbox_identity_confirmations one
         join tenant.inbox_identity_confirmations two
           on two.tenant_id = $1::uuid and two.suggestion_id = one.suggestion_id
          and two.identity_id = other.id
        where one.tenant_id = $1::uuid and one.identity_id = i.id)
  )
  select id from scope`;

/** Who is on a lead. */
export interface LeadPeople {
  /** The identities resolved to it. */
  identities: number;
  /** Whether one of them is of a channel that proves its keys (any but the website chat). */
  proven: boolean;
}

/**
 * Who is on the lead `leadId` of `db`'s tenant. A lead with a proven identity is that person's: a
 * website visitor who typed their address is on it for the members to see, but writes nothing of
 * its record (`ingest.ts`, `send/job.ts`) and is never who the server picks to answer
 * (`replyConversation`).
 */
export async function leadPeople(db: TenantDb, leadId: string): Promise<LeadPeople> {
  const [row] = await db.read((tx) =>
    tx.query<{ identities: number; proven: boolean | null }>(
      `select count(*)::int as identities, bool_or(${provenIdentitySql('i')}) as proven
         from tenant.inbox_identities i
        where i.tenant_id = $1::uuid and i.lead_id = $2::uuid`,
      [tx.tenantId, leadId],
    ),
  );
  return { identities: Number(row?.identities ?? 0), proven: row?.proven === true };
}

/**
 * The lead the identity `identityId` is on now, and who is on it (`leadPeople`), in one statement:
 * a merge may have moved the identity since its lead was read (`ingest.ts`).
 */
export async function identityPeople(
  db: TenantDb,
  identityId: string,
): Promise<LeadPeople & { leadId: string | null }> {
  const [row] = await db.read((tx) =>
    tx.query<{ lead_id: string | null; identities: number; proven: boolean | null }>(
      `select me.lead_id, count(i.id)::int as identities,
              bool_or(i.id is not null and ${provenIdentitySql('i')}) as proven
         from tenant.inbox_identities me
         left join tenant.inbox_identities i
           on i.tenant_id = me.tenant_id and i.lead_id = me.lead_id
        where me.tenant_id = $1::uuid and me.id = $2::uuid
        group by me.lead_id`,
      [tx.tenantId, identityId],
    ),
  );
  return {
    leadId: row?.lead_id ?? null,
    identities: Number(row?.identities ?? 0),
    proven: row?.proven === true,
  };
}

/** An SQL condition: the conversation `thread` is no email one, or has an email that proved its sender. */
export const heardThreadSql = (thread: string): string =>
  `(${provenThreadSql(thread)} or not exists (
      select 1 from tenant.inbox_identities mail
       where mail.tenant_id = ${thread}.tenant_id and mail.id = ${thread}.identity_id
         and ${emailIdentitySql('mail')}))`;

/** Whose word an assessment of a lead may take (the head of this file, "Emails"). */
export interface LeadProof {
  /** Somebody on the lead is verified, so an email counts only with a proven sender. */
  verified: boolean;
  /** An email on the lead has no proven sender. */
  unprovenMail: boolean;
}

export async function leadProof(db: TenantDb, leadId: string): Promise<LeadProof> {
  const [row] = await db.read((tx) =>
    tx.query<{ verified: boolean; unproven: boolean }>(
      `select exists (select 1 from tenant.inbox_identities i
                       where i.tenant_id = $1::uuid and i.lead_id = $2::uuid
                         and ${verifiedIdentitySql('i')}) as verified,
              exists (select 1 from tenant.inbox_identities i
                        join tenant.inbox_threads t on t.tenant_id = i.tenant_id and t.identity_id = i.id
                        join tenant.inbox_messages m
                          on m.tenant_id = t.tenant_id and m.conversation_id = t.conversation_id
                       where i.tenant_id = $1::uuid and i.lead_id = $2::uuid
                         and ${emailIdentitySql('i')} and m.direction = 'in'
                         and m.state in ('staged', 'stored') and not ${provenMailSql('m')}) as unproven`,
      [tx.tenantId, leadId],
    ),
  );
  return { verified: row?.verified === true, unprovenMail: row?.unproven === true };
}

/**
 * Which of the messages `ids` to us an assessment of their lead does not hear: one marked `automated`,
 * one a stranger wrote into the person's thread (`strangerMailSql`), and, on a lead with somebody `verified` (`leadProof`), an email that proved no sender.
 */
export async function unheardMail(
  db: TenantDb,
  ids: readonly string[],
  verified: boolean,
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db.read((tx) =>
    tx.query<{ message_id: string }>(
      `select m.message_id from tenant.inbox_messages m
         join tenant.inbox_threads t
           on t.tenant_id = m.tenant_id and t.conversation_id = m.conversation_id
         join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
        where m.tenant_id = $1::uuid and m.message_id = any($2::uuid[]) and m.direction = 'in'
          and (m.automated is not null or ${strangerMailSql('m')}
               or $3::boolean and ${emailIdentitySql('i')} and not ${provenMailSql('m')})`,
      [tx.tenantId, ids, verified],
    ),
  );
  return new Set(rows.map((row) => row.message_id));
}

export interface LeadScope {
  /** Whether every identity of the lead is in the scope: the lead's record is this person's. */
  whole: boolean;
  /** The conversation, then the scope's others, newest first (as many as `getMany` takes). */
  conversationIds: string[];
  /** The scope's own details: the name last given, the channels used, the keys a channel gave. */
  name: string | null;
  channels: ChannelKind[];
  keys: LeadKey[];
}

/**
 * The scope of `conversationId` on the lead `leadId` (its record's); null without a thread.
 * `provenMail`: of its email conversations only those with an email that proved its sender, chosen
 * before the count is cut, so that no number of forged ones displaces them.
 */
export async function leadScope(
  db: TenantDb,
  conversationId: string,
  leadId: string,
  { provenMail = false }: { provenMail?: boolean } = {},
): Promise<LeadScope | null> {
  return db.read(async (tx) => {
    const identities = await tx.query<{
      id: string;
      lead_id: string | null;
      display_name: string | null;
      kind: ChannelKind | null;
    }>(
      `select i.id, i.lead_id, i.display_name, coalesce(i.channel_kind, c.kind) as kind
         from tenant.inbox_identities i
         left join tenant.inbox_channels c on c.tenant_id = i.tenant_id and c.id = i.channel_id
        where i.tenant_id = $1::uuid and i.id in (${SCOPE_IDENTITIES_SQL})
        order by i.last_seen_at desc, i.id`,
      [tx.tenantId, conversationId],
    );
    if (identities.length === 0) return null;
    const ids = identities.map((i) => i.id);
    const [outside] = await tx.query(
      `select 1 from tenant.inbox_identities
        where tenant_id = $1::uuid and lead_id = $2::uuid and id <> all($3::uuid[]) limit 1`,
      [tx.tenantId, leadId, ids],
    );
    const threads = await tx.query<{ conversation_id: string }>(
      `select t.conversation_id from tenant.inbox_threads t
        where t.tenant_id = $1::uuid and t.identity_id = any($2::uuid[])
          ${provenMail ? `and ${heardThreadSql('t')}` : ''}
        order by (t.conversation_id = $3::uuid) desc, t.last_message_at desc nulls last,
                 t.conversation_id
        limit ${GET_MANY_IDS_MAX}`,
      [tx.tenantId, ids, conversationId],
    );
    const keys = await tx.query<LeadKey & Record<string, unknown>>(
      `select distinct kind, value from tenant.inbox_identity_keys
        where tenant_id = $1::uuid and identity_id = any($2::uuid[]) and source = 'channel'
        order by kind, value`,
      [tx.tenantId, ids],
    );
    const used = new Set(identities.map((i) => i.kind));
    return {
      whole: outside === undefined && identities.every((i) => i.lead_id === leadId),
      conversationIds: threads.map((t) => t.conversation_id),
      name: identities.find((i) => i.display_name !== null)?.display_name ?? null,
      channels: CHANNEL_KINDS.filter((kind) => used.has(kind)),
      keys: keys.map((k) => ({ kind: k.kind, value: k.value })),
    };
  });
}

/**
 * Whether what is asked in `conversationId` may be done for the lead `leadId`: read, book or cancel
 * its meetings. Asked when a turn is given its tools and again each time one of them runs. Three
 * things hold:
 *
 *  1. The lead is this person's alone (`LeadScope.whole`).
 *  2. No message waiting for an answer is marked `automated` (a forged sender), and none of the
 *     conversation is half taken in (`staged`: it may be on show already, but has no place yet).
 *  3. On email, every message waiting is of a proven sender, who is the person of the conversation
 *     (`inbox_messages.sender_proven`): anybody can name another person's address in Reply-To or
 *     From, and their mail is then on that person's lead. The messages are counted against the
 *     thread's own numbers, so one stored without its proof or its place counts as not proven.
 *
 * The other channels prove their sender by the provider's signature or the visitor's session.
 */
export async function leadIsTheirs(
  db: TenantDb,
  conversationId: string,
  leadId: string,
): Promise<boolean> {
  const [waiting] = await db.read((tx) =>
    tx.query<{ kind: string | null; expected: number; proven: number; marked: number }>(
      `select coalesce(c.kind, i.channel_kind) as kind,
              t.message_seq - t.handled_through_seq as expected,
              count(m.message_id) filter (where m.sender_proven and m.seq is not null)::int as proven,
              count(m.message_id) filter (where m.automated is not null
                                             or m.state = 'staged')::int as marked
         from tenant.inbox_threads t
         left join tenant.inbox_channels c on c.tenant_id = t.tenant_id and c.id = t.channel_id
         left join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
         left join tenant.inbox_messages m
           on m.tenant_id = t.tenant_id and m.conversation_id = t.conversation_id
          and m.direction = 'in' and (m.seq > t.handled_through_seq or m.state = 'staged')
        where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid
        group by c.kind, i.channel_kind, t.message_seq, t.handled_through_seq`,
      [tx.tenantId, conversationId],
    ),
  );
  if (!waiting || waiting.kind === null || Number(waiting.marked) > 0) return false;
  if (waiting.kind === 'email') {
    const expected = Number(waiting.expected);
    if (expected < 1 || Number(waiting.proven) !== expected) return false;
  }
  return (await leadScope(db, conversationId, leadId))?.whole === true;
}
