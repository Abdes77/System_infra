// Shared pieces of the Email page: the mapping from API refusals to catalog keys (the mapping
// T09CS07 wrote in docs/DECISIONS.md), the copy button and the error notice.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button } from '@erp/ui';
import { useState } from 'react';
import { errorCode } from '../../../api';

/** The codes of a `VALIDATION` issue the Email procedures name; each has a text `errors.<code>`. */
const ISSUE_CODES = new Set([
  'invalid_domain',
  'reserved_domain',
  'too_many_domains',
  'trial_no_domain',
  'provider_error',
  'rate_limited',
  'domain_not_verified',
  'invalid_local_part',
  'invalid_display_name',
  'invalid_address',
  'invalid_id',
  'id_taken',
  'invalid_cursor',
]);

/** The `CONFLICT` reasons; each has a text `errors.<reason>`. */
const CONFLICT_REASONS = new Set(['domain_taken', 'address_taken', 'stale_version']);

/** The key (under `email:errors`) for what the API refused with. */
export function problemOf(error: unknown): string {
  const code = errorCode(error);
  const data = (error as { data?: unknown } | null)?.data as
    | { issues?: { code?: string }[]; reason?: string }
    | undefined;
  if (code === 'CONFLICT' && data?.reason && CONFLICT_REASONS.has(data.reason)) return data.reason;
  if (code === 'VALIDATION') {
    const issue = data?.issues?.[0]?.code;
    if (issue && ISSUE_CODES.has(issue)) return issue;
  }
  if (code === 'NOT_FOUND') return 'not_found';
  if (code === 'FORBIDDEN') return 'forbidden';
  return 'generic';
}

/** Whether the API refused because the settings changed since they were read. */
export const isStale = (error: unknown): boolean => problemOf(error) === 'stale_version';

export function ErrorNotice({ error }: { error: unknown }) {
  const { t } = useTranslation('email');
  if (!error) return null;
  return (
    <Alert variant="destructive" data-slot="email-error" data-problem={problemOf(error)}>
      <AlertDescription>{t(`errors.${problemOf(error)}`)}</AlertDescription>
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
