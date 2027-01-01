// Why a restore run failed, in words (QU19.8): the codes of `packages/server-admin/src/restore`.
import type { RestoreRunDetail } from '@erp/api-contract-admin';
import type { useTranslation } from '@erp/i18n';

export type T = ReturnType<typeof useTranslation<'admin'>>['t'];
export type State = RestoreRunDetail['state'];

/** The milliseconds that the server spent in each state, as far as its report says. */
export function durationsOf(run: Pick<RestoreRunDetail, 'report'>): Partial<Record<State, number>> {
  const all = (run.report as { durations?: unknown } | null)?.durations;
  if (typeof all !== 'object' || all === null) return {};
  return Object.fromEntries(Object.entries(all).filter(([, ms]) => typeof ms === 'number'));
}

/** The text of `restoreRun.why` for a code; the part after its ":" does not count. */
const WHY: Readonly<Record<string, string>> = {
  source_unavailable: 'copy',
  source_failed: 'copy',
  source_refused: 'source_refused',
  snapshot_no_database: 'copy',
  snapshot_invalid_override: 'setup',
  snapshot_host_refused: 'setup',
  snapshot_live_refused: 'setup',
  phase_unavailable: 'setup',
  tenant_absent: 'tenant_absent',
  tenant_absent_at: 'tenant_absent_at',
  online_step_since: 'online_step_since',
  changed_since: 'changed_since',
  records_copying: 'records_copying',
  no_owner_after: 'no_owner_after',
  replay_missing: 'replay_missing',
  access_review_required: 'access_review_required',
  foreign_key_blocked: 'fault',
  stage_missing: 'fault',
  invalid_table: 'fault',
  invalid_column: 'fault',
  invalid_argument: 'fault',
  wrong_tenant: 'fault',
  internal: 'fault',
  feature_off: 'feature_off',
  preview_used: 'preview_used',
  deleted_review_required: 'deleted_review_required',
  delete_rules_waiting: 'delete_rules_waiting',
  lifecycle_operation_open: 'lifecycle_operation_open',
  deletion_begun: 'deletion_begun',
};

/** A code in words, with what stands after its ":"; a code without words as it is. */
export function whyFailed(code: string, t: T): string {
  if (code === 'changed_since:storage_state') return t('restoreRun.why.storage_state');
  const cut = code.indexOf(':');
  const name = cut < 0 ? code : code.slice(0, cut);
  const words = Object.hasOwn(WHY, name) ? WHY[name] : undefined;
  if (words === undefined) return t('restore.run.code', { code });
  const sentence = t(`restoreRun.why.${words}`);
  const id = cut < 0 ? '' : code.slice(cut + 1);
  return id === '' ? sentence : t('restoreRun.why.withId', { sentence, id });
}

/** Whether a failed run ended before its swap began, by what the server reported of it. */
export function nothingChanged(run: RestoreRunDetail): boolean {
  return run.swappedAt === null && durationsOf(run).swapping === undefined;
}

/** What else the check found in the way of a failed run, beside its `errorCode`. */
export function otherRefusals(run: RestoreRunDetail): string[] {
  const all = (run.report as { refusals?: unknown } | null)?.refusals;
  if (run.state !== 'failed' || !Array.isArray(all)) return [];
  return all.filter((c): c is string => typeof c === 'string' && c !== run.errorCode);
}

/**
 * What a failed run names in `notConfirmed`: `<kind>:<id>`, some with a print behind it. The entry
 * itself is the key, for one id can stand there twice.
 */
export function changedSince(run: RestoreRunDetail): { entry: string; kind: string; id: string }[] {
  const all = (run.report as { notConfirmed?: unknown } | null)?.notConfirmed;
  if (run.state !== 'failed' || !Array.isArray(all)) return [];
  return [...new Set(all)].flatMap((entry) => {
    const [kind, id] = typeof entry === 'string' ? entry.split(':') : [];
    return kind && id ? [{ entry: entry as string, kind, id }] : [];
  });
}
