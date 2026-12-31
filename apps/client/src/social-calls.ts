// Google and Microsoft, which work on the platform address only: leaving for them, and what the
// page knows when the browser is back. What is kept meanwhile is in this tab's `sessionStorage`:
// where the person wanted to go, which session was here when they left, by its id and never its
// token, and the number of this start. It proves that somebody left, not that they signed in:
// `isBack` asks for more than that.
// Part of the sign-in pages' chunks.
import { newId } from '@erp/db/id';
import { callbackPath } from './after-sign-in';
import { ask, type SigninRefusal, signinRefusal } from './api';
import { LEFT_KEY, type PlatformMethod, type SigninSearch, signinSearch } from './next-path';
import { allowedAddress, goTo } from './outgoing';
import { type PlatformSession, platformSession } from './session-signal';

export type SocialMethod = Exclude<PlatformMethod, 'passkey'>;

/** What stays behind when a person leaves for a provider. */
export interface Left extends Pick<SigninSearch, 'workspace' | 'next' | 'remember'> {
  method: SocialMethod;
  /** The id of the session that was here, or `none`; undefined when the server did not say. */
  session?: string | undefined;
  /** The number of this start, which only the provider's way back has in its address. */
  back?: string | undefined;
  /** When, in milliseconds since 1970. */
  at: number;
}

/** A return later than this is asked who it is. */
const RETURN_LIMIT_MS = 5 * 60_000;

/** What was left behind in this tab, checked like an address; null when there is nothing usable. */
export function readLeft(): Left | null {
  let kept: Record<string, unknown> | null = null;
  try {
    kept = JSON.parse(sessionStorage.getItem(LEFT_KEY) ?? 'null');
  } catch {
    // Nothing readable is nothing left.
  }
  const { method, session, at } = kept ?? {};
  if ((method !== 'google' && method !== 'microsoft') || typeof at !== 'number') return null;
  const { workspace, next, remember, back } = signinSearch({
    back: kept?.back,
    workspace: kept?.workspace,
    next: kept?.next,
    remember: kept?.remember,
  });
  return {
    ...{ method, workspace, next, remember, back, at },
    session: typeof session === 'string' ? session : undefined,
  };
}

/**
 * Whether `now` is the session of the sign-in that `left` began, for the workspace and with the
 * number of the address: not the one that was here before, and soon enough. Without the number the
 * person came back another way ("Back"), and the new session is of somebody who signed in in
 * another tab meanwhile. Anybody else is asked who they are.
 */
export function isBack(
  left: Left,
  now: PlatformSession | null | undefined,
  { workspace, back }: SigninSearch,
): boolean {
  const age = Date.now() - left.at;
  return (
    workspace !== undefined &&
    left.workspace === workspace &&
    back !== undefined &&
    left.back === back &&
    left.session !== undefined &&
    now?.id !== undefined &&
    now.id !== left.session &&
    age >= 0 &&
    age < RETURN_LIMIT_MS
  );
}

/** Leaves for the provider, which leads back to `/login` with the workspace and the wanted path. */
export async function leaveFor(
  method: SocialMethod,
  search: SigninSearch,
  remember: boolean,
): Promise<'leaving' | SigninRefusal> {
  const before = await platformSession();
  // Without a workspace the route leads on, whoever is signed in: nothing to prove.
  const back = search.workspace ? newId() : undefined;
  const res = await ask(
    '/api/auth/sign-in/social',
    { provider: method, callbackURL: callbackPath({ ...search, back }) },
    remember ? { 'x-erp-remember': '1' } : undefined,
  );
  if (!res) return 'lost';
  if (!res.ok) return signinRefusal(res);
  const url: unknown = (await res.json().catch(() => null))?.url;
  if (allowedAddress(url) === null) return 'refused';
  const left: Left = {
    method,
    workspace: search.workspace,
    next: search.next,
    remember: remember ? 1 : undefined,
    session: before === null ? 'none' : before?.id,
    back,
    at: Date.now(),
  };
  try {
    sessionStorage.setItem(LEFT_KEY, JSON.stringify(left));
  } catch {
    // A full or refused storage: whoever comes back is asked who they are.
  }
  goTo(url);
  return 'leaving';
}

/** Why a provider's sign-in was refused; the texts are `auth:provider` and `auth:refusal`. */
export type SocialRefusal =
  | 'provider.unverified'
  | 'provider.secondFactor'
  | 'provider.account'
  | 'provider.failed'
  | 'refusal.method'
  | 'refusal.network';

/** What the code in `/login?error=` means; one that is not known here is an ordinary failure. */
export function socialRefusal(code: string): SocialRefusal {
  switch (code.toLowerCase()) {
    case 'provider_email_not_verified':
      return 'provider.unverified';
    case 'second_factor_required':
      return 'provider.secondFactor';
    // The address belongs to somebody here to whom this account may not be joined.
    case 'account_not_linked':
    case 'unable_to_link_account':
    case 'provider_mismatch':
      return 'provider.account';
    case 'method_not_allowed':
      return 'refusal.method';
    case 'network_not_allowed':
      return 'refusal.network';
  }
  return 'provider.failed';
}
