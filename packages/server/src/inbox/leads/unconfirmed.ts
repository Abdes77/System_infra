// Which facts on a lead's record come from an email whose sender nobody proved (TINB4S08d;
// docs/ARCHITECTURE.md, "What an email's sender proves"). Such a fact stays on the record, where the
// members see it with a mark, and is replaced by a proven one or a member's. Nothing automatic takes a
// phone number, an address or a name with the mark for a contact detail of the person.
//
// The marks are field ids on `tenant.inbox_lead_assessments.unconfirmed` (3635). The assessment writes
// them with its values (`write.ts`), the ingest with the name it takes (`../ingest.ts`), a merge with
// the name it carries (`merge.ts`). A mark is made before the value is on the record and taken away
// after another one is, so a run cut off in between leaves a mark too many and never one too few.
//
// Two things are worked out when it is asked, not stored:
//   - a member's edit takes the mark away at once, by the record's history (`unconfirmedFields`), and
//     from the row with the next assessment;
//   - an email or phone that is the address of an identity on the lead follows that identity: confirmed
//     once it is verified (`verifiedIdentitySql`) or a member's merge confirmed it, and not confirmed
//     while only unproven emails came from it, whoever wrote it there but a member.
//
// What a website visitor typed, into the start form or the chat, has no mark: the AI may act for the
// visitor with it, in their own chat. Who acts without them asks for it (`visitors`): it is read from
// whose key the value is, so it holds for what was taken in before too.

import { sameJson } from '@erp/config';
import { type Actor, commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { HISTORY_LIMIT_MAX, NotFoundError, type RecordRow, type RecordStore } from '@erp/records';
import {
  LEAD_KEY_KINDS,
  normalizeEmailKey,
  normalizePhoneKey,
  provenIdentitySql,
  typedKeySql,
  verifiedIdentitySql,
} from '../leads-resolve.ts';
import { inboxText } from '../text.ts';
import type { LeadBinding } from './binding.ts';
import { LEAD_FACT_KEYS, type LeadFactKey } from './contract.ts';

/** The facts that have a field on the lead (the decision maker has none), by their keys. */
export type FactFields = Partial<Record<Exclude<LeadFactKey, 'decisionMaker'>, string>>;

/** The fields of the facts of a binding, by their keys. */
export function factFields({ fields }: LeadBinding): FactFields {
  return Object.fromEntries(
    LEAD_FACT_KEYS.flatMap((key) => {
      const fieldId = key === 'decisionMaker' ? undefined : fields[key];
      return fieldId ? [[key, fieldId]] : [];
    }),
  );
}

/** `inbox_lead_assessments.unconfirmed`. */
export interface StoredMarks {
  fields?: string[];
  pending?: string[];
}

/** Whether a value of the lead's name says nothing: empty, or the stand-in for an unknown sender. */
export const isNameless = (value: unknown): boolean =>
  value === undefined || value === null || value === '' || value === inboxText('lead.unknown');

/**
 * Of the fields `asked`, those whose value on `lead` comes from an email whose sender is not confirmed
 * (the head of this file). `lead` is as `store` answered it: a field hidden from the store's caller has
 * no value there and is never named. `visitors`: also an email or phone that only a website visitor
 * typed, whom no member confirmed, and which no verified person of this lead gave too.
 */
export async function unconfirmedFields(
  db: TenantDb,
  store: Pick<RecordStore, 'get' | 'history'>,
  lead: Pick<RecordRow, 'id' | 'typeId' | 'values'>,
  asked: FactFields,
  { visitors = false }: { visitors?: boolean } = {},
): Promise<Set<string>> {
  const fieldIds = Object.entries(asked)
    .filter(([key, fieldId]) => {
      const value = lead.values[fieldId];
      return key === 'name' ? !isNameless(value) : value !== undefined && value !== null;
    })
    .map(([, fieldId]) => fieldId);
  if (fieldIds.length === 0) return new Set();
  const reach = LEAD_KEY_KINDS.flatMap((kind) => {
    const fieldId = asked[kind];
    const value = fieldId === undefined ? null : lead.values[fieldId];
    if (fieldId === undefined || typeof value !== 'string') return [];
    const key = kind === 'email' ? normalizeEmailKey(value) : normalizePhoneKey(value);
    return key === null ? [] : [{ fieldId, kind, key }];
  });

  const { row, origins } = await db.read(async (tx) => {
    const [found] = await tx.query<{
      unconfirmed: StoredMarks;
      open: boolean;
      written_version: number | null;
      members: string[];
    }>(
      `select unconfirmed, writing_seq is not null as open, written_version,
              array(select w.key from jsonb_each(written_values) w
                     where w.value = 'null'::jsonb) as members
         from tenant.inbox_lead_assessments
        where tenant_id = $1::uuid and lead_id = $2::uuid`,
      [tx.tenantId, lead.id],
    );
    const known =
      reach.length === 0
        ? []
        : await tx.query<{
            field_id: string;
            confirmed: boolean;
            proving: boolean;
            typed: boolean;
          }>(
            `select c.field_id,
                    bool_or(k.source = 'channel' and ${provenIdentitySql('i')}) as proving,
                    bool_or(${typedKeySql('k', 'i')}) as typed,
                    bool_or(${verifiedIdentitySql('i')} or exists (
                      select 1 from tenant.inbox_identity_confirmations said
                       where said.tenant_id = $1::uuid and said.identity_id = i.id)) as confirmed
               from unnest($3::text[], $4::text[], $5::text[]) as c (field_id, kind, value)
               join tenant.inbox_identity_keys k
                 on k.tenant_id = $1::uuid and k.kind = c.kind and k.value = c.value
                and k.lead_id = $2::uuid
               join tenant.inbox_identities i
                 on i.tenant_id = $1::uuid and i.id = k.identity_id and i.lead_id = $2::uuid
                and (k.source = 'channel' or $6::boolean and not ${provenIdentitySql('i')})
              group by c.field_id`,
            [
              tx.tenantId,
              lead.id,
              reach.map((r) => r.fieldId),
              reach.map((r) => r.kind),
              reach.map((r) => r.key),
              visitors,
            ],
          );
    return { row: found, origins: new Map(known.map((k) => [k.field_id, k])) };
  });

  // Read after the marks: a mark is taken away once another value is there, so a value that was replaced
  // since `lead` was read counts as not confirmed, whatever the row says of the new one.
  const now = (await store.get(lead.typeId, lead.id))?.values ?? {};
  const replaced = fieldIds.filter((id) => !sameJson(now[id] ?? null, lead.values[id] ?? null));

  const marked = new Set([
    ...(row?.unconfirmed.fields ?? []),
    ...((row?.open && row.unconfirmed.pending) || []),
  ]);
  const left = new Set(
    fieldIds.filter((fieldId) => {
      if (replaced.includes(fieldId)) return false;
      const origin = origins.get(fieldId);
      if (origin?.confirmed) return false;
      // An identity that proves its keys and is not verified is an address no email proved.
      const unproven = origin?.proving || (visitors && origin?.typed);
      return marked.has(fieldId) || (unproven && !row?.members.includes(fieldId));
    }),
  );
  // What a member changed last is theirs. Up to the last assessment the row says it already.
  const unconfirmed = new Set<string>(replaced);
  let cursor: string | undefined;
  try {
    while (left.size > 0) {
      const page = await store.history(lead.typeId, lead.id, {
        limit: HISTORY_LIMIT_MAX,
        ...(cursor ? { cursor } : {}),
      });
      for (const { version, changes, actor } of page.entries) {
        if (version <= (row?.written_version ?? 0)) return new Set([...unconfirmed, ...left]);
        for (const fieldId of Object.keys(changes)) {
          if (left.delete(fieldId) && actor.system) unconfirmed.add(fieldId);
        }
      }
      cursor = page.nextCursor;
      if (!cursor) break;
    }
  } catch (error) {
    // Deleted since it was read: nothing of it is shown or used.
    if (!(error instanceof NotFoundError)) throw error;
  }
  return new Set([...unconfirmed, ...left]);
}

/** Marks the field `fieldId` of a lead, in the caller's change; its row is made when it has none. */
export const markUnconfirmed = (
  tx: TenantWriteTx,
  lead: { id: string; typeId: string },
  fieldId: string,
) =>
  tx.query(
    `insert into tenant.inbox_lead_assessments as a (tenant_id, lead_id, type_id, unconfirmed)
     values ($1::uuid, $2::uuid, $3::uuid,
             jsonb_build_object('fields', jsonb_build_array($4::text)))
     on conflict (tenant_id, lead_id) do update
       set unconfirmed = jsonb_set(a.unconfirmed, '{fields}',
             coalesce(a.unconfirmed -> 'fields', '[]') || to_jsonb($4::text))
     where not coalesce(a.unconfirmed -> 'fields' ? $4::text, false)`,
    [tx.tenantId, lead.id, lead.typeId, fieldId],
  );

/** `markUnconfirmed` as a change of its own, for a value that is about to be written. */
export const commitMark = (
  db: TenantDb,
  actor: Actor,
  lead: { id: string; typeId: string },
  fieldId: string,
): Promise<void> =>
  commitChange(db, {
    actor,
    action: 'inbox.leads.assess',
    object: { kind: 'inbox_lead_assessment', id: lead.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await markUnconfirmed(tx, lead, fieldId);
    },
    audit: () => ({ step: 'mark' }),
    events: () => [{ topic: 'inbox.leads.assessment', payload: { leadId: lead.id, step: 'mark' } }],
  });

/**
 * Takes the marks of `fieldIds` away, in the caller's change: a proven sender or a member gave the
 * values the record has there now, so they are no assessment's to write over either.
 */
export const clearUnconfirmed = (tx: TenantWriteTx, leadId: string, fieldIds: readonly string[]) =>
  tx.query(
    `update tenant.inbox_lead_assessments
        set unconfirmed = jsonb_set(unconfirmed, '{fields}',
              (unconfirmed -> 'fields') - $3::text[]),
            written_values = written_values - $3::text[]
      where tenant_id = $1::uuid and lead_id = $2::uuid and unconfirmed -> 'fields' ?| $3::text[]`,
    [tx.tenantId, leadId, [...fieldIds]],
  );

/** SQL: whether the lead `lead` (an SQL expression) has a mark on the field `field` (a parameter). */
export const markedSql = (tenant: string, lead: string, field: string): string =>
  `exists (select 1 from tenant.inbox_lead_assessments a
            where a.tenant_id = ${tenant} and a.lead_id = ${lead}
              and a.unconfirmed -> 'fields' ? ${field}::text)`;
