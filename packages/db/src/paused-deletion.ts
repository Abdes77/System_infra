// The one definition of a paused automatic deletion (docs/design/part-11.md 2.12): a waiting
// deletion the lifecycle tick made by itself, nobody took over, and that was marked when its
// tenant's key `lifecycle.auto_delete` was found off. It never goes on; the hourly part replaces it
// once the key is on again. It lives here because the owner's archive drop (`archive-drop.ts`)
// needs it and this package cannot import `@erp/server-admin`, whose tick, hourly part, alert and
// restore guard use the same function.

/** The `reason` of an automatic deletion (`requested_by` null) in `platform.tenant_operations`. */
export const AUTOMATIC_DELETION_REASON = 'automatic';

/** The SQL condition, never null, that row `alias` of `platform.tenant_operations` is paused. */
export const pausedDeletionSql = (alias: string): string =>
  `((${alias}.state = 'queued' and ${alias}.requested_by is null
     and ${alias}.reason = '${AUTOMATIC_DELETION_REASON}' and ${alias}.progress ? 'paused') is true)`;
