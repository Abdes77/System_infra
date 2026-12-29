// The check of stored rows that `device.open` and `offline.check` share (docs/design/part-13.md
// §2.5, §2.6; docs/design/part-21.md 2.6, 4.3): one function decides what a row a device keeps may
// show. The types are those the caller may read, each with its digest and its off-device fields;
// the ids are checked only through `getMany` of the caller's own store, so a row comes back only
// when that store gives it, without the caller's hidden fields. An id of a type the caller may not
// read (or that does not exist) is dropped; an id the store does not give back is dropped; an id
// listed twice with two versions is never `same`. A version `0` never equals a stored version, so
// a readable row comes back in `changed`: that is how a device reads given ids. Nothing here logs,
// and no error it raises carries an id.
import { GET_MANY_IDS_MAX, type RecordRow, type TypePolicy } from '@erp/records';
import type { TenantContext } from '../middleware/context.ts';
import { offDeviceFields, typeDigest } from './digest.ts';

/** One stored row a device asks about: its type, its id and the version it holds. */
export interface CheckItem {
  typeId: string;
  id: string;
  version: number;
}

/** A readable type: the digest of what the caller sees of it, and its off-device fields. */
export interface CheckedType {
  typeId: string;
  digest: string;
  offDevice: string[];
}

export interface CheckAnswer {
  types: CheckedType[];
  /** Per type, the ids whose stored version is the store's. */
  same: { typeId: string; ids: string[] }[];
  /** Readable rows whose version differs from the stored one; at most `changedMax`. */
  changed: RecordRow[];
}

/** The stored version of an id that the items list more than once with different versions. */
const AMBIGUOUS = -1;

/** The policy of a type the caller may read, or null (also `offline.policy`'s working sets). */
export function readablePolicy(ctx: TenantContext, typeId: string): TypePolicy | null {
  const policy = ctx.policy.types[typeId] ?? ctx.policy.all;
  return policy?.read?.allow === true ? policy : null;
}

/**
 * `getMany` of the caller's own store for ids a device sent. A failure is raised again without its
 * message, stack or cause: a database error may repeat the ids it was given, and the request path
 * hands a handler's error to the error reporter (design part 13, 5.2: the index never reaches a
 * log or a report). Only the error's name and a Postgres code stay.
 */
async function checkIds(ctx: TenantContext, typeId: string, ids: string[]): Promise<RecordRow[]> {
  try {
    return await ctx.store.getMany(typeId, ids);
  } catch (error) {
    const name = error instanceof Error ? error.name : 'unknown';
    const code = (error as { code?: unknown } | null)?.code;
    const pg = typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? ` ${code}` : '';
    throw new Error(`checkItems: the store check failed (${name}${pg})`);
  }
}

/**
 * The ids of the items per type, each once with its stored version (`AMBIGUOUS` when it arrived
 * with two versions), in the order of their first occurrence.
 */
function byType(items: readonly CheckItem[]): Map<string, Map<string, number>> {
  const types = new Map<string, Map<string, number>>();
  for (const item of items) {
    let ids = types.get(item.typeId);
    if (!ids) {
      ids = new Map();
      types.set(item.typeId, ids);
    }
    const seen = ids.get(item.id);
    ids.set(item.id, seen === undefined || seen === item.version ? item.version : AMBIGUOUS);
  }
  return types;
}

/** The types the caller may read, in schema order, with their digest and off-device fields. */
function readableTypes(ctx: TenantContext): CheckedType[] {
  const types: CheckedType[] = [];
  for (const type of ctx.schema.types) {
    const policy = readablePolicy(ctx, type.id);
    if (!policy) continue;
    types.push({
      typeId: type.id,
      digest: typeDigest(type, policy),
      offDevice: offDeviceFields(type),
    });
  }
  return types;
}

/**
 * Checks the rows a device holds against the caller's own store. The caller bounds the number of
 * items and types before (`device.open`: `index_too_large`; `offline.check`: `too_many_items`).
 */
export async function checkItems(
  ctx: TenantContext,
  items: readonly CheckItem[],
  { changedMax }: { changedMax: number },
): Promise<CheckAnswer> {
  const types = readableTypes(ctx);
  const readable = new Set(types.map((t) => t.typeId));
  const same: { typeId: string; ids: string[] }[] = [];
  const changed: RecordRow[] = [];
  for (const [typeId, versions] of byType(items)) {
    // Items of a type the caller may not read (or that does not exist) are dropped.
    if (!readable.has(typeId)) continue;
    const ids = [...versions.keys()];
    const kept: string[] = [];
    for (let at = 0; at < ids.length; at += GET_MANY_IDS_MAX) {
      for (const row of await checkIds(ctx, typeId, ids.slice(at, at + GET_MANY_IDS_MAX))) {
        const version = versions.get(row.id);
        if (version === undefined) continue;
        if (version !== AMBIGUOUS && version === row.version) kept.push(row.id);
        else if (changed.length < changedMax) changed.push(row);
      }
    }
    if (kept.length > 0) same.push({ typeId, ids: kept });
  }
  return { types, same, changed };
}
