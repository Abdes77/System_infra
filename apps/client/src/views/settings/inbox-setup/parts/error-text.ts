// The words of a refusal: always a text of ours, chosen by its code and, where the same code means
// something else at one input, by its path. The server's own `message` is English and for logs: it
// is never shown. Catalog: `channels:errors.<code>`, and for one path
// `channels:errorsAt.<path with _ for .>.<code>` (`errorsAt.settings_imapPort.invalid_setting`).
import { useTranslation } from '@erp/i18n';
import { errorCode } from '../../../../api';
import { issuesOf } from '../../parts/problem';

/** One thing the server refused: its code and, for an issue of a form, the input's path. */
export interface Refusal {
  code: string | undefined;
  path?: string;
}

/** What an error says: each issue of a `VALIDATION`, else the error's own code (or none). */
export function refusalsOf(error: unknown): Refusal[] {
  if (error === null || error === undefined) return [];
  const issues = issuesOf(error);
  if (issues.length > 0) return issues.map(({ code, path }) => ({ code, path }));
  return [{ code: errorCode(error) }];
}

/** The first refusal at this input; undefined when it was not refused. */
export function refusalAt(error: unknown, path: string): Refusal | undefined {
  return refusalsOf(error).find((r) => r.path === path);
}

/**
 * True when the error does not say whether the press went through: no answer at all, a time limit,
 * or a failure of the server or of what stands before it (the client names those by their status).
 * After it an edit form may not know what is stored, so it does not take "nothing changed" for sure.
 */
export function answerLost(error: unknown): boolean {
  if (error === null) return false;
  const status = (error as { status?: unknown } | undefined)?.status;
  return (
    errorCode(error) === undefined ||
    (typeof status === 'number' && (status === 408 || status >= 500))
  );
}

/** A code or path as one step of a catalog key; undefined when it cannot be one. */
const step = (text: string | undefined): string | undefined => {
  const key = text?.replaceAll('.', '_');
  return key !== undefined && /^\w+$/.test(key) ? key : undefined;
};

/**
 * `errorText(code, path?)`: the text for the path, else the text for the code, else the general
 * text, which names the code. An error without a code never reached the server.
 */
export function useErrorText(): (code: string | undefined, path?: string) => string {
  const { t } = useTranslation('channels');
  return (code, path) => {
    if (code === undefined) return t('noAnswer');
    const general = t('general', { code });
    const key = step(code);
    if (key === undefined) return general;
    const forCode = t(`errors.${key}`, { defaultValue: general });
    const at = step(path);
    return at === undefined ? forCode : t(`errorsAt.${at}.${key}`, { defaultValue: forCode });
  };
}
