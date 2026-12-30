// The passkeys of the account: added with a name, removed after a question. No rename: the server
// has none.
import { useTranslation } from '@erp/i18n';
import { Button, Input, Label } from '@erp/ui';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { AccountFacts } from '.';
import { removePasskey } from './account-calls';
import { Message, Question, Section, useCall } from './section';

type Passkey = AccountFacts['passkeys'][number];

/** The longest name the field takes. */
const NAME_MAX_LENGTH = 64;

export function PasskeysSection({ account, onAdded }: { account: AccountFacts; onAdded(): void }) {
  const { t, i18n } = useTranslation('auth');
  const client = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Passkey | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const add = useCall();
  const remove = useCall();
  const supported = typeof window.PublicKeyCredential === 'function';
  const day = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' });
  const name = (passkey: Passkey) => passkey.name || t('account.passkeys.unnamed');
  const read = () => void client.invalidateQueries({ queryKey: ['account'] });

  useEffect(() => {
    if (adding) field.current?.focus();
  }, [adding]);

  function submit(event: FormEvent): void {
    event.preventDefault();
    const typed = field.current?.value.trim() ?? '';
    if (!typed) {
      field.current?.focus();
      return;
    }
    void add.run(async (live) => {
      const { addPasskey } = await import('../../passkey');
      const out = await addPasskey(typed);
      if (!live()) return 'ok';
      if (out === 'ok') {
        setAdding(false);
        onAdded();
      }
      read();
      return out;
    });
  }

  const confirmRemove = () =>
    remove.run(async (live) => {
      const out = await removePasskey(removing?.id ?? '');
      if (!live()) return 'ok';
      // Refused as too old: the question stays for the second press.
      if (out !== 'old' && out !== 'wait') setRemoving(null);
      read();
      return out;
    });

  return (
    <Section title={t('account.passkeys.title')}>
      {account.passkeys.length === 0 ? (
        <p className="text-muted-foreground">{t('account.passkeys.empty')}</p>
      ) : (
        <ul className="flex w-full flex-col gap-2">
          {account.passkeys.map((passkey) => (
            <li
              key={passkey.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
            >
              <div className="min-w-0">
                <p className="font-medium break-words">
                  <bdi>{name(passkey)}</bdi>
                </p>
                <p className="text-sm text-muted-foreground">
                  {t('account.passkeys.added', { date: day.format(new Date(passkey.createdAt)) })}
                  {' · '}
                  {t(passkey.backedUp ? 'account.passkeys.synced' : 'account.passkeys.local')}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                aria-label={t('account.passkeys.removeNamed', { name: name(passkey) })}
                onClick={() => {
                  remove.setSaid(null);
                  setRemoving(passkey);
                }}
              >
                {t('account.passkeys.remove')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {removing ? null : <Message said={remove.said} />}
      {!supported ? (
        <p className="text-sm">{t('passkey.unsupported')}</p>
      ) : adding ? (
        <form className="flex w-full flex-col items-start gap-2" onSubmit={submit}>
          <Label htmlFor="account-passkey-name">{t('account.passkeys.name')}</Label>
          <Input
            id="account-passkey-name"
            ref={field}
            required
            maxLength={NAME_MAX_LENGTH}
            autoComplete="off"
          />
          <Message said={add.said} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={add.busy}>
              {t('account.passkeys.create')}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                add.setSaid(null);
                setAdding(false);
              }}
            >
              {t('account.passkeys.cancel')}
            </Button>
          </div>
        </form>
      ) : (
        <Button variant="outline" onClick={() => setAdding(true)}>
          {t('account.addPasskey')}
        </Button>
      )}
      {removing ? (
        <Question
          title={t('account.passkeys.removeTitle')}
          text={t('account.passkeys.removeText', { name: name(removing) })}
          confirm={t('account.passkeys.remove')}
          busy={remove.busy}
          onConfirm={() => void confirmRemove()}
          onClose={() => setRemoving(null)}
        >
          <Message said={remove.said} />
        </Question>
      ) : null}
    </Section>
  );
}
