// A refused or failed call of the page in plain words. A `CONFLICT` names its reason, a
// `VALIDATION` its issues; a code without a text of its own stands in the general sentence.
import type { useTranslation } from '@erp/i18n';
import { errorCode, issuesOf } from '../../api';

type Translate = ReturnType<typeof useTranslation>['t'];

const KNOWN = new Set([
  'no_guard',
  'switched_off',
  'changed_since',
  'wrong_state',
  'subject_busy',
  'text_words_never',
]);

export function reasonOf(error: unknown): string | undefined {
  const reason = (error as { data?: { reason?: unknown } } | null)?.data?.reason;
  return typeof reason === 'string' ? reason : undefined;
}

export function refusalText(t: Translate, error: unknown): string {
  const code = errorCode(error);
  if (code === 'FORBIDDEN') return t('textTests.refusal.forbidden');
  const named =
    code === 'CONFLICT' ? reasonOf(error) : code === 'VALIDATION' ? issuesOf(error)[0]?.code : code;
  if (named === undefined || code === undefined || code === 'INTERNAL_SERVER_ERROR') {
    return t('textTests.refusal.failed');
  }
  return KNOWN.has(named)
    ? t(`textTests.refusal.${named}`)
    : t('textTests.refusal.other', { code: named });
}
