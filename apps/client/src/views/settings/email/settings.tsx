// The Settings tab: reply and alert addresses (saved against the version read), the paused
// banner, today's count against the limit, held and limited messages of 30 days, "Send test".
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, AlertTitle, Button, Input, Label } from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api } from '../../../api';
import { ErrorNotice, formatTime, isStale, LoadFailed } from './common';

export type EmailSettings = Awaited<ReturnType<typeof api.emailSettings.get>>;

const SETTINGS_KEY = ['email', 'settings'] as const;

/** Shown only while external mail is paused, with the reason. */
export function PausedBanner({ paused }: { paused: EmailSettings['paused'] }) {
  const { t, i18n } = useTranslation('email');
  if (!paused) return null;
  return (
    <Alert variant="destructive" data-slot="paused-banner" data-reason={paused.reason}>
      <AlertTitle>{t('settings.pausedTitle')}</AlertTitle>
      <AlertDescription>
        {t('settings.pausedText', {
          reason: t(`settings.pausedReasons.${paused.reason}`),
          time: formatTime(paused.at, i18n.language),
        })}
      </AlertDescription>
    </Alert>
  );
}

type AddressInput = Parameters<typeof api.emailSettings.set>[0];

type SaveMutation = ReturnType<typeof useSaveAddresses>;

/**
 * The save of the addresses. It lives in the tab, not in the form: a save (or a `stale_version`
 * refusal) reloads the settings and the form restarts from the new version, and its outcome, the
 * "saved" notice or the refusal, must still be shown after that.
 */
function useSaveAddresses() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: AddressInput) => api.emailSettings.set(input),
    // Someone else changed the settings: read them again (the form restarts from the new version).
    onSettled: (_r, error) =>
      isStale(error) || !error ? client.invalidateQueries({ queryKey: SETTINGS_KEY }) : undefined,
  });
}

function AddressForm({ settings, save }: { settings: EmailSettings; save: SaveMutation }) {
  const { t } = useTranslation('email');
  const [replyTo, setReplyTo] = useState(settings.replyTo ?? '');
  const [alertEmail, setAlertEmail] = useState(settings.alertEmail ?? '');
  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate({
      replyTo: replyTo.trim() === '' ? null : replyTo.trim(),
      alertEmail: alertEmail.trim() === '' ? null : alertEmail.trim(),
      expectedVersion: settings.version,
    });
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3" aria-label={t('settings.addresses')}>
      <h2 className="text-lg font-medium">{t('settings.addresses')}</h2>
      <ErrorNotice error={save.error} />
      <div className="flex flex-col gap-2">
        <Label htmlFor="email-reply-to">{t('settings.replyTo')}</Label>
        <Input
          id="email-reply-to"
          type="email"
          dir="ltr"
          autoComplete="off"
          aria-describedby="email-reply-to-help"
          value={replyTo}
          onChange={(e) => setReplyTo(e.target.value)}
        />
        <p id="email-reply-to-help" className="text-xs text-muted-foreground">
          {t('settings.replyToHelp')}
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="email-alert">{t('settings.alertEmail')}</Label>
        <Input
          id="email-alert"
          type="email"
          dir="ltr"
          autoComplete="off"
          aria-describedby="email-alert-help"
          value={alertEmail}
          onChange={(e) => setAlertEmail(e.target.value)}
        />
        <p id="email-alert-help" className="text-xs text-muted-foreground">
          {t('settings.alertEmailHelp')}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={save.isPending}>
          {t('save')}
        </Button>
        {save.isSuccess ? (
          <p role="status" className="text-sm" data-slot="settings-saved">
            {t('settings.saved')}
          </p>
        ) : null}
      </div>
    </form>
  );
}

export function SettingsTab() {
  const { t } = useTranslation('email');
  const query = useQuery({ queryKey: SETTINGS_KEY, queryFn: () => api.emailSettings.get() });
  const save = useSaveAddresses();
  const test = useMutation({ mutationFn: () => api.emailSettings.sendTest({}) });
  const s = query.data;
  return (
    <div className="flex flex-col gap-6">
      {query.isError ? <LoadFailed /> : null}
      {!s && !query.isError ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : null}
      {s ? (
        <>
          <PausedBanner paused={s.paused} />
          <AddressForm key={s.version} settings={s} save={save} />
          <section className="flex flex-col gap-2" aria-labelledby="email-usage-title">
            <h2 id="email-usage-title" className="text-lg font-medium">
              {t('settings.usageHeading')}
            </h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt>{t('settings.today')}</dt>
              <dd data-slot="today-count">
                {t('settings.todayValue', { count: s.today.external, limit: s.today.limit })}
              </dd>
              <dt>{t('settings.held')}</dt>
              <dd data-slot="held-count">{s.held30d}</dd>
              <dt>{t('settings.limited')}</dt>
              <dd data-slot="limited-count">{s.limited30d}</dd>
            </dl>
          </section>
        </>
      ) : null}
      <section className="flex flex-col gap-2" aria-labelledby="email-test-title">
        <h2 id="email-test-title" className="text-lg font-medium">
          {t('settings.testHeading')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('settings.testText')}</p>
        <ErrorNotice error={test.error} />
        <div className="flex items-center gap-3">
          <Button type="button" disabled={test.isPending} onClick={() => test.mutate()}>
            {t('settings.sendTest')}
          </Button>
          {test.data ? (
            <p role="status" data-slot="test-result" data-status={test.data.status}>
              {t(`settings.testResult.${test.data.status}`)}
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
