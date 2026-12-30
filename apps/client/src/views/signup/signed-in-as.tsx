// Whose session the signup pages run in: the workspace and its payment belong to that account, so
// the visitor reads the address, and can leave it, before paying. The address comes from the
// session alone, never from an answer about the signup: a signup id says nothing about its owner.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useEffect, useRef, useState } from 'react';
import { signOut } from '../../api';
import { onOtherTabs, sessionAccount } from './who';

/** Stands in the sentence of the catalog for the address, which is an element of its own. */
const SLOT = '\uFFFC';

/** Ends this session, for another sign-in. No answer to the sign-out is said; the button stays. */
export function SignOut({
  onSignedOut,
  quiet = false,
}: {
  onSignedOut: () => void;
  /** Beside the address: a link, not the main action. */
  quiet?: boolean;
}) {
  const { t } = useTranslation(['billing', 'auth']);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  async function leave() {
    setState('busy');
    try {
      if (await signOut()) return onSignedOut();
      setState('idle');
    } catch {
      setState('failed');
    }
  }
  return (
    <>
      {state === 'failed' ? (
        <p role="alert" className="w-full text-sm text-destructive">
          {t('signup.generic')}
        </p>
      ) : null}
      {/* Not `disabled` while it waits: the focus stays on it. */}
      <Button
        type="button"
        variant={quiet ? 'link' : 'default'}
        className={quiet ? 'px-0 max-md:h-11' : 'max-md:h-11'}
        aria-disabled={state === 'busy'}
        onClick={() => (state === 'busy' ? undefined : void leave())}
      >
        {t(state === 'busy' ? 'signup.loading' : 'auth:signOut')}
      </Button>
    </>
  );
}

export function SignedInAs({
  email,
  onSignedOut,
}: {
  email: string;
  /** None where the page offers "Sign out" as its main action. */
  onSignedOut?: (() => void) | undefined;
}) {
  const { t } = useTranslation('billing');
  const [before, after] = t('signup.signedInAs', { email: SLOT }).split(SLOT);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 text-sm">
      <p className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">
        {before}
        {/* The address reads in its own direction, whatever the language around it. */}
        <bdi className="text-foreground">{email}</bdi>
        {after}
      </p>
      {onSignedOut ? <SignOut quiet onSignedOut={onSignedOut} /> : null}
    </div>
  );
}

/**
 * The address of the session, asked again when `asked` changes, when the tab is looked at again or
 * restored and when another tab tells of a sign-in or a sign-out; no answer changes nothing.
 * Nothing while `signedOut`, nor of the one before after it.
 * `onOther` runs in the tick in which the session turns out to be another one's than the last time,
 * so that nothing of the one before is drawn beside the new address.
 */
export function useSessionEmail(
  signedOut: boolean,
  asked: unknown,
  onOther: () => void,
): string | null {
  const [email, setEmail] = useState<string | null>(null);
  /** Whose session it was at the last answer; `undefined` before one. */
  const last = useRef<string | null>(undefined);
  const other = useRef(onOther);
  useEffect(() => {
    other.current = onOther;
  });
  useEffect(() => {
    if (signedOut) setEmail(null);
  }, [signedOut]);
  useEffect(() => {
    if (signedOut) return;
    /** The newest question; zero once the page has gone on without its answer. */
    let question = 0;
    const ask = async () => {
      question += 1;
      const mine = question;
      const account = await sessionAccount();
      if (mine !== question || account === undefined) return;
      const id = account?.id ?? null;
      const changed = last.current !== undefined && last.current !== id;
      last.current = id;
      if (changed) other.current();
      setEmail(account?.email ?? null);
    };
    const look = () => {
      if (document.visibilityState === 'visible') void ask();
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) void ask();
    };
    void ask();
    const unheard = onOtherTabs(() => void ask());
    document.addEventListener('visibilitychange', look);
    window.addEventListener('pageshow', restored);
    return () => {
      question = 0;
      unheard();
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('pageshow', restored);
    };
  }, [signedOut, asked]);
  return email;
}
