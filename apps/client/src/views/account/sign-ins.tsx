// Where the person is signed in. The server's rows are sign-ins, not devices: one browser has one
// for each workspace and may have an older one beside a newer, so the page speaks of sign-ins.
import { useTranslation } from '@erp/i18n';
import { Badge, Button } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorCode } from '../../api';
import { devicesQuery } from './account-calls';
import { browserName } from './browser-name';
import { Message, Question, Section, useCall } from './section';

const HOW = [
  'email-code',
  'password',
  'passkey',
  'google',
  'microsoft',
  'sso',
  'totp',
  'backup-code',
];

export function SignInsSection({ onSignOut }: { onSignOut(): void }) {
  const { t, i18n } = useTranslation('auth');
  const client = useQueryClient();
  const devices = useQuery(devicesQuery());
  const [asked, setAsked] = useState(false);
  const { busy, said, setSaid, run } = useCall();
  const time = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });
  const list = new Intl.ListFormat(i18n.language, { type: 'conjunction' });
  const words = {
    unknown: t('account.signIns.unknownBrowser'),
    on: (browser: string, system: string) => t('account.signIns.browserOn', { browser, system }),
  };

  /** Ends sign-ins and reads the list again, whatever came of it. */
  const end = (work: () => Promise<unknown>) =>
    run(async (live) => {
      try {
        await work();
        return 'ok';
      } catch (error) {
        const code = errorCode(error);
        if (code === 'FORBIDDEN') return 'support';
        return code === 'UNAUTHENTICATED' ? 'between' : 'general';
      } finally {
        if (live()) {
          setAsked(false);
          void client.invalidateQueries({ queryKey: ['account', 'devices'] });
        }
      }
    });

  const rows = [...(devices.data?.devices ?? [])].sort((a, b) =>
    b.lastActiveAt.localeCompare(a.lastActiveAt),
  );

  function body() {
    if (!devices.data) {
      if (devices.isError && errorCode(devices.error) === 'FORBIDDEN') {
        return <p>{t('account.problem.support')}</p>;
      }
      if (!devices.isError) {
        return (
          <p role="status" className="text-muted-foreground">
            {t('account.loading')}
          </p>
        );
      }
      return (
        <>
          <p role="alert" className="text-destructive">
            {t('account.failed')}
          </p>
          <Button variant="outline" onClick={() => void devices.refetch()}>
            {t('secondFactor.tryAgain')}
          </Button>
        </>
      );
    }
    return (
      <>
        <ul className="flex w-full flex-col gap-2">
          {rows.map((row) => {
            const where = row.workspace ?? t('account.signIns.account');
            const browser = browserName(row.userAgent, words);
            const how = row.methods.filter((m) => HOW.includes(m));
            return (
              <li
                key={row.id}
                data-current={row.current}
                className="flex flex-wrap items-start justify-between gap-2 rounded-md border p-3"
              >
                <div className="min-w-0">
                  <p className="font-medium break-words">
                    <bdi>{where}</bdi>
                  </p>
                  <p className="text-sm">{browser}</p>
                  <p className="text-sm text-muted-foreground">
                    {t('account.signIns.signedIn', {
                      date: time.format(new Date(row.createdAt)),
                    })}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {t('account.signIns.lastUsed', {
                      date: time.format(new Date(row.lastActiveAt)),
                    })}
                  </p>
                  {how.length > 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {t('account.signIns.with', {
                        ways: list.format(how.map((m) => t(`account.how.${m}`))),
                      })}
                    </p>
                  ) : null}
                </div>
                {row.current ? (
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary">{t('account.signIns.current')}</Badge>
                    <Button variant="outline" size="sm" onClick={onSignOut}>
                      {t('signOut')}
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    aria-label={t('account.signIns.endNamed', { where, browser })}
                    onClick={() => void end(() => api.signin.deviceEnd({ sessionId: row.id }))}
                  >
                    {t('account.signIns.end')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        {rows.some((row) => !row.current) ? (
          <Button
            variant="outline"
            onClick={() => {
              setSaid(null);
              setAsked(true);
            }}
          >
            {t('account.signIns.endOthers')}
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">{t('account.signIns.onlyThis')}</p>
        )}
      </>
    );
  }

  return (
    <Section title={t('account.signIns.title')}>
      <p className="text-sm text-muted-foreground">{t('account.signIns.note')}</p>
      {body()}
      <Message said={said} />
      {asked ? (
        <Question
          title={t('account.signIns.endOthersTitle')}
          text={t('account.signIns.endOthersText')}
          confirm={t('account.signIns.endOthers')}
          busy={busy}
          onConfirm={() => void end(() => api.signin.devicesEndOthers())}
          onClose={() => setAsked(false)}
        />
      ) : null}
    </Section>
  );
}
