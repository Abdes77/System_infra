// `reporting.status` (docs/design/part-32.md 4, "Staff", track TS9C): for each tenant database of
// `platform.databases`, whether this staff process has a reporting copy set for it, whether reads
// may use it now, how far it is behind and why it is not used. The state is `reportingState` of
// `@erp/db` as this process sees it: it needs the reporting URL and the `erp_client` URL of the
// database in the staff process, and says `not_configured` or `error` without them. The lag is
// judged by this process's own `REPORTING_MAX_LAG_SECONDS`, so it must be the client API's value for
// `usable` to tell what the client API does. No tenant is read, and no URL, host or error text is
// in the answer.
import { type ReportingState, reportingState } from '@erp/db';
import { platformDatabaseIds } from '../lifecycle/parts-tick.ts';
import { impl } from './base.ts';

const entry = (id: string, state: ReportingState) => ({
  id,
  configured: state.reason !== 'not_configured',
  usable: state.usable,
  lagSeconds: state.lagSeconds,
  // Without a lag the copy's state is not known and `asOf` is only the time of the check.
  asOf: state.lagSeconds === null ? null : state.asOf.toISOString(),
  reason: state.reason ?? null,
});

export const reportingStatus = impl.reporting.status.handler(async () => {
  const ids = await platformDatabaseIds();
  const ordered = [...ids.filter((id) => id === 'main'), ...ids.filter((id) => id !== 'main')];
  // Asked all at once: `reportingState` never rejects and answers within 2 s.
  return {
    databases: await Promise.all(ordered.map(async (id) => entry(id, await reportingState(id)))),
  };
});
