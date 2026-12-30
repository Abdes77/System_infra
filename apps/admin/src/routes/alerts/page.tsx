// `/alerts?state=&severity=&id=`: what on the platform needs attention, and the isolation check
// (QU19.1). Needs `fleet.read`; acknowledging and running the check need `alerts.manage`. This file
// holds the queries, the changes and the address; `alerts-view.tsx` draws what it is handed. The
// pattern of the pages of this track: `StaffPage` asks for the permission, and the part that asks
// the staff API stands under it, so a role without the permission causes no call.
import type { AlertEntry } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { customerOf } from '../../views/care/billing-alert';
import { overviewQuery } from '../../views/care/nav';
import { type AlertsSearch, validateAlertsSearch } from '../../views/care/routes';
import { conflictReason, issueText, StaffPage, useMay } from '../../views/page-parts';
import { useSameStaff } from '../../views/same-staff';
import { Toast, type ToastMessage } from '../operations/toast';
import { type AlertPlace, AlertsView, useCheckText } from './alerts-view';
import {
  ALERTS_KEY,
  alertByIdQuery,
  alertsQuery,
  CHECKS_KEY,
  checksQuery,
  useCustomerNames,
  useStaffName,
} from './queries';

export function AlertsPage() {
  const { t } = useTranslation('admin');
  return (
    <div data-care-page="care-page:alerts">
      <StaffPage title={t('alerts.title')} intro={t('alerts.intro')} permission="fleet.read">
        <Alerts />
      </StaffPage>
    </div>
  );
}

/** The place that settles an alert: by its rule, for a rule this page does not know by its subject. */
function placeOf(alert: AlertEntry): { kind: AlertPlace['kind']; href: string } | null {
  const { rule, subjectKind, subjectId, params } = alert;
  if (rule === 'worker_down' || rule === 'jobs_failing') {
    return { kind: 'operations', href: '/operations' };
  }
  if (rule === 'credits_pending') {
    return { kind: 'credits', href: `/credits/${encodeURIComponent(String(params.month ?? ''))}` };
  }
  if (rule === 'isolation_defect') return { kind: 'isolation', href: '#isolation-checks' };
  // The server writes `none` for an id it does not know: no place has that name.
  if (subjectId === null || subjectId === '' || subjectId === 'none') return null;
  const id = encodeURIComponent(subjectId);
  if (subjectKind === 'tenant') return { kind: 'customer', href: `/tenants/${id}?tab=health` };
  if (subjectKind === 'rollout') return { kind: 'waves', href: `/upgrades/waves/${id}` };
  return null;
}

function Alerts() {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();
  // The router hands on what the route's `validateSearch` dropped, so it is dropped here once more.
  const search = validateAlertsSearch(useSearch({ strict: false }));
  const openId = search.id ?? null;
  const filter = { state: search.state ?? 'open', severity: search.severity ?? null } as const;
  const mayManage = useMay('alerts.manage');
  const may = {
    customer: useMay('tenants.read'),
    waves: useMay('upgrades.run'),
    operations: useMay('jobs.read'),
    credits: useMay('credits.read'),
    isolation: true,
  };

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const counter = useRef(0);
  const say = (kind: ToastMessage['kind'], text: string) => {
    counter.current += 1;
    setToast({ id: counter.current, kind, text });
  };
  const said = useCallback(() => setToast(null), []);

  const list = useInfiniteQuery(alertsQuery(filter));
  // Two pages read one after the other can both hold an alert that was seen again in between.
  const listed = [
    ...new Map(list.data?.pages.flatMap((page) => page.items).map((a) => [a.id, a])).values(),
  ];
  const openInList = listed.find((alert) => alert.id === openId);

  // The alert of the address that the list does not hold (yet) is looked for by itself.
  const one = useQuery({
    ...alertByIdQuery(openId ?? ''),
    enabled: openId !== null && list.data !== undefined && !openInList,
  });
  // An open alert that leaves the list (it was resolved) stays drawn while it is looked for.
  const last = useRef<AlertEntry | undefined>(undefined);
  useEffect(() => {
    if (openInList) last.current = openInList;
  });
  const kept = last.current?.id === openId ? last.current : undefined;
  const beside =
    openId === null || openInList || !list.data ? null : one.data === undefined ? kept : one.data;
  const alerts = beside ? [beside, ...listed] : listed;

  const opened = openInList ?? beside;
  const customerOfOpen = opened ? customerOf(opened) : null;
  const nameOf = useCustomerNames(
    alerts.some((alert) => customerOf(alert) !== null),
    customerOfOpen,
  );
  const staffName = useStaffName(alerts.map((alert) => alert.acknowledgedBy));

  const checks = useQuery(checksQuery());

  /** The number beside the menu entry; nothing on the page waits for it. */
  const recount = () =>
    void client.invalidateQueries({ queryKey: overviewQuery().queryKey, exact: true });

  const [asking, setAsking] = useState(false);
  const sameStaff = useSameStaff(asking);
  const acknowledging = useRef(false);
  const acknowledge = useMutation({
    mutationFn: async (id: string) => {
      await sameStaff();
      return api.alerts.acknowledge({ id });
    },
    onSuccess: () => say('ok', t('alerts.acknowledged')),
    onError: (error) => say('error', t(issueText('alerts', error).problem ?? [])),
    // Until the list is read again the row still offers its button: a click there sends nothing.
    onSettled: () => {
      recount();
      return client.invalidateQueries({ queryKey: ALERTS_KEY }).finally(() => {
        acknowledging.current = false;
      });
    },
  });

  const found = useCheckText();
  const run = useMutation({
    mutationFn: async () => {
      await sameStaff();
      return api.isolation.run();
    },
    onSuccess: (check) => {
      setAsking(false);
      say(
        check.ok ? 'ok' : 'error',
        t(check.ok ? 'alerts.check.ranWell' : 'alerts.check.ranBadly', { found: found(check) }),
      );
    },
    // A check that found a defect has raised its alert.
    onSettled: () => {
      recount();
      return Promise.all([
        client.invalidateQueries({ queryKey: CHECKS_KEY }),
        client.invalidateQueries({ queryKey: ALERTS_KEY }),
      ]);
    },
  });
  const runProblem =
    run.error === null
      ? undefined
      : conflictReason(run.error) === null
        ? t('alerts.check.failed')
        : t(issueText('alerts', run.error).problem ?? []);

  const go = (next: AlertsSearch) =>
    void navigate({ to: '/alerts', search: next, replace: true, resetScroll: false });
  const filters: AlertsSearch = {
    ...(search.state ? { state: search.state } : {}),
    ...(search.severity ? { severity: search.severity } : {}),
  };

  return (
    <>
      <AlertsView
        filter={filter}
        onFilter={({ state, severity }) =>
          // Another list: the alert that was open belongs to the one before.
          go({ ...(state === 'open' ? {} : { state }), ...(severity ? { severity } : {}) })
        }
        list={{
          data: list.data
            ? alerts.map((alert) => {
                const customer = customerOf(alert);
                const place = placeOf(alert);
                return {
                  alert,
                  customer: customer === null ? null : nameOf(customer),
                  acknowledgedBy:
                    alert.acknowledgedBy === null ? null : staffName(alert.acknowledgedBy),
                  place: place && { kind: place.kind, href: may[place.kind] ? place.href : null },
                };
              })
            : undefined,
          error: list.error,
          isError: list.isError,
          refetch: list.refetch,
          // A page that could not be added is said at its button.
          staleSince: list.isRefetchError ? list.dataUpdatedAt : null,
        }}
        more={
          list.hasNextPage
            ? {
                busy: list.isFetchingNextPage,
                failed: list.isFetchNextPageError,
                onLoad: () => void list.fetchNextPage(),
              }
            : null
        }
        openId={openId}
        onOpen={(id) => go({ ...filters, ...(id ? { id } : {}) })}
        linked={
          !one.isEnabled
            ? null
            : one.isPending
              ? beside
                ? null
                : 'looking'
              : one.data === null
                ? 'missing'
                : one.data === undefined
                  ? 'failed'
                  : null
        }
        onLookAgain={() => void one.refetch()}
        mayManage={mayManage}
        acknowledging={acknowledge.isPending}
        onAcknowledge={(id) => {
          if (acknowledging.current) return;
          acknowledging.current = true;
          acknowledge.mutate(id);
        }}
        checks={{
          data: checks.data?.items,
          error: checks.error,
          isError: checks.isError,
          refetch: checks.refetch,
          staleSince: checks.isRefetchError ? checks.dataUpdatedAt : null,
        }}
        run={{
          asking,
          busy: run.isPending,
          problem: runProblem,
          onAsk: () => {
            run.reset();
            setAsking(true);
          },
          onClose: () => setAsking(false),
          onRun: () => run.mutate(),
        }}
        onNavigate={(href) => router.history.push(href)}
      />
      <Toast toast={toast} onDone={said} />
    </>
  );
}
