// The keys the client sign-in instance reaches the tables of schema `auth` by (finding F-01,
// docs/design/part-01.md sections 2.1 and 3.1; mirrored in docs/contracts/tenancy.md §1.3). Per
// model (the library's table), the key columns the library may look rows up by and the keyed
// `platform_api` function serving each. Nothing reaches a row of `auth` but through one value of
// one of these columns: `functionAdapter` (./adapter-functions.ts) throws `AUTH_KEY_REQUIRED` for
// a query with no `eq`/`in` condition on a key with a row function (`rows`).
//
// The census: with `AUTH_CENSUS_FILE` set, every keyed call appends one JSON line
// `{"model":…,"operation":…,"key":…}` to that file (`recordAuthCall`);
// packages/server/test/auth/census.json is the committed, sorted and de-duplicated result of the
// server suites and the sign-in, members, seats and support browser specs, and
// packages/server/test/auth/census.test.ts fails for a key that is not listed here.
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/** One key column of a model. */
export interface AuthKey {
  /** The function returning the rows that hold a value of the key; absent when none reads rows. */
  readonly rows?: string;
  /** `rows` takes an array of at most 200 values (`uuid[]`), not one value. */
  readonly array?: true;
  /** `rows` pages: `p_limit` (at most 200) and `p_offset`. */
  readonly paged?: true;
  /** A uuid column: a value that is not a uuid matches no row and is never sent. */
  readonly uuid?: true;
  /**
   * Columns `rows` leaves out of the rows it returns. A query with a condition on one of them is
   * never keyed by this column: the condition could not be decided on such a row.
   */
  readonly withheld?: readonly string[];
  /** The model's other functions keyed by this column: counts, the counter, the billing upsert. */
  readonly also?: readonly string[];
}

/** The writes of a model: one row named by the value of `key`. */
export interface AuthWrites {
  readonly key: string;
  readonly insert?: string;
  readonly update?: string;
  readonly delete?: string;
  /** The column `delete` takes when it is not `key` (the authenticator of a user, by user id). */
  readonly deleteBy?: string;
}

export interface AuthModelKeys {
  /** Column name (snake case) → its key. */
  readonly keys: Readonly<Record<string, AuthKey>>;
  readonly writes?: AuthWrites;
}

/**
 * The models of schema `auth` and their keys: the 38 functions of 0100 and 0107 (design 3.1), the
 * 2 of 0108 (the sessions of a user) and the 14 of 0501 (docs/design/part-05.md 3.2: passkeys,
 * authenticators, and the writes of `account`). The library's names: model `twoFactor` is table
 * `two_factor`; the passkey field `credentialID` is column `credential_id` (./adapter-functions.ts).
 */
export const AUTH_KEYS = {
  user: {
    keys: {
      id: { rows: 'auth_user_get', array: true, uuid: true },
      email: { rows: 'auth_user_by_email' },
    },
    writes: { key: 'id', insert: 'auth_user_insert', update: 'auth_user_update' },
  },
  session: {
    // A session's token is reached only by itself: the sessions of a user come back without
    // their token and are deleted by user and session id (0108, the library's
    // `deleteUserSessions` when an address is first proven).
    keys: {
      token: { rows: 'auth_session_by_token' },
      user_id: {
        rows: 'auth_session_by_user',
        paged: true,
        uuid: true,
        withheld: ['token'],
        also: ['auth_session_delete_by_user'],
      },
    },
    writes: {
      key: 'token',
      insert: 'auth_session_insert',
      update: 'auth_session_update',
      delete: 'auth_session_delete',
    },
  },
  account: {
    // One row per password (`credential`) and per linked Google or Microsoft account (0501):
    // inserted without any provider token, and only its password changed afterwards. A linked
    // account is found by the provider's subject id (`account_id`), never by its address.
    keys: {
      user_id: { rows: 'auth_account_by_user', paged: true, uuid: true },
      account_id: { rows: 'auth_account_by_account_id' },
      id: { uuid: true },
    },
    writes: { key: 'id', insert: 'auth_account_insert', update: 'auth_account_update' },
  },
  passkey: {
    keys: {
      id: { rows: 'auth_passkey_get', uuid: true },
      user_id: { rows: 'auth_passkey_by_user', uuid: true },
      credential_id: { rows: 'auth_passkey_by_credential' },
    },
    writes: {
      key: 'id',
      insert: 'auth_passkey_insert',
      update: 'auth_passkey_update',
      delete: 'auth_passkey_delete',
    },
  },
  twoFactor: {
    // A person's authenticator is read and deleted by its user; it is changed by its id, and the
    // library's atomic changes (`incrementOne`: count a failure, lock, unlock, spend a backup
    // code) are one statement of `auth_two_factor_increment` whose conditions come from a fixed
    // list.
    keys: {
      user_id: { rows: 'auth_two_factor_by_user', uuid: true },
      id: { uuid: true, also: ['auth_two_factor_increment'] },
    },
    writes: {
      key: 'id',
      insert: 'auth_two_factor_insert',
      update: 'auth_two_factor_update',
      delete: 'auth_two_factor_delete_by_user',
      deleteBy: 'user_id',
    },
  },
  verification: {
    keys: {
      identifier: {
        rows: 'auth_verification_by_identifier',
        paged: true,
        also: ['auth_verification_delete_expired', 'auth_counter_hit'],
      },
      id: { rows: 'auth_verification_get', uuid: true },
      // The library's clean-up of every expired row (`expiresAt < now`, no identifier): the one
      // key that is a range, served only by `auth_verification_delete_expired(null)`.
      expires_at: { also: ['auth_verification_delete_expired'] },
    },
    writes: {
      key: 'id',
      insert: 'auth_verification_insert',
      update: 'auth_verification_update',
      delete: 'auth_verification_delete',
    },
  },
  organization: {
    keys: {
      id: { rows: 'auth_organization_get', array: true, uuid: true },
      slug: { rows: 'auth_organization_by_slug' },
      stripe_customer_id: { rows: 'auth_organization_by_customer' },
    },
    writes: { key: 'id', insert: 'auth_organization_insert', update: 'auth_organization_update' },
  },
  member: {
    keys: {
      id: { rows: 'auth_member_get', uuid: true },
      organization_id: {
        rows: 'auth_member_list',
        paged: true,
        uuid: true,
        also: ['auth_member_count'],
      },
      user_id: { rows: 'auth_member_by_user', paged: true, uuid: true },
    },
    writes: {
      key: 'id',
      insert: 'auth_member_insert',
      update: 'auth_member_update',
      delete: 'auth_member_delete',
    },
  },
  invitation: {
    keys: {
      id: { rows: 'auth_invitation_get', uuid: true },
      organization_id: {
        rows: 'auth_invitation_list',
        paged: true,
        uuid: true,
        also: ['auth_invitation_count_open', 'auth_invitation_count_recent'],
      },
    },
    writes: { key: 'id', insert: 'auth_invitation_insert', update: 'auth_invitation_update' },
  },
  subscription: {
    // Reached by packages/server/src/billing/store.ts only; the library's Stripe routes are blocked.
    keys: {
      stripe_subscription_id: {
        rows: 'auth_subscription_by_stripe_id',
        also: ['auth_subscription_save'],
      },
      reference_id: {
        uuid: true,
        also: ['auth_subscription_seats', 'auth_customer_of_tenant'],
      },
    },
  },
} as const satisfies Record<string, AuthModelKeys>;

export type AuthModel = keyof typeof AUTH_KEYS;

/** The model's keys, or undefined for a model that is not one of `auth`. */
export function authModel(model: string): AuthModelKeys | undefined {
  return Object.hasOwn(AUTH_KEYS, model)
    ? (AUTH_KEYS as Record<string, AuthModelKeys>)[model]
    : undefined;
}

/** Every function named by `AUTH_KEYS`, once each. */
export function authFunctions(): string[] {
  const names = new Set<string>();
  for (const spec of Object.values(AUTH_KEYS as Record<string, AuthModelKeys>)) {
    for (const key of Object.values(spec.keys)) {
      if (key.rows) names.add(key.rows);
      for (const fn of key.also ?? []) names.add(fn);
    }
    const w = spec.writes;
    for (const fn of [w?.insert, w?.update, w?.delete]) if (fn) names.add(fn);
  }
  return [...names].sort();
}

/** One line of the census. */
export interface AuthCall {
  model: string;
  operation: string;
  key: string;
}

let censusDirMade: string | null = null;

/** Appends the call to the census file when `AUTH_CENSUS_FILE` is set; nothing otherwise. */
export function recordAuthCall(model: string, operation: string, key: string): void {
  const file = process.env.AUTH_CENSUS_FILE;
  if (!file) return;
  if (censusDirMade !== file) {
    mkdirSync(dirname(file), { recursive: true });
    censusDirMade = file;
  }
  const line: AuthCall = { model, operation, key };
  appendFileSync(file, `${JSON.stringify(line)}\n`);
}
