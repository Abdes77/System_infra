// Shared pieces of the Email page: the mapping from API refusals to catalog keys (the mapping
// T09CS07 wrote in docs/DECISIONS.md), the copy button and the error notice.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button } from '@erp/ui';
import { problemOf } from '@erp/ui/problem';
import { useState } from 'react';

/** The keys (under `email:errors`) for what the API refused with. */
export const EMAIL_PROBLEMS = {
  'CONFLICT:domain_taken': 'domain_taken',
  'CONFLICT:address_taken': 'address_taken',
  'CONFLICT:stale_version': 'stale_version',
  NOT_FOUND: 'not_found',
  FORBIDDEN: 'forbidden',
  'VALIDATION:invalid_domain': 'invalid_domain',
  'VALIDATION:reserved_domain': 'reserved_domain',
  'VALIDATION:too_many_domains': 'too_many_domains',
  'VALIDATION:trial_no_domain': 'trial_no_domain',
  'VALIDATION:provider_error': 'provider_error',
  'VALIDATION:rate_limited': 'rate_limited',
  'VALIDATION:domain_not_verified': 'domain_not_verified',
  'VALIDATION:invalid_local_part': 'invalid_local_part',
  'VALIDATION:invalid_display_name': 'invalid_display_name',
  'VALIDATION:invalid_address': 'invalid_address',
  'VALIDATION:invalid_id': 'invalid_id',
  'VALIDATION:id_taken': 'id_taken',
  'VALIDATION:invalid_cursor': 'invalid_cursor',
} as const;

/** The key of the text for a refused call of the Email page. */
export const emailProblem = (error: unknown): string => problemOf(error, EMAIL_PROBLEMS).key;

/** Whether the API refused because the settings changed since they were read. */
export const isStale = (error: unknown): boolean => emailProblem(error) === 'stale_version';

export function ErrorNotice({ error }: { error: unknown }) {
  const { t } = useTranslation('email');
  if (!error) return null;
  return (
    <Alert variant="destructive" data-slot="email-error" data-problem={emailProblem(error)}>
      <AlertDescription>{t(`errors.${emailProblem(error)}`)}</AlertDescription>
    </Alert>
  );
}

export function LoadFailed() {
  const { t } = useTranslation('email');
  return (
    <Alert variant="destructive">
      <AlertDescription>{t('loadFailed')}</AlertDescription>
    </Alert>
  );
}

/** A button that copies `text` and says, for screen readers too, whether it worked. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useTranslation('email');
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
  }
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        data-slot="copy-button"
        aria-label={label}
        onClick={copy}
      >
        {t('copy.button')}
      </Button>
      <span role="status" data-slot="copy-status" className="text-xs">
        {state === 'copied' ? t('copy.done') : state === 'failed' ? t('copy.failed') : ''}
      </span>
    </span>
  );
}

/** A time stamp (UTC text from the API) in the reader's language; the text itself when invalid. */
export function formatTime(iso: string, language: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(language);
}
