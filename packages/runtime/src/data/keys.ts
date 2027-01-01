// Query keys: `['records', tenantId, typeId, kind, query]`. The tenant and the type come first so
// that one prefix reaches every cached query of a type, and a tenant switch never reads the
// previous tenant's entries.
import type { ModuleRowsQuery, RecordsQuery, TotalsQuery } from '@erp/blocks';
import type { QueryKey } from '@tanstack/react-query';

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

/**
 * The history of one record (`records.history`, an infinite query). Under the type's key, so a
 * save, the change feed or a re-read of the type refreshes it; its sixth member keeps it out of
 * the device copy, which stores keys of five only (`shapeOf` of `device/persist.ts`).
 */
export const historyKey = (tenantId: string, typeId: string, id: string) =>
  [...typeKey(tenantId, typeId), 'history', id, 'pages'] as const;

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

// The org units (`org.unitsList`): one entry per tenant, so a tenant switch never reads the
// previous tenant's units. Not under `records`, so the device copy never stores them.
export const orgUnitsKey = (tenantId: string) => ['orgUnits', tenantId] as const;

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

// The keys of the inbox, of the meetings and of the modules' settings are read only by their own
// chunks, so they stand there; a file of the shell must not use them.
export * from './inbox/keys.ts';
export * from './meetings/keys.ts';
export * from './module-settings/keys.ts';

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
  input: { pageId: string; recordId: string | null; lang: string | null; timeZone: string },
) => [...printKey(tenantId), 'email', input] as const;

export const printOutputKey = (tenantId: string, outputId: string) =>
  [...printKey(tenantId), 'output', outputId] as const;

// Formulas (`formulas.plans`, `records.computed`): `['formulas', tenantId, ...]`. Not under
// `records`, so the device copy never stores them. The plans carry the configuration version they
// were loaded for, so a new version loads them again.
export const formulasKey = (tenantId: string) => ['formulas', tenantId] as const;

export const plansKey = (tenantId: string, configVersion: number) =>
  [...formulasKey(tenantId), 'plans', configVersion] as const;

/** The entry of a hook that asks the plans of no type; nothing ever fills it. */
export const PLANS_NOT_ASKED_KEY = ['formulas.none'] as const;

/** The computed values of every record type. */
export const computedPrefix = (tenantId: string) => [...formulasKey(tenantId), 'computed'] as const;

export const computedKey = (tenantId: string, typeId: string, ids: readonly string[]) =>
  [...computedPrefix(tenantId), typeId, [...new Set(ids)].sort()] as const;

// Money (`money.context`, `money.rates.table`): `['money', tenantId, ...]`. Not under `records`, so
// the device copy never stores them; one prefix reaches both, for the invalidation by a `money.*`
// change.
export const moneyKey = (tenantId: string) => ['money', tenantId] as const;

export const moneyContextKey = (tenantId: string) => [...moneyKey(tenantId), 'context'] as const;

export const moneyRatesKey = (tenantId: string) =>
  [...moneyKey(tenantId), 'rates', 'table'] as const;

// Invoices (`invoicing.*`, `finance.tax.codes.list`): `['invoicing', tenantId, ...]`. Not under
// `records`, so the device copy never stores them; the feed's "everything" reaches them.
export const invoicingKey = (tenantId: string) => ['invoicing', tenantId] as const;

export const calculationPrefix = (tenantId: string) =>
  [...invoicingKey(tenantId), 'calculation'] as const;

export const calculationKey = (tenantId: string, documentId: string) =>
  [...calculationPrefix(tenantId), documentId] as const;

export const paymentsPrefix = (tenantId: string) =>
  [...invoicingKey(tenantId), 'payments'] as const;

export const paymentsKey = (tenantId: string, documentId: string) =>
  [...paymentsPrefix(tenantId), documentId] as const;

export const taxCodesKey = (tenantId: string, legalEntityId: string, day: string | null) =>
  [...invoicingKey(tenantId), 'taxCodes', legalEntityId, day] as const;

export const invoicingSettingsKey = (tenantId: string, legalEntityId: string) =>
  [...invoicingKey(tenantId), 'settings', legalEntityId] as const;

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

// What a view of a module answered (`views.*`): `['modules', tenantId, view, params, filter, sort,
// pageSize]`, so one prefix reaches every answer of a view, and a tenant switch never reads the
// previous tenant's. Not under `records`: the device copy never stores them. The user is not in it:
// the client is emptied for the next one (`followOwner`).
export const modulesKey = (tenantId: string) => ['modules', tenantId] as const;

export const moduleViewKey = (tenantId: string, view: string) =>
  [...modulesKey(tenantId), view] as const;

/**
 * Equal questions have equal keys: a param that is null is one left out, as to the server, and no
 * sort is an empty one. The order of the names inside does not count (`hashKey`).
 */
export const moduleQueryKey = (tenantId: string, q: ModuleRowsQuery) =>
  [
    ...moduleViewKey(tenantId, q.view),
    Object.fromEntries(Object.entries(q.params ?? {}).filter(([, value]) => value != null)),
    q.filter ?? null,
    q.sort?.length ? q.sort : null,
    q.pageSize ?? null,
  ] as const;

/**
 * The entry of every hook that asks no view (none given, not known yet, not for this person, of the
 * other kind); nothing ever fills it. On the key of the view it would share the entry of a block
 * that may ask, and that block would be read again with the options of this one.
 */
export const MODULE_NOT_ASKED_KEY = ['modules.none'] as const;

// The imports a user started here (`import-jobs.ts`): `['importJobs', tenantId, userId, typeId]`.
// The user is part of the key, because an import is its starter's alone and its row errors quote
// cells. Not under `records`: the device copy never stores them, and no read of a type reaches them.
export const IMPORT_JOBS_KEY = 'importJobs';

export const importJobsPrefix = (tenantId: string, userId: string) =>
  [IMPORT_JOBS_KEY, tenantId, userId] as const;

export const importJobKey = (tenantId: string, userId: string, typeId: string) =>
  [...importJobsPrefix(tenantId, userId), typeId] as const;

// ---------- what belongs together ----------

/** The search box of the app shell: `['records.search', term]`, hits of every type. */
const SEARCH_KEY = 'records.search';

/** The record type a key reads, under any of the roots that read one. */
function typeIdOf([root, , a, b]: QueryKey): unknown {
  if (root === 'records' || root === 'timeline') return a;
  return root === 'formulas' && a === 'computed' ? b : undefined;
}

/** The document whose figures or payments a key reads. */
const documentIdOf = ([root, , kind, id]: QueryKey): unknown =>
  root === 'invoicing' && (kind === 'calculation' || kind === 'payments') ? id : undefined;

/**
 * Which other keys may hold the same thing as `key`, once the server refused it: every read of the
 * same record type (lists, records, totals, labels, timelines, computed values), the hits of the
 * search, and the printed views, figures and payments of a refused record; the figures and payments
 * of one document for either of the two; the names of people for one read of people.
 * Null when `key` stands alone.
 */
export function sameSubject(key: QueryKey): ((other: QueryKey) => boolean) | null {
  const [root, tenantId, , kind, id] = key;
  if (root === SEARCH_KEY) return ([other]) => other === SEARCH_KEY;
  if (root === 'people') return (other) => other[0] === root && other[1] === tenantId;
  if (root === 'invoicing') {
    const documentId = documentIdOf(key);
    return documentId === undefined
      ? null
      : (other) => other[1] === tenantId && documentIdOf(other) === documentId;
  }
  const typeId = typeIdOf(key);
  if (typeId === undefined) return null;
  const recordId = root === 'records' && kind === 'record' ? id : undefined;
  return (other) => {
    if (other[0] === SEARCH_KEY) return true;
    if (other[1] !== tenantId) return false;
    if (other[0] === 'print') {
      const input = other[3] as { recordId?: unknown } | undefined;
      return recordId !== undefined && input?.recordId === recordId;
    }
    if (other[0] === 'invoicing') return recordId !== undefined && documentIdOf(other) === recordId;
    return typeIdOf(other) === typeId;
  };
}
