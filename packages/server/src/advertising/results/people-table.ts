/**
 * The two tables a person is found by (Q41.1707): `ads_result_people`, every record with an origin
 * by its addresses and numbers, and `ads_result_denied`, every "no" by the same hashes. For matching
 * only: a hit of the first is read again before it counts, and a hash leaves this folder nowhere.
 * No function answers one but `keyHash`, and `advertising/index.ts` never exports this file.
 */
import { createHash } from 'node:crypto';
import type { TenantDb, TenantReadTx, TenantWriteTx } from '@erp/db';
import type { Values } from '@erp/records';
import { normalizeEmailKey, normalizePhoneKey } from '../../inbox/leads-resolve.ts';
import type { LeadShape, ResultBinding } from './binding.ts';

/** One normalized address or international number. */
export interface PersonKey {
  kind: 'email' | 'phone';
  value: string;
}

export interface RecordRef {
  typeId: string;
  recordId: string;
}

/** The addresses and numbers of one record, as they are stored. */
export interface Addresses {
  emails: readonly string[];
  phones: readonly string[];
}

/**
 * What a record of a bound type is reached by, from the fields the binding names. A type without
 * such a field, and one that is not bound, has none.
 */
export function addressesOf(
  typeId: string,
  values: Values,
  binding: ResultBinding,
  lead: LeadShape,
): Addresses {
  const { way, personTypeId } = binding;
  const reachedType = way === 'own' ? binding.typeId : way === 'person' ? personTypeId : null;
  const fields = typeId === lead.typeId ? lead : typeId === reachedType ? binding : null;
  const textsOf = (fieldId: string | null | undefined): string[] => {
    const value = fieldId ? values[fieldId] : null;
    return typeof value === 'string' && value.trim() !== '' ? [value] : [];
  };
  return { emails: textsOf(fields?.emailFieldId), phones: textsOf(fields?.phoneFieldId) };
}

/** A key as text; the kind holds no blank. */
export const keyText = ({ kind, value }: PersonKey): string => `${kind} ${value}`;

/** Every normalized address and every international number, each once; anything else is no key. */
export function personKeys({ emails, phones }: Addresses): PersonKey[] {
  const keys = new Map<string, PersonKey>();
  const add = (kind: PersonKey['kind'], value: string | null) => {
    if (value !== null) keys.set(keyText({ kind, value }), { kind, value });
  };
  for (const email of emails) add('email', normalizeEmailKey(email));
  for (const phone of phones) add('phone', normalizePhoneKey(phone));
  return [...keys.values()];
}

/** SHA-256 of tenant id, kind and value, each behind its length, so that no two keys read alike. */
export function keyHash(tenantId: string, key: PersonKey): string {
  const parts = [tenantId, key.kind, key.value];
  const text = parts.map((part) => `${Buffer.byteLength(part)}:${part}`).join('');
  return createHash('sha256').update(text).digest('hex');
}

const hashesOf = (tenantId: string, keys: readonly PersonKey[]): string[] => [
  ...new Set(keys.map((key) => keyHash(tenantId, key))),
];

/**
 * One writer of the two tables at a time in a tenant, to the end of its transaction: two that write
 * the same records in another order would wait for each other for ever.
 */
async function lockTables(tx: TenantWriteTx): Promise<void> {
  await tx.query(
    `select pg_advisory_xact_lock(hashtextextended('tenant.ads_result_people:' || $1, 0))`,
    [tx.tenantId],
  );
}

/**
 * The record as it was read at `seenAt`: its keys, and none it had before. A writer that read the
 * record earlier than another never takes the newer keys away; what it adds too much is a copy
 * that no longer holds, and is not believed.
 */
export async function putPerson(
  tx: TenantWriteTx,
  person: RecordRef & { keys: readonly PersonKey[]; seenAt: string },
): Promise<void> {
  const { typeId, recordId, keys, seenAt } = person;
  const params = [tx.tenantId, typeId, recordId, hashesOf(tx.tenantId, keys), seenAt];
  await lockTables(tx);
  await tx.query(
    `delete from tenant.ads_result_people
      where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
        and key_hash <> all($4::text[]) and seen_at < $5::timestamptz`,
    params,
  );
  await tx.query(
    `insert into tenant.ads_result_people as p (tenant_id, type_id, record_id, key_hash, seen_at)
     select $1::uuid, $2::uuid, $3::uuid, h, $5::timestamptz from unnest($4::text[]) as h
     on conflict (tenant_id, key_hash, type_id, record_id) do update
       set seen_at = greatest(p.seen_at, excluded.seen_at),
           updated_at = greatest(p.updated_at, excluded.seen_at)`,
    params,
  );
}

/** A record that is gone. What it said with a "no" stays. */
export async function dropPerson(tx: TenantWriteTx, record: RecordRef): Promise<void> {
  await lockTables(tx);
  await tx.query(
    `delete from tenant.ads_result_people
      where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid`,
    [tx.tenantId, record.typeId, record.recordId],
  );
}

/** Keeps the "no" of this origin for each key; one that stands already keeps its instant. */
export async function putDenied(
  tx: TenantWriteTx,
  denied: { keys: readonly PersonKey[]; originId: string; saidAt: string },
): Promise<void> {
  await lockTables(tx);
  await tx.query(
    `insert into tenant.ads_result_denied (tenant_id, key_hash, origin_id, said_at)
     select $1::uuid, h, $3::uuid, $4::timestamptz from unnest($2::text[]) as h
     on conflict (tenant_id, key_hash, origin_id) do nothing`,
    [tx.tenantId, hashesOf(tx.tenantId, denied.keys), denied.originId, denied.saidAt],
  );
}

/** Takes the "no" of this origin back, and only its own. Nothing else takes one away. */
export async function liftDenied(tx: TenantWriteTx, originId: string): Promise<void> {
  await lockTables(tx);
  await tx.query(
    'delete from tenant.ads_result_denied where tenant_id = $1::uuid and origin_id = $2::uuid',
    [tx.tenantId, originId],
  );
}

/** One more than this is answered at most: so many share a key only when it is nobody's own. */
export const PEOPLE_HITS_MAX = 1000;

/** The records that had one of these keys when they were last read, each once. */
export async function findPeople(
  tx: TenantReadTx,
  hashes: readonly string[],
): Promise<RecordRef[]> {
  const rows = await tx.query<{ type_id: string; record_id: string }>(
    `select distinct type_id, record_id from tenant.ads_result_people
      where tenant_id = $1::uuid and key_hash = any($2::text[])
      order by type_id, record_id limit $3::int`,
    [tx.tenantId, [...hashes], PEOPLE_HITS_MAX + 1],
  );
  return rows.map((row) => ({ typeId: row.type_id, recordId: row.record_id }));
}

/** The origins that said no with one of these keys, the first that said it first. */
export async function findDenied(tx: TenantReadTx, hashes: readonly string[]): Promise<string[]> {
  const rows = await tx.query<{ origin_id: string }>(
    `select origin_id from tenant.ads_result_denied
      where tenant_id = $1::uuid and key_hash = any($2::text[])
      group by origin_id order by min(said_at), origin_id`,
    [tx.tenantId, [...hashes]],
  );
  return rows.map((row) => row.origin_id);
}

/** The two lookups as `personAround` takes them. */
export interface PersonTables {
  findPeople(hashes: readonly string[]): Promise<RecordRef[]>;
  findDenied(hashes: readonly string[]): Promise<string[]>;
}

/** Each lookup in a read of its own, so that no transaction is open while records are read. */
export const personTables = (db: TenantDb): PersonTables => ({
  findPeople: (hashes) => db.read((tx) => findPeople(tx, hashes)),
  findDenied: (hashes) => db.read((tx) => findDenied(tx, hashes)),
});
