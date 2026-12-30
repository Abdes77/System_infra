// Why there is no page to show (QU23.5): no portal at this address, one that is shut for now, or one
// that could not be loaded. Also what a page shows that failed for another reason.
import { useTranslation } from '@erp/i18n';
import { Button, PageHeader } from '@erp/ui';
import { usePortal } from '../portal';

export interface NoticeProps {
  title: string;
  text: string;
  /** Offers "Try again". */
  onRetry?: (() => void) | undefined;
  /** The next try is under way. */
  busy?: boolean | undefined;
}

/** What is said in place of the whole page. */
export function Notice({ title, text, onRetry, busy = false }: NoticeProps) {
  const { t } = useTranslation('common');
  return (
    <main className="flex min-h-svh flex-col items-center justify-center px-[max(1.5rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))] py-6">
      <section role="alert" className="flex w-full max-w-md flex-col gap-3">
        <PageHeader title={title} />
        <p className="text-muted-foreground wrap-break-word">{text}</p>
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
            {t(busy ? 'loading' : 'tryAgain')}
          </Button>
        ) : null}
      </section>
    </main>
  );
}

export interface UnavailableProps extends Pick<NoticeProps, 'onRetry' | 'busy'> {
  why: 'none' | 'locked' | 'unreachable';
}

export function Unavailable({ why, ...retry }: UnavailableProps) {
  const { t } = useTranslation('portal');
  const name = usePortal()?.name ?? '';
  return (
    <Notice
      title={t(`unavailable.${why}.title`)}
      text={t(`unavailable.${why}.text`, { name })}
      {...retry}
    />
  );
}
