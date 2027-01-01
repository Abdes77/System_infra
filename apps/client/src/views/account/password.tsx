// The password of the account: whether one is set, and the way to the page that sets one.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useRouter } from '@tanstack/react-router';
import { PASSWORD_PATH } from '../../next-path';
import type { AccountFacts } from '.';
import { Section } from './section';

export function PasswordSection({ account }: { account: AccountFacts }) {
  const { t } = useTranslation('auth');
  const router = useRouter();
  return (
    <Section title={t('password')}>
      <p>{t(account.password ? 'account.password.set' : 'account.password.none')}</p>
      <p className="text-sm text-muted-foreground">{t('reset.signsOut')}</p>
      <Button
        variant="outline"
        onClick={() => router.history.push(PASSWORD_PATH, { signinEmail: account.email })}
      >
        {t(account.password ? 'account.password.change' : 'account.password.add')}
      </Button>
    </Section>
  );
}
