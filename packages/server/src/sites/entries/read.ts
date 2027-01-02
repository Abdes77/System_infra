// What strangers sent to a website, as one member may read it (track TWS8, autobuild/SPEC.md Q45.806).
//
// The rows are ours, the leads are the record store's: of every entry with a lead the caller's own
// store is asked whether the caller may read that lead now, and an entry whose lead it does not give
// is shown without the lead, the person and the answers. So it is for one that was deleted, and for
// one that is only being made. A field that is hidden from the caller takes what the person typed for
// it out, also where there is no lead yet. Visitor, landing address, consent, keys and command are
// not even read here.
import type { TenantDb } from '@erp/db';
import {
  type AccessPolicy,
  type Expr,
  GET_MANY_IDS_MAX,
  NotFoundError,
  QueryLimitError,
  type RecordStore,
  type SchemaView,
  ValidationError,
} from '@erp/records';
import { decodeCursor, encodeCursor } from '../../email/log.ts';
import type { EntryAnswer, EntryPerson, StoredAnswers } from './answers.ts';
import { type EntryBinding, readEntryBinding } from './binding.ts';
import { phoneForms, phoneKey } from './keys.ts';
import type { EntryRow } from './match.ts';
import { isStopped } from './records.ts';
import { ask } from './store.ts';

/** The most entries of one page. */
export const ENTRIES_PAGE_MAX = 50;

/** Who reads: the parts of a request's context this file needs. */
export interface EntryReader {
  db: TenantDb;
  store: RecordStore;
  schema: SchemaView;
  policy: AccessPolicy;
}

/** What nobody hides: it says nothing of the person. */
type EntryHead = {
  id: string;
  siteId: string;
  page: string;
  kind: EntryRow['kind'];
  /** What the booking or the order calls it by; null for a form. */
  reference: string | null;
  state: EntryRow['state'];
  suspect: boolean;
  /** Why it waits or ended. */
  errorCode: string | null;
  /** When it came. */
  at: string;
};
export type EntryView = EntryHead & {
  lead: { typeId: string; recordId: string } | null;
  /** In the place of `person` and `answers`: the caller may not read the lead. */
  hidden?: true;
  /** Null: it was emptied. A member the caller may not read is absent; null is one nobody gave. */
  person?: Partial<EntryPerson> | null;
  answers?: EntryAnswer[] | null;
};

/** An entry as it is read; only this file and the notice see one. */
export type ReadEntry = EntryHead & {
  stamp: string;
  answers: StoredAnswers | null;
  typeId: string | null;
  recordId: string | null;
};

/**
 * The columns of a `ReadEntry`; the alias is `e`. Of a booking `reference` is its time alone: what stands
 * behind it is the hash of the visitor's token (../booking/book.ts), which leaves the database here for
 * nobody.
 */
export const READ_COLUMNS = `e.id::text as id, e.site_id::text as "siteId", e.page_key as page,
  e.kind, case when e.kind = 'booking' then split_part(e.reference, ' ', 1) else e.reference end
  as reference, e.state, e.suspect, e.error_code as "errorCode", e.answers,
  e.type_id::text as "typeId", e.record_id::text as "recordId",
  to_char(e.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as stamp,
  to_char(e.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at`;

const PERSON = ['name', 'email', 'phone'] as const;
type PersonField = (typeof PERSON)[number];

/** Which of the person's fields the caller may not read; `all`: the caller may read no such record. */
export type Closed = ReadonlySet<PersonField> | 'all';

/**
 * What is closed to the caller of an entry of the type `typeId` (null: it has no lead yet, so the
 * bound type is meant). Of a type that is bound no more nobody knows which field is the e-mail: when
 * one of its fields is hidden, all three are.
 */
export function closedTo(
  { schema, policy }: Pick<EntryReader, 'schema' | 'policy'>,
  binding: EntryBinding | null,
  typeId: string | null,
): Closed {
  const of = typeId ?? binding?.typeId;
  // Nothing is bound: there is no record type whose rules could hold.
  if (of === undefined) return new Set();
  const rule = policy.types[of] ?? policy.all;
  if (!rule?.read.allow) return 'all';
  if (binding?.typeId === of) {
    return new Set(PERSON.filter((field) => rule.hidden.includes(binding[field])));
  }
  const fields = schema.types.find((type) => type.id === of)?.fields ?? [];
  return new Set(fields.some((field) => rule.hidden.includes(field.id)) ? PERSON : []);
}

/** The person without what is closed to the caller. */
export const openPerson = (
  person: EntryPerson,
  closed: ReadonlySet<PersonField>,
): Partial<EntryPerson> =>
  Object.fromEntries(
    PERSON.filter((field) => !closed.has(field)).map((field) => [field, person[field]]),
  );

/** The leads of these entries that the caller's store gives, as `<type>/<id>`. */
async function readableLeads(
  store: RecordStore,
  rows: readonly ReadEntry[],
): Promise<ReadonlySet<string>> {
  const byType = new Map<string, Set<string>>();
  for (const { typeId, recordId } of rows) {
    if (typeId === null || recordId === null) continue;
    byType.set(typeId, (byType.get(typeId) ?? new Set()).add(recordId));
  }
  const found = new Set<string>();
  for (const [typeId, all] of byType) {
    const ids = [...all];
    for (let at = 0; at < ids.length; at += GET_MANY_IDS_MAX) {
      try {
        const given = await store.getMany(typeId, ids.slice(at, at + GET_MANY_IDS_MAX));
        for (const { id } of given) found.add(`${typeId}/${id}`);
      } catch (error) {
        // A type the published configuration no longer has.
        if (!(error instanceof NotFoundError)) throw error;
      }
    }
  }
  return found;
}

/** The entries as the caller may see them, in the order given. */
async function viewsOf(
  reader: EntryReader,
  binding: EntryBinding | null,
  rows: readonly ReadEntry[],
): Promise<EntryView[]> {
  const readable = await readableLeads(reader.store, rows);
  return rows.map(({ stamp: _stamp, answers, typeId, recordId, ...head }) => {
    const lead = typeId !== null && recordId !== null ? { typeId, recordId } : null;
    if (lead && !readable.has(`${typeId}/${recordId}`)) {
      return { ...head, lead: null, hidden: true as const };
    }
    const closed = closedTo(reader, binding, typeId);
    if (closed === 'all') return { ...head, lead: null, hidden: true as const };
    return {
      ...head,
      lead,
      person: answers && openPerson(answers.person, closed),
      answers: answers?.items ?? null,
    };
  });
}

const bindingOf = ({ db, schema }: EntryReader): Promise<EntryBinding | null> =>
  readEntryBinding(db, schema);

export interface EntriesAsked {
  siteId?: string | undefined;
  state?: EntryRow['state'] | undefined;
  suspect?: boolean | undefined;
  cursor?: string | undefined;
  limit: number;
}

const badCursor = () => new ValidationError([{ path: 'cursor', code: 'invalid_cursor' }]);

/** A page of the workspace's entries, the newest first. */
export async function listEntries(
  reader: EntryReader,
  asked: EntriesAsked,
): Promise<{ entries: EntryView[]; nextCursor: string | null }> {
  const after = asked.cursor === undefined ? null : decodeCursor(asked.cursor, badCursor);
  // A moment that is none (30 February) is refused here and not by the database.
  if (after && !isMoment(after.at)) throw badCursor();
  const limit = Math.min(asked.limit, ENTRIES_PAGE_MAX);
  const rows = await reader.db.read((tx) =>
    ask<ReadEntry>(
      tx,
      `select ${READ_COLUMNS} from tenant.site_entries e
        where e.tenant_id = $1::uuid
          and ($2::uuid is null or e.site_id = $2::uuid)
          and ($3::text is null or e.state = $3::text)
          and ($4::boolean is null or e.suspect = $4::boolean)
          ${after ? 'and (e.created_at, e.id) < ($6::timestamptz, $7::uuid)' : ''}
        order by e.created_at desc, e.id desc limit $5::int`,
      [
        tx.tenantId,
        asked.siteId ?? null,
        asked.state ?? null,
        asked.suspect ?? null,
        limit + 1,
        ...(after ? [after.at, after.id] : []),
      ],
    ),
  );
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    entries: await viewsOf(reader, await bindingOf(reader), page),
    nextCursor: rows.length > limit && last ? encodeCursor({ at: last.stamp, id: last.id }) : null,
  };
}

const isMoment = (at: string): boolean => {
  const ms = Date.parse(at);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 19) === at.slice(0, 19);
};

/**
 * One entry; `NotFoundError` for an id of none. `samePhone`: another lead has the number this person
 * gave, which the caller can read there; absent otherwise, and nothing says that it was looked for.
 */
export async function getEntry(
  reader: EntryReader,
  entryId: string,
): Promise<EntryView & { samePhone?: true }> {
  const [row] = await reader.db.read((tx) =>
    ask<ReadEntry>(
      tx,
      `select ${READ_COLUMNS} from tenant.site_entries e
        where e.tenant_id = $1::uuid and e.id = $2::uuid`,
      [tx.tenantId, entryId],
    ),
  );
  if (!row) throw new NotFoundError();
  const binding = await bindingOf(reader);
  const [view] = (await viewsOf(reader, binding, [row])) as [EntryView];
  const phone = view.person?.phone;
  const same = binding && phone ? await othersWith(reader, binding, phone, row.recordId) : false;
  return same ? { ...view, samePhone: true } : view;
}

/**
 * Whether the caller's own store shows a lead with this number beside `own`. The number is asked in
 * every form a record may hold it in. Two rows are enough: at most one of them is `own`.
 */
async function othersWith(
  reader: EntryReader,
  binding: EntryBinding,
  phone: string,
  own: string | null,
): Promise<boolean> {
  // The entry may be of a type bound before: what the caller may see of the leads is asked anew, for
  // the store refuses a filter on a field that is hidden from him, and a type he may not read.
  const closed = closedTo(reader, binding, binding.typeId);
  if (closed === 'all' || closed.has('phone')) return false;
  const forms = phoneForms(phone);
  if (forms === null) return false;
  const filter: Expr = {
    v: 1,
    root: {
      op: 'in',
      left: { field: binding.phone },
      right: forms.search.map((value) => ({ value })),
    },
  };
  try {
    const { rows } = await reader.store.list({ typeId: binding.typeId, filter, limit: 2 });
    return rows.some(({ id, values }) => {
      const value = values[binding.phone];
      return id !== own && typeof value === 'string' && phoneKey(value) === forms.key;
    });
  } catch (error) {
    // A hint and no more: a workspace with too many leads for the search still reads its entry.
    if (error instanceof QueryLimitError || isStopped(error)) return false;
    throw error;
  }
}

/**
 * The newest entries of one record. The record is read first, with the caller's own store: one that
 * is not there and one the caller may not read are the same `NotFoundError`, before an entry is asked.
 */
export async function entriesOfRecord(
  reader: EntryReader,
  typeId: string,
  recordId: string,
): Promise<EntryView[]> {
  if ((await reader.store.getMany(typeId, [recordId])).length === 0) throw new NotFoundError();
  const rows = await reader.db.read((tx) =>
    ask<ReadEntry>(
      tx,
      `select ${READ_COLUMNS} from tenant.site_entries e
        where e.tenant_id = $1::uuid and e.type_id = $2::uuid and e.record_id = $3::uuid
        order by e.created_at desc, e.id desc limit ${ENTRIES_PAGE_MAX}`,
      [tx.tenantId, typeId, recordId],
    ),
  );
  return viewsOf(reader, await bindingOf(reader), rows);
}
