// Google and Microsoft, as far as the account is linked with them: shown only.
import { useTranslation } from '@erp/i18n';
import type { AccountFacts } from '.';
import { Section } from './section';

export function LinkedSection({ account }: { account: AccountFacts }) {
  const { t } = useTranslation('auth');
  const offered = (['google', 'microsoft'] as const).filter((p) => account.deployed.includes(p));
  return (
    <Section title={t('account.linked.title')}>
      <ul className="flex flex-col gap-1">
        {offered.map((provider) => (
          <li key={provider}>
            {t(account.providers.includes(provider) ? 'account.linked.yes' : 'account.linked.no', {
              provider: t(`provider.${provider}`),
            })}
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">{t('account.linked.how')}</p>
    </Section>
  );
}
