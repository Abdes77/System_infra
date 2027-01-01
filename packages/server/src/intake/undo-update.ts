// What an undo writes back into a record the load changed (docs/design/part-40-core.md 5.6;
// autobuild/SPEC.md Q40.163, Q40.166): the values it had before, as the record's history gives them
// to the project's owner, without those people changed since. `undo.ts` asks these questions in the
// order of the reasons and makes the write; nothing here writes.
//
// The history leaves out what the owner may not see. So whether a field of the import can still be
// written is asked of the plan the load ran with, never of the entry: a hidden field would only be
// missing from it, and half of the import would stay without a word.
import { isDeepStrictEqual } from 'node:util';
import type { IntakePlan } from '@erp/intake';
import {
  dropNumbered,
  type FieldValue,
  type HistoryEntry,
  type LaterWrite,
  liveAmong,
  NotFoundError,
  type RecordRow,
  type RecordTypeDef,
  type ValuesPatch,
} from '@erp/records';
import { isSystemField } from '@erp/records/model';
import { isComputed, lockedFields, policyOf } from '../procedures/csv-import.ts';
import type { UndoRow, UndoSlice } from './undo.ts';

/** The most saves of other people a record may have had since: as many as the store merges over. */
export const LATER_SAVES_MAX = 50;

const typeOf = (s: UndoSlice, typeId: string): RecordTypeDef | undefined =>
  s.access.schema.types.find((type) => type.id === typeId);
const same = (a: FieldValue | null | undefined, b: FieldValue | null | undefined): boolean =>
  isDeepStrictEqual(a ?? null, b ?? null);

/** The plan the load ran with; null when it kept none. */
export async function planOf(s: UndoSlice): Promise<IntakePlan | null> {
  const [load] = await s.ctx.db.read((tx) =>
    tx.query<{ plan: IntakePlan | null }>(
      'select plan from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid',
      [tx.tenantId, s.loadId],
    ),
  );
  return load?.plan ?? null;
}

/**
 * Whether the owner may write every field again that the plan put a value into. Without a plan, or
 * without the row's table in it, nothing says which those are: no. A field that left the type is
 * not asked about, nor is one that is computed by now: nobody writes either.
 */
export function mayWriteAgain(s: UndoSlice, row: UndoRow, plan: IntakePlan | null): boolean {
  const object = plan?.objects.find(({ source }) => source === row.sourceObject);
  if (!object) return false;
  const locked = lockedFields(policyOf(s.access.policy, row.typeId));
  const fields = new Map(typeOf(s, row.typeId)?.fields.map((field) => [field.key, field]));
  return object.fields.every(({ to }) => {
    if ('system' in to) return true;
    const field = fields.get('fieldKey' in to ? to.fieldKey : to.newField.key);
    return field === undefined || isComputed(field) || !locked.has(field.id);
  });
}

/** The history of the record as the owner sees it, newest first, from version `from` downwards. */
async function* entriesFrom(
  s: UndoSlice,
  row: UndoRow,
  from: number,
): AsyncGenerator<HistoryEntry> {
  let cursor: string | undefined;
  do {
    const page = await s.access.store.history(row.typeId, row.recordId, {
      limit: 100,
      ...(cursor === undefined ? {} : { cursor }),
    });
    for (const entry of page.entries) if (entry.version <= from) yield entry;
    cursor = page.nextCursor;
  } while (cursor !== undefined);
}

/** The entry of exactly the version the load wrote, or null where the owner sees nothing of it. */
async function entryOfLoad(s: UndoSlice, row: UndoRow): Promise<HistoryEntry | null> {
  for await (const entry of entriesFrom(s, row, row.version))
    return entry.version === row.version ? entry : null;
  return null;
}

/**
 * What the write of `row` replaced, by field: only of fields a person can write, and that are still
 * in the type. Empty when the import changed nothing. `NotFoundError` when the record is gone.
 */
export async function oldValues(s: UndoSlice, row: UndoRow): Promise<ValuesPatch> {
  const type = typeOf(s, row.typeId);
  const entry = await entryOfLoad(s, row);
  if (!type || !entry) return {};
  const old = type.fields.flatMap((field) => {
    const change = entry.changes[field.id];
    return change === undefined || isComputed(field) || isSystemField(type, field)
      ? []
      : [[field.id, change[0]] as const];
  });
  return dropNumbered(type, Object.fromEntries(old) as ValuesPatch);
}

/** Whether the owner may not write one of these fields now: the store would leave it out silently. */
export function holdsLocked(s: UndoSlice, typeId: string, values: ValuesPatch): boolean {
  const locked = lockedFields(policyOf(s.access.policy, typeId));
  return Object.keys(values).some((id) => locked.has(id));
}

/**
 * Those of the values `old` that are still to be written into `now`, the record as the page read
 * it, after the writes `later` of other people; null when one of them changed the same field to
 * something else, or when there are more than the store merges over. A write that is newer than
 * `now` is left to the store: it merges the save with it, or refuses.
 */
export function leftToWrite(
  old: ValuesPatch,
  later: readonly LaterWrite[],
  now: RecordRow,
): ValuesPatch | null {
  if (later.length > LATER_SAVES_MAX) return null;
  const known = later.filter(({ version }) => version <= now.version);
  const touched = new Set(known.flatMap(({ fields }) => fields));
  const left: ValuesPatch = {};
  for (const [id, value] of Object.entries(old)) {
    if (!touched.has(id)) left[id] = value;
    else if (!same(now.values[id], value)) return null;
  }
  return left;
}

/**
 * Whether every record these values point at is there. The store does not ask when it writes a
 * reference, and what the delete rules had to clear they have cleared: a dead one would stay.
 */
export async function targetsThere(
  s: UndoSlice,
  typeId: string,
  values: ValuesPatch,
): Promise<boolean> {
  for (const { id, type, targetTypeId } of typeOf(s, typeId)?.fields ?? []) {
    if (type !== 'reference' && type !== 'multiReference') continue;
    const value = values[id] ?? [];
    const ids = [...new Set((Array.isArray(value) ? value : [value]) as string[])];
    if (ids.length === 0) continue;
    const there = await liveAmong(s.ctx.db, s.access.schema, targetTypeId ?? '', ids);
    if (there.size < ids.length) return false;
  }
  return true;
}

/**
 * Whether the owner's write that made `version`, which carries the undo id of `row`, is the one of
 * the undo: with it every value from before the load is back, by that write or by one before it,
 * whose fields the undo leaves out. The owner may have saved the record with that id themselves
 * (`mark.ts`), also with one of the values or with none. Where they see nothing of what the load
 * wrote any more, it is taken for the undo's: the history holds it, and it cannot be sent again.
 */
export async function tookBack(s: UndoSlice, row: UndoRow, version: number): Promise<boolean> {
  try {
    const missing = new Map(Object.entries(await oldValues(s, row)));
    for await (const entry of entriesFrom(s, row, version)) {
      if (missing.size === 0 || entry.version <= row.version) break;
      for (const [id, [, value]] of Object.entries(entry.changes)) {
        // The newest change of a field is what it held then.
        if (missing.has(id) && !same(missing.get(id), value)) return false;
        missing.delete(id);
      }
    }
    return missing.size === 0;
  } catch (error) {
    if (error instanceof NotFoundError) return true;
    throw error;
  }
}
