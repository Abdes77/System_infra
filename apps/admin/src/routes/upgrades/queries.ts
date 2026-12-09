// The queries of the upgrade screens (`upgrades.*` and the template reads of the staff API).
import { queryOptions } from '@tanstack/react-query';
import { api } from '../../api';

export const candidatesQuery = (templateId: string, version: number) =>
  queryOptions({
    queryKey: ['upgrades', 'candidates', templateId, version],
    queryFn: () => api.upgrades.candidates({ templateId, version }),
  });

/** The change list of one tenant for one target version (read only; nothing is written by looking). */
export const planQuery = (tenantId: string, templateId: string, version: number) =>
  queryOptions({
    queryKey: ['upgrades', 'plan', tenantId, templateId, version],
    queryFn: async () => {
      const answer = await api.upgrades.plan({
        tenantIds: [tenantId],
        target: { templateId, version },
      });
      return answer.results[0] ?? null;
    },
    // What staff reviewed is what they apply: the screen does not replace it under their hands.
    staleTime: Number.POSITIVE_INFINITY,
    // ...and a later visit asks again: a plan kept from an earlier visit could show values the
    // tenant or an upgrade has changed since, and staff would decide on what is no longer there.
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
