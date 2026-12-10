// The online step 0300_record_versions (packages/db/online): gives the records that existed before
// `tenant.record_versions` their history, from the audit log (docs/design/part-03.md 3.2). Per
// tenant (`forEachTenant` resumes after the last finished one) the record audit rows are read in
// pages of 1,000, ordered by id, and each page becomes history rows in one `commitChange`, a
// maintenance change whose audit action is not `record.*` (so the step never reads its own
// rows); after each page the last audit id read is saved with `ctx.saveState` together with the
// tenant it belongs to. A run stopped anywhere and started again continues after that id; a page
// read twice (stopped after its commit, before the save) inserts nothing the second time, since
// a version that has a row is left as it is. A save made while the step runs writes its own
// history row in its own transaction, beside its audit row, and keeps it.
//
// The audit log is readable by the migrator only (the app roles may insert into it, not read it),
// so the handle of each tenant is the migrator's, opened in this copy of `packages/db` on the
// runner's target, as in tools/search/backfill.ts; it reads and writes the rows of that tenant
// only (`app.tenant_id` of the transaction and `tenant_id = $1` of the statement).
import { newId } from '../../packages/db/src/id.ts';
import type { Json, OnlineStepContext, TenantDb } from '../../packages/db/src/index.ts';
import { commitChange } from '../../packages/db/src/index.ts';
import { tenantDbFor } from '../../packages/db/src/tenant-db.ts';
import {
  type AuditBackfillPage,
  backfillVersionsFromAudit,
  hasAuditAfter,
} from '../../packages/records/src/index.ts';

/** Audit rows read per page and `commitChange`. */
export const VERSIONS_PAGE = 1_000;
const ACTOR = { userId: null, staffId: null, requestId: 'record-versions-backfill' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface BackfillVersionsOptions {
  /** Audit rows per page; default `VERSIONS_PAGE`. */
  page?: number;
}

/** Where a tenant stopped: the last audit id whose page was committed. */
export interface VersionsCursor {
  tenantId: string;
  afterAuditId: string | null;
}

/** The saved state of the step when it names a tenant and an audit id; null otherwise. */
export function cursorOf(state: Json | null): VersionsCursor | null {
  if (typeof state !== 'object' || state === null || Array.isArray(state)) return null;
  const { tenantId, afterAuditId } = state as Record<string, unknown>;
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) return null;
  if (afterAuditId !== null && (typeof afterAuditId !== 'string' || !UUID.test(afterAuditId))) {
    return null;
  }
  return { tenantId, afterAuditId };
}

/**
 * Writes the history rows of one tenant from its audit log, starting after `after`; `save` is
 * called with the last audit id after each committed page. Returns the history rows inserted.
 */
export async function backfillTenantVersions(
  db: TenantDb,
  after: string | null,
  save: (afterAuditId: string) => Promise<void>,
  options: BackfillVersionsOptions = {},
): Promise<number> {
  const limit = options.page ?? VERSIONS_PAGE;
  let cursor = after;
  let written = 0;
  for (;;) {
    // No commit for an empty page: a tenant without record audit rows gets no maintenance row.
    if (!(await db.read((tx) => hasAuditAfter(tx, cursor)))) break;
    const from = cursor;
    const page = await commitChange<AuditBackfillPage>(db, {
      actor: ACTOR,
      action: 'records.versions.backfill',
      object: { kind: 'record_versions', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => backfillVersionsFromAudit(tx, { afterAuditId: from, limit }),
      audit: (p) => ({
        afterAuditId: from,
        lastAuditId: p.lastAuditId,
        read: p.read,
        rows: p.written,
      }),
      events: (p) => [
        { topic: 'records.versions.backfilled', payload: { read: p.read, rows: p.written } },
      ],
    });
    written += page.written;
    if (page.lastAuditId === null) break;
    cursor = page.lastAuditId;
    await save(cursor);
    if (page.read < limit) break;
  }
  return written;
}

/**
 * The whole step: every active tenant in id order, resuming after the last finished one, and
 * within the tenant it stopped in after the audit id it saved. The handle of each tenant is
 * opened here, in the copy of `packages/db` this module was loaded with (see
 * tools/search/backfill.ts). Returns the history rows inserted by this run.
 */
export async function backfillRecordVersions(
  ctx: OnlineStepContext,
  options: BackfillVersionsOptions = {},
): Promise<number> {
  let written = 0;
  await ctx.forEachTenant(async (_db, tenantId) => {
    const saved = cursorOf(ctx.state);
    const after = saved?.tenantId === tenantId ? saved.afterAuditId : null;
    written += await backfillTenantVersions(
      tenantDbFor(tenantId, 'migrator', ctx.env),
      after,
      (afterAuditId) => ctx.saveState({ tenantId, afterAuditId }),
      options,
    );
  });
  return written;
}
