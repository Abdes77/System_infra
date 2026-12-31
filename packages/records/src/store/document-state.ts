// The state of a document (docs/design/part-15.md D3, 4.4): whether a row of a document table is a
// draft, posted or reversed; and what a series of numbers asks of its posted documents (D8): whether
// one stands in a scope, and whether numbers are printed on one already.
import type { TenantReadTx } from '@erp/db';
import type { FieldDef, RecordTypeDef } from '../contract.ts';
import { TYPED_TABLES, typedTableOf } from '../model/typed-tables.ts';
import { fieldSql } from '../sql/field-sql.ts';
import { IDENT, tableOf, UUID } from './get.ts';

export type DocumentStatus = 'draft' | 'posted' | 'reversed';

/** The document tables as SQL names; only names of the registry's constants ever get here. */
const DOCUMENT_TABLES: readonly string[] = TYPED_TABLES.filter((t) => t.document).map((t) => {
  if (!IDENT.test(t.table)) throw new Error(`${t.table} is no valid table name`);
  return `tenant."${t.table}"`;
});

/**
 * The status of the live document `id` of the type `typeId` of the transaction's tenant; null for
 * an id that is unknown, deleted, malformed or another tenant's, and for a type that is on no
 * document table. It answers nothing else of the row and checks no permission: the caller judges
 * whether this user may see the document before it acts on the answer or passes it on.
 */
export async function documentStatus(
  tx: Pick<TenantReadTx, 'query' | 'tenantId'>,
  typeId: string,
  id: string,
): Promise<DocumentStatus | null> {
  if (!UUID.test(typeId) || !UUID.test(id) || DOCUMENT_TABLES.length === 0) return null;
  const rows = await tx.query<{ status: DocumentStatus }>(
    DOCUMENT_TABLES.map(
      (table) =>
        `select status from ${table}
          where tenant_id = $1::uuid and type_id = $2::uuid and id = $3::uuid and deleted_at is null`,
    ).join(' union all '),
    [tx.tenantId, typeId, id],
  );
  return rows[0]?.status ?? null;
}

/**
 * How many documents of the transaction's tenant are posted or reversed, over every document table
 * of the registry and whatever type a row has: the financial documents that must be kept (order
 * 573; docs/REQUIREMENTS.md section 9). A draft does not count; a posted document cannot be deleted,
 * so the mark `deleted_at` is not asked. It checks no permission and answers a count alone.
 */
export async function countPostedDocuments(
  tx: Pick<TenantReadTx, 'query' | 'tenantId'>,
): Promise<number> {
  if (DOCUMENT_TABLES.length === 0) return 0;
  const [row] = await tx.query<{ n: string }>(
    `select sum(n)::text as n from (${DOCUMENT_TABLES.map(
      (table) =>
        `select count(*) as n from ${table} where tenant_id = $1::uuid and status <> 'draft'`,
    ).join(' union all ')}) counted`,
    [tx.tenantId],
  );
  return Number(row?.n ?? 0);
}

/**
 * Whether the transaction's tenant has a document that `countPostedDocuments` counts. It ends at the first
 * one it meets, so a tenant with many of them answers as fast as one with few. Without a clear answer it throws.
 */
export async function anyPostedDocuments(
  tx: Pick<TenantReadTx, 'query' | 'tenantId'>,
): Promise<boolean> {
  const [row] = await tx.query<{ found: boolean }>(
    `select ${DOCUMENT_TABLES.map(
      (table) => `exists (select 1 from ${table} where tenant_id = $1::uuid and status <> 'draft')`,
    ).join(' or ')} as found`,
    [tx.tenantId],
  );
  if (typeof row?.found !== 'boolean') throw new Error('posted documents: no answer');
  return row.found;
}

/** Days in a row: `months` whole months from the day `first` (`YYYY-MM-DD`). */
export interface DaySpan {
  first: string;
  months: number;
}
/** The documents a counter counts: null for every company, and for every day. */
export interface DocumentScope {
  entityId: string | null;
  days: DaySpan | null;
}
/** The most numbers one statement of `allNumbersPrinted` looks for. */
export const PRINTED_SLICE_MAX = 1000;

/** The table of the documents of `type` over the alias `r`, and its columns the scope is judged by. */
function documentsOf(type: RecordTypeDef): { from: string; entity: string; date: string } {
  const document = typedTableOf(type)?.document;
  if (!document) throw new Error(`${type.key} is on no document table`);
  const { entityColumn, dateColumn } = document;
  if (!IDENT.test(entityColumn) || !IDENT.test(dateColumn)) {
    throw new Error(`the document table of ${type.key} names no valid column`);
  }
  return { from: `${tableOf(type)} r`, entity: `r."${entityColumn}"`, date: `r."${dateColumn}"` };
}

/**
 * Whether a posted or reversed document of `type` stands in `scope`, by the company and the date it
 * was posted with, which never change. It checks no permission, like `documentStatus`.
 */
export async function hasPostedDocument(
  tx: Pick<TenantReadTx, 'query' | 'tenantId'>,
  type: RecordTypeDef,
  { entityId, days }: DocumentScope,
): Promise<boolean> {
  const { from, entity, date } = documentsOf(type);
  const params: unknown[] = [tx.tenantId, type.id];
  let where = `r.tenant_id = $1::uuid and r.type_id = $2::uuid and r.status <> 'draft'`;
  if (entityId !== null) where += ` and ${entity} = $${params.push(entityId)}::uuid`;
  if (days !== null) {
    const first = `$${params.push(days.first)}::date`;
    const months = `$${params.push(days.months)}::int`;
    where += ` and ${date} >= ${first} and ${date} < ${first} + make_interval(months => ${months})`;
  }
  const rows = await tx.query(`select 1 as found from ${from} where ${where} limit 1`, params);
  return rows.length > 0;
}

/**
 * Whether each of the numbers `textOf(from)` to `textOf(to - 1)` of the number field `field` is
 * printed on a posted or reversed document of the company, or of the tenant when `entityId` is null.
 * It asks in slices and stops at the first that lacks one, so a wide range costs no more than the
 * numbers that exist. Like the unique index of the table, it knows neither the period nor the type:
 * a number that index would refuse is always found here.
 */
export async function allNumbersPrinted(
  tx: Pick<TenantReadTx, 'query' | 'tenantId'>,
  type: RecordTypeDef,
  field: FieldDef,
  entityId: string | null,
  range: { from: number; to: number; textOf: (n: number) => string },
): Promise<boolean> {
  const { from: table, entity } = documentsOf(type);
  const number = fieldSql(type, field.id).sql;
  const ofEntity = entityId === null ? '' : ` and ${entity} = $3::uuid`;
  for (let start = range.from; start < range.to; start += PRINTED_SLICE_MAX) {
    const length = Math.min(PRINTED_SLICE_MAX, range.to - start);
    const texts = Array.from({ length }, (_, i) => range.textOf(start + i));
    const [row] = await tx.query<{ n: number }>(
      `select count(distinct ${number})::int as n from ${table}
        where r.tenant_id = $1::uuid and r.status <> 'draft'
          and ${number} = any($2::text[])${ofEntity}`,
      [tx.tenantId, texts, ...(entityId === null ? [] : [entityId])],
    );
    if (Number(row?.n ?? 0) < length) return false;
  }
  return true;
}
