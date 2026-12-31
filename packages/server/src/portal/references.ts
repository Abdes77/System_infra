// What a portal user's write may point at (T20BS09; findings T20B-F6 and F7 of the track). The record
// store takes any id in a reference and asks only the role's own rule about the changed record
// (permissions.md §4.2, §4.3), which is right among the members of one tenant. Somebody of the portal who learned
// the id of another company's record could, with a role that writes by owner, hand that company a
// record of theirs, and could read what a stored computed field takes from the record they named.
// So on the portal API a reference that is given names a record its writer reads. A portal user is
// shown no member and no org unit, so a person given is themselves and a unit is not given at all: a
// unit decides which members read the record (SHOULD-3 of the review of the track). Nor is a legal
// entity, for the same reasons: the portal names none, and it decides the numbers of the record (the
// store gives a required one itself, records.md §6.8).
import { ForbiddenError } from '@erp/db';
import { type AccessPolicy, NotFoundError, type RecordStore, type SchemaView } from '@erp/records';

/** What the check asks with: the parts of a portal user's context. */
interface Writer {
  portalUser: { id: string };
  store: RecordStore;
  schema: SchemaView;
  policy: AccessPolicy;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The most entries of a `multiReference` (records.md §2.2); the store refuses more. */
const MULTI_MAX = 100;

/** The record ids of a sent value, as the store reads them; what it refuses is left to it. */
export function idsOf(value: unknown): string[] {
  const list = Array.isArray(value) ? value : [value];
  const ids = list.flatMap((x) => (typeof x === 'string' ? [x.trim().toLowerCase()] : []));
  const distinct = [...new Set(ids.filter((id) => UUID.test(id)))];
  return distinct.length > MULTI_MAX ? [] : distinct;
}

/** Those of `ids` the writer does not read: another company's, a removed one, one that never was. */
async function unreadable(store: RecordStore, typeId: string, ids: string[]): Promise<string[]> {
  try {
    const labels = await store.labels(typeId, ids);
    return ids.filter((id) => !Object.hasOwn(labels, id));
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof NotFoundError) return ids;
    throw error;
  }
}

/**
 * Refuses, with `ForbiddenError`, a create (`id` undefined) or an update that points a reference
 * field at a record the writer may not read, with one answer for a hidden record and for none. A
 * value the record holds already may be sent back. A `user` field takes the writer alone and an
 * `orgUnit` or `legalEntity` field nothing, with the same answer. Fields the writer may not write are skipped, as the
 * store drops them; a type or a record out of reach is left to the store, which answers it.
 */
export async function onlyReadableReferences(
  { portalUser, store, schema, policy }: Writer,
  typeId: string,
  values: Readonly<Record<string, unknown>>,
  id?: string,
): Promise<void> {
  const type = schema.types.find((t) => t.id === typeId);
  if (!type) return;
  const rules = Object.hasOwn(policy.types, typeId) ? policy.types[typeId] : policy.all;
  const locked = new Set([...(rules?.hidden ?? []), ...(rules?.readonly ?? [])]);
  const refused = new Map<string, string[]>();
  for (const field of type.fields) {
    if (locked.has(field.id) || !Object.hasOwn(values, field.id)) continue;
    const ids = idsOf(values[field.id]);
    if (ids.length === 0) continue;
    let missing: string[] = [];
    if (field.type === 'user') missing = ids.filter((x) => x !== portalUser.id);
    else if (field.type === 'orgUnit' || field.type === 'legalEntity') missing = ids;
    else if (field.type !== 'reference' && field.type !== 'multiReference') continue;
    else if (field.targetTypeId) missing = await unreadable(store, field.targetTypeId, ids);
    if (missing.length > 0) refused.set(field.id, missing);
  }
  if (refused.size === 0) return;
  if (id === undefined) throw new ForbiddenError();
  const before = await store.get(typeId, id).catch((error: unknown) => {
    // A type the writer does not read at all: its records are none for them, as in the store.
    if (error instanceof ForbiddenError) return null;
    throw error;
  });
  if (before === null) return;
  for (const [fieldId, missing] of refused) {
    const held = new Set(idsOf(before.values[fieldId]));
    if (missing.some((x) => !held.has(x))) throw new ForbiddenError();
  }
}
