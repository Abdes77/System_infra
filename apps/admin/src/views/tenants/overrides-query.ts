// The query of `overrides.get`, shared by the plan and billing tabs; every change of either tab
// invalidates the `tenants` queries, which this key is under.
import { queryOptions } from '@tanstack/react-query';
import { api } from '../../api';

export const overridesQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ['tenants', 'overrides', tenantId],
    queryFn: () => api.overrides.get({ tenantId }),
  });
