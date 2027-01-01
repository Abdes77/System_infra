// The addresses of an `email` step that nobody confirmed (TINB4-S08d-3; docs/ARCHITECTURE.md, "What an
// email's sender proves"). Anybody can write any address into an email, so what a lead or a
// conversation has from one is no address to mail by itself. Who proved what is the inbox's to say:
// the identities (`verifiedIdentitySql`) and the marks on the lead (`../inbox/leads/unconfirmed.ts`).
//
// Judged by the address, among the leads and conversations the run can come to: its own record, those
// its steps made, and what these refer to. So it makes no difference whether the step names the lead's
// field, a computed field over it, the writer's address on the conversation, or a record an earlier step
// copied it to. The inbox's records are read with its own store, as the run may hold a value of one it
// may not read; nothing of them goes to the run but which addresses are left out.
//
// An address is left out when it is the writing address of a person of these leads and conversations
// whom no email proved, or what a website visitor of them gave as theirs in the start form of the chat;
// when it is the email of a lead and marked, or only typed in the website chat; or when the inbox wrote
// such a one to a lead and a member changed it since. Never one that a lead has as its confirmed email,
// that a proven person of them writes from, or that the step holds itself: it is written in the formula,
// or the formula reads nothing of the run. What somebody only wrote in a text (a name, a sentence) is
// nobody's address here, neither for them nor against: else whoever writes to the company could confirm
// one, or keep the mail from its own people.
import type { RecordRow, RecordStore } from '@erp/records';
import { HISTORY_LIMIT_MAX, NotFoundError } from '@erp/records';
import { readBinding } from '../inbox/binding.ts';
import { readLeadBinding } from '../inbox/leads/binding.ts';
import { markedSql, unconfirmedFields } from '../inbox/leads/unconfirmed.ts';
import {
  normalizeEmailKey,
  provenIdentitySql,
  typedKeySql,
  verifiedIdentitySql,
} from '../inbox/leads-resolve.ts';
import { InboxBindingError, inboxRecords } from '../inbox/records.ts';
import { evaluatorOf } from './plans.ts';
import type { StepContext } from './steps/index.ts';

/** An address with the formulas of the step that gave it. */
export interface GivenAddress {
  address: string;
  formulas: readonly string[];
}

/** An email that proves who wrote it is being taken in: the step is run again, when that is known. */
export class SenderPendingError extends Error {
  readonly code = 'sender_pending';
  constructor() {
    super('workflow email: the sender of an address is being confirmed');
    this.name = 'SenderPendingError';
  }
}

const keyOf = (address: string): string => normalizeEmailKey(address) ?? address.toLowerCase();

/** The inbox's own store and the types it serves; null where the inbox has none now. */
async function inboxStore(
  ctx: StepContext,
): Promise<{ store: RecordStore; types: ReadonlySet<string> } | null> {
  try {
    const { tenantId, idempotencyKey } = ctx.job;
    const { store, bindings } = await inboxRecords(tenantId, { requestId: idempotencyKey });
    return { store, types: new Set(Object.values(bindings).map((b) => b.typeId)) };
  } catch (error) {
    if (error instanceof InboxBindingError) return null;
    throw error;
  }
}

/** Those of `given` that must not be written to unless the step says so, as they were given. */
export async function unconfirmedAddresses(
  ctx: StepContext,
  given: readonly GivenAddress[],
): Promise<Set<string>> {
  const { db } = ctx.job;
  const evaluator = evaluatorOf(ctx);
  const asked = new Map<string, string>();
  for (const { address, formulas } of given) {
    const key = keyOf(address);
    const held = await Promise.all(formulas.map((f) => evaluator.heldBy(f)));
    const own = held.some((h) => h.constant || h.texts.some((text) => keyOf(text.trim()) === key));
    if (!own) asked.set(key, address);
  }
  const none = new Set<string>();
  if (asked.size === 0) return none;
  // Also bindings that no longer fit: what was marked under them stands.
  const [inbox, leads] = [(await readBinding(db)).stored, (await readLeadBinding(db)).stored];
  const leadType = leads?.typeId ?? inbox?.lead.typeId;
  if (leadType === undefined) return none;
  const own = await inboxStore(ctx);
  // The lead binding may name a type of before the inbox was bound again: read as the principal.
  const storeFor = (typeId: string) => (own?.types.has(typeId) ? own.store : ctx.principal.store);
  const bound = inbox ? [inbox.lead.typeId, inbox.inbox_conversation.typeId] : [];
  const wanted = [...new Set([leadType, ...bound])];
  const { rows, met } = await evaluator.recordsWithin(wanted, storeFor);
  if (met.length === 0) return none;

  const people = await peopleWith(ctx, [...asked.keys()], met);
  const confirmed = new Set(people.filter((p) => p.confirmed).map((p) => p.value));
  const suspect = new Set(people.filter((p) => !p.confirmed).map((p) => p.value));
  const fieldId = leads?.fields.email;
  for (const lead of fieldId === undefined ? [] : rows) {
    if (lead.typeId !== leadType || fieldId === undefined) continue;
    const store = storeFor(leadType);
    const email = lead.values[fieldId];
    const key = typeof email === 'string' ? keyOf(email) : null;
    if (key !== null && asked.has(key)) {
      const marked = await unconfirmedFields(
        db,
        store,
        lead,
        { email: fieldId },
        { visitors: true },
      );
      (marked.has(fieldId) ? suspect : confirmed).add(key);
    }
    const left = [...asked.keys()].filter((k) => !suspect.has(k) && !confirmed.has(k));
    if (left.length > 0) {
      for (const k of await writtenBefore(ctx, store, lead, fieldId, left)) suspect.add(k);
    }
  }
  const pending = people.some((p) => p.pending && !p.confirmed && !confirmed.has(p.value));
  if (pending && !ctx.job.lastAttempt) throw new SenderPendingError();
  return new Set(
    [...asked].flatMap(([key, address]) =>
      suspect.has(key) && !confirmed.has(key) ? [address] : [],
    ),
  );
}

/**
 * Of the keys `keys`, those a person of the leads and conversations `ids` writes from, or gave in the
 * start form of the website chat, which proves nothing: whether one of them is confirmed, and whether an
 * email that proves its sender is being taken in from one. Not what a visitor typed and a verified person
 * of the lead gave too (`typedKeySql`).
 */
function peopleWith(ctx: StepContext, keys: string[], ids: string[]) {
  return ctx.job.db.read((tx) =>
    tx.query<{ value: string; confirmed: boolean; pending: boolean }>(
      `select k.value,
              bool_or(${verifiedIdentitySql('i')} or exists (
                select 1 from tenant.inbox_identity_confirmations said
                 where said.tenant_id = $1::uuid and said.identity_id = i.id)) as confirmed,
              bool_or(exists (
                select 1 from tenant.inbox_threads t
                  join tenant.inbox_messages m
                    on m.tenant_id = $1::uuid and m.conversation_id = t.conversation_id
                 where t.tenant_id = $1::uuid and t.identity_id = i.id and m.direction = 'in'
                   and m.state = 'staged' and m.sender_proven is true and m.seq is null)) as pending
         from tenant.inbox_identity_keys k
         join tenant.inbox_identities i on i.tenant_id = $1::uuid and i.id = k.identity_id
        where k.tenant_id = $1::uuid and k.kind = 'email' and k.source = 'channel'
          and k.value = any($2::text[])
          and (${provenIdentitySql('i')} or ${typedKeySql('k', 'i')})
          and (i.lead_id = any($3::uuid[]) or i.id in (
                 select th.identity_id from tenant.inbox_threads th
                  where th.tenant_id = $1::uuid and th.conversation_id = any($3::uuid[])))
        group by k.value`,
      [tx.tenantId, keys, ids],
    ),
  );
}

/**
 * Of `keys`, those the inbox wrote to the field `fieldId` of `lead`, when it still has its mark or only
 * a website visitor typed them.
 */
async function writtenBefore(
  ctx: StepContext,
  store: Pick<RecordStore, 'history'>,
  lead: RecordRow,
  fieldId: string,
  keys: readonly string[],
): Promise<string[]> {
  const [row] = await ctx.job.db.read((tx) =>
    tx.query<{ marked: boolean; typed: string[] }>(
      `select ${markedSql('$1::uuid', '$2::uuid', '$3')} as marked,
              array(select k.value from tenant.inbox_identity_keys k
                      join tenant.inbox_identities i
                        on i.tenant_id = $1::uuid and i.id = k.identity_id and i.lead_id = $2::uuid
                     where k.tenant_id = $1::uuid and k.lead_id = $2::uuid and k.kind = 'email'
                       and k.value = any($4::text[]) and ${typedKeySql('k', 'i')}
                       and not exists (
                         select 1 from tenant.inbox_identity_confirmations said
                          where said.tenant_id = $1::uuid and said.identity_id = i.id)) as typed`,
      [tx.tenantId, lead.id, fieldId, keys],
    ),
  );
  const asked = row?.marked ? keys : (row?.typed ?? []);
  if (asked.length === 0) return [];
  try {
    const { entries } = await store.history(lead.typeId, lead.id, { limit: HISTORY_LIMIT_MAX });
    const written = entries.flatMap(({ actor, changes }) => {
      const after = actor.system ? changes[fieldId]?.[1] : null;
      return typeof after === 'string' ? [keyOf(after)] : [];
    });
    return asked.filter((key) => written.includes(key));
  } catch (error) {
    if (error instanceof NotFoundError) return [];
    throw error;
  }
}
