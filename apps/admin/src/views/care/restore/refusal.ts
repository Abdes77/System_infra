// The words for a refused preview or start of a restore (QU19.7, QU19.8), as text: `issueText` of
// the page parts gives catalog keys and has no place for a code. A code without words is said with
// its code, and an answer that is no refusal never claims that nothing was begun.
import type { useTranslation } from '@erp/i18n';
import { errorCode, issuesOf } from '../../../api';

type T = ReturnType<typeof useTranslation<'admin'>>['t'];

/** What the server says of a refused call: the field it is about, and why. */
export interface Refused {
  /** The first part of the path of a `VALIDATION`; null for the whole call. */
  field: string | null;
  code: string;
  words: string;
}

/** Answers without a reason that say for certain that nothing was changed. */
const PLAIN: Readonly<Record<string, string>> = {
  FORBIDDEN: 'forbidden',
  NOT_FOUND: 'not_found',
  UNAUTHENTICATED: 'signed_out',
  TENANT_MOVING: 'tenant_moving',
  RATE_LIMITED: 'rate_limited',
};

/** `ns` is `restore` for the preview and `restoreRun` for a run: `admin.<ns>.issue`. */
export function refusedOf(ns: 'restore' | 'restoreRun', error: unknown, t: T): Refused {
  const say = (code: string) =>
    t([`${ns}.issue.${code}`, `pageParts.issue.${code}`, 'restoreRun.issue.unknownCode'], { code });
  const [issue] = issuesOf(error);
  if (issue) {
    const field = issue.path.split('.')[0] || null;
    return { field, code: issue.code, words: say(issue.code) };
  }
  const reason = (error as { data?: { reason?: unknown } } | null)?.data?.reason;
  const top = errorCode(error);
  if ((top === 'CONFLICT' || top === 'FORBIDDEN') && typeof reason === 'string') {
    return { field: null, code: reason, words: say(reason) };
  }
  const plain = top === undefined ? undefined : PLAIN[top];
  if (plain !== undefined) return { field: null, code: plain, words: say(plain) };
  // The server may have begun it all the same.
  return {
    field: null,
    code: top ?? '',
    words:
      top === undefined
        ? t('restoreRun.issue.unknown')
        : t('restoreRun.issue.unconfirmedCode', { code: top }),
  };
}
