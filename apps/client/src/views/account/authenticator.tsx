// The authenticator of the account: set one up, remove it, or ask for new backup codes. A person
// with a password is asked for it, since the server refuses without it. The new codes are shown
// once; they live in this component's state only, the password in its field only.
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker, useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { myTenantsQuery } from '../../api';
import { PASSWORD_PATH } from '../../next-path';
import { useEmptied } from '../../use-emptied';
import { KeptCodes } from '../backup-codes';
import type { AccountFacts } from '.';
import { newBackupCodes, removeAuthenticator } from './account-calls';
import { Message, Question, Section, useCall } from './section';

export function AuthenticatorSection({ account }: { account: AccountFacts }) {
  const { t } = useTranslation('auth');
  const router = useRouter();
  const client = useQueryClient();
  const tenants = useQuery(myTenantsQuery());
  const [asked, setAsked] = useState<'remove' | 'codes' | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const { busy, said, setSaid, run } = useCall();
  useEmptied(field);
  /** New codes are asked for: with the answer the old ones are dead, and only this page has them. */
  const making = useRef(false);
  useBlocker({
    shouldBlockFn: ({ next }) => making.current && next.pathname !== '/login',
    enableBeforeUnload: () => making.current,
    disabled: !busy,
  });

  async function make(password?: string) {
    making.current = true;
    try {
      const out = await newBackupCodes(password);
      return out.is === 'lost' ? { is: 'codesLost' as const } : out;
    } finally {
      making.current = false;
    }
  }

  const ask = (what: typeof asked) => {
    setSaid(null);
    setAsked(what);
  };

  const confirm = () =>
    run(async (live) => {
      const password = account.password ? (field.current?.value ?? '') : undefined;
      if (password === '') return 'wrongPassword';
      const out =
        asked === 'remove' ? { is: await removeAuthenticator(password) } : await make(password);
      if (!live()) return 'ok';
      if (out.is === 'wrongPassword') {
        if (field.current) {
          field.current.value = '';
          field.current.focus();
        }
        return out.is;
      }
      if (out.is === 'ok') {
        setAsked(null);
        if ('codes' in out) setCodes(out.codes);
      }
      // Removed, the sign-in is a new one; without an answer it may be done all the same.
      void client.invalidateQueries({ queryKey: ['account'] });
      return out.is;
    });

  return (
    <Section title={t('account.authenticator.title')}>
      <p>{t(account.authenticator ? 'account.authenticator.on' : 'account.authenticator.off')}</p>
      {account.authenticator ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => ask('codes')}>
            {t('account.authenticator.newCodes')}
          </Button>
          <Button variant="outline" onClick={() => ask('remove')}>
            {t('account.authenticator.remove')}
          </Button>
        </div>
      ) : (
        <Button
          variant="outline"
          onClick={() => router.history.push('/login/second-factor?setup=1&next=/account')}
        >
          {t('secondFactor.setUp')}
        </Button>
      )}
      {asked ? (
        <Question
          title={t(
            asked === 'remove'
              ? 'account.authenticator.removeTitle'
              : 'account.authenticator.codesTitle',
          )}
          text={
            <>
              {t(
                asked === 'remove'
                  ? 'account.authenticator.removeText'
                  : 'account.authenticator.codesText',
              )}
              {asked === 'remove' && (tenants.data?.tenants.length ?? 0) > 0 ? (
                <span className="block">{t('account.authenticator.required')}</span>
              ) : null}
            </>
          }
          confirm={t(
            asked === 'remove' ? 'account.authenticator.remove' : 'account.authenticator.newCodes',
          )}
          busy={busy}
          onConfirm={() => void confirm()}
          onClose={() => ask(null)}
        >
          {account.password ? (
            <div className="flex flex-col items-start gap-2">
              <Label htmlFor="account-password">{t('password')}</Label>
              <Input
                id="account-password"
                ref={field}
                type="password"
                autoComplete="current-password"
                maxLength={128}
                required
                aria-invalid={said === 'wrongPassword'}
                aria-describedby={said ? 'account-password-problem' : undefined}
              />
              <Button
                type="button"
                variant="link"
                className="px-0"
                onClick={() => router.history.push(PASSWORD_PATH, { signinEmail: account.email })}
              >
                {t('secondFactor.forgottenPassword')}
              </Button>
            </div>
          ) : null}
          <Message said={said} id="account-password-problem" />
        </Question>
      ) : null}
      {/* The question may be closed before its answer is there. */}
      {asked ? null : <Message said={said} />}
      {codes ? <NewCodes codes={codes} onDone={() => setCodes(null)} /> : null}
    </Section>
  );
}

/** The new codes, shown once: the window closes only when the person says that they are kept. */
function NewCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const { t } = useTranslation(['auth', 'common']);
  const [saved, setSaved] = useState(false);
  const [reminded, setReminded] = useState(0);
  const savedNow = useRef(false);
  const box = useRef<HTMLButtonElement>(null);

  function remind(): void {
    setReminded((n) => n + 1);
    box.current?.focus();
  }

  useBlocker({
    // A session that ended leads to the sign-in; there is nothing to keep the person here for.
    shouldBlockFn: ({ next }) => {
      if (savedNow.current || next.pathname === '/login') return false;
      remind();
      return true;
    },
    enableBeforeUnload: () => !savedNow.current,
  });
  // A page the browser keeps in memory comes back without them.
  useEffect(() => {
    const leave = () => flushSync(onDone);
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, [onDone]);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (open) return;
        if (savedNow.current) onDone();
        else remind();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onInteractOutside={(event) => event.preventDefault()}
        translate="no"
      >
        <DialogHeader>
          <DialogTitle>{t('auth:secondFactor.title.codes')}</DialogTitle>
          <DialogDescription>{t('auth:account.authenticator.codesShown')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <KeptCodes
            codes={codes}
            saved={saved}
            reminded={reminded}
            boxRef={box}
            onSaved={(on) => {
              savedNow.current = on;
              setSaved(on);
            }}
            doneLabel={t('common:close')}
            onDone={onDone}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
