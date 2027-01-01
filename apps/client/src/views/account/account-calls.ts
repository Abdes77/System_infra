// What the account page reads, and what its changes of the authenticator and the passkeys ask the
// server. The changes are plain `fetch` calls (as those of the second-factor page): a query or
// mutation of the app's client would keep the password and the new backup codes. An answer is read
// by its status and `code`, never by its text.
import { restedSince, restMark } from '@erp/runtime';
import { queryOptions } from '@tanstack/react-query';
import { api, emitAppEvent } from '../../api';
import { platformOwner } from '../../session-signal';
import { call, codeOf, tooOld } from '../login-second-factor-calls';

/** Both are read again each time the page asks for them, and go with the page. */
export const accountQuery = () =>
  queryOptions({
    queryKey: ['account'],
    queryFn: () => api.signin.account(),
    gcTime: 0,
    staleTime: 0,
  });
export const devicesQuery = () =>
  queryOptions({
    queryKey: ['account', 'devices'],
    queryFn: () => api.signin.devices(),
    gcTime: 0,
    staleTime: 0,
  });

/**
 * Why a change did not come about. `old`: the sign-in is not recent enough. `between`: another tab
 * is between the two factors of a sign-in, which is said by the app. `lost`: no answer, so it may
 * have been done all the same.
 */
export type Refusal =
  | 'wrongPassword'
  | 'old'
  | 'switchedOff'
  | 'support'
  | 'wait'
  | 'between'
  | 'lost'
  | 'general';

/** Sends a change; the good answer, or why there is none. */
export async function send(
  path: string,
  body?: unknown,
): Promise<{ is: 'ok'; res: Response } | { is: Refusal }> {
  const mark = restMark();
  const res = await call(path, body);
  if (!res) return { is: 'lost' };
  if (res.ok) return { is: 'ok', res };
  const code = await codeOf(res);
  if (tooOld(code)) return { is: 'lost' };
  switch (`${res.status} ${code ?? ''}`) {
    case '400 INVALID_PASSWORD':
      return { is: 'wrongPassword' };
    case '403 SIGNIN_REQUIRED':
      return { is: 'old' };
    case '401 method_switched_off':
      return { is: 'switchedOff' };
    case '403 support_not_allowed':
      return { is: 'support' };
  }
  if (res.status === 429) return { is: 'wait' };
  if (res.status === 401) {
    if (restedSince(mark)) {
      emitAppEvent('between-factors');
      return { is: 'between' };
    }
    if ((await platformOwner()) === null) emitAppEvent('unauthenticated');
  }
  return { is: 'general' };
}

/** `password`: of a person who has one; the server refuses without it. */
const withPassword = (password?: string) => (password === undefined ? {} : { password });

export async function removeAuthenticator(password?: string): Promise<'ok' | Refusal> {
  return (await send('/api/auth/two-factor/disable', withPassword(password))).is;
}

export async function newBackupCodes(
  password?: string,
): Promise<{ is: 'ok'; codes: string[] } | { is: Refusal }> {
  const out = await send('/api/auth/two-factor/generate-backup-codes', withPassword(password));
  if (out.is !== 'ok') return out;
  try {
    const { backupCodes } = (await out.res.json()) as { backupCodes?: unknown };
    if (Array.isArray(backupCodes) && backupCodes.length > 0) {
      return { is: 'ok', codes: backupCodes as string[] };
    }
  } catch {
    // An answer that cannot be read is none.
  }
  return { is: 'lost' };
}

export async function removePasskey(id: string): Promise<'ok' | Refusal> {
  return (await send('/api/auth/passkey/delete-passkey', { id })).is;
}
