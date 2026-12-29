// The visitor's token in the storage the caller gives, and nothing else: no name, e-mail, phone
// or message. A storage that throws (private mode, blocked, full) never fails anything; the token
// then lives in memory.
//
// Ported from the owner's repository Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/widget-embed/src/browser/main.ts (`load` and
// `save` in `boot`).

import { isToken } from './input.ts';
import type { StoragePort } from './ports.ts';

export interface TokenStore {
  read(): string | null;
  write(token: string): void;
  clear(): void;
}

export interface TokenStoreOptions {
  storage: StoragePort;
  /** The origin of the API. */
  origin: string;
  /** The widget key. */
  key: string;
}

function tokenOf(stored: string): string | null {
  try {
    const value: unknown = JSON.parse(stored);
    if (typeof value !== 'object' || value === null) return null;
    const { v, token } = value as { v?: unknown; token?: unknown };
    return v === 1 && isToken(token) ? token : null;
  } catch {
    return null;
  }
}

export function createTokenStore({ storage, origin, key }: TokenStoreOptions): TokenStore {
  const name = `vanyre-widget:${origin}:${key}`;
  let memory: string | null = null;
  // Set while the storage could not take the last change: what it holds is then out of date.
  let stale = false;

  const clear = (): void => {
    memory = null;
    try {
      storage.removeItem(name);
      stale = false;
    } catch {
      stale = true;
    }
  };

  return {
    read() {
      if (stale) return memory;
      let stored: string | null;
      try {
        stored = storage.getItem(name);
      } catch {
        return memory;
      }
      if (stored === null) {
        memory = null;
        return null;
      }
      const token = tokenOf(stored);
      if (token === null) clear();
      else memory = token;
      return token;
    },
    write(token) {
      if (!isToken(token)) return clear();
      memory = token;
      try {
        storage.setItem(name, JSON.stringify({ v: 1, token }));
        stale = false;
      } catch {
        stale = true;
      }
    },
    clear,
  };
}
