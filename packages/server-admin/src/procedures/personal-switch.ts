// `personalSwitch.*` (track TUP5, docs/design/part-47.md section 8): the stop of the personal layer
// for every workspace, the one row of `platform.personal_switch`. `set` writes it in one transaction
// with its `platform.staff_audit` row, as `design.platformSet` does. The client API reads the four
// values through `platform_api.personal_switch()` (`packages/server/src/personal/switch.ts`) and
// follows within 10 s.
import {
  ADMIN_ERRORS,
  type PersonalSwitch,
  type PersonalSwitchInput,
} from '@erp/api-contract-admin';
import { authDb, type SqlRunner } from '@erp/db';
import { ORPCError } from '@orpc/server';
import type { StaffAuditScope } from '../audit.ts';
import { impl } from './base.ts';
import { cleanReason } from './overrides.ts';

type Parts = Pick<PersonalSwitch, 'layout' | 'fields' | 'pages' | 'share'>;
type Row = Parts & { reason: string | null; set_by: string | null; set_at: Date | null };

/** The audit target of every change of the switch. */
const TARGET = 'personal:switch';
/** The shortest reason, as the contract has it; checked again once unstorable text is out. */
const REASON_MIN = 3;
const COLUMNS = 'layout, fields, pages, share, reason, set_by::text as set_by, set_at';

const partsOf = ({ layout, fields, pages, share }: Parts): Parts => ({
  layout,
  fields,
  pages,
  share,
});
const answer = (row: Row): PersonalSwitch => ({
  ...partsOf(row),
  reason: row.reason,
  setBy: row.set_by,
  setAt: row.set_at?.toISOString() ?? null,
});

/** The `VALIDATION` of the staff contract for a reason that is too short. */
function reasonTooShort() {
  const { status, message } = ADMIN_ERRORS.VALIDATION;
  const data = { issues: [{ path: 'reason', code: 'too_short' }] };
  return new ORPCError('VALIDATION', { defined: true, status, message, data });
}

/** The stored switch; all off without a row, as `platform_api.personal_switch()` answers then. */
export async function storedPersonalSwitch(
  conn: SqlRunner = authDb('admin'),
): Promise<PersonalSwitch> {
  const [row] = await conn.query<Row>(
    `select ${COLUMNS} from platform.personal_switch where id = 1`,
  );
  if (row) return answer(row);
  const off = { layout: false, fields: false, pages: false, share: false };
  return { ...off, reason: null, setBy: null, setAt: null };
}

export const personalSwitchGet = impl.personalSwitch.get.handler(() => storedPersonalSwitch());

/**
 * The whole of `personalSwitch.set` inside the caller's transaction `tx`: `input` as the contract
 * gives it. It stores the four values with the cleaned reason and the staff member of `audit`, and
 * writes the audit row there, with the values before; a missing row is written again.
 */
export async function storePersonalSwitch(
  tx: SqlRunner,
  input: PersonalSwitchInput,
  audit: Pick<StaffAuditScope, 'staffId' | 'record'>,
): Promise<PersonalSwitch> {
  const reason = cleanReason(input.reason);
  if (reason.length < REASON_MIN) throw reasonTooShort();
  const values = [input.layout, input.fields, input.pages, input.share, reason, audit.staffId];
  // The insert comes first: while another write of the row is still open it waits here, and then
  // the row is locked before it is read, so `previous` is what this change replaced.
  let [stored] = await tx.query<Row>(
    `insert into platform.personal_switch
       (id, layout, fields, pages, share, reason, set_by, set_at)
     values (1, $1, $2, $3, $4, $5, $6::uuid, now())
     on conflict (id) do nothing
     returning ${COLUMNS}`,
    values,
  );
  let previous: Parts | null = null;
  if (!stored) {
    const [before] = await tx.query<Row>(
      `select ${COLUMNS} from platform.personal_switch where id = 1 for update`,
    );
    previous = before ? partsOf(before) : null;
    [stored] = await tx.query<Row>(
      `update platform.personal_switch
          set layout = $1, fields = $2, pages = $3, share = $4,
              reason = $5, set_by = $6::uuid, set_at = now()
        where id = 1
        returning ${COLUMNS}`,
      values,
    );
  }
  if (!stored) throw new Error('personalSwitch.set: the row was not written');
  // The summary of the input cuts a long text; the reason is kept whole here.
  await audit.record(tx, {
    target: TARGET,
    detail: { ...partsOf(stored), reason, previous },
  });
  return answer(stored);
}

export const personalSwitchSet = impl.personalSwitch.set.handler(({ input, context }) =>
  authDb('admin').transaction((tx) => storePersonalSwitch(tx, input, context.audit)),
);
