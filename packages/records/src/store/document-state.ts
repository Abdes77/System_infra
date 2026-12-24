// The state of a document (docs/design/part-15.md D3, 4.4): whether a row of a document table is a
// draft, posted or reversed.
import type { TenantReadTx } from '@erp/db';
import { TYPED_TABLES } from '../model/typed-tables.ts';
import { IDENT, UUID } from './get.ts';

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
