// The Suppressions tab: ask whether mail to an address is suppressed, and lift the suppression.
import { useTranslation } from '@erp/i18n';
import { Button, Input, Label } from '@erp/ui';
import { useMutation } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api } from '../../../api';
import { ErrorNotice, formatTime } from './common';

type Answer = Awaited<ReturnType<typeof api.emailSuppressions.check>>;

export function SuppressionsTab() {
  const { t, i18n } = useTranslation('email');
  const [address, setAddress] = useState('');
  const [checked, setChecked] = useState<{ address: string; answer: Answer } | null>(null);
  const [lifted, setLifted] = useState<boolean | null>(null);

  const check = useMutation({
    mutationFn: (a: string) => api.emailSuppressions.check({ address: a }),
    onMutate: () => {
      setChecked(null);
      setLifted(null);
      // A failed lift of an earlier address is no longer the news.
      lift.reset();
    },
    onSuccess: (answer, a) => setChecked({ address: a, answer }),
  });
  const lift = useMutation({
    mutationFn: (a: string) => api.emailSuppressions.remove({ address: a }),
    onSuccess: (r) => {
      setLifted(r.ok);
      setChecked(null);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    check.mutate(address.trim());
  }

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">{t('suppressions.intro')}</p>
      <form
        onSubmit={submit}
        className="flex flex-col gap-3"
        aria-label={t('suppressions.heading')}
      >
        <h2 className="text-lg font-medium">{t('suppressions.heading')}</h2>
        <div className="flex flex-col gap-2">
          <Label htmlFor="email-suppression-address">{t('suppressions.address')}</Label>
          <Input
            id="email-suppression-address"
            type="email"
            dir="ltr"
            autoComplete="off"
            required
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
        </div>
        <div>
          <Button type="submit" disabled={check.isPending || address.trim() === ''}>
            {t('suppressions.check')}
          </Button>
        </div>
      </form>
      <ErrorNotice error={check.error ?? lift.error} />
      {checked ? (
        <div className="flex flex-col gap-2" role="status" data-slot="suppression-result">
          {checked.answer.suppressed ? (
            <>
              <p>
                {t('suppressions.suppressed', {
                  address: checked.address,
                  reason: checked.answer.reason
                    ? t(`suppressions.reasons.${checked.answer.reason}`)
                    : '',
                  time: checked.answer.at ? formatTime(checked.answer.at, i18n.language) : '',
                })}
              </p>
              <div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={lift.isPending}
                  onClick={() => lift.mutate(checked.address)}
                >
                  {t('suppressions.remove')}
                </Button>
              </div>
            </>
          ) : (
            <p>{t('suppressions.notSuppressed', { address: checked.address })}</p>
          )}
        </div>
      ) : null}
      {lifted !== null ? (
        <p role="status" data-slot="suppression-lifted">
          {t(lifted ? 'suppressions.removed' : 'suppressions.notRemoved')}
        </p>
      ) : null}
    </div>
  );
}
