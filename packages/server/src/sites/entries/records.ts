// The leads of what strangers send to a website (track TWS8, autobuild/SPEC.md Q45.805): a job makes
// and finds them, no member is acting, so the store is built with `systemPolicy()`. This is the only
// file of the websites that imports `@erp/records/system` (docs/contracts/permissions.md §6.1), and
// what it gives is no record store: one person's leads are found, one lead is made, and a lead is
// asked for or held by its id. There is no update, no removal and no list, so nothing a stranger
// sends can change a lead that is there, and no value of a record leaves this file: an erasure gets
// the hashes of one lead's e-mail and number, by which its entries are found (`leadKeys`).
// It serves the bound type alone; the type an entry already names may be asked for and held too.
import {
  type Actor,
  ForbiddenError,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  TransactionTimeoutError,
} from '@erp/db';
import {
  type AccessPolicy,
  createRecordStore,
  GET_MANY_IDS_MAX,
  holdReadable,
  NotFoundError,
  type RecordStore,
  type SchemaView,
  searchWords,
  ValidationError,
  type Values,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { freezeDeep, restrictStore } from '../../binding/by-keys.ts';
import { normalizeEmailKey } from '../../inbox/leads-resolve.ts';
import { withinOffer } from '../../limits/offer-kinds.ts';
import type { EntryBinding } from './binding.ts';
import { type PhoneForms, personKeys, phoneKey } from './keys.ts';
import { ask, withoutWords } from './store.ts';

/**
 * How long one search may last. It reads every record whose text holds the address or the number,
 * however many they are: that the one with it in its own field is not among the first says nothing.
 * Past this it is tried again later, and never taken for a person without a lead.
 */
export const FIND_MS = 4_000;

/** The search for a lead took longer than a statement or a transaction may. */
export class LeadSearchError extends Error {
  readonly code = 'lead_search';
  constructor() {
    super('site entry: the search for its lead was stopped for its time');
    this.name = 'LeadSearchError';
  }
}

/** Something else than the types of this entry was asked for. */
export class EntryTypeError extends Error {
  readonly code = 'site_entry_type';
  constructor() {
    super('site entry: this record type is not the one of its lead');
    this.name = 'EntryTypeError';
  }
}

/** The values of a new lead and the ids it is made with; `email` and `phone` as they are written. */
export interface NewLead {
  id: string;
  commandId: string;
  name: string;
  email: string | null;
  phone: string | null;
}

export interface EntryRecords {
  /**
   * The ids of the lead that has the e-mail and of the one that has the number; of several the one
   * changed last. With an `email` a lead that has the number and another e-mail is not one of them: a
   * number is shared by people, an address is not. A lead whose e-mail field holds no address has
   * none. Read in `tx`. Throws `LeadSearchError` when it takes too long.
   */
  findLeads(
    tx: TenantReadTx,
    person: { email: string | null; phone: PhoneForms | null },
  ): Promise<{ byEmail: string | null; byPhone: string | null }>;
  /**
   * Makes the lead once: the same id and command again is the same lead. `beforeWrite` runs first in
   * the store's own change; what it throws comes back as it is and nothing is written. `gone`: the
   * id belongs to a deleted record. `refused`: the type does not take the values, or the offer of the
   * company leaves this kind of record out. Never called inside a transaction: the kinds of the offer
   * may be read over a connection of their own.
   */
  makeLead(
    lead: NewLead,
    beforeWrite: (tx: TenantWriteTx) => Promise<void>,
  ): Promise<'made' | 'gone' | 'refused'>;
  /** Whether the record is there: not deleted, of a type that is published. Nothing is held. */
  hasLead(typeId: string, id: string, tx?: TenantReadTx): Promise<boolean>;
  /** The same, and nobody deletes or changes it before `tx` ends. */
  holdLead(tx: TenantWriteTx, typeId: string, id: string): Promise<boolean>;
  /**
   * The keys (`personKeys`) of the e-mail and the number the lead holds now, read in `tx`: hashes,
   * never the values. None for a lead that is not there or has neither.
   */
  leadKeys(tx: TenantReadTx, id: string): Promise<string[]>;
}

/** The key of a field's text; null for a field without one, or with a text that has none. */
const keyIn = (value: unknown, keyOf: (text: string) => string | null): string | null =>
  typeof value === 'string' ? keyOf(value) : null;

export const LAST_ID = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

/** One page of ids whose indexed text holds one of `phrases` phrases, the newest id first. */
export const candidates = (phrases: number): string => `
  select s.record_id::text as id from tenant.search_index s
   where s.tenant_id = $1::uuid and s.type_id = $2::uuid and s.record_id < $3::uuid
     and s.tsv @@ (${Array.from({ length: phrases }, (_, i) => `phraseto_tsquery('simple', $${i + 5})`).join(' || ')})
   order by s.record_id desc limit $4::int`;

/** The database of a store that reads inside `tx`: a connection of its own would wait for this one. */
export const inside = (tx: TenantReadTx): TenantDb => ({
  tenantId: tx.tenantId,
  read: (fn) => fn(tx),
});

/** Whether a statement, a transaction or a search was ended because it took too long. */
export const isStopped = (error: unknown): boolean =>
  error instanceof LeadSearchError ||
  error instanceof TransactionTimeoutError ||
  (error as { code?: unknown } | null)?.code === '57014';

/**
 * The leads of the tenant of `db`. `binding` null: nothing is bound, so nothing is found or made.
 * `entryTypeId`: the type the entry names already, which another binding may have replaced since.
 */
export function entryRecords(given: {
  db: TenantDb;
  actor: Actor;
  schema: SchemaView;
  binding: EntryBinding | null;
  entryTypeId: string | null;
}): EntryRecords {
  const { db, actor, schema, entryTypeId } = given;
  const binding = given.binding && freezeDeep(structuredClone(given.binding));
  const known = new Set(
    [binding?.typeId, entryTypeId].filter((id): id is string => typeof id === 'string'),
  );
  const bound = (): EntryBinding => {
    if (!binding) throw new EntryTypeError();
    return binding;
  };
  const storeOn = (
    on: TenantDb,
    typeIds: Iterable<string>,
    policy: AccessPolicy = systemPolicy(),
    beforeWrite?: (tx: TenantWriteTx) => Promise<void>,
  ): RecordStore =>
    restrictStore(
      createRecordStore({
        db: on,
        schema,
        policy,
        actor,
        ...(beforeWrite ? { beforeWrite } : {}),
      }),
      typeIds,
      () => new EntryTypeError(),
    );

  /** Of all records with one of the texts, those of which `is` holds: the one changed last. */
  async function lastWith(
    tx: TenantReadTx,
    until: number,
    texts: readonly string[],
    is: (values: Values) => boolean,
  ): Promise<string | null> {
    const { typeId } = bound();
    const phrases = [...new Set(texts.map((text) => searchWords(text).join(' ')))].filter(Boolean);
    if (phrases.length === 0) return null;
    const store = storeOn(inside(tx), [typeId]);
    let last: { id: string; at: number } | null = null;
    let below = LAST_ID;
    for (;;) {
      if (performance.now() > until) throw new LeadSearchError();
      const page = await ask<{ id: string }>(tx, candidates(phrases.length), [
        tx.tenantId,
        typeId,
        below,
        GET_MANY_IDS_MAX,
        ...phrases,
      ]);
      const ids = page.map((row) => row.id);
      const rows = ids.length === 0 ? [] : await store.getMany(typeId, ids);
      for (const row of rows) {
        if (!is(row.values)) continue;
        const at = Date.parse(row.updatedAt);
        // The pages come newest id first, so of two changed at one moment the first stays.
        if (last === null || at > last.at) last = { id: row.id, at };
      }
      if (ids.length < GET_MANY_IDS_MAX) return last?.id ?? null;
      below = ids.at(-1) as string;
    }
  }

  async function hasLead(typeId: string, id: string, tx?: TenantReadTx): Promise<boolean> {
    if (!known.has(typeId)) throw new EntryTypeError();
    if (!schema.types.some((type) => type.id === typeId)) return false;
    const store = storeOn(tx ? inside(tx) : db, [typeId]);
    return (await store.getMany(typeId, [id])).length > 0;
  }

  return Object.freeze({
    async findLeads(tx, { email, phone }) {
      const ids = bound();
      const emailOf = (values: Values) => keyIn(values[ids.email], normalizeEmailKey);
      const phoneOf = (values: Values) => keyIn(values[ids.phone], phoneKey);
      const until = performance.now() + FIND_MS;
      try {
        const byEmail =
          email === null
            ? null
            : await lastWith(tx, until, [email], (values) => emailOf(values) === email);
        const byPhone =
          phone === null
            ? null
            : await lastWith(tx, until, phone.search, (values) => {
                if (phoneOf(values) !== phone.key) return false;
                const theirs = emailOf(values);
                return email === null || theirs === null || theirs === email;
              });
        return { byEmail, byPhone };
      } catch (error) {
        throw isStopped(error) ? new LeadSearchError() : withoutWords(error);
      }
    },

    async makeLead({ id, commandId, name, email, phone }, beforeWrite) {
      const ids = bound();
      const stoppedBy: unknown[] = [];
      // Only who makes a lead asks for the kinds of the offer: reading is not narrowed by them.
      const policy = await withinOffer(db.tenantId, systemPolicy(), schema);
      const store = storeOn(db, [ids.typeId], policy, async (tx) => {
        try {
          await beforeWrite(tx);
        } catch (error) {
          stoppedBy.push(error);
          throw error;
        }
      });
      const values: Record<string, string> = { [ids.name]: name };
      if (email !== null) values[ids.email] = email;
      if (phone !== null) values[ids.phone] = phone;
      try {
        await store.create(ids.typeId, { id, commandId, values });
        return 'made';
      } catch (error) {
        if (stoppedBy.length > 0) throw stoppedBy[0];
        // Another run of the same command may have been first.
        if (await hasLead(ids.typeId, id)) return 'made';
        if (error instanceof NotFoundError) return 'gone';
        if (error instanceof ForbiddenError) return 'refused';
        if (error instanceof ValidationError) {
          const taken = error.issues.some((i) => i.path === 'id' && i.code === 'id_taken');
          return taken ? 'gone' : 'refused';
        }
        throw withoutWords(error);
      }
    },

    hasLead,

    async holdLead(tx, typeId, id) {
      if (!known.has(typeId)) throw new EntryTypeError();
      return holdReadable(tx, { db, schema, policy: systemPolicy(), actor }, typeId, id);
    },

    async leadKeys(tx, id) {
      const ids = bound();
      const [lead] = await storeOn(inside(tx), [ids.typeId]).getMany(ids.typeId, [id]);
      const textAt = (fieldId: string): string | null => {
        const value = lead?.values[fieldId];
        return typeof value === 'string' ? value : null;
      };
      return personKeys(tx.tenantId, { email: textAt(ids.email), phone: textAt(ids.phone) });
    },
  } satisfies EntryRecords);
}
