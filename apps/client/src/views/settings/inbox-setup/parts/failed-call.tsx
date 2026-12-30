// The notice of a call that failed: our words for each refusal that no input shows, and "Try
// again" where trying again makes sense.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription } from '@erp/ui';
import { ActionButton } from './action-button';
import { refusalsOf, useErrorText } from './error-text';

export function FailedCall({
  error,
  shown,
  onRetry,
  retrying = false,
}: {
  error: unknown;
  /** The paths whose refusals stand at their inputs already. */
  shown?: ReadonlySet<string>;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  const { t } = useTranslation('channels');
  const errorText = useErrorText();
  const texts = refusalsOf(error)
    .filter((r) => r.path === undefined || !shown?.has(r.path))
    .map((r) => errorText(r.code, r.path));
  if (texts.length === 0) return null;
  return (
    <Alert variant="destructive" data-slot="failed-call">
      <AlertDescription>
        {[...new Set(texts)].map((text) => (
          <p key={text}>{text}</p>
        ))}
        {onRetry ? (
          <ActionButton
            variant="outline"
            className="mt-2 text-foreground"
            working={retrying}
            workingLabel={t('trying')}
            onClick={onRetry}
          >
            {t('tryAgain')}
          </ActionButton>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
