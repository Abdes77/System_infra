// Two questions about a row of `platform.tenant_operations`, each with its one definition: whether an
// automatic deletion is paused, and whether a deletion is past its line.
//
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

/**
 * The SQL condition, never null, that operation `alias` is a deletion, not cancelled, that is or went
 * past the line (`beginRemoval` of `lifecycle/delete.ts` in `@erp/server-admin`): it carries the mark,
 * or, one of a release before the mark, its phase or its count of files says that the removal began.
 * It lives here because a move of a tenant must ask it too (`move-schedule.ts`): such a deletion has
 * closed the tenant's database for good.
 */
export const removalBegunSql = (alias: string): string =>
  `coalesce(${alias}.kind = 'delete' and ${alias}.state <> 'cancelled'
    and (${alias}.cursor->>'removalStartedAt' is not null
         or ${alias}.cursor->>'phase' in ('purge', 'platform')
         or ${alias}.cursor->>'filesRemoved' is not null), false)`;
