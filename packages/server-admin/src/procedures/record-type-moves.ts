// `recordTypeMoves.*` (docs/design/part-33.md 4.2, requirements Q33.20 to Q33.24): staff list the
// moves of large record types to a table of their own, read and write the settings, and ask for a
// move, its switch, its cancel or a retry. Reads need `recordTypeMoves.read`, the five changes
// `recordTypeMoves.manage`. Thin handlers over ../record-type-moves/store.ts, on the platform
// database alone: the tenant's job answers a request later, and no tenant database is opened here.
//
// A malformed id or cursor answers `VALIDATION` before any query. Each change is one transaction of
// `authDb('admin')` with its `platform.staff_audit` row, so a refused or failed one leaves neither.
import { authDb, type SqlRunner } from '@erp/db';
import { decodeMoveCursor, type MoveRequest } from '../record-type-moves/rules.ts';
import {
  listMoves,
  MoveStateError,
  readMoveSettings,
  requestMove,
  UnknownTenantError,
  writeMoveSettings,
} from '../record-type-moves/store.ts';
import type { AdminContext } from './base.ts';
import { impl } from './base.ts';
import { idIssues } from './fleet.ts';
import { refuse } from './plans.ts';

const DEFAULT_LIMIT = 50;
/** The audit target of `settingsSet`: the table of the one settings row. */
const SETTINGS_TARGET = 'record_type_move_settings';
/**
 * The longest a change waits for a row another transaction holds (a report of the tenant's job, the
 * closing of the tenant), in milliseconds; then the statement ends with an error and the change
 * writes nothing. A holder that does not end must not keep the few connections of the pool, which
 * serves every request (the reason and the length of `STAFF_CHANGE_WAIT_MS` of `@erp/db`).
 */
const LOCK_WAIT_MS = 3000;

const change = <T>(work: (tx: SqlRunner) => Promise<T>): Promise<T> =>
  authDb('admin').transaction(async (tx) => {
    await tx.query(`set local lock_timeout = ${LOCK_WAIT_MS}`);
    return work(tx);
  });

export const recordTypeMovesList = impl.recordTypeMoves.list.handler(async ({ input, errors }) => {
  // An empty text is a malformed one, never "not given".
  const cursor = input.cursor === undefined ? null : decodeMoveCursor(input.cursor);
  refuse(errors, [
    ...idIssues(input.tenantId, 'tenantId'),
    ...(input.cursor !== undefined && cursor === null
      ? [{ path: 'cursor', code: 'invalid_cursor' }]
      : []),
  ]);
  return listMoves({
    states: input.states,
    tenantId: input.tenantId,
    cursor,
    limit: input.limit ?? DEFAULT_LIMIT,
  });
});

export const recordTypeMovesSettings = impl.recordTypeMoves.settings.handler(() =>
  readMoveSettings(),
);

export const recordTypeMovesSettingsSet = impl.recordTypeMoves.settingsSet.handler(
  ({ input, context }) =>
    change(async (tx) => {
      const settings = await writeMoveSettings(input, context.staff.staffId, tx);
      await context.audit.record(tx, { target: SETTINGS_TARGET });
      return settings;
    }),
);

/** The four requests differ in what the store writes and in the states it allows. */
async function ask(
  request: MoveRequest,
  input: { tenantId: string; typeId: string },
  context: AdminContext,
  errors: { NOT_FOUND: () => Error },
) {
  refuse(errors, [...idIssues(input.tenantId, 'tenantId'), ...idIssues(input.typeId, 'typeId')]);
  try {
    return await change(async (tx) => {
      const item = await requestMove(request, input, context.staff.staffId, tx);
      // The id as stored: the input may hold it in upper case, and the log is searched by target.
      await context.audit.record(tx, { target: `tenant:${item.tenantId}` });
      return item;
    });
  } catch (error) {
    if (error instanceof UnknownTenantError) throw errors.NOT_FOUND();
    if (error instanceof MoveStateError) refuse(errors, [{ path: 'state', code: 'invalid_state' }]);
    throw error;
  }
}

export const recordTypeMovesPrepare = impl.recordTypeMoves.prepare.handler(
  ({ input, context, errors }) => ask('prepare', input, context, errors),
);
export const recordTypeMovesConfirm = impl.recordTypeMoves.confirm.handler(
  ({ input, context, errors }) => ask('confirm', input, context, errors),
);
export const recordTypeMovesCancel = impl.recordTypeMoves.cancel.handler(
  ({ input, context, errors }) => ask('cancel', input, context, errors),
);
export const recordTypeMovesRetry = impl.recordTypeMoves.retry.handler(
  ({ input, context, errors }) => ask('retry', input, context, errors),
);
