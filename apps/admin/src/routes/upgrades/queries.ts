// The queries of the upgrade screens (`upgrades.*` and the template reads of the staff API).
import { queryOptions } from '@tanstack/react-query';
import { api } from '../../api';

export const candidatesQuery = (templateId: string, version: number) =>
  queryOptions({
    queryKey: ['upgrades', 'candidates', templateId, version],
    queryFn: () => api.upgrades.candidates({ templateId, version }),
  });
