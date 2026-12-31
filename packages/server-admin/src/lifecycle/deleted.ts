// The list of finished deletions outside the databases (chain F, repairs 22; docs/RUNBOOK.md,
// "After a restore: deleted workspaces that stand again"). The certificate of a deletion lives in the
// platform database: when that database is put back from a backup, a tenant deleted since then stands
// in it again and its certificate is gone. So the deletion leaves a copy of its certificate in the ops
// store, which no restore of a database touches, right before its last transaction; and
// `returnedTenants` names every tenant of the list that is there all the same. It only
// names them: whether one is deleted again is a person's decision (`tenants.delete`).
//
// The entry is written before the transaction, so that no finished deletion can lack it. One whose
// transaction then failed has an entry too: it is `running` or `failed` in the database under the
// entry's own operation, staff see it there (the alert `lifecycle_failed`), and it is not named here.
import { gzipSync } from 'node:zlib';
import type { SqlRunner } from '@erp/db';
import type { ListedDeletion, OpsStore } from './ops-store.ts';

/** What an entry says: the certificate's content without the Stripe ids. */
export interface DeletionEntry extends ListedDeletion {
  name: string;
  subdomain: string;
  closedAt: string | null;
  /** When the entry was written, ISO UTC. */
  at: string;
  rows: Record<string, number>;
  filesRemoved: number;
  retained: readonly { key: string; rows: number; bytes: number; sha256: string; lost?: number }[];
}

/** Writes the entry of a deletion whose data is gone. */
export async function listDeletion(store: OpsStore, entry: DeletionEntry): Promise<void> {
  const bytes = gzipSync(Buffer.from(`${JSON.stringify({ version: 1, ...entry })}\n`));
  await store.putDeletion(
    { tenantId: entry.tenantId.toLowerCase(), operationId: entry.operationId.toLowerCase() },
    new Uint8Array(bytes),
  );
}

/** A tenant that was deleted and stands in the platform database again. */
export interface ReturnedTenant {
  tenantId: string;
  subdomain: string;
  status: string;
}

export interface DeletionsCompared {
  /** The deletions on the list. */
  listed: number;
  returned: ReturnedTenant[];
  /** The deleted tenants whose certificate the platform database does not hold (any more). */
  uncertified: string[];
}

const BATCH = 1_000;

/**
 * Compares the list with the platform database of `db` (reads only): which tenants stand again,
 * by subdomain, and which certificates are missing. `tenantIds`: only these tenants. An entry whose
 * own operation is `running` or `failed` here says nothing yet. One that is `queued` here does: only a
 * running deletion writes its entry, so the database is older than the entry.
 */
export async function returnedTenants(
  store: OpsStore,
  db: SqlRunner,
  tenantIds?: readonly string[],
): Promise<DeletionsCompared> {
  const only = tenantIds ? new Set(tenantIds.map((id) => id.toLowerCase())) : null;
  const list = (await store.listDeletions()).filter((d) => !only || only.has(d.tenantId));
  const returned = new Map<string, ReturnedTenant>();
  const uncertified = new Set<string>();
  for (let i = 0; i < list.length; i += BATCH) {
    const some = list.slice(i, i + BATCH);
    const rows = await db.query<{
      id: string;
      subdomain: string | null;
      status: string | null;
      certified: boolean;
    }>(
      `select d.tenant_id::text as id, t.subdomain, t.status,
              exists (select 1 from platform.deletion_certificates c
                       where c.tenant_id = d.tenant_id) as certified
         from unnest($1::uuid[], $2::uuid[]) as d(tenant_id, operation_id)
         left join platform.tenants t on t.id = d.tenant_id
        where not exists (
                select 1 from platform.tenant_operations o
                 where o.id = d.operation_id and o.tenant_id = d.tenant_id
                   and o.state in ('running', 'failed'))`,
      [some.map((d) => d.tenantId), some.map((d) => d.operationId)],
    );
    for (const row of rows) {
      if (row.subdomain !== null && row.status !== null) {
        returned.set(row.id, {
          tenantId: row.id,
          subdomain: row.subdomain,
          status: row.status,
        });
      }
      if (!row.certified) uncertified.add(row.id);
    }
  }
  return {
    listed: list.length,
    returned: [...returned.values()].sort((a, b) => (a.subdomain < b.subdomain ? -1 : 1)),
    uncertified: [...uncertified].sort(),
  };
}
