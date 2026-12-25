// What an offer gives, shown after the workspace step and before anything is paid or confirmed.
// The answer of `signup.start` carries the days and whether a card is needed, so nothing else is
// said: no price, no plan name.
import { useTranslation } from '@erp/i18n';

export function OfferTerms({ days, card, id }: { days: number; card: boolean; id: string }) {
  const { t } = useTranslation('billing');
  return (
    <div id={id} className="flex flex-col gap-2 text-sm">
      <p className="font-medium">{t('signup.termsDays', { count: days })}</p>
      <p className="text-muted-foreground">{t(card ? 'signup.termsCard' : 'signup.termsUnpaid')}</p>
    </div>
  );
}
