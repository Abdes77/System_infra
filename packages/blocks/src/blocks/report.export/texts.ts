// The catalog keys of what went wrong with an export, by code: the server's own message never shows.
import type { useTranslation } from '@erp/i18n';
import type { BlockDataError } from '../../hooks.ts';

type I18n = Pick<ReturnType<typeof useTranslation>['i18n'], 'exists' | 't'>;

const known = (key: string, i18n: I18n): string =>
  // A key that holds further keys (`error.vars`) is no text.
  /^[a-zA-Z_]+(\.[a-z_]+)?$/.test(key) &&
  i18n.exists(`reports:error.${key}`) &&
  typeof i18n.t(`reports:error.${key}`, { returnObjects: true }) === 'string'
    ? `reports:error.${key}`
    : 'reports:error.renderer_failed';

/** A request that was refused: by its first issue (`vars.from` `invalid` is `vars.invalid`). */
export function refusalKey(error: BlockDataError, i18n: I18n): string {
  const issue = error.issues?.[0];
  return known(issue ? `${issue.path.split('.')[0]}.${issue.code}` : error.code, i18n);
}

/** A file that could not be made, or was not ready in time. */
export const failureKey = (code: string | null, i18n: I18n): string => known(code ?? '', i18n);

/** A finished file that was not given: the words of "My files" for the same refusals. */
export function downloadErrorKey(error: BlockDataError): string {
  const code = error.issues?.[0]?.code ?? error.code;
  if (code === 'FORBIDDEN' || code === 'NOT_FOUND') return 'print:files.notAvailable';
  if (code === 'print_stale') return 'print:files.stale';
  return 'print:files.downloadFailed';
}
