// The queries of `/alerts` (`alerts.*` and `isolation.*` of the staff API) and the names it shows:
// of customers for roles with `tenants.read`, of staff for roles with `staff.manage`.
import type { AlertEntry } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  infiniteQueryOptions,
  queryOptions,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api, meQuery, staffUsersQuery, tenantQuery } from '../../api';
import { useMay } from '../../views/page-parts';
import type { AlertItem, AlertsFilter } from './alerts-view';

/** Both lists are read again this often, not while the window is hidden. */
export const ALERTS_REFRESH_MS = 60_000;
export const ALERTS_PAGE = 50;
export const CHECKS_SHOWN = 10;
/** The alert of a link is looked for on at most this many pages of 100. */
const LOOK_PAGES = 5;
const LOOK_PAGE = 100;

export const ALERTS_KEY = ['alerts'];
export const CHECKS_KEY = ['isolation', 'checks'];

export const alertsQuery = ({ state, severity }: AlertsFilter) =>
  infiniteQueryOptions({
    queryKey: [...ALERTS_KEY, 'list', state, severity],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.alerts.list({
        state,
        ...(severity ? { severity } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
        limit: ALERTS_PAGE,
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: ALERTS_REFRESH_MS,
  });

/** One alert by its id, looked for in the open alerts, then in all; null when it is not found. */
export const alertByIdQuery = (id: string) =>
  queryOptions({
    queryKey: [...ALERTS_KEY, 'one', id],
    queryFn: async (): Promise<AlertEntry | null> => {
      let read = 0;
      for (const state of ['open', 'all'] as const) {
        let cursor: string | null = null;
        do {
          if (read === LOOK_PAGES) return null;
          const page: Awaited<ReturnType<typeof api.alerts.list>> = await api.alerts.list({
            state,
            limit: LOOK_PAGE,
            ...(cursor ? { cursor } : {}),
          });
          read += 1;
          const found = page.items.find((alert) => alert.id === id);
          if (found) return found;
          cursor = page.nextCursor;
        } while (cursor);
      }
      return null;
    },
    // An alert that is still open can change, as those of the list; the others stay as they are.
    refetchInterval: (query) =>
      query.state.data && !query.state.data.resolvedAt ? ALERTS_REFRESH_MS : false,
  });

export const checksQuery = () =>
  queryOptions({
    queryKey: CHECKS_KEY,
    queryFn: () => api.isolation.checks({ limit: CHECKS_SHOWN }),
    // So the result of a check that somebody else started comes by itself.
    refetchInterval: ALERTS_REFRESH_MS,
  });

/** The customers in trouble, read once: the one rule about customers raises its alerts for these. */
const badCustomersQuery = () =>
  queryOptions({
    queryKey: ['tenants', 'names', 'bad'],
    queryFn: () => api.tenants.list({ health: 'bad', limit: 100 }),
    staleTime: Number.POSITIVE_INFINITY,
  });

/**
 * The names of the customers the alerts are about; null for one that is not known. `opened` is the
 * customer of the alert that is open: a name that is still missing is then asked for (a resolved
 * alert is about a customer who is no longer in trouble). Without `tenants.read` nothing is asked.
 */
export function useCustomerNames(any: boolean, opened: string | null) {
  const client = useQueryClient();
  const may = useMay('tenants.read');
  const bad = useQuery({ ...badCustomersQuery(), enabled: may && any });
  const listed = (id: string) => bad.data?.tenants.find((tenant) => tenant.id === id)?.name;
  const one = useQuery({
    ...tenantQuery(opened ?? ''),
    enabled: may && opened !== null && !bad.isPending && listed(opened) === undefined,
  });
  return (id: string): string | null =>
    listed(id) ??
    (one.data?.id === id ? one.data.name : undefined) ??
    client.getQueryData(tenantQuery(id).queryKey)?.name ??
    null;
}

/**
 * How a staff member is named on the pages of this track (QU19.1): "you" for the reader, the name
 * for a reader with `staff.manage`, else "a colleague". `ids` are those the page shows; the staff
 * list is read only when one of them is somebody else.
 */
export function useStaffName(ids: readonly (string | null)[]) {
  const { t } = useTranslation('admin');
  const me = useQuery(meQuery()).data?.staffId;
  const others = me !== undefined && ids.some((id) => id !== null && id !== me);
  const users = useQuery({ ...staffUsersQuery(), enabled: useMay('staff.manage') && others });
  return (id: string): string =>
    id === me
      ? t('alerts.who.you')
      : (users.data?.users.find((user) => user.staffId === id)?.name ?? t('alerts.who.colleague'));
}

/**
 * Who closed an alert by hand, and the note, as far as `alerts.list` brought it; null for an open
 * alert and without `closedBy`. Nothing is asked for it: the name comes with the alert.
 */
export function useClosedBy() {
  const { t } = useTranslation('admin');
  const me = useQuery(meQuery()).data?.staffId;
  return ({ resolvedAt, closedBy }: AlertEntry): AlertItem['closedBy'] =>
    resolvedAt === null || closedBy === undefined
      ? null
      : {
          who:
            closedBy.staffId === me ? t('alerts.who.you') : (closedBy.name ?? t('alerts.who.gone')),
          note: closedBy.note,
        };
}
