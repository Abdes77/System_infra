// `BlockRuntime.reports` (docs/design/part-10.md 4.3 "Client"): the export of a report page from
// `reports.export` of the tenant API. The language comes from the i18n language last seen (kept
// by `PrintLanguage`), the time zone from the browser; each call has its own `commandId`. Errors
// reach blocks as `BlockDataError`s that keep their `issues`.
import type { TenantContract } from '@erp/api-contract';
import type { ReportsRuntime } from '@erp/blocks';
import { newId } from '@erp/db/id';
import type { ContractRouterClient } from '@orpc/contract';
import { toDataError } from './errors.ts';
import type { Ask } from './own.ts';
import { browserTimeZone } from './print.ts';

/** The part of `reports.*` the runtime calls. */
export type ReportsApi = Pick<ContractRouterClient<TenantContract>['reports'], 'export'>;

export interface ReportsRuntimeOptions {
  /** The i18n language last seen. */
  language(): string | null;
  /** Asks for the user of the provider, and for nobody after them (`askFor`). */
  ask: Ask;
}

export function createReportsRuntime(
  reports: ReportsApi,
  { language, ask }: ReportsRuntimeOptions,
): ReportsRuntime {
  return {
    async exportPage({ pageId, vars, format }) {
      const lang = language();
      const timeZone = browserTimeZone();
      try {
        const answer = await ask(() =>
          reports.export({
            pageId,
            vars,
            format,
            ...(lang ? { lang } : {}),
            ...(timeZone ? { timeZone } : {}),
            commandId: newId(),
          }),
        );
        return { outputId: answer.outputId };
      } catch (error) {
        throw toDataError(error);
      }
    },
  };
}
