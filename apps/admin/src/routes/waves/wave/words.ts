// Words of one upgrade in waves: why a customer is left out, cannot be upgraded or failed, and
// what a wave is called. A code without words is shown as the server sent it. No React here, so
// that the progress and the taking back (S06) use the same words.
import type { RolloutEntry, RolloutTargetEntry } from '@erp/api-contract-admin';
import type { useTranslation } from '@erp/i18n';

type Translate = ReturnType<typeof useTranslation<'admin'>>['t'];

export interface TargetReason {
  /** The customer's own code in words; null without one. */
  reason: string | null;
  /** Each issue with its place; `path` is '' for an issue of the whole configuration. */
  issues: { path: string; code: string; text: string }[];
  /** What the server wrote about a failure; null without one. */
  message: string | null;
}

export function targetReason(
  target: Pick<RolloutTargetEntry, 'errorCode' | 'errorMessage' | 'issues'>,
  t: Translate,
): TargetReason {
  const { errorCode, errorMessage, issues } = target;
  return {
    reason: errorCode === null ? null : t(`wave.code.${errorCode}`, { defaultValue: errorCode }),
    issues: issues.map(({ path, code }) => ({
      path,
      code,
      text: t(`wave.issue.${code}`, { defaultValue: code }),
    })),
    message: errorMessage || null,
  };
}

/** Wave 0 is the staff's own workspace, which goes first. */
export const waveName = (wave: number, t: Translate): string =>
  wave === 0 ? t('wave.ownWave') : t('waves.waveN', { wave });

/** For whom an upgrade is, in the words of the list. */
export function whomTexts(selector: RolloutEntry['selector'], t: Translate): string[] {
  const { planKeys, regions, tenantIds, excludeTenantIds } = selector;
  const whom = [
    ...(planKeys ? [t('waves.whom.plans', { names: planKeys.join(', ') })] : []),
    ...(regions ? [t('waves.whom.regions', { names: regions.join(', ') })] : []),
    ...(tenantIds ? [t('waves.whom.chosen', { count: tenantIds.length })] : []),
  ];
  return [
    ...(whom.length > 0 ? whom : [t('waves.whom.everybody')]),
    ...(excludeTenantIds?.length
      ? [t('waves.whom.excluded', { count: excludeTenantIds.length })]
      : []),
  ];
}
