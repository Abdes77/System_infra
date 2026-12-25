// `assistantSwitch.*` (track TAS8, docs/design/part-46.md section 3): the stop of the assistant for
// everyone, the one row of `platform.assistant_switch`. `set` writes it in one transaction with its
// `platform.staff_audit` row, as `design.platformSet` does. The client API reads the mode through
// `platform_api.assistant_mode()` (`packages/server/src/assistant/mode.ts`) and follows within 10 s.
import type { AssistantSwitch, AssistantSwitchMode } from '@erp/api-contract-admin';
import { authDb, type SqlRunner } from '@erp/db';
import type { StaffAuditScope } from '../audit.ts';
import { impl } from './base.ts';
import { cleanReason } from './overrides.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;
type Row = {
  mode: AssistantSwitchMode;
  reason: string | null;
  set_by: string | null;
  set_at: Date | null;
};

/** The audit target of every change of the switch. */
const TARGET = 'assistant:switch';
/** The shortest reason, as the contract has it; checked again once unstorable text is out. */
const REASON_MIN = 3;

const answer = (row: Row): AssistantSwitch => ({
  mode: row.mode,
  reason: row.reason,
  setBy: row.set_by,
  setAt: row.set_at?.toISOString() ?? null,
});

/** The stored switch; `off` without a row, as `platform_api.assistant_mode()` answers then. */
export async function storedAssistantSwitch(
  conn: SqlRunner = authDb('admin'),
): Promise<AssistantSwitch> {
  const [row] = await conn.query<Row>(
    'select mode, reason, set_by::text as set_by, set_at from platform.assistant_switch where id = 1',
  );
  return row ? answer(row) : { mode: 'off', reason: null, setBy: null, setAt: null };
}

export const assistantSwitchGet = impl.assistantSwitch.get.handler(() => storedAssistantSwitch());

/** Another mode is stored than the one the person saw. */
export class SwitchChangedError extends Error {
  constructor() {
    super('assistantSwitch.set: another mode is stored than the expected one');
    this.name = 'SwitchChangedError';
  }
}

/**
 * Stores the mode inside the caller's transaction `tx` and writes the audit row there; a missing
 * row is written again. `SwitchChangedError` when `expected` is not the mode stored (`off` without
 * a row): the caller's transaction must end with it.
 */
export async function storeAssistantSwitch(
  tx: SqlRunner,
  change: {
    mode: AssistantSwitchMode;
    reason: string;
    staffId: string;
    expected?: AssistantSwitchMode;
  },
  audit: Pick<StaffAuditScope, 'record'>,
): Promise<AssistantSwitch> {
  const values = [change.mode, change.reason, change.staffId];
  // The insert comes first: while another write of the row is still open it waits here, and then
  // the row is locked before it is read, so `previous` is the mode this change replaced.
  let [stored] = await tx.query<Row>(
    `insert into platform.assistant_switch (id, mode, reason, set_by, set_at)
     values (1, $1, $2, $3::uuid, now())
     on conflict (id) do nothing
     returning mode, reason, set_by::text as set_by, set_at`,
    values,
  );
  let previous: string | null = null;
  if (!stored) {
    const [before] = await tx.query<{ mode: string }>(
      'select mode from platform.assistant_switch where id = 1 for update',
    );
    previous = before?.mode ?? null;
    [stored] = await tx.query<Row>(
      `update platform.assistant_switch set mode = $1, reason = $2, set_by = $3::uuid, set_at = now()
        where id = 1
        returning mode, reason, set_by::text as set_by, set_at`,
      values,
    );
  }
  if (!stored) throw new Error('assistantSwitch.set: the row was not written');
  if (change.expected !== undefined && change.expected !== (previous ?? 'off')) {
    throw new SwitchChangedError();
  }
  // The summary of the input cuts a long text; the reason is kept whole here.
  await audit.record(tx, {
    target: TARGET,
    detail: { mode: change.mode, reason: change.reason, previous },
  });
  return answer(stored);
}

export const assistantSwitchSet = impl.assistantSwitch.set.handler(
  async ({ input, context, errors }) => {
    const reason = cleanReason(input.reason);
    if (reason.length < REASON_MIN) {
      throw (errors as Raise).VALIDATION?.({
        data: { issues: [{ path: 'reason', code: 'too_short' }] },
      });
    }
    const { mode, expected } = input;
    const change = { mode, expected, reason, staffId: context.staff.staffId };
    try {
      return await authDb('admin').transaction((tx) =>
        storeAssistantSwitch(tx, change, context.audit),
      );
    } catch (error) {
      if (!(error instanceof SwitchChangedError)) throw error;
      throw (errors as Raise).CONFLICT?.({ data: { reason: 'stale' } });
    }
  },
);
