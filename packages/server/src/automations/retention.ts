// How long the rows of case units are kept (track TSI1, docs/design/part-44.md section 6): 180 days
// from when the unit began, like the totals on the platform (`sweepPart` of the fleet tick). The
// daily job `lifecycle.sweep` calls this after the logs. It names no automation, so the rows of one
// that no longer exists go too.
import type { JobContext } from '@erp/jobs';

export const UNITS_KEEP_DAYS = 180;
/** The most rows one change deletes. */
export const UNITS_EXPIRE_BATCH = 1000;

const OLD = `select u.ctid from tenant.automation_units u
   where u.tenant_id = $1::uuid
     and u.began_at < coalesce($2::text::timestamptz, now()) - make_interval(days => ${UNITS_KEEP_DAYS})
   limit $3::int`;

/**
 * Deletes the tenant's old units, a batch per change, until none is left (true) or `over` says that
 * the time is up after a full batch (false). A run that finds nothing writes nothing.
 */
export async function expireUnits(
  ctx: JobContext,
  options: { now?: Date; over: () => boolean },
): Promise<boolean> {
  const at = options.now?.toISOString() ?? null;
  for (;;) {
    const found = await ctx.db.read((tx) => tx.query(OLD, [tx.tenantId, at, 1]));
    if (found.length === 0) return true;
    const units = await ctx.commit<number>({
      actor: ctx.actor,
      action: 'automations.units.expire',
      object: { kind: 'lifecycle', id: ctx.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const gone = await tx.query(
          `delete from tenant.automation_units
            where tenant_id = $1::uuid and ctid = any(array(${OLD})) returning 1 as gone`,
          [tx.tenantId, at, UNITS_EXPIRE_BATCH],
        );
        return gone.length;
      },
      audit: (units) => ({ units }),
      events: (units) => [{ topic: 'automations.units.expired', payload: { units } }],
    });
    if (units < UNITS_EXPIRE_BATCH) return true;
    if (options.over()) return false;
  }
}
