// The person's own credentials as `signin.account` shows them (docs/design/part-05.md 2.2 and
// 4.6): the only reader for the account and devices procedures. Every read goes through the
// library's adapter of the client instance (`functionAdapter`, ./adapter-functions.ts), so each
// one is a keyed function by the person's user id: `auth_user_get`, `auth_account_by_user` and
// `auth_passkey_by_user`. Only the fields below leave this module: never an authenticator secret
// or backup code (`auth.two_factor` is not read at all), never a provider token or a password
// hash, never a passkey's public key or credential id.
import { createAuth } from './index.ts';
import { instanceOf } from './instance.ts';
import type { ClientAuth } from './types.ts';

/** The providers a linked account may be of (the rest of `account` is the password row). */
export const LINKED_PROVIDERS = ['google', 'microsoft'] as const;
export type LinkedProvider = (typeof LINKED_PROVIDERS)[number];

/** A passkey as the person sees it in their account. */
export interface AccountPasskey {
  id: string;
  name: string | null;
  createdAt: string;
  deviceType: string;
  backedUp: boolean;
}

/** What the person's account holds, without any secret. */
export interface AccountFacts {
  /** A password is set (a `credential` row). */
  password: boolean;
  /** An authenticator is on (`two_factor_enabled`). */
  authenticator: boolean;
  /** The linked Google and Microsoft accounts, in that order. */
  providers: LinkedProvider[];
  /** The person's passkeys, oldest first. */
  passkeys: AccountPasskey[];
}

const iso = (value: unknown): string => {
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? new Date(0).toISOString() : d.toISOString();
};

/**
 * The account facts of `userId`. A user id that names nobody answers no password, no
 * authenticator, no provider and no passkey.
 */
export async function accountFacts(userId: string, auth?: ClientAuth): Promise<AccountFacts> {
  const { adapter } = await instanceOf(auth ?? createAuth()).$context;
  const byUser = [{ field: 'userId', value: userId }];
  const [user, accounts, passkeys] = await Promise.all([
    adapter.findOne<{ twoFactorEnabled?: boolean | null }>({
      model: 'user',
      where: [{ field: 'id', value: userId }],
      select: ['id', 'twoFactorEnabled'],
    }),
    adapter.findMany<{ providerId?: string | null }>({
      model: 'account',
      where: byUser,
      select: ['providerId'],
    }),
    adapter.findMany<{
      id: string;
      name?: string | null;
      createdAt?: Date | string | null;
      deviceType?: string | null;
      backedUp?: boolean | null;
    }>({
      model: 'passkey',
      where: byUser,
      select: ['id', 'name', 'createdAt', 'deviceType', 'backedUp'],
    }),
  ]);
  const held = new Set(accounts.map((a) => String(a.providerId ?? '')));
  return {
    password: held.has('credential'),
    authenticator: user?.twoFactorEnabled === true,
    providers: LINKED_PROVIDERS.filter((p) => held.has(p)),
    passkeys: passkeys
      .map((p) => ({
        id: String(p.id),
        name: typeof p.name === 'string' ? p.name : null,
        createdAt: iso(p.createdAt),
        deviceType: String(p.deviceType ?? ''),
        backedUp: p.backedUp === true,
      }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
  };
}
