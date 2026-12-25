// The stand-in for a workspace without `settings.module` (TUI08): what module settings do and
// whom to ask. No price; TUI08S16b registers the shell's `/module/<key>` entry and removes this.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { queryClient } from '../../../api';
import { billingStatusQuery } from '../../billing/billing';
import { ONCE, useRetry } from './form';

export function Locked({ features }: { features: readonly string[] }) {
  const { t } = useTranslation('shell');
  const billing = useQuery({ ...billingStatusQuery(), ...ONCE }, queryClient);
  const retry = useRetry(billing.isError, billing.data !== undefined, 'modules-title');
  const changes = billing.data?.billingUser === true && features.includes('billing.self_service');
  const payer = billing.data?.payer;
  return (
    <div data-slot="modules-locked" className="flex flex-col items-start gap-3 text-sm">
      <p className="m-0">{t('moduleSettings.locked.what')}</p>
      <p className="m-0 font-medium">{t('moduleSettings.locked.notInPlan')}</p>
      {billing.isError ? (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col items-start gap-2">
            {t('moduleSettings.locked.loadFailed')}
            <Button
              ref={retry.button}
              type="button"
              variant="outline"
              onClick={() => {
                retry.mark();
                void billing.refetch();
              }}
            >
              {t('moduleSettings.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : !billing.data ? (
        <p role="status" className="m-0 text-muted-foreground">
          {t('moduleSettings.locked.loading')}
        </p>
      ) : changes ? (
        <Button asChild>
          <Link to="/billing">{t('moduleSettings.locked.billing')}</Link>
        </Button>
      ) : (
        <p className="m-0">
          {payer
            ? t('moduleSettings.locked.ask', {
                name: payer.name || payer.email,
                email: payer.email,
              })
            : t('moduleSettings.locked.askUs')}
        </p>
      )}
    </div>
  );
}
