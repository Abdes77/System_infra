// KWS8 (./kws8.mjs): who a visitor is, read from `kws8.visitors` by every process of the run, as
// TWS3 will read its own table: the request names the visitor, a change that writes down a visit
// takes the visitor's row for share, and a withdrawal takes it for update.
import type { TenantDb } from '../../../packages/db/src/contract.ts';
import { commitChange, getTenantDb } from '../../../packages/db/src/index.ts';
import { registerSites } from '../../../packages/server/src/sites/register.ts';
import {
  consentTakenBack,
  setVisitorNow,
  setVisitorReader,
} from '../../../packages/server/src/sites/visitor.ts';

/** The header of a request that names its visitor; a browser will send a cookie. */
export const VISITOR_HEADER = 'x-kws8-visitor';

/**
 * Sets both for this process. `read` is called when the visitor of a request has been read and
 * `now` inside a change, before it takes the row; the first may wait.
 */
export function useVisitors(
  hooks: { read?: (visitorId: string | null) => Promise<void>; now?: () => Promise<void> } = {},
): void {
  // First the lines of the product: registered later, they would replace these.
  registerSites();
  setVisitorReader(async (request, site) => {
    const id = request.headers.get(VISITOR_HEADER);
    const [row] =
      id === null
        ? []
        : await getTenantDb(site.tenantId).read((tx) =>
            tx.query<{ marketing: boolean }>(
              `select v.marketing from kws8.visitors v
                where v.tenant_id = $1::uuid and v.site_id = $2::uuid and v.visitor_id = $3::uuid`,
              [tx.tenantId, site.siteId, id],
            ),
          );
    await hooks.read?.(row ? id : null);
    return id === null || !row ? null : { id, marketing: row.marketing, landingUrl: null };
  });
  setVisitorNow(async (tx, siteId, trace) => {
    await hooks.now?.();
    const { visitorId } = trace;
    if (visitorId === null) return trace;
    const [row] = await tx.query<{ marketing: boolean }>(
      `select v.marketing from kws8.visitors v
        where v.tenant_id = $1::uuid and v.site_id = $2::uuid and v.visitor_id = $3::uuid
        for share`,
      [tx.tenantId, siteId, visitorId],
    );
    if (!row) return { visitorId: null, landingUrl: null, consent: 'denied' };
    return row.marketing ? trace : { ...trace, consent: 'denied' };
  });
}

/**
 * The withdrawal, in one change with the whole list of `onConsentBack`. `all`: the visitor is
 * forgotten, else only the yes to advertising. `begun` is told
 * the number of its connection; before `beforeCommit` all is written and locked.
 */
export async function takeBack(
  db: TenantDb,
  who: { siteId: string; visitorId: string; all: boolean },
  hooks: { begun?: (pid: number) => void; beforeCommit?: (pid: number) => Promise<void> } = {},
): Promise<void> {
  const of = [db.tenantId, who.siteId, who.visitorId];
  const mine = 'tenant_id = $1::uuid and site_id = $2::uuid and visitor_id = $3::uuid';
  await commitChange(db, {
    actor: { userId: null, staffId: null, requestId: 'kws8-visitors' },
    action: 'site.consent.back',
    object: { kind: 'site', id: who.siteId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      const pid = own?.pid ?? 0;
      hooks.begun?.(pid);
      await tx.query(`select 1 from kws8.visitors where ${mine} for update`, of);
      await tx.query(
        who.all
          ? `delete from kws8.visitors where ${mine}`
          : `update kws8.visitors set marketing = false where ${mine}`,
        of,
      );
      await consentTakenBack(tx, who);
      await hooks.beforeCommit?.(pid);
    },
    audit: () => ({ all: who.all }),
    events: () => [{ topic: 'site.consent.back', payload: { siteId: who.siteId } }],
  });
}
