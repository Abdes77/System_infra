// Query keys: `['records', tenantId, typeId, kind, query]`. The tenant and the type come first so
// that one prefix reaches every cached query of a type, and a tenant switch never reads the
// previous tenant's entries.
import type { InboxLeadFilter, RecordsQuery, TotalsQuery } from '@erp/blocks';

export const ME_KEY = ['me'] as const;

export const typeKey = (tenantId: string, typeId: string) => ['records', tenantId, typeId] as const;

export const listKey = (tenantId: string, q: RecordsQuery) =>
  [
    ...typeKey(tenantId, q.typeId),
    'list',
    { filter: q.filter ?? null, sort: q.sort ?? null, limit: q.limit ?? null },
  ] as const;

export const listPrefix = (tenantId: string, typeId: string) =>
  [...typeKey(tenantId, typeId), 'list'] as const;

export const recordKey = (tenantId: string, typeId: string, id: string) =>
  [...typeKey(tenantId, typeId), 'record', id] as const;

export const recordPrefix = (tenantId: string, typeId: string) =>
  [...typeKey(tenantId, typeId), 'record'] as const;

export const totalsKey = (tenantId: string, q: TotalsQuery) =>
  [
    ...typeKey(tenantId, q.typeId),
    'totals',
    {
      filter: q.filter ?? null,
      groupBy: q.groupBy ?? null,
      // Only a two-level total carries `thenBy`, so a one-level total keeps the key it had.
      ...(q.thenBy ? { thenBy: q.thenBy } : {}),
      measures: q.measures,
      // Only a converted total carries `convert`, so a total without it keeps the key it had.
      ...(q.convert ? { convert: q.convert } : {}),
    },
  ] as const;

export const labelsKey = (tenantId: string, typeId: string, ids: readonly string[]) =>
  [...typeKey(tenantId, typeId), 'labels', [...new Set(ids)].sort()] as const;

// People (`people.list`): `['people', tenantId, ...]`, so a tenant switch never reads the
// previous tenant's names.
export const peopleKey = (tenantId: string) => ['people', tenantId] as const;

export const peopleSearchKey = (tenantId: string, query: string) =>
  [...peopleKey(tenantId), 'search', query] as const;

export const peopleNamesKey = (tenantId: string, ids: readonly string[]) =>
  [...peopleKey(tenantId), 'names', [...new Set(ids)].sort()] as const;

/** The name of one user id as `people.list` gave it, or null when they are not a member. */
export const personKey = (tenantId: string, id: string) =>
  [...peopleKey(tenantId), 'person', id] as const;

// A record's timeline (`comments.list`): `['timeline', tenantId, typeId, recordId, limit]`. Not
// under `records`, so the device copy never stores it.
export const timelinePrefix = (tenantId: string) => ['timeline', tenantId] as const;

export const timelineRecordKey = (tenantId: string, typeId: string, recordId: string | null) =>
  [...timelinePrefix(tenantId), typeId, recordId] as const;

export const timelineKey = (
  tenantId: string,
  typeId: string,
  recordId: string | null,
  limit: number,
) => [...timelineRecordKey(tenantId, typeId, recordId), limit] as const;

// The inbox (`inbox.*`) and the meetings (`schedule.*`): `['inbox', tenantId, ...]` and
// `['meetings', tenantId, ...]`. Not under `records`, so the device copy never stores customers'
// messages; the tenant is the second part, so the feed's `all` and `reset` reach them.
export const inboxPrefix = (tenantId: string) => ['inbox', tenantId] as const;

/** The list of leads under one filter; its three entries are those of `inbox/pages.ts`. */
export const inboxLeadsKey = (tenantId: string, filter: InboxLeadFilter) =>
  [...inboxPrefix(tenantId), 'leads', filter] as const;

/** The messages of a lead; its three entries are those of `inbox/pages.ts`. */
export const inboxTimelineKey = (tenantId: string, leadId: string) =>
  [...inboxPrefix(tenantId), 'timeline', leadId] as const;

/** What is read beside a lead's messages: its record (`row`) and its conversations. */
export const inboxLeadKey = (tenantId: string, leadId: string) =>
  [...inboxPrefix(tenantId), 'lead', leadId] as const;

/** The reply options of every conversation; the conversation's id follows. */
export const inboxReplyKey = (tenantId: string) => [...inboxPrefix(tenantId), 'reply'] as const;

export const meetingsPrefix = (tenantId: string) => ['meetings', tenantId] as const;

/** The coming meetings, as this member may see them. */
export const meetingsUpcomingKey = (tenantId: string, userId: string) =>
  [...meetingsPrefix(tenantId), 'upcoming', userId] as const;

/** The spans of free times that are loaded. */
export const meetingsFreeKey = (tenantId: string, userId: string) =>
  [...meetingsPrefix(tenantId), 'free', userId] as const;

/** Every booking read by itself; the booking's id follows. */
export const meetingsBookingKey = (tenantId: string, userId: string) =>
  [...meetingsPrefix(tenantId), 'booking', userId] as const;

// Printing (`print.*`): `['print', tenantId, ...]`, so a tenant switch never reads the previous
// tenant's templates, previews or files.
export const printKey = (tenantId: string) => ['print', tenantId] as const;

export const printTemplatesKey = (tenantId: string, typeId: string) =>
  [...printKey(tenantId), 'templates', typeId] as const;

export const printPreviewKey = (
  tenantId: string,
  input: { pageId: string; recordId: string; lang: string | null; timeZone: string },
) => [...printKey(tenantId), 'preview', input] as const;

export const printEmailKey = (
  tenantId: string,
  input: { pageId: string; recordId: string | null },
) => [...printKey(tenantId), 'email', input] as const;

export const printOutputKey = (tenantId: string, outputId: string) =>
  [...printKey(tenantId), 'output', outputId] as const;

// Formulas (`formulas.plans`, `records.computed`): `['formulas', tenantId, ...]`. Not under
// `records`, so the device copy never stores them. The plans carry the configuration version they
// were loaded for, so a new version loads them again.
export const formulasKey = (tenantId: string) => ['formulas', tenantId] as const;

export const plansKey = (tenantId: string, configVersion: number) =>
  [...formulasKey(tenantId), 'plans', configVersion] as const;

export const computedKey = (tenantId: string, typeId: string, ids: readonly string[]) =>
  [...formulasKey(tenantId), 'computed', typeId, [...new Set(ids)].sort()] as const;

// Money (`money.context`, `money.rates.table`): `['money', tenantId, ...]`. Not under `records`, so
// the device copy never stores them; one prefix reaches both, for the invalidation by a `money.*`
// change.
export const moneyKey = (tenantId: string) => ['money', tenantId] as const;

export const moneyContextKey = (tenantId: string) => [...moneyKey(tenantId), 'context'] as const;

export const moneyRatesKey = (tenantId: string) =>
  [...moneyKey(tenantId), 'rates', 'table'] as const;

// A data source's rows (`dataSources.rows`): `['dataSources', tenantId, dataSourceId, params]`,
// so a tenant switch never reads the previous tenant's rows. Not under `records`: the device copy
// never stores them, and the change feed leaves them out (each new read may cost an outside call).
export const DATA_SOURCES_KEY = 'dataSources';

/** The params are part of the key with their names sorted, and null for an undefined one. */
export const dataSourceKey = (
  tenantId: string,
  dataSourceId: string,
  params: Readonly<Record<string, string | number | boolean | null | undefined>>,
) =>
  [
    DATA_SOURCES_KEY,
    tenantId,
    dataSourceId,
    Object.fromEntries(
      Object.keys(params)
        .sort()
        .map((name) => [name, params[name] ?? null]),
    ),
  ] as const;
