// The queries of the Email page (`emailOps.*` of the staff API).
import { queryOptions } from '@tanstack/react-query';
import { api } from '../../api';

export type EmailDomainStatus = 'pending' | 'verified' | 'failed';

export const emailDomainsQuery = (
  status: EmailDomainStatus | undefined,
  cursor: string | undefined,
) =>
  queryOptions({
    queryKey: ['email', 'domains', status ?? null, cursor ?? null],
    queryFn: () =>
      api.emailOps.domains({
        ...(status ? { status } : {}),
        ...(cursor ? { cursor } : {}),
      }),
  });

export const pausedTenantsQuery = () =>
  queryOptions({ queryKey: ['email', 'paused'], queryFn: () => api.emailOps.paused() });
