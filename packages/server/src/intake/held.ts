// What a record lacks of the row that was written to it (docs/design/part-40-core.md C11; TIMPSS12a).
//
// That a write is in the history does not say that it wrote every cell: the store leaves a field the
// person may not write as it is, without an error, and `records.import` reads the rights again, up to 30
// seconds late. A hash that says more than the record holds would hide the value for good, so the
// record itself is asked, as it was with the version the import wrote.
import { isDeepStrictEqual } from 'node:util';
import type { TenantWriteTx } from '@erp/db';
import {
  type AccessPolicy,
  GET_MANY_IDS_MAX,
  HISTORY_LIMIT_MAX,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
} from '@erp/records';
import { validateValues, withDefaults } from '@erp/records/model';
import { fieldKeys, policyOf, readHeader, readRow } from '../procedures/csv-import.ts';

/** With whose rights the records are read, in the transaction of the settling. */
export interface Reader {
  store: Pick<RecordStore, 'getMany' | 'history'>;
  policy: AccessPolicy;
}
/** A write, with the cells it was handed by the column of T06C's file. */
export interface HandedRow {
  commandId: string;
  cells: Record<string, string>;
}

/** Of a write: the fields whose value is not the row's, and those among them it did not touch. */
export interface Lacking {
  other: string[];
  /** The store left them as they were, which it tells nobody. */
  left: string[];
}

/**
 * A record as the write of `version` left it, later writes taken back, and the fields that one set. Of
 * the write that made the record not those with a default: its entry names the default just the same when
 * the row's own value was left out.
 */
async function asWritten(
  store: Reader['store'],
  type: RecordTypeDef,
  record: RecordRow,
  version: number,
): Promise<{ values: Record<string, unknown>; set: ReadonlySet<string> }> {
  const values: Record<string, unknown> = { ...record.values };
  let cursor: string | undefined;
  do {
    const page = await store.history(type.id, record.id, {
      limit: HISTORY_LIMIT_MAX,
      ...(cursor !== undefined && { cursor }),
    });
    for (const entry of page.entries) {
      if (entry.version <= version) {
        // A write that changed nothing the person may see now has no entry of its own.
        const set = new Set(entry.version === version ? Object.keys(entry.changes) : []);
        if (entry.action === 'create') {
          for (const { id, defaultValue } of type.fields)
            if (defaultValue !== undefined) set.delete(id);
        }
        return { values, set };
      }
      for (const [field, change] of Object.entries(entry.changes)) values[field] = change[0];
    }
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  return { values, set: new Set() };
}

/**
 * For each write of `rows`, all of one type and settled as `written`, the keys of the fields in which its
 * record was not as the row after it; none when it held all of it. One whose record the person cannot
 * read now, or that is gone, is not in the answer: nobody can tell.
 */
export async function lackingOf(
  tx: TenantWriteTx,
  { store, policy }: Reader,
  type: RecordTypeDef,
  rows: readonly HandedRow[],
): Promise<Map<string, Lacking>> {
  const written = await tx.query<{ commandId: string; recordId: string; version: number }>(
    `select command_id::text as "commandId", record_id::text as "recordId",
            written_version as version
       from tenant.intake_writes
      where tenant_id = $1::uuid and command_id = any($2::uuid[]) and state = 'written'`,
    [tx.tenantId, rows.map(({ commandId }) => commandId)],
  );
  const writes = new Map(written.map((write) => [write.commandId, write]));
  const ids = [...new Set(written.map(({ recordId }) => recordId))];
  const records = new Map<string, RecordRow>();
  for (let from = 0; from < ids.length; from += GET_MANY_IDS_MAX) {
    for (const row of await store.getMany(type.id, ids.slice(from, from + GET_MANY_IDS_MAX)))
      records.set(row.id, row);
  }

  const rule = policyOf(policy, type.id);
  const keyOf = fieldKeys(type);
  const lacking = new Map<string, Lacking>();
  for (const { commandId, cells } of rows) {
    const write = writes.get(commandId);
    const record = write && records.get(write.recordId);
    if (!write || !record) continue;
    const { columns } = readHeader(type, rule, Object.keys(cells));
    const { values } = readRow(columns, Object.values(cells), keyOf);
    const wanted = Object.entries(
      withDefaults(type, validateValues(type, values, 'update').values),
    );
    const isOther = (of: Record<string, unknown>) => (entry: [string, unknown]) =>
      !isDeepStrictEqual(entry[1] ?? null, of[entry[0]] ?? null);
    const other = wanted.filter(isOther(record.values));
    if (other.length === 0) {
      lacking.set(commandId, { other: [], left: [] });
      continue;
    }
    // Somebody, or what the import set off, may have written the record since.
    const then = await asWritten(store, type, record, write.version);
    const fields = other.filter(isOther(then.values)).map(([id]) => id);
    const keysOf = (ids: string[]) => ids.map((id) => keyOf.get(id) ?? id);
    lacking.set(commandId, {
      other: keysOf(fields),
      left: keysOf(fields.filter((id) => !then.set.has(id))),
    });
  }
  return lacking;
}
