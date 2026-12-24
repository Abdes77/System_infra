// Words of change sets. A code without words is shown as the server sent it.
import type { useTranslation } from '@erp/i18n';

type Translate = ReturnType<typeof useTranslation<'admin'>>['t'];

/** An issue of a template or of its configuration, in words. */
export const issueWords = (code: string, t: Translate): string =>
  t([`changeSets.issue.${code}`, `wave.issue.${code}`], { defaultValue: code });

/**
 * Where an issue is; null when it is about the template as a whole. The server counts operations
 * from 0 (`ops.1`), the list on the page from 1.
 */
export const issuePlace = (path: string, t: Translate): string | null => {
  const at = /^ops\.(\d+)$/.exec(path)?.[1];
  if (at !== undefined) return t('changeSets.ops.place', { number: Number(at) + 1 });
  return path === '' || path === 'templateId' ? null : path;
};

/** Why applying to a template failed. */
export const failureWords = (code: string, t: Translate): string =>
  t([`changeSets.why.${code}`, `wave.code.${code}`], { defaultValue: code });
