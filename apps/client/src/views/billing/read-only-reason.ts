// Why a read-only workspace is read-only, as `billing.status` says it. The banner and the toast of
// a refused change use the same answer and the same table of texts.

export interface ReadOnlyStatus {
  trialEndsAt?: string | null;
  pastDueSince?: string | null;
  readOnlyAt?: string | null;
}

/**
 * `unknown`: no answer yet or none at all, or one that holds neither date (an older server). A
 * trial with a card (`readOnlyAt` null) never makes a workspace read-only: such an answer was
 * cached before its first payment failed, and does not name the reason.
 */
export function readOnlyReasonOf(status: ReadOnlyStatus | undefined) {
  if (status?.pastDueSince) return 'payment_failed';
  return status?.trialEndsAt && status.readOnlyAt !== null ? 'trial_ended' : 'unknown';
}

export const READ_ONLY_TEXT = {
  payment_failed: {
    title: 'readOnly.title',
    text: 'readOnly.text',
    noDate: 'readOnly.textNoDate',
    refused: 'readOnly.refused',
  },
  trial_ended: {
    title: 'readOnly.trialTitle',
    text: 'readOnly.trialText',
    noDate: 'readOnly.trialTextNoDate',
    refused: 'readOnly.refusedTrial',
  },
  unknown: {
    title: 'readOnly.title',
    text: 'readOnly.unknownText',
    noDate: 'readOnly.unknownTextNoDate',
    refused: 'readOnly.refusedUnknown',
  },
} as const;
