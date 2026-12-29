// The words for a report that could not be read: from the catalog, by the error's code. The server's
// own message never shows, and a field is named only to a person who is building the page and sees it.
import { fieldHeading, reportField } from '@erp/print/report/screen';
import type { PrintCtx } from '@erp/print/walk';
import type { BlockDataError } from '../hooks.ts';

const BY_CODE: Readonly<Record<string, string>> = {
  // The same words for both: whether the thing exists is not told.
  FORBIDDEN: 'unavailable',
  NOT_FOUND: 'unavailable',
  VALIDATION: 'refused',
  RATE_LIMITED: 'busy',
  TENANT_BUSY: 'busy',
  SERVICE_UNAVAILABLE: 'unreachable',
  TENANT_MOVING: 'moving',
  OFFLINE: 'offline',
};
/** The reason of a `QUERY_LIMIT`, which the runtime keeps as its one issue. */
const BY_LIMIT: Readonly<Record<string, string>> = {
  FILTER_NOT_INDEXED: 'notIndexed',
  FILTER_INDEX_FILLING: 'preparing',
  QUERY_TOO_SLOW: 'tooSlow',
};
const of = (table: Readonly<Record<string, string>>, code: string | undefined) =>
  code !== undefined && Object.hasOwn(table, code) ? table[code] : undefined;

export function reportErrorText(
  error: BlockDataError | null,
  ctx: Pick<PrintCtx, 't' | 'lang' | 'recordTypes'>,
  { building, typeId }: { building: boolean; typeId?: string | undefined },
): string {
  const say = (key: string, vars?: Record<string, string>) =>
    ctx.t(`reports:screen.error.${key}`, vars);
  if (error?.code !== 'QUERY_LIMIT') return say(of(BY_CODE, error?.code) ?? 'general');
  const issue = error.issues?.[0];
  const key = of(BY_LIMIT, issue?.code) ?? 'tooSlow';
  if (!building || !issue?.path || typeId === undefined) return say(key);
  const field = reportField(ctx.recordTypes, typeId, issue.path);
  const name = field ? fieldHeading(ctx as PrintCtx, field) : '';
  return name ? say(`${key}Field`, { field: name }) : say(key);
}
