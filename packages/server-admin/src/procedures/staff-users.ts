// `staffUsers.*` (docs/design/part-12.md 2.3, 2.4 and 4.2, requirements Q12.5 and Q12.6): staff
// with `staff.manage` list staff users, add one, change a user's role, disable or enable a user and
// open a user's enrolment again. `add`, `setRole`, `setDisabled` and `openEnrolment` work in this order:
//   1. malformed input is refused before any database work (`invalid_id`, `invalid_email`,
//      `required`); the address is trimmed and put in lower case, the id in lower case. What the
//      database cannot store as sent never reaches it: an address with a control character or
//      half a surrogate pair is `invalid_email`, and the name is cleaned as a role's name is (NUL
//      characters removed); a role key with such a character names no role (`unknown_role`);
//   2. one transaction of `authDb('admin')`: `lockStaffChanges` first, then the editor's rights read
//      fresh (`editorRights`, never the gate's 30-second cache): none, or without `staff.manage`,
//      is `FORBIDDEN`;
//   3. the refusals, `VALIDATION` with issues and nothing written: `own_account`, `unknown_role`,
//      `NOT_FOUND` (an unknown staff id), `exceeds_own_rights` (the role given, and the role the
//      person holds now: a lesser manager cannot demote or disable a stronger one), `email_taken`,
//      `last_manager`, `already_enrolled`;
//   4. the write and the audit row (`staff:<id>`), in the same transaction. A new user has no
//      authenticator: it is enrolled at the first sign-in, within `STAFF_ENROL_DAYS`; after that
//      `openEnrolment` gives the days anew, to somebody without a confirmed one only. A new role or a disable ends the
//      person's staff sessions; a disable, or a new role without `support.signin`, also ends their
//      support access (tenant sessions they opened, support hand-offs nobody redeemed yet).
// `changeStaffUser` is steps 1 to 4 without the audit row on a transaction the caller opened, so the
// rules can be tested on a database of their own. The SQL is in `../auth/user-store.ts`.
import type { StaffPermission } from '@erp/api-contract-admin';
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { storableText } from '../audit.ts';
import {
  endStaffSessions,
  endSupportAccess,
  listStaffUserRows,
  openStaffEnrolment,
  readStaffRoleRow,
  readStaffUserRow,
  setStaffUserDisabled,
  setStaffUserRole,
  staffEmailTaken,
  writeStaffUserRow,
} from '../auth/index.ts';
import { pauseRolloutsOf } from '../fleet/rollouts/control.ts';
import {
  editorRights,
  lastManagerLeft,
  lockStaffChanges,
  ownAccount,
  type StaffChangeRefusal,
  staffCovers,
} from '../staff-rules.ts';
import { impl } from './base.ts';
import { cleanText, grantedBy } from './staff-roles.ts';

/** The permission an editor of staff users must hold, read fresh inside the transaction. */
const MANAGE: StaffPermission = 'staff.manage';
/** A person whose role lacks this has no support access left. */
const SUPPORT_SIGNIN: StaffPermission = 'support.signin';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** A control character (NUL among them, which a `text` column refuses): no address holds one. */
const CONTROL = /\p{Cc}/u;

/**
 * True when the database holds this text as it was sent: no NUL character, which a `text` column
 * and a query parameter refuse, and no half of a surrogate pair, which the driver would replace.
 */
const storable = (text: string): boolean => storableText(text) === text;

/** A change of the staff users, as the three write procedures ask for it. */
export type StaffUserChange =
  | { kind: 'add'; email: string; name: string; roleKey: string }
  | { kind: 'setRole'; staffId: string; roleKey: string }
  | { kind: 'setDisabled'; staffId: string; disabled: boolean }
  | { kind: 'openEnrolment'; staffId: string };

/** One refusal of a staff-user change: the input field and the code. */
export interface UserIssue {
  path: string;
  code: StaffChangeRefusal | 'required' | 'invalid_id' | 'invalid_email';
}

/** The outcome of `changeStaffUser`: whom it changed and what the audit row keeps, or why not. */
export type UserChangeResult =
  | { ok: true; staffId: string; detail: Record<string, unknown> }
  | { ok: false; error: 'VALIDATION'; issues: UserIssue[] }
  | { ok: false; error: 'FORBIDDEN' | 'NOT_FOUND' };

type Parsed = { ok: true; value: StaffUserChange } | { ok: false; issues: UserIssue[] };
type Refused = Extract<UserChangeResult, { ok: false }>;

const refuse = (path: string, code: UserIssue['code']): Refused => ({
  ok: false,
  error: 'VALIDATION',
  issues: [{ path, code }],
});

/** Step 1: every malformed field is an issue; no database work. */
export function parseStaffUserChange(change: StaffUserChange): Parsed {
  const issues: UserIssue[] = [];
  if (change.kind === 'add') {
    const email = change.email.trim().toLowerCase();
    const name = cleanText(change.name);
    if (!EMAIL.test(email) || CONTROL.test(email) || !storable(email)) {
      issues.push({ path: 'email', code: 'invalid_email' });
    }
    if (name === '') issues.push({ path: 'name', code: 'required' });
    if (issues.length > 0) return { ok: false, issues };
    return { ok: true, value: { kind: 'add', email, name, roleKey: change.roleKey } };
  }
  if (!UUID.test(change.staffId))
    return { ok: false, issues: [{ path: 'staffId', code: 'invalid_id' }] };
  return { ok: true, value: { ...change, staffId: change.staffId.toLowerCase() } };
}

/** The permissions the role of this key grants now: none for no role or a key without a row. */
async function roleGrants(tx: SqlRunner, roleKey: string | null): Promise<StaffPermission[]> {
  if (roleKey === null) return [];
  const row = await readStaffRoleRow(tx, roleKey);
  return grantedBy(roleKey, row?.permissions ?? []);
}

/** The editor of a change: their staff id and their rights, read under the lock of staff changes. */
export interface StaffEditor {
  staffId: string;
  rights: readonly StaffPermission[];
}

/**
 * Steps 3 and 4 of a parsed change for an editor whose rights the caller read after
 * `lockStaffChanges` on this transaction (`changeStaffUser` does both). Writes nothing unless the
 * answer is `ok`.
 */
export async function applyStaffUserChange(
  tx: SqlRunner,
  editor: StaffEditor,
  change: StaffUserChange,
): Promise<UserChangeResult> {
  if (change.kind !== 'add' && ownAccount(editor.staffId.toLowerCase(), change.staffId)) {
    return refuse('staffId', 'own_account');
  }

  // The role given, for `add` and `setRole`: it exists and the editor holds all it grants.
  let given: { key: string; grants: StaffPermission[] } | null = null;
  if (change.kind === 'add' || change.kind === 'setRole') {
    // A key the database cannot hold as sent is the key of no role, and is never sent to it.
    const row = storable(change.roleKey) ? await readStaffRoleRow(tx, change.roleKey) : null;
    if (!row) return refuse('roleKey', 'unknown_role');
    given = { key: row.key, grants: grantedBy(row.key, row.permissions) };
  }

  if (change.kind === 'add') {
    if (!staffCovers(editor.rights, given?.grants ?? [])) {
      return refuse('roleKey', 'exceeds_own_rights');
    }
    if (await staffEmailTaken(tx, change.email)) return refuse('email', 'email_taken');
    const staffId = await writeStaffUserRow(
      tx,
      {
        id: newId(),
        name: change.name,
        email: change.email,
        roleKey: change.roleKey,
        twoFactor: false,
      },
      'refuse',
    );
    if (staffId === null) return refuse('email', 'email_taken');
    return { ok: true, staffId, detail: { role: change.roleKey } };
  }

  const person = await readStaffUserRow(tx, change.staffId);
  if (!person) return { ok: false, error: 'NOT_FOUND' };
  // A lesser manager cannot demote, disable or enable a stronger one.
  if (!staffCovers(editor.rights, await roleGrants(tx, person.roleKey))) {
    return refuse('staffId', 'exceeds_own_rights');
  }

  if (change.kind === 'setRole') {
    if (!staffCovers(editor.rights, given?.grants ?? [])) {
      return refuse('roleKey', 'exceeds_own_rights');
    }
    const after = { kind: 'user', staffId: person.staffId, roleKey: change.roleKey } as const;
    if (await lastManagerLeft(tx, after)) return refuse('roleKey', 'last_manager');
    await setStaffUserRole(tx, person.staffId, change.roleKey);
    await endStaffSessions(tx, person.staffId);
    if (!given?.grants.includes(SUPPORT_SIGNIN)) {
      await endSupportAccess(tx, { staffId: person.staffId });
    }
    const paused = given?.grants.includes('upgrades.run')
      ? []
      : await pauseRolloutsOf(tx, [person.staffId]);
    return {
      ok: true,
      staffId: person.staffId,
      detail: {
        fromRole: person.roleKey,
        toRole: change.roleKey,
        ...(paused.length > 0 ? { pausedRollouts: paused } : {}),
      },
    };
  }

  if (change.kind === 'openEnrolment') {
    const enrolUntil = await openStaffEnrolment(tx, person.staffId);
    if (enrolUntil === null) return refuse('staffId', 'already_enrolled');
    return { ok: true, staffId: person.staffId, detail: { enrolUntil } };
  }

  let paused: string[] = [];
  if (change.disabled) {
    if (await lastManagerLeft(tx, { kind: 'disable', staffId: person.staffId })) {
      return refuse('disabled', 'last_manager');
    }
    await setStaffUserDisabled(tx, person.staffId, `disabled by staff ${editor.staffId}`);
    await endStaffSessions(tx, person.staffId);
    await endSupportAccess(tx, { staffId: person.staffId });
    paused = await pauseRolloutsOf(tx, [person.staffId]);
  } else {
    await setStaffUserDisabled(tx, person.staffId, null);
  }
  return {
    ok: true,
    staffId: person.staffId,
    detail: {
      role: person.roleKey,
      disabled: change.disabled,
      ...(paused.length > 0 ? { pausedRollouts: paused } : {}),
    },
  };
}

/**
 * Adds a staff user, changes a role, disables or enables a staff user or opens an enrolment on the
 * caller's transaction: steps 1 to 4 without the audit row. Writes nothing unless the answer is `ok`.
 */
export async function changeStaffUser(
  tx: SqlRunner,
  editorStaffId: string,
  change: StaffUserChange,
): Promise<UserChangeResult> {
  const parsed = parseStaffUserChange(change);
  if (!parsed.ok) return { ok: false, error: 'VALIDATION', issues: parsed.issues };

  await lockStaffChanges(tx);
  const rights = await editorRights(tx, editorStaffId);
  if (!rights?.includes(MANAGE)) return { ok: false, error: 'FORBIDDEN' };

  return applyStaffUserChange(tx, { staffId: editorStaffId, rights }, parsed.value);
}

interface UserErrors {
  VALIDATION(options: { data: { issues: UserIssue[] } }): Error;
  FORBIDDEN(): Error;
  NOT_FOUND(): Error;
}

function refusalError(result: Refused, errors: UserErrors): Error {
  switch (result.error) {
    case 'VALIDATION':
      return errors.VALIDATION({ data: { issues: result.issues } });
    case 'FORBIDDEN':
      return errors.FORBIDDEN();
    case 'NOT_FOUND':
      return errors.NOT_FOUND();
  }
}

/**
 * Runs a change in one transaction of the admin role with its audit row (`staff:<id>`), after
 * refusing malformed input before any database work. Returns the id of the person changed.
 */
async function run(
  change: StaffUserChange,
  context: {
    staff: { staffId: string };
    audit: {
      record(
        conn?: SqlRunner,
        extra?: { target?: string | null; detail?: Record<string, unknown> },
      ): Promise<void>;
    };
  },
  errors: UserErrors,
): Promise<string> {
  const parsed = parseStaffUserChange(change);
  if (!parsed.ok) throw errors.VALIDATION({ data: { issues: parsed.issues } });
  const result = await authDb('admin').transaction(async (tx) => {
    const r = await changeStaffUser(tx, context.staff.staffId, parsed.value);
    if (r.ok) await context.audit.record(tx, { target: `staff:${r.staffId}`, detail: r.detail });
    return r;
  });
  if (!result.ok) throw refusalError(result, errors);
  return result.staffId;
}

export const staffUsersList = impl.staffUsers.list.handler(async () => {
  const users = await listStaffUserRows(authDb('admin'));
  return { users };
});

export const staffUsersAdd = impl.staffUsers.add.handler(async ({ input, context, errors }) => {
  const staffId = await run({ kind: 'add', ...input }, context, errors);
  return { staffId };
});

export const staffUsersSetRole = impl.staffUsers.setRole.handler(
  async ({ input, context, errors }) => {
    const staffId = await run({ kind: 'setRole', ...input }, context, errors);
    return { staffId, roleKey: input.roleKey };
  },
);

export const staffUsersSetDisabled = impl.staffUsers.setDisabled.handler(
  async ({ input, context, errors }) => {
    const staffId = await run({ kind: 'setDisabled', ...input }, context, errors);
    return { staffId, disabled: input.disabled };
  },
);

export const staffUsersOpenEnrolment = impl.staffUsers.openEnrolment.handler(
  async ({ input, context, errors }) => {
    const staffId = await run({ kind: 'openEnrolment', ...input }, context, errors);
    return { staffId };
  },
);
