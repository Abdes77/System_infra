// The lock order of documents and their lines (docs/design/part-15.md D5; track T15D): the document
// first, then its lines, everywhere. A posting locks the invoice and then writes its lines, so a
// write that locked the line first and then the invoice (the guard trigger of a line table locks it
// `for share`) would end with it in a deadlock (40P01), which nothing retries. Every write of a line
// goes through `lockWithParents`, or through `lockParents` when the line does not exist yet.
import type { TenantWriteTx } from '@erp/db';
import type { RecordTypeDef } from '../contract.ts';
import { typedTableOf, writtenOnce } from '../model/typed-tables.ts';
import type { DocumentStatus } from './document-state.ts';
import { IDENT, rowColumns, tableOf, type toRow } from './get.ts';

/** A locked row of a type, with its state when its table is a document or a line table. */
export type LockedRow = Parameters<typeof toRow>[1] & {
  /** On a document table: the column `status`, whatever the schema or the caller's role shows. */
  doc_status?: DocumentStatus;
  /** On a line table: the id of the document the row belongs to; null without one. */
  doc_parent?: string | null;
};

export interface LockedRows {
  /** The live rows among the ids, in id order. */
  rows: LockedRow[];
  /** On a line table: the state of every document locked with them, a deleted one too, by its id. */
  parents: ReadonlyMap<string, DocumentStatus>;
}

const SAVEPOINT = 'erp_document_locks';
/** How often `lockWithParents` starts again when a line moved between the read and its lock. */
export const LOCK_RESTARTS_MAX = 3;

const quoted = (name: string): string => {
  if (!IDENT.test(name)) throw new Error(`${name} is no valid table or column name`);
  return `"${name}"`;
};

/** What a select of a `LockedRow` reads beside `rowColumns`; empty on every other table. */
export function stateColumns(type: RecordTypeDef): string {
  const table = typedTableOf(type);
  if (table?.document) return ', r.status as doc_status';
  if (table?.parent) return `, r.${quoted(table.parent.column)}::text as doc_parent`;
  return '';
}

/**
 * ` and …` for a query over the alias `r` of `type`'s table: only rows that are not fixed. A row is
 * fixed when it is a document that is not a draft, or a line of one; a deleted draft is still a
 * draft. Every row of a table whose rows are written once (`history: false`) is fixed. Empty on
 * every other table, so the text of such a query is what it is without it.
 */
export function notFixed(type: RecordTypeDef): string {
  if (writtenOnce(type)) return ' and false';
  const table = typedTableOf(type);
  if (table?.document) return ` and r.status = 'draft'`;
  if (!table?.parent) return '';
  return ` and exists (select from tenant.${quoted(table.parent.table)} d
             where d.tenant_id = r.tenant_id and d.id = r.${quoted(table.parent.column)}
               and d.status = 'draft')`;
}

/**
 * True when rows of `type` can be fixed: its table is a document table or a line table, or its rows
 * are written once.
 */
export const canBeFixed = (type: RecordTypeDef): boolean => notFixed(type) !== '';

/**
 * Locks the documents `ids` that lines of `type` belong to `for share`, deleted ones too, in id
 * order and in one statement; answers their state. An id that names no document of the tenant is
 * not in the answer. A type on no line table locks nothing and sends no statement.
 */
export async function lockParents(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  ids: readonly string[],
): Promise<Map<string, DocumentStatus>> {
  const parent = typedTableOf(type)?.parent;
  if (!parent || ids.length === 0) return new Map();
  const rows = await tx.query<{ id: string; status: DocumentStatus }>(
    `select d.id::text as id, d.status from tenant.${quoted(parent.table)} d
      where d.tenant_id = $1::uuid and d.id = any($2::uuid[])
      order by d.id
      for share of d`,
    [tx.tenantId, [...new Set(ids)]],
  );
  return new Map(rows.map((r) => [r.id, r.status]));
}

async function lockRows(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  ids: readonly string[],
  conditions: (params: unknown[]) => string[],
): Promise<LockedRow[]> {
  const params: unknown[] = [type.id, [...new Set(ids)]];
  const where = [
    'r.type_id = $1::uuid',
    'r.id = any($2::uuid[])',
    'r.deleted_at is null',
    ...conditions(params),
  ];
  return tx.query<LockedRow & Record<string, unknown>>(
    `select ${rowColumns(type)}${stateColumns(type)} from ${tableOf(type)} r
      where ${where.join(' and ')}
      order by r.id
      for update of r`,
    params,
  );
}

/**
 * Locks the live rows `ids` of `type` for this transaction, in id order. On a line table the
 * documents they belong to, and those of `extraParentIds` (where an update moves a line), are
 * locked first: the parent ids are read without a lock, then the documents are locked, then the
 * lines. A line that meanwhile belongs to a document that is not locked gives its lock back (a
 * savepoint) and everything starts again, at most `LOCK_RESTARTS_MAX` times.
 *
 * `conditions` (the caller's read rule, over the alias `r`) is part of the statement that locks the
 * rows: while it waited for a document, another change may have taken the line from the caller. The
 * writes of the system give none. The state of a document is what it is after its lock.
 */
export async function lockWithParents(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  ids: readonly string[],
  extraParentIds: readonly string[] = [],
  conditions: (params: unknown[]) => string[] = () => [],
): Promise<LockedRows> {
  const parent = typedTableOf(type)?.parent;
  if (!parent) return { rows: await lockRows(tx, type, ids, conditions), parents: new Map() };
  const column = quoted(parent.column);
  await tx.query(`savepoint ${SAVEPOINT}`);
  for (let restarts = 0; ; restarts += 1) {
    const found = await tx.query<{ parent: string }>(
      `select distinct r.${column}::text as parent from ${tableOf(type)} r
        where r.type_id = $1::uuid and r.id = any($2::uuid[]) and r.deleted_at is null
          and r.${column} is not null`,
      [type.id, [...new Set(ids)]],
    );
    const wanted = new Set([...extraParentIds, ...found.map((r) => r.parent)]);
    const parents = await lockParents(tx, type, [...wanted]);
    const rows = await lockRows(tx, type, ids, conditions);
    if (rows.every((r) => typeof r.doc_parent !== 'string' || wanted.has(r.doc_parent))) {
      await tx.query(`release savepoint ${SAVEPOINT}`);
      return { rows, parents };
    }
    if (restarts === LOCK_RESTARTS_MAX) {
      throw new Error(`rows of ${type.key} moved between documents while they were being locked`);
    }
    await tx.query(`rollback to savepoint ${SAVEPOINT}`);
  }
}

/**
 * Locks the live rows `ids` of a type that `canBeFixed` as `lockWithParents` does and answers those
 * that are not fixed, in id order: what the background writes (the delete rules, `writeComputed`)
 * may change. The answer is final: a posting now waits for this transaction. A type whose rows are
 * written once has none, and nothing is locked: the app roles hold no `UPDATE` on its table, so the
 * lock itself would be refused (42501).
 */
export async function lockDrafts(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  ids: readonly string[],
): Promise<LockedRow[]> {
  if (writtenOnce(type)) return [];
  const { rows, parents } = await lockWithParents(tx, type, ids);
  const line = typedTableOf(type)?.parent !== undefined;
  return rows.filter((r) => (line ? parents.get(r.doc_parent ?? '') : r.doc_status) === 'draft');
}
