// Who reads a connection now (autobuild/SPEC.md Q40.337): one read at a time, since a vendor counts
// the calls of a connection and not those of a project. The one definition, for those who ask
// before a question to the vendor and for the read that takes its place.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';

export interface Reader {
  runId: string;
  projectId: string;
  /** `claimedAt` and `notBefore` of the run's `ReadPlace`. */
  claimedAt: string;
  notBefore: string | null;
}

/**
 * The run that reads the connection, other than `except`: it is running, its place has `claimedAt`,
 * and it moved within the last two hours, so that a claim nobody works on holds up nobody. Of
 * several the one that claimed first, then the one with the lower id.
 */
export async function readerOf(
  tx: TenantReadTx | TenantWriteTx,
  connectionId: string,
  except?: string,
): Promise<Reader | null> {
  // The times are texts of one form (`time` of state.ts), so they sort as texts.
  const [reader] = await tx.query<{
    runId: string;
    projectId: string;
    claimedAt: string;
    notBefore: string | null;
  }>(
    `select r.id::text as "runId", r.project_id::text as "projectId",
            r.cursor->>'claimedAt' as "claimedAt", r.cursor->>'notBefore' as "notBefore"
       from tenant.intake_projects p
       join tenant.intake_runs r on r.tenant_id = p.tenant_id and r.project_id = p.id
      where p.tenant_id = $1::uuid and p.connection_id = $2::uuid
        and r.kind in ('collect', 'changes') and r.state = 'running'
        and r.cursor->>'claimedAt' is not null
        and greatest(r.created_at, r.started_at, r.progress_at) > now() - interval '2 hours'
        and ($3::uuid is null or r.id <> $3::uuid)
      order by r.cursor->>'claimedAt' collate "C", r.id
      limit 1`,
    [tx.tenantId, connectionId, except ?? null],
  );
  return reader ?? null;
}
