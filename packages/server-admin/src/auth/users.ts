// Staff users are made by server code only (the seed and tests), never by a sign-in: a user of
// `staff.user` with a staff role and, when `totpSecret` is given, an enrolled authenticator whose
// Base32 secret is that one. Safe to run again: the user is brought to the given state. The rows
// are written in one transaction: its own, or the caller's when one is given (`pnpm staff:owner`,
// so the user, the end of their sessions and the audit row commit together).
import { STAFF_ROLES } from '@erp/api-contract-admin';
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { symmetricEncrypt } from 'better-auth/crypto';
import { staffInstanceOf } from './instance.ts';
import { isTotpSecret } from './totp.ts';
import type { StaffAuth } from './types.ts';
import { writeStaffUserRow } from './user-store.ts';

export interface StaffUserInput {
  email: string;
  name: string;
  /** A key of `staff.roles`; a seeded role (`owner`, `support`) is created when missing. */
  roleKey: string;
  /** The Base32 secret of the enrolled authenticator; null for a user who has not enrolled one. */
  totpSecret: string | null;
}

/**
 * The staff users `pnpm seed` makes, with known authenticator secrets. Local and test data only:
 * a hosted environment's staff enrol their own authenticator at their first sign-in.
 */
export const SEEDED_STAFF: readonly StaffUserInput[] = [
  {
    email: 'owner@staff.test',
    name: 'Owner',
    roleKey: 'owner',
    totpSecret: 'ERPOWNERSTAFFTESTAUTHENTICATORAA',
  },
  {
    email: 'support@staff.test',
    name: 'Support',
    roleKey: 'support',
    totpSecret: 'ERPSUPPORTSTAFFTESTAUTHENTICATOR',
  },
];

/**
 * Creates or updates a staff user; returns its id. With `callerTx` (a transaction the caller
 * opened on the platform database of this process, as `erp_admin`) every row is written there
 * and nothing is committed here; without it the rows are written in a transaction of their own.
 */
export async function ensureStaffUser(
  input: StaffUserInput,
  auth: StaffAuth,
  callerTx?: SqlRunner,
): Promise<string> {
  const email = input.email.trim().toLowerCase();
  if (input.totpSecret !== null && !isTotpSecret(input.totpSecret)) {
    throw new Error(`staff user ${email}: the authenticator secret is not Base32 of 16+ bytes`);
  }
  const context = await staffInstanceOf(auth).$context;
  const key = context.secretConfig;
  const secret =
    input.totpSecret === null
      ? null
      : await symmetricEncrypt({ key, data: `base32:${input.totpSecret}` });
  const backupCodes = await symmetricEncrypt({ key, data: '[]' });
  const write = async (tx: SqlRunner): Promise<string> => {
    const seeded = STAFF_ROLES[input.roleKey as keyof typeof STAFF_ROLES];
    if (seeded) {
      await tx.query(
        `insert into staff.roles (key, permissions) values ($1, $2) on conflict (key) do nothing`,
        [input.roleKey, [...seeded]],
      );
    }
    const id = String(
      await writeStaffUserRow(
        tx,
        {
          id: newId(),
          name: input.name,
          email,
          roleKey: input.roleKey,
          twoFactor: secret !== null,
        },
        'update',
      ),
    );
    await tx.query(`delete from staff.two_factor where user_id = $1`, [id]);
    if (secret !== null) {
      await tx.query(
        `insert into staff.two_factor
           (id, secret, backup_codes, user_id, verified, failed_verification_count)
         values ($1, $2, $3, $4, true, 0)`,
        [newId(), secret, backupCodes, id],
      );
    }
    return id;
  };
  return callerTx ? write(callerTx) : authDb('admin').transaction(write);
}

/** What `removeClientAuthenticator` did. */
export interface AuthenticatorRemoval {
  /** False when the person had no authenticator: then nothing was changed. */
  removed: boolean;
  /** The person's sessions that were deleted, on every host and in every workspace. */
  sessionsEnded: number;
  /** The person's address, for the notice; null for an unknown user id. */
  email: string | null;
}

/**
 * Removes the authenticator of a person of the client sign-in (docs/design/part-05.md 2.10,
 * "Recovery"; admin procedure `signin.authenticatorRemove`), on the caller's transaction: deletes
 * the `auth.two_factor` row (secret and backup codes), sets `two_factor_enabled` false and deletes
 * every session of the person. The user row is locked first, so an enrolment of the person cannot
 * interleave. The person's memberships, passkeys and other rows are not touched.
 */
export async function removeClientAuthenticator(
  tx: SqlRunner,
  userId: string,
): Promise<AuthenticatorRemoval> {
  const [user] = await tx.query<{ email: string }>(
    'select email from auth."user" where id = $1::uuid for update',
    [userId],
  );
  if (!user) return { removed: false, sessionsEnded: 0, email: null };
  const deleted = await tx.query(
    'delete from auth.two_factor where user_id = $1::uuid returning 1',
    [userId],
  );
  if (deleted.length === 0) return { removed: false, sessionsEnded: 0, email: user.email };
  await tx.query(
    'update auth."user" set two_factor_enabled = false, updated_at = now() where id = $1::uuid',
    [userId],
  );
  const ended = await tx.query('delete from auth.session where user_id = $1::uuid returning 1', [
    userId,
  ]);
  return { removed: true, sessionsEnded: ended.length, email: user.email };
}
