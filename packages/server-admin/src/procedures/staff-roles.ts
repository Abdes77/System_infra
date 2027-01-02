// `staffRoles.*` (docs/design/part-12.md 2.3 and 4.2, requirements Q12.4 and Q12.6): staff with
// `staff.manage` list, create, change and remove staff roles, and never hand out a permission they
// do not hold. `save` and `remove` work in this order:
//   1. malformed input is refused before any database work (`invalid_key`, `required`,
//      `unknown_permission`); duplicate names of `permissions` are removed, and so are NUL
//      characters of the name and the description, which the database cannot store;
//   2. one transaction of `authDb('admin')`: `lockStaffChanges` first, then the editor's rights read
//      fresh (`editorRights`, never the gate's 30-second cache): none, or without `staff.manage`,
//      is `FORBIDDEN`;
//   3. the refusals, `VALIDATION` with issues and nothing written: `owner_fixed`, `key_taken`,
//      `exceeds_own_rights` (the new list, and on update and remove the list the role holds now),
//      `last_manager`, `in_use`; a stale `version` is `CONFLICT`, an unknown key `NOT_FOUND`;
//   4. the write (`version` + 1, `updated_at`, `updated_by`) and the audit row with the full lists
//      before and after, in the same transaction; an update that takes `support.signin` away ends
//      the support access of every holder of the role there too (`endSupportAccess`);
//   5. after the commit, the gate's role cache is cleared.
// `saveStaffRole` and `removeStaffRole` are steps 1 to 4 on a transaction the caller opened, so the
// rules can be tested on a database of their own. The SQL is in `../auth/role-store.ts`.
import {
  STAFF_PERMISSIONS,
  type StaffPermission,
  type StaffRole,
  type StaffRoleSaveInput,
} from '@erp/api-contract-admin';
import { authDb, type SqlRunner } from '@erp/db';
import { storableText } from '../audit.ts';
import {
  deleteStaffRoleRow,
  endSupportAccess,
  insertStaffRoleRow,
  listStaffRoleRows,
  readStaffRoleRow,
  type StaffRoleRow,
  staffIdsOfRole,
  updateStaffRoleRow,
} from '../auth/index.ts';
import { pauseRolloutsOf } from '../fleet/rollouts/control.ts';
import { clearStaffRoleCache } from '../staff-roles.ts';
import {
  editorRights,
  isStaffRoleKey,
  lastManagerLeft,
  lockStaffChanges,
  ownerFixed,
  type StaffChangeRefusal,
  staffCovers,
  unknownPermissions,
} from '../staff-rules.ts';
import { impl } from './base.ts';

/** The permission an editor of staff roles must hold, read fresh inside the transaction. */
const MANAGE: StaffPermission = 'staff.manage';
/** The permission whose loss ends a person's support sessions and unused support hand-offs. */
const SUPPORT_SIGNIN: StaffPermission = 'support.signin';

/** One refusal of a role change: the input field and the code. */
export interface RoleIssue {
  path: string;
  code: StaffChangeRefusal | 'required';
}

/** What the audit row of a role change keeps besides the input summary: the full lists. */
export interface RoleChangeDetail {
  before: { name: string; permissions: string[] } | null;
  after: { permissions: string[] } | null;
}

/** The outcome of `saveStaffRole` and `removeStaffRole`: the result, or why nothing was written. */
export type RoleChangeResult<T> =
  | { ok: true; value: T; detail: RoleChangeDetail }
  | { ok: false; error: 'VALIDATION'; issues: RoleIssue[] }
  | { ok: false; error: 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT' };

/** The input of `save` after step 1. */
export interface ParsedRoleSave {
  key: string;
  name: string;
  /** Absent: '' on create, kept on update. */
  description: string | undefined;
  /** Each name once, in the order of `STAFF_PERMISSIONS`. */
  permissions: StaffPermission[];
  version: number | undefined;
}

type Parsed<T> = { ok: true; value: T } | { ok: false; issues: RoleIssue[] };
type Refused = Extract<RoleChangeResult<unknown>, { ok: false }>;

const refuse = (path: string, code: RoleIssue['code']): Refused => ({
  ok: false,
  error: 'VALIDATION',
  issues: [{ path, code }],
});

/**
 * The names of a stored list that grant something, in the order of `STAFF_PERMISSIONS`; every
 * name for `owner`.
 */
export function grantedBy(key: string, stored: readonly string[]): StaffPermission[] {
  if (ownerFixed(key)) return [...STAFF_PERMISSIONS];
  const held = new Set(stored);
  return STAFF_PERMISSIONS.filter((p) => held.has(p));
}

/** A role as the procedures answer it: its permissions as the gate sees them. */
function roleOf(row: StaffRoleRow): StaffRole {
  return {
    key: row.key,
    name: row.name,
    description: row.description,
    permissions: grantedBy(row.key, row.permissions),
    version: row.version,
    userCount: row.userCount,
  };
}

/**
 * A name or description as it is stored and answered: without NUL characters, which a `text`
 * column refuses (the save would fail inside the transaction), with half a surrogate pair as
 * U+FFFD, which is what the driver would store for it, and without white space around it.
 */
export function cleanText(text: string): string {
  return storableText(text.replaceAll('\u0000', '')).trim();
}

/** Step 1 of `save`: every malformed field is an issue; no database work. */
export function parseRoleSave(input: StaffRoleSaveInput): Parsed<ParsedRoleSave> {
  const issues: RoleIssue[] = [];
  if (!isStaffRoleKey(input.key)) issues.push({ path: 'key', code: 'invalid_key' });
  const name = cleanText(input.name);
  if (name === '') issues.push({ path: 'name', code: 'required' });
  if (unknownPermissions(input.permissions).length > 0) {
    issues.push({ path: 'permissions', code: 'unknown_permission' });
  }
  if (issues.length > 0) return { ok: false, issues };
  const asked = new Set(input.permissions);
  return {
    ok: true,
    value: {
      key: input.key,
      name,
      description: input.description === undefined ? undefined : cleanText(input.description),
      permissions: STAFF_PERMISSIONS.filter((p) => asked.has(p)),
      version: input.version,
    },
  };
}

/** Step 1 of `remove`. */
export function parseRoleRemove(input: { key: string }): Parsed<{ key: string }> {
  if (!isStaffRoleKey(input.key)) {
    return { ok: false, issues: [{ path: 'key', code: 'invalid_key' }] };
  }
  return { ok: true, value: { key: input.key } };
}

/** Step 2: the lock of staff changes, then the editor's fresh rights; null when not a manager. */
export async function lockedRights(
  tx: SqlRunner,
  editorStaffId: string,
): Promise<readonly StaffPermission[] | null> {
  await lockStaffChanges(tx);
  const rights = await editorRights(tx, editorStaffId);
  return rights?.includes(MANAGE) ? rights : null;
}

/**
 * Creates (no `version`) or updates (with `version`) a role on the caller's transaction, steps 1
 * to 4 without the audit row. Writes nothing unless the answer is `ok`.
 */
export async function saveStaffRole(
  tx: SqlRunner,
  editorStaffId: string,
  input: StaffRoleSaveInput,
): Promise<RoleChangeResult<StaffRole>> {
  const parsed = parseRoleSave(input);
  if (!parsed.ok) return { ok: false, error: 'VALIDATION', issues: parsed.issues };
  const { key, name, permissions, version } = parsed.value;

  const rights = await lockedRights(tx, editorStaffId);
  if (!rights) return { ok: false, error: 'FORBIDDEN' };

  if (ownerFixed(key)) return refuse('key', 'owner_fixed');
  const current = await readStaffRoleRow(tx, key);
  const write = {
    key,
    name,
    description: parsed.value.description ?? current?.description ?? '',
    permissions,
    editorStaffId,
  };

  if (version === undefined) {
    if (current) return refuse('key', 'key_taken');
    if (!staffCovers(rights, permissions)) return refuse('permissions', 'exceeds_own_rights');
    await insertStaffRoleRow(tx, write);
    return {
      ok: true,
      value: {
        key,
        name,
        description: write.description,
        permissions: [...permissions],
        version: 1,
        userCount: 0,
      },
      detail: { before: null, after: { permissions: [...permissions] } },
    };
  }

  if (!current) return { ok: false, error: 'NOT_FOUND' };
  // The delegation rule both ways: the editor holds every name given, and every name taken away.
  if (
    !staffCovers(rights, permissions) ||
    !staffCovers(rights, grantedBy(key, current.permissions))
  ) {
    return refuse('permissions', 'exceeds_own_rights');
  }
  if (current.version !== version) return { ok: false, error: 'CONFLICT' };
  if (await lastManagerLeft(tx, { kind: 'role', key, permissions })) {
    return refuse('permissions', 'last_manager');
  }
  if (!(await updateStaffRoleRow(tx, write, version))) return { ok: false, error: 'CONFLICT' };
  // Taking `support.signin` away ends what its holders opened with it.
  if (
    grantedBy(key, current.permissions).includes(SUPPORT_SIGNIN) &&
    !permissions.includes(SUPPORT_SIGNIN)
  ) {
    await endSupportAccess(tx, { roleKey: key });
  }
  // Nor is a customer upgraded any more in the name of somebody whose role may not.
  const paused = permissions.includes('upgrades.run')
    ? []
    : await pauseRolloutsOf(tx, await staffIdsOfRole(tx, key));
  return {
    ok: true,
    value: {
      key,
      name,
      description: write.description,
      permissions: [...permissions],
      version: version + 1,
      userCount: current.userCount,
    },
    detail: {
      before: { name: current.name, permissions: [...current.permissions] },
      after: { permissions: [...permissions] },
      ...(paused.length > 0 ? { pausedRollouts: paused } : {}),
    },
  };
}

/** Removes a role no staff user holds, on the caller's transaction (steps 1 to 4 without the audit row). */
export async function removeStaffRole(
  tx: SqlRunner,
  editorStaffId: string,
  input: { key: string },
): Promise<RoleChangeResult<{ key: string }>> {
  const parsed = parseRoleRemove(input);
  if (!parsed.ok) return { ok: false, error: 'VALIDATION', issues: parsed.issues };
  const { key } = parsed.value;

  const rights = await lockedRights(tx, editorStaffId);
  if (!rights) return { ok: false, error: 'FORBIDDEN' };

  if (ownerFixed(key)) return refuse('key', 'owner_fixed');
  const current = await readStaffRoleRow(tx, key);
  if (!current) return { ok: false, error: 'NOT_FOUND' };
  if (!staffCovers(rights, grantedBy(key, current.permissions))) {
    return refuse('key', 'exceeds_own_rights');
  }
  // Banned users count: their row still names the role.
  if (current.userCount > 0) return refuse('key', 'in_use');
  if (!(await deleteStaffRoleRow(tx, key))) return { ok: false, error: 'NOT_FOUND' };
  return {
    ok: true,
    value: { key },
    detail: { before: { name: current.name, permissions: [...current.permissions] }, after: null },
  };
}

interface RoleErrors {
  VALIDATION(options: { data: { issues: RoleIssue[] } }): Error;
  FORBIDDEN(): Error;
  NOT_FOUND(): Error;
  CONFLICT(options: { data: { reason: string } }): Error;
}

function refusalError(result: Refused, errors: RoleErrors): Error {
  switch (result.error) {
    case 'VALIDATION':
      return errors.VALIDATION({ data: { issues: result.issues } });
    case 'CONFLICT':
      return errors.CONFLICT({ data: { reason: 'stale_version' } });
    case 'FORBIDDEN':
      return errors.FORBIDDEN();
    case 'NOT_FOUND':
      return errors.NOT_FOUND();
  }
}

export const staffRolesList = impl.staffRoles.list.handler(async () => {
  const rows = await listStaffRoleRows(authDb('admin'));
  return { roles: rows.map(roleOf), permissions: [...STAFF_PERMISSIONS] };
});

export const staffRolesSave = impl.staffRoles.save.handler(async ({ input, context, errors }) => {
  const parsed = parseRoleSave(input);
  if (!parsed.ok) throw errors.VALIDATION({ data: { issues: parsed.issues } });
  const result = await authDb('admin').transaction(async (tx) => {
    const r = await saveStaffRole(tx, context.staff.staffId, input);
    if (r.ok) await context.audit.record(tx, { detail: { ...r.detail } });
    return r;
  });
  if (!result.ok) throw refusalError(result, errors);
  clearStaffRoleCache();
  return result.value;
});

export const staffRolesRemove = impl.staffRoles.remove.handler(
  async ({ input, context, errors }) => {
    const parsed = parseRoleRemove(input);
    if (!parsed.ok) throw errors.VALIDATION({ data: { issues: parsed.issues } });
    const result = await authDb('admin').transaction(async (tx) => {
      const r = await removeStaffRole(tx, context.staff.staffId, input);
      if (r.ok) await context.audit.record(tx, { detail: { ...r.detail } });
      return r;
    });
    if (!result.ok) throw refusalError(result, errors);
    clearStaffRoleCache();
    return result.value;
  },
);
