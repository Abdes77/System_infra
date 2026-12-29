// What the address accepts at sign-in (`GET /api/signin/options`), and what the sign-in form keeps
// on the device. Part of the sign-in pages' chunks, never of the first load.
import { useCallback, useEffect, useRef, useState } from 'react';

/** The methods whose view the form has; the others have no button until their step is built. */
export type SigninView = 'email-code' | 'password';

/** The answer of the server (`SigninOptions` of packages/server/src/routes/signin.ts). */
export interface SigninOptions {
  /** What this address offers and accepts. */
  methods: string[];
  /** With `workspace` on the platform address: what that workspace accepts; otherwise null. */
  workspaceMethods: string[] | null;
  secondFactor: 'optional' | 'required';
  /** Whether "Stay signed in" is offered. */
  remember: boolean;
  /** Whether an authenticator can be used here at all. */
  authenticator: boolean;
  platformUrl: string;
  platformDomain: string;
  workspace: { tenantId: string; host: string; name: string } | null;
  session: 'none' | 'pending' | 'full';
  /** The company sign-on connections of this workspace. */
  sso: { id: string; name: string; protocol: string }[];
}

/** An answer later than this is none; the page shows the emailed code meanwhile. */
const ANSWER_LIMIT_MS = 10_000;

/**
 * What this address accepts now, never from a cache; on the platform address `workspace` (a host
 * name) asks for that workspace too. Null without a usable answer: the emailed code alone.
 */
export async function readOptions(workspace?: string): Promise<SigninOptions | null> {
  const query = workspace ? `?workspace=${encodeURIComponent(workspace)}` : '';
  try {
    const res = await fetch(`/api/signin/options${query}`, {
      cache: 'no-store',
      headers: { 'x-build-id': __BUILD_ID__ },
      signal: AbortSignal.timeout(ANSWER_LIMIT_MS),
    });
    if (!res.ok) return null;
    const answer: Partial<SigninOptions> | null = await res.json();
    return Array.isArray(answer?.methods) ? (answer as SigninOptions) : null;
  } catch {
    return null;
  }
}

/** The options of a page, read when it opens; `read` asks again and keeps the old ones without an answer. */
export function useSigninOptions(workspace?: string): {
  options: SigninOptions | null;
  read: () => Promise<void>;
} {
  const [options, setOptions] = useState<SigninOptions | null>(null);
  const turn = useRef(0);
  const read = useCallback(async () => {
    turn.current += 1;
    const mine = turn.current;
    const answer = await readOptions(workspace);
    if (answer && mine === turn.current) setOptions(answer);
  }, [workspace]);
  useEffect(() => void read(), [read]);
  return { options, read };
}

/** What the form keeps on the device: whether "Stay signed in" was ticked, and the view used last. */
export interface SigninChoice {
  remember: boolean;
  method: SigninView;
}
const CHOICE_KEY = 'erp.signin';

/** The choice kept on the device; unticked when there is none or the storage cannot be read. */
export function keptChoice(): SigninChoice {
  let kept: { remember?: unknown; method?: unknown } | null = null;
  try {
    kept = JSON.parse(localStorage.getItem(CHOICE_KEY) ?? 'null');
  } catch {
    // Nothing readable is nothing kept.
  }
  const method = kept?.method === 'password' ? 'password' : 'email-code';
  return { remember: kept?.remember === true, method };
}

export function keepChoice(choice: SigninChoice): void {
  try {
    localStorage.setItem(CHOICE_KEY, JSON.stringify(choice));
  } catch {
    // A full or refused storage: the choice holds for this page only.
  }
}
