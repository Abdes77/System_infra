// Stopping a website and ending the stop (Q45.1202), in the tenant's database that the caller opened
// with `staffTenantDb` and the role `admin`: the trigger of tenant migration 4502 lets nobody else end
// a stop. Neither writes staff's own reason into the tenant; the caller keeps it on the platform's side.
import type { SiteStopCode } from '@erp/api-contract-admin';
import { type Actor, registerPreCommitCheck, type SqlRunner, type TenantDb } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { changeSite, type SiteStatus, stopSite } from '@erp/server/sites';

type Held = { status: SiteStatus; rev: number; code: string | null; live: boolean };

/** The site's row, locked until the change ends, as every change of a site begins. */
async function holdSite(tx: SqlRunner & { tenantId: string }, siteId: string): Promise<Held> {
  const [row] = await tx.query<Held>(
    `select status, rev, stopped_code as code, live_approval_id is not null as live
       from tenant.sites where tenant_id = $1::uuid and id = $2::uuid for no key update`,
    [tx.tenantId, siteId],
  );
  if (!row) throw new NotFoundError();
  return row;
}

/** Leaves the change without a trace: the site is stopped with this code already. */
class StoppedAlready extends Error {}

/**
 * Takes the site off the web; false, and nothing is written, when it is stopped with the same code
 * already. That is asked inside the change and under the site's lock, so that of two staff members who
 * stop it at once only one tells the company. `stopSite` has no such question, and a look before it
 * would let both through: hence the check for this one change, known by its actor.
 */
export async function stopStaffSite(
  db: TenantDb,
  actor: Actor,
  input: { siteId: string; code: SiteStopCode },
): Promise<boolean> {
  const forget = registerPreCommitCheck(async (change, tx) => {
    if (change.actor !== actor || change.action !== 'site.stop') return;
    const { status, code } = await holdSite(tx, input.siteId);
    if (status === 'stopped' && code === input.code) throw new StoppedAlready();
  });
  try {
    await stopSite(db, actor, input);
    return true;
  } catch (error) {
    if (error instanceof StoppedAlready) return false;
    throw error;
  } finally {
    forget();
  }
}

/** `not_stopped`: there is no stop to end. `stale`: the site is not as the person saw it. */
export class EndStopError extends Error {
  readonly reason: 'not_stopped' | 'stale';
  constructor(reason: 'not_stopped' | 'stale') {
    super(`sites: ${reason}`);
    this.name = 'EndStopError';
    this.reason = reason;
  }
}

/**
 * Ends a stop: the site is `paused` with the versions it had, or `new` when it was never live. Never
 * `live`: the company puts it online itself, by a resume or by a new yes.
 */
export async function endStaffStop(
  db: TenantDb,
  actor: Actor,
  input: { siteId: string; expectedRev: number },
): Promise<void> {
  const { siteId, expectedRev } = input;
  await changeSite(db, actor, siteId, {
    action: 'site.stop_end',
    apply: async (tx) => {
      const site = await holdSite(tx, siteId);
      if (site.status !== 'stopped') throw new EndStopError('not_stopped');
      if (Number(site.rev) !== expectedRev) throw new EndStopError('stale');
      const status: SiteStatus = site.live ? 'paused' : 'new';
      await tx.query(
        `update tenant.sites
            set status = $3, stopped_code = null, rev = rev + 1, updated_at = now(),
                updated_by = null
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, siteId, status],
      );
      return { status, code: site.code };
    },
    audit: (ended) => ended,
    events: () => [
      { topic: 'site.state.changed', payload: { siteId } },
      { topic: 'site.stop_ended', payload: { siteId } },
    ],
  });
}
