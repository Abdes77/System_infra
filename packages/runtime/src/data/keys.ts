// Query keys: `['records', tenantId, typeId, kind, query]`. The tenant and the type come first so
// that one prefix reaches every cached query of a type, and a tenant switch never reads the
// previous tenant's entries.
import type { RecordsQuery, TotalsQuery } from '@erp/blocks';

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
    { filter: q.filter ?? null, groupBy: q.groupBy ?? null, measures: q.measures },
  ] as const;

export const labelsKey = (tenantId: string, typeId: string, ids: readonly string[]) =>
  [...typeKey(tenantId, typeId), 'labels', [...new Set(ids)].sort()] as const;
