// The online step 0100_launch_tenant_domain_hosts (packages/db/online; docs/design/part-01.md
// sections 2.8 and 3.3, item 1.11): once workspaces live under `TENANT_DOMAIN`, every tenant gets
// the row `<subdomain>.<TENANT_DOMAIN>` (kind `subdomain`, active) in `platform.tenant_domains`,
// and its organization's metadata names that host (where `hostOfMetadata` of
// packages/server/src/auth/members.ts reads it, so the workspace list on `app.<APP_DOMAIN>` links
// there). The old row stays; it no longer resolves.
//
// The variables: on a local target `ctx.env` holds only database URLs, so `TENANT_DOMAIN` and
// `APP_DOMAIN` are read as `ctx.env.X ?? process.env.X`. The runner marks a step done as soon as
// `run` returns, so a run that silently did nothing would never run again: without
// `TENANT_DOMAIN`, while an active tenant exists, the step throws, except on a local database
// (`localhost`, `127.0.0.1`), where the two domains are then equal and nothing is to be done.
// When both are set and equal it does nothing. Resumable through the tenant cursor of
// `forEachTenant`; a second run changes nothing. The step runs as the migrator, which owns the
// tables it writes.
//
// A resume keeps the domain of the run it continues: the cursor only says which tenants are
// finished, not under which domain. The step therefore saves the domain it walks with as its
// state, and a later run with another value (a corrected typing mistake, or the variable left
// out) throws instead of finishing the pass, which would leave the first tenants without their
// workspace host and the step marked done.
import type { OnlineStepContext } from '../../packages/db/src/contract.ts';
import { loadDbEnv } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { normaliseHost } from '../../packages/db/src/resolve-tenant.ts';

const STEP = '0100_launch_tenant_domain_hosts';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/** What one run did. */
export interface TenantDomainBackfill {
  /** Why nothing was done, or null when the tenants were walked. */
  skipped: 'no-tenant-domain' | 'domains-equal' | null;
  /** Tenants whose row `<subdomain>.<TENANT_DOMAIN>` was added (or made active). */
  rowsAdded: number;
  /** Organizations whose metadata got the host. */
  metadataSet: number;
}

/** Organization metadata as an object; anything that is not a JSON object counts as empty. */
function metadataObject(value: unknown): Record<string, unknown> {
  let parsed = value;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return {};
    }
  }
  return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
    ? { ...(parsed as Record<string, unknown>) }
    : {};
}

/** The tenant domain an unfinished run of the step walked with (its saved state), or null. */
function begunWith(state: unknown): string | null {
  const saved = (state as { tenantDomain?: unknown } | null)?.tenantDomain;
  return typeof saved === 'string' && saved !== '' ? saved : null;
}

/** The whole step. */
export async function backfillTenantDomainHosts(
  ctx: OnlineStepContext,
): Promise<TenantDomainBackfill> {
  const read = (name: string): string => ctx.env[name] ?? process.env[name] ?? '';
  const appDomain = normaliseHost(read('APP_DOMAIN'));
  const tenantDomain = normaliseHost(read('TENANT_DOMAIN'));
  const { platformUrl } = loadDbEnv('migrator', ctx.env);
  const result: TenantDomainBackfill = { skipped: null, rowsAdded: 0, metadataSet: 0 };

  const begun = begunWith(ctx.state);
  if (begun !== null && begun !== tenantDomain) {
    throw new Error(
      `${STEP}: an earlier run began with TENANT_DOMAIN=${begun} and did not finish; this run ` +
        `has ${tenantDomain === '' ? 'none' : `TENANT_DOMAIN=${tenantDomain}`}. Finish it with the ` +
        'first value, or start the step over if that value was wrong (docs/RUNBOOK.md, "Run ' +
        'migrations and online steps")',
    );
  }

  if (tenantDomain === '') {
    const anyTenant = (await ctx.platform.sweep_tenants(null, 1)).length > 0;
    if (anyTenant && !LOCAL_HOSTS.has(new URL(platformUrl).hostname)) {
      throw new Error(
        `${STEP}: TENANT_DOMAIN is not set; set APP_DOMAIN and TENANT_DOMAIN in this shell ` +
          '(docs/RUNBOOK.md, "Run migrations and online steps") and run pnpm db:online again',
      );
    }
    return { ...result, skipped: 'no-tenant-domain' };
  }
  if (tenantDomain === appDomain) return { ...result, skipped: 'domains-equal' };

  // Before the first tenant: from here on a resume must walk with this domain.
  if (begun === null) await ctx.saveState({ tenantDomain });
  const sql = connect(platformUrl);
  try {
    await ctx.forEachTenant(async (_db, tenantId) => {
      await sql.begin(async (tx) => {
        const [tenant] = await tx.unsafe<{ subdomain: string }[]>(
          'select subdomain from platform.tenants where id = $1::uuid',
          [tenantId],
        );
        if (!tenant) return;
        const host = `${tenant.subdomain}.${tenantDomain}`.toLowerCase();
        // A row of this tenant that is not its active subdomain row (a custom request of the
        // same name) becomes one; another tenant's row is never touched.
        const added = await tx.unsafe(
          `insert into platform.tenant_domains as d (hostname, tenant_id, kind, status, verified_at)
           values ($1, $2::uuid, 'subdomain', 'active', now())
           on conflict (hostname) do update
             set kind = 'subdomain', status = 'active', verified_at = coalesce(d.verified_at, now())
             where d.tenant_id = excluded.tenant_id and (d.kind <> 'subdomain' or d.status <> 'active')
           returning d.hostname`,
          [host, tenantId],
        );
        const [owner] = await tx.unsafe<{ tenant_id: string }[]>(
          'select tenant_id::text as tenant_id from platform.tenant_domains where hostname = $1',
          [host],
        );
        if (owner?.tenant_id !== tenantId) {
          throw new Error(
            `${STEP}: ${host} is a row of another tenant; tenant ${tenantId} gets no workspace host`,
          );
        }
        if (added.length > 0) result.rowsAdded++;

        const [org] = await tx.unsafe<{ metadata: string | null }[]>(
          'select metadata from auth.organization where id = $1::uuid for update',
          [tenantId],
        );
        if (!org) return;
        const metadata = metadataObject(org.metadata);
        if (metadata.host === host) return;
        await tx.unsafe('update auth.organization set metadata = $2 where id = $1::uuid', [
          tenantId,
          JSON.stringify({ ...metadata, host }),
        ]);
        result.metadataSet++;
      });
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
  return result;
}
