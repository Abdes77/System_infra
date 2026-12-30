// Why there is no page to show (QU23.5): no portal at this address, one that is shut for now, or one
// that could not be loaded. Also what a page shows that failed for another reason.
import { useTranslation } from '@erp/i18n';
import { Button, PageHeader } from '@erp/ui';
import { usePortal } from '../portal';

export interface UnavailableProps {
  why: 'none' | 'locked' | 'unreachable';
  /** Offers "Try again". */
  onRetry?: () => void;
  /** The next try is under way. */
  busy?: boolean;
}

export function Unavailable({ why, onRetry, busy = false }: UnavailableProps) {
  const { t } = useTranslation(['portal', 'common']);
  const name = usePortal()?.name ?? '';
  return (
    <main className="flex min-h-svh flex-col items-center justify-center px-[max(1.5rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))] py-6">
      <section role="alert" className="flex w-full max-w-md flex-col gap-3">
        <PageHeader title={t(`unavailable.${why}.title`)} />
        <p className="text-muted-foreground wrap-break-word">
          {t(`unavailable.${why}.text`, { name })}
        </p>
        {onRetry ? (
          // Not `disabled` while the next try is under way: that would take the focus away.
          <Button
            variant="outline"
            className="self-start max-md:h-11"
            aria-disabled={busy}
            onClick={() => {
              if (!busy) onRetry();
            }}
          >
            {t(busy ? 'common:loading' : 'common:tryAgain')}
          </Button>
        ) : null}
      </section>
    </main>
  );
}
