import { useTranslation } from '@erp/i18n';

export { loadData, SignInRulesPage as default } from '../views/settings/sign-in';

/**
 * The page decides itself who may read it (`signin.policyGet`): rules that were set earlier stay
 * reachable without the feature, and then no entry leads here.
 */
export const access = 'member';

/** The loading text of the page while its data is slow. */
export function Pending() {
  const { t } = useTranslation('signin');
  return <p className="text-sm text-muted-foreground">{t('loading')}</p>;
}
