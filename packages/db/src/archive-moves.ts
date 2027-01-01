// What an archive run of old audit months and the move of a tenant ask about each other (track TS6D,
// TS6DS11d; docs/design/part-30.md 2.21, part-11.md 2.16). While a tenant exists in two databases, a
// month part of one of them holds rows that the run has not counted, or is about to lose rows that it
// has. The copy side of a run (`lifecycle/archive.ts` of `@erp/server-admin`), its drop
// (`archive-drop.ts`) and the end of a move (`copy/clean.ts`) take their conditions from here, so that
// the two sides never disagree about who waits.
//
//   run waits for move     A run of a database waits while a move that has begun to copy has that
//                          database as its source or target (`runWaitsForMoveSql`).
//   move waits for run     A cleaning or an abort does not empty a copy while an open run of that
//                          database names the tenant (`runNamesSql`).
//
// So that they never wait in a circle, a run that a move waits for (`moveNeedsRunSql`) goes on beside
// every move whose tenant was switched already: such a move changes the part only in its cleaning. It
// still waits for the moves before their switch, and none of these waits for a run. The one that is
// given up and whose target the run names waits for it; the run goes on beside that one as well.
// A run that goes on so copies, and names, also the tenants that were switched away and whose old copy
// is still whole; the part then holds nothing it has not counted.
//
// The SQL is on the platform database. `run` is the alias of a row of `platform.archive_runs`, `move`
// of one of `platform.tenant_moves`, `tenant` an SQL expression for the tenant's id.

/** The states of a move that has begun to copy and has not switched the tenant yet. */
const BEFORE_SWITCH = `('copying', 'ready', 'read_only', 'verifying', 'switching')`;
/** Those in which a stored `abort_requested` (`copy/rows.ts`) still ends the move. */
const CAN_BE_GIVEN_UP = `('copying', 'ready', 'read_only', 'verifying')`;
/** The tenant lives in the target, and its old copy is there or is being removed. */
const AFTER_SWITCH = `('switched', 'cleaning')`;

/**
 * The run counts on rows of the tenant in its database: it noted them, has their file open, or is
 * about to read them. The copy stores the last of these before it reads a row of a tenant that has a
 * move (`lifecycle/archive.ts`), with that move's row locked, so the cleaning never empties a copy
 * between the look of a run and its count.
 */
export const runNamesSql = (run: string, tenant: string): string =>
  `coalesce(${run}.expected ? (${tenant})::text or ${run}.cursor->>'tenant' = (${tenant})::text, false)`;

/** The cleaning or the abort of the move may not empty its copy before the run has ended. */
export const moveNeedsRunSql = (move: string, run: string): string =>
  `(${runNamesSql(run, `${move}.tenant_id`)}
    and ((${move}.from_database_id = ${run}.database_id and ${move}.state in ${AFTER_SWITCH})
         or (${move}.to_database_id = ${run}.database_id and ${move}.state in ${CAN_BE_GIVEN_UP}
             and ${move}.cursor ? 'abort_requested')))`;

/** The run is not claimed, and its part is not dropped, because of a move. */
export const runWaitsForMoveSql = (run: string): string =>
  `exists (
     select 1 from platform.tenant_moves waited
      where ${run}.database_id in (waited.from_database_id, waited.to_database_id)
        and ((waited.state in ${BEFORE_SWITCH} and not ${moveNeedsRunSql('waited', run)})
             or (waited.state in ${AFTER_SWITCH}
                 and not exists (select 1 from platform.tenant_moves needing
                                  where ${moveNeedsRunSql('needing', run)}))))`;

/**
 * The run may have counted while the end of a move changed its part: a cleaning is removing rows of a
 * tenant that the run does not name, or a move of its database has ended since `since` (an SQL
 * expression, the time of the claim). The next count is made after that end, so nobody waits for the
 * same move twice.
 *
 * `updated_at` is when the statement that ended the move began, which may be before a claim that its
 * commit follows. That is the time meant: a move stores its end after its last row is gone, in a
 * statement of its own and never in a longer transaction, so what is claimed later counts none of them.
 */
export const runMetMoveEndSql = (run: string, since: string): string =>
  `exists (
     select 1 from platform.tenant_moves ended
      where (ended.from_database_id = ${run}.database_id and ended.state = 'cleaning'
             and not ${runNamesSql(run, 'ended.tenant_id')})
         or (${run}.database_id in (ended.from_database_id, ended.to_database_id)
             and ended.state in ('done', 'aborted') and ended.updated_at >= ${since}))`;
