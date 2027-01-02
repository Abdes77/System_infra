// What `/alerts` draws: the tabs of open and closed alerts with a choice of severity, the alerts with
// the one that is open, and the isolation check with its last runs. Everything comes by props
// (QU19.20): this file and what it imports know neither the staff API nor the router, so that it
// can become the block `console.alerts`.
import type { AlertEntry, IsolationCheckEntry } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Badge, Button, cn, inAppHref, Tabs, TabsContent, TabsList, TabsTrigger } from '@erp/ui';
import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
import {
  BillingAlert,
  billingRule,
  closedByStaff,
  PRICE_RULE,
  paymentToSettle,
  priceAlertPlan,
} from '../../views/care/billing-alert';
import { ConfirmCare } from '../../views/care/confirm';
import { LoadMore, useKeepFocus } from '../../views/care/keep-focus';
import { EmptyBox, PageState } from '../../views/page-parts';
import { useFormat } from '../operations/format';

export type AlertsFilter = {
  state: 'open' | 'resolved' | 'all';
  severity: AlertEntry['severity'] | null;
};

/** Where an alert is settled; `href` is null for a reader who may not go there. */
export interface AlertPlace {
  kind: 'customer' | 'waves' | 'operations' | 'credits' | 'isolation' | 'plan';
  href: string | null;
}

export interface AlertItem {
  alert: AlertEntry;
  /** The name of the customer it is about; null when it is about none, or the name is not known. */
  customer: string | null;
  /** Who acknowledged it, in words; null when nobody has. */
  acknowledgedBy: string | null;
  /** Who closed it by hand, in words, and the note; null when that is not known. */
  closedBy: { who: string; note: string } | null;
  place: AlertPlace | null;
}

/** One read of the server: its states, and since when it could not be read again. */
export interface Read<T> {
  data: T | undefined;
  error: unknown;
  isError: boolean;
  refetch: () => unknown;
  /** The time (ms) of the answer that is shown when the newest read failed, else null. */
  staleSince: number | null;
}

export interface AlertsViewProps {
  filter: AlertsFilter;
  onFilter: (filter: AlertsFilter) => void;
  list: Read<readonly AlertItem[]>;
  /** Another page of the list; null when there is none. */
  more: { busy: boolean; failed: boolean; onLoad: () => void } | null;
  openId: string | null;
  onOpen: (id: string | null) => void;
  /** How the search for an open alert that the list does not hold stands. */
  linked: 'looking' | 'missing' | 'failed' | null;
  onLookAgain: () => void;
  mayManage: boolean;
  acknowledging: boolean;
  onAcknowledge: (id: string) => void;
  closing: {
    /** What the question is about, as it was when it was asked; stays while the question fades out. */
    item: Pick<AlertItem, 'alert' | 'customer'> | null;
    asking: boolean;
    /** It was closed here just now: until the list is read again the row still draws it open. */
    done: boolean;
    busy: boolean;
    /** The refusal of the note, and of the whole question. */
    noteProblem: string | undefined;
    problem: string | undefined;
    /** The refusal is final: the question can only be left. */
    over: boolean;
    /** The least and the most characters of the note. */
    min: number;
    max: number;
    onAsk: (item: AlertItem) => void;
    onClose: () => void;
    onSend: (note: string) => void;
  };
  checks: Read<readonly IsolationCheckEntry[]>;
  run: {
    asking: boolean;
    busy: boolean;
    problem: string | undefined;
    onAsk: () => void;
    onClose: () => void;
    onRun: () => void;
  };
  /** Opens an address of the app; other clicks on a link stay with the browser. */
  onNavigate: (href: string) => void;
}

const STATES = ['open', 'resolved', 'all'] as const;
const SEVERITIES = ['critical', 'warning', 'info'] as const;

/**
 * The rules whose words this page knows to be whole: their texts name what their params hold. An
 * alert of any other rule is shown with its code and its params too, so that nothing of it is lost.
 */
const KNOWN_RULES: ReadonlySet<string> = new Set([
  'tenant_bad',
  'worker_down',
  'jobs_failing',
  'isolation_defect',
  'credits_pending',
  'finder_canary_missing',
  'ads_wrong_account',
  'site_entries_stuck',
  'rollout_paused',
  'lifecycle_failed',
  'archive_refused',
  'partitions_short',
  'default_rows',
  'deletion_due',
  'signup_plan_unavailable',
  'billing_event_open',
  'billing_closed_charged',
  'billing_end_left',
  PRICE_RULE,
]);

/** Which staff permission a place needs; its name stands in the sentence for those without it. */
const NEEDS = {
  customer: 'tenants.read',
  waves: 'upgrades.run',
  operations: 'jobs.read',
  credits: 'credits.read',
  isolation: 'fleet.read',
  plan: 'tenants.read',
} as const satisfies Record<AlertPlace['kind'], string>;

export function AlertsView(props: AlertsViewProps) {
  const { t } = useTranslation('admin');
  const { filter, onFilter, list, more, openId, linked, mayManage, closing } = props;
  const filtered = filter.state !== 'open' || filter.severity !== null;
  // An alert that was opened by a click has the focus already; one of the address gets it. All that
  // were clicked count, not the last one: until the address has changed, the alert before is still
  // drawn open and must not take the focus back.
  const [clicked, setClicked] = useState<ReadonlySet<string>>(new Set());
  const rows = useRef<HTMLUListElement>(null);
  const keepFocus = useKeepFocus();
  return (
    <div {...keepFocus} className="flex min-w-0 flex-col gap-5">
      {mayManage ? null : (
        <p data-slot="read-only" className="m-0 text-sm text-muted-foreground">
          {t('alerts.readOnly', { permission: t('permissions.alerts.manage.label') })}
        </p>
      )}
      <Tabs
        value={filter.state}
        onValueChange={(value) => {
          const state = STATES.find((known) => known === value);
          if (state) onFilter({ ...filter, state });
        }}
        className="gap-5"
      >
        <TabsList aria-label={t('alerts.filter.state')} className="max-md:h-auto!">
          {STATES.map((state) => (
            <TabsTrigger key={state} value={state} className="px-4">
              {t(`alerts.state.${state}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        {/* One panel for the tab that is open: the list below it stays the same part of the page. */}
        <TabsContent value={filter.state} className="flex min-w-0 flex-col gap-5">
          <Pills
            label={t('alerts.filter.severity')}
            options={[
              { value: null, text: t('alerts.severity.any') },
              ...SEVERITIES.map((severity) => ({
                value: severity,
                text: t(`alerts.severity.${severity}`),
              })),
            ]}
            value={filter.severity}
            onChoose={(severity) => onFilter({ ...filter, severity })}
          />
          <Linked state={linked} onLookAgain={props.onLookAgain} />
          <PageState
            query={list}
            ownNotice
            loading={t('alerts.loading')}
            failed={t('alerts.failed')}
            empty={(items) =>
              items.length > 0
                ? null
                : filtered
                  ? {
                      title: t('alerts.empty.filtered'),
                      text: t('alerts.empty.filteredText'),
                      action: {
                        label: t('alerts.empty.showOpen'),
                        onSelect: () => onFilter({ state: 'open', severity: null }),
                      },
                    }
                  : { title: t('alerts.empty.open'), text: t('alerts.empty.openText') }
            }
          >
            {(items) => (
              <>
                <Stale read={list} />
                <div className="xl:overflow-hidden xl:rounded-xl xl:border xl:bg-card">
                  {/* Each value carries its label for a screen reader and on a narrow window. */}
                  <div
                    aria-hidden="true"
                    className={cn(
                      COLUMNS,
                      'hidden bg-background py-2.5 text-xs font-bold tracking-wider text-muted-foreground uppercase xl:grid',
                    )}
                  >
                    <span>{t('alerts.column.alert')}</span>
                    <span>{t('alerts.column.about')}</span>
                    <span>{t('alerts.column.seen')}</span>
                    <span>{t('alerts.column.state')}</span>
                  </div>
                  <ul
                    ref={rows}
                    aria-label={t('alerts.listLabel')}
                    className="m-0 flex list-none flex-col gap-3 p-0 xl:gap-0"
                  >
                    {items.map((item) => (
                      <AlertRow
                        key={item.alert.id}
                        item={item}
                        open={item.alert.id === openId}
                        takeFocus={item.alert.id === openId && !clicked.has(item.alert.id)}
                        onToggle={(open) => {
                          setClicked((before) => new Set(before).add(item.alert.id));
                          props.onOpen(open ? item.alert.id : null);
                        }}
                        mayManage={
                          mayManage && !(closing.done && closing.item?.alert.id === item.alert.id)
                        }
                        acknowledging={props.acknowledging}
                        onAcknowledge={() => props.onAcknowledge(item.alert.id)}
                        asked={closing.asking && closing.item?.alert.id === item.alert.id}
                        onAskClose={() => closing.onAsk(item)}
                        onNavigate={props.onNavigate}
                      />
                    ))}
                  </ul>
                </div>
              </>
            )}
          </PageState>
          <LoadMore
            more={list.data ? more : null}
            label={t('alerts.more')}
            failed={t('alerts.moreFailed')}
            rows={rows}
          />
        </TabsContent>
      </Tabs>
      <Checks checks={props.checks} run={props.run} mayManage={mayManage} />
      {/* Outside the list: reading that again, or failing to, takes no typed note away. */}
      {closing.item ? <CloseQuestion {...closing} item={closing.item} /> : null}
    </div>
  );
}

/** The question before an alert is closed by hand: what must be true by then, and the note. */
function CloseQuestion({
  item: { alert, customer },
  asking,
  busy,
  noteProblem,
  problem,
  over,
  min,
  max,
  onClose,
  onSend,
}: AlertsViewProps['closing'] & { item: Pick<AlertItem, 'alert' | 'customer'> }) {
  const { t } = useTranslation('admin');
  const about = useRef<HTMLSpanElement>(null);
  const payment = paymentToSettle(alert);
  useEffect(() => {
    // The button that was clicked can no longer be: the focus stays in the question.
    if (over) about.current?.closest<HTMLElement>('[role="dialog"]')?.focus();
  }, [over]);
  return (
    <ConfirmCare
      open={asking}
      onClose={onClose}
      title={t('alerts.close.title')}
      subject={
        <>
          <span ref={about} className="block font-semibold text-foreground wrap-anywhere">
            {customer === null ? alert.title : `${alert.title} (${customer})`}
          </span>
          {payment === null ? (
            <span className="block">{t('alerts.close.settled')}</span>
          ) : (
            <>
              <span data-slot="close-look" className="block text-foreground wrap-anywhere">
                {payment.subscription === null
                  ? t('alerts.close.lookUnknown')
                  : t('alerts.close.look', { subscription: payment.subscription })}
                {payment.mayStay ? ` ${t('alerts.close.mayStay')}` : ''}
              </span>
              <span data-slot="close-later" className="block">
                {t('alerts.close.later')}
              </span>
            </>
          )}
        </>
      }
      reason={{
        label: t('alerts.close.note'),
        min,
        max,
        hint: t('alerts.close.hint'),
        problem: noteProblem,
      }}
      confirm={t('alerts.close.confirm')}
      cancel={over ? t('common:close') : t('alerts.close.keep')}
      confirmDisabled={over}
      busy={busy}
      problem={problem}
      onConfirm={onSend}
    />
  );
}

/** A choice of one, as pills (board 19). */
function Pills<T extends string | null>({
  label,
  options,
  value,
  onChoose,
}: {
  label: string;
  options: readonly { value: T; text: string }[];
  value: T;
  onChoose: (value: T) => void;
}) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0">
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <Button
          key={option.text}
          type="button"
          variant={option.value === value ? 'default' : 'outline'}
          aria-pressed={option.value === value}
          className="rounded-full"
          onClick={() => onChoose(option.value)}
        >
          {option.text}
        </Button>
      ))}
    </fieldset>
  );
}

/** What is said about the alert of the address while the list does not hold it. */
function Linked({
  state,
  onLookAgain,
}: {
  state: AlertsViewProps['linked'];
  onLookAgain: () => void;
}) {
  const { t } = useTranslation('admin');
  return (
    <div
      data-slot="linked"
      className={cn('flex flex-wrap items-center gap-3', !state && 'sr-only')}
    >
      {/* The region stands before its text comes, so that the text is read out. */}
      <p role="status" className="m-0 text-sm">
        {state ? t(`alerts.linked.${state}`) : ''}
      </p>
      {state === 'failed' ? (
        <Button type="button" variant="outline" onClick={onLookAgain}>
          {t('pageParts.retry')}
        </Button>
      ) : null}
    </div>
  );
}

/** Says that the newest read failed and of when the shown answer is. */
function Stale({ read }: { read: Read<unknown> }) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  if (read.staleSince === null) return null;
  return (
    <div role="alert" data-slot="stale" className="flex flex-wrap items-center gap-3">
      <p className="m-0 text-sm">
        {t('alerts.stale', { time: when(new Date(read.staleSince).toISOString()) })}
      </p>
      <Button type="button" variant="outline" onClick={() => void read.refetch()}>
        {t('pageParts.retry')}
      </Button>
    </div>
  );
}

/** One line of cells in a wide window; below that each alert is a card. */
const COLUMNS =
  'gap-x-6 px-4 xl:grid xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)]';

/** The words wear the text colour, only the dot and the edge tell the severity by colour too. */
const SEVERITY_LOOK = {
  critical: { edge: 'border-destructive', dot: 'bg-destructive' },
  warning: { edge: 'border-foreground', dot: 'bg-foreground' },
  info: { edge: undefined, dot: 'bg-muted-foreground' },
} as const satisfies Record<AlertEntry['severity'], unknown>;

function SeverityBadge({ severity }: { severity: AlertEntry['severity'] }) {
  const { t } = useTranslation('admin');
  const look = SEVERITY_LOOK[severity];
  return (
    <Badge variant="outline" className={look.edge}>
      <span aria-hidden="true" className={cn('size-2 rounded-full', look.dot)} />
      {t(`alerts.severity.${severity}`)}
    </Badge>
  );
}

/** A cell of a row; its label is drawn in a card and only read out in the wide list. */
function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 text-sm break-words">
      <span className="text-[13px] text-muted-foreground xl:sr-only">{label}</span>
      {children}
    </div>
  );
}

function AlertRow({
  item: { alert, customer, acknowledgedBy, closedBy, place },
  open,
  takeFocus,
  onToggle,
  mayManage,
  acknowledging,
  onAcknowledge,
  asked,
  onAskClose,
  onNavigate,
}: {
  item: AlertItem;
  open: boolean;
  takeFocus: boolean;
  onToggle: (open: boolean) => void;
  mayManage: boolean;
  acknowledging: boolean;
  onAcknowledge: () => void;
  /** The question whether to close this alert is open. */
  asked: boolean;
  onAskClose: () => void;
  onNavigate: (href: string) => void;
}) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = `alert-${alert.id}`;
  const billing = billingRule(alert);
  const pricePlan = priceAlertPlan(alert);
  useEffect(() => {
    if (takeFocus) toggle.current?.focus();
  }, [takeFocus]);

  // A button goes away once the alert is acknowledged or resolved; the focus stays at the alert.
  const offered = open && mayManage && alert.resolvedAt === null;
  const toAcknowledge = offered && alert.acknowledgedAt === null;
  // The server alone says whether a person closes it.
  const toClose = offered && alert.resolvable === true;
  const keepFocus = useKeepFocus(() => toggle.current);
  const wasAsked = useRef(false);
  useEffect(() => {
    // The question gives the focus back to its button. When that is gone the alert itself has it.
    if (wasAsked.current && !asked && !toClose) toggle.current?.focus();
    wasAsked.current = asked;
  }, [asked, toClose]);

  return (
    <li
      {...keepFocus}
      data-alert={alert.id}
      data-severity={alert.severity}
      className="rounded-[14px] border bg-card xl:rounded-none xl:border-x-0 xl:border-b-0"
    >
      <div className={cn(COLUMNS, 'flex flex-col gap-y-3 py-3 xl:items-center')}>
        <button
          ref={toggle}
          type="button"
          aria-expanded={open}
          aria-controls={open ? panel : undefined}
          onClick={() => onToggle(!open)}
          className="flex min-h-11 w-full min-w-0 items-center gap-3 rounded-md text-start text-sm font-semibold outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <SeverityBadge severity={alert.severity} />
          <span className="min-w-0 flex-1 break-words">{alert.title}</span>
          <Chevron className={open ? 'rotate-180' : undefined} />
        </button>
        <Cell label={t('alerts.column.about')}>
          <span>
            {alert.subjectKind === 'tenant' && customer !== null
              ? customer
              : billing === 'billing_unprovisioned'
                ? t('alerts.about.signup')
                : billing === 'billing_unmatched'
                  ? t('alerts.about.payment')
                  : pricePlan !== null
                    ? t('alerts.about.plan', { plan: pricePlan })
                    : t(`alerts.about.${alert.subjectKind}`, { id: alert.subjectId ?? '' })}
          </span>
        </Cell>
        <Cell label={t('alerts.column.seen')}>
          <span>{t('alerts.lastSeen', { time: when(alert.lastSeenAt) })}</span>
          <span className="text-muted-foreground">
            {t('alerts.firstSeen', { time: when(alert.firstSeenAt) })}
          </span>
        </Cell>
        <Cell label={t('alerts.column.state')}>
          <span>
            {alert.resolvedAt === null
              ? t('alerts.isOpen')
              : t('alerts.resolvedAt', { time: when(alert.resolvedAt) })}
          </span>
          {alert.resolvedAt === null ? null : (
            <span data-slot="closed-by">
              {closedBy
                ? t('alerts.closedBy.person', { who: closedBy.who })
                : t(closedByStaff(alert) ? 'alerts.closedBy.staff' : 'alerts.closedBy.system')}
            </span>
          )}
          <span data-slot="acknowledged" className="text-muted-foreground">
            {alert.acknowledgedAt === null
              ? t('alerts.nobody')
              : t('alerts.acknowledgedBy', {
                  who: acknowledgedBy ?? t('alerts.who.colleague'),
                  time: when(alert.acknowledgedAt),
                })}
          </span>
        </Cell>
      </div>
      {open ? (
        <div id={panel} className="flex flex-col items-start gap-3 border-t px-4 py-4">
          {billing || alert.rule === PRICE_RULE ? (
            <BillingAlert alert={alert} />
          ) : (
            <p className="m-0 max-w-prose text-sm break-words whitespace-pre-line">{alert.body}</p>
          )}
          {billing || KNOWN_RULES.has(alert.rule) ? null : <Details alert={alert} />}
          {closedBy ? (
            <div data-slot="close-note" className="flex w-full min-w-0 flex-col gap-1 text-sm">
              <p className="m-0">{t('alerts.closedNote', { who: closedBy.who })}</p>
              <p
                dir="auto"
                className="m-0 max-w-prose rounded-md border bg-background p-3 whitespace-pre-wrap wrap-anywhere"
              >
                {closedBy.note}
              </p>
            </div>
          ) : null}
          {closedBy || closedByStaff(alert) ? (
            <p data-slot="closed-by-staff" className="m-0 max-w-prose text-sm wrap-anywhere">
              {t(closedBy ? 'alerts.closedInLog' : 'alerts.closedByStaff', {
                entry: `alert:${alert.id}`,
              })}
            </p>
          ) : null}
          {place ? <Place place={place} customer={customer} onNavigate={onNavigate} /> : null}
          {toAcknowledge || toClose ? (
            <>
              <div className="flex flex-wrap gap-2">
                {toAcknowledge ? (
                  <Button
                    type="button"
                    aria-disabled={acknowledging || undefined}
                    aria-busy={acknowledging}
                    aria-describedby={`${panel}-means`}
                    onClick={onAcknowledge}
                  >
                    {t('alerts.acknowledge')}
                  </Button>
                ) : null}
                {toClose ? (
                  <Button
                    type="button"
                    variant="outline"
                    aria-describedby={`${panel}-closes`}
                    onClick={onAskClose}
                  >
                    {t('alerts.close.button')}
                  </Button>
                ) : null}
              </div>
              {toAcknowledge ? (
                <p id={`${panel}-means`} className="m-0 text-[13px] text-muted-foreground">
                  {t(
                    billing === 'billing_end_refused'
                      ? 'alerts.billing.billing_end_refused.acknowledgeMeans'
                      : toClose
                        ? 'alerts.close.acknowledgeMeans'
                        : billing
                          ? 'alerts.billing.acknowledgeMeans'
                          : 'alerts.acknowledgeMeans',
                  )}
                </p>
              ) : null}
              {toClose ? (
                <p id={`${panel}-closes`} className="m-0 text-[13px] text-muted-foreground">
                  {t('alerts.close.means')}
                </p>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** The code and the params of an alert as they came. */
function Details({ alert }: { alert: AlertEntry }) {
  const { t } = useTranslation('admin');
  const rows: [string, string | number][] = Object.entries(alert.params);
  return (
    <div data-slot="alert-details" className="flex w-full min-w-0 flex-col gap-2 text-sm">
      <p className="m-0 max-w-prose text-muted-foreground">{t('alerts.details.intro')}</p>
      <dl className="m-0 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
        <dt className="text-muted-foreground">{t('alerts.details.code')}</dt>
        <dd className="m-0 break-all">
          <code dir="ltr">{alert.code}</code>
        </dd>
        {rows.map(([name, value]) => (
          <Fragment key={name}>
            <dt className="text-muted-foreground wrap-anywhere">
              <code dir="ltr">{name}</code>
            </dt>
            <dd className="m-0 break-all">
              <code dir="ltr">{value}</code>
            </dd>
          </Fragment>
        ))}
      </dl>
    </div>
  );
}

function Chevron({ className }: { className: string | undefined }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('size-4 shrink-0', className)}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/** The one link to where an alert is settled, or who can go there when the reader may not. */
function Place({
  place,
  customer,
  onNavigate,
}: {
  place: AlertPlace;
  customer: string | null;
  onNavigate: (href: string) => void;
}) {
  const { t } = useTranslation('admin');
  if (place.href === null) {
    return (
      <p data-slot="place" className="m-0 max-w-prose text-sm">
        {t(`alerts.place.${place.kind}.who`, {
          permission: t(`permissions.${NEEDS[place.kind]}.label`),
        })}
      </p>
    );
  }
  return (
    <Button asChild variant="outline">
      <a
        href={place.href}
        className="max-w-full"
        onClick={(event) => {
          const path = inAppHref(event);
          if (path === null) return;
          event.preventDefault();
          onNavigate(path);
        }}
      >
        <span className="truncate">
          {place.kind === 'customer' && customer !== null
            ? t('alerts.place.customer.named', { name: customer })
            : t(`alerts.place.${place.kind}.link`)}
        </span>
      </a>
    </Button>
  );
}

// ---------- the isolation check ----------

/** What a check found, in words: databases, defects, those it could not check, the time it took. */
export function useCheckText() {
  const { t, i18n } = useTranslation('admin');
  const seconds = new Intl.NumberFormat(i18n.language, {
    style: 'unit',
    unit: 'second',
    maximumSignificantDigits: 2,
  });
  return ({ databases, durationMs }: IsolationCheckEntry): string => {
    const defects = databases.reduce((sum, database) => sum + database.defects.length, 0);
    const unchecked = databases.filter((database) => database.error !== undefined).length;
    return [
      t('alerts.check.databases', { count: databases.length }),
      t('alerts.check.defects', { count: defects }),
      ...(unchecked > 0 ? [t('alerts.check.unchecked', { count: unchecked })] : []),
      t('alerts.check.took', { time: seconds.format(durationMs / 1000) }),
    ].join(' · ');
  };
}

function Checks({
  checks,
  run,
  mayManage,
}: {
  checks: AlertsViewProps['checks'];
  run: AlertsViewProps['run'];
  mayManage: boolean;
}) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const found = useCheckText();
  return (
    <section
      id="isolation-checks"
      aria-labelledby="isolation-checks-title"
      tabIndex={-1}
      className="flex min-w-0 flex-col gap-3 outline-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 id="isolation-checks-title" className="m-0 text-lg font-bold">
            {t('alerts.check.title')}
          </h2>
          <p className="m-0 max-w-prose text-sm text-muted-foreground">{t('alerts.check.intro')}</p>
        </div>
        {mayManage ? (
          <Button type="button" variant="outline" onClick={run.onAsk}>
            {t('alerts.check.run')}
          </Button>
        ) : null}
      </div>
      <PageState
        query={checks}
        ownNotice
        loading={t('alerts.check.loading')}
        failed={t('alerts.check.listFailed')}
      >
        {(items) => (
          <>
            <Stale read={checks} />
            {items.length === 0 ? (
              <EmptyBox title={t('alerts.check.none')} text={t('alerts.check.noneText')} />
            ) : (
              <ul
                aria-label={t('alerts.check.listLabel')}
                className="m-0 flex list-none flex-col divide-y rounded-xl border bg-card p-0"
              >
                {items.map((check) => (
                  <li
                    key={check.id}
                    data-check={check.id}
                    className="flex min-w-0 flex-col gap-2 px-4 py-3 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <Badge
                        variant={check.ok ? 'secondary' : 'outline'}
                        className={check.ok ? undefined : 'border-destructive'}
                      >
                        {t(check.ok ? 'alerts.check.good' : 'alerts.check.bad')}
                      </Badge>
                      <span className="font-semibold">{when(check.checkedAt)}</span>
                      <span className="text-muted-foreground">{found(check)}</span>
                    </div>
                    {check.ok ? null : <Defects check={check} />}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </PageState>
      <ConfirmCare
        open={run.asking}
        title={t('alerts.check.askTitle')}
        subject={t('alerts.check.askAbout')}
        confirm={t('alerts.check.askConfirm')}
        busy={run.busy}
        problem={run.problem}
        onConfirm={run.onRun}
        onClose={run.onClose}
      >
        <p role="status" className={cn('m-0 text-sm', !run.busy && 'sr-only')}>
          {run.busy ? t('alerts.check.running') : ''}
        </p>
      </ConfirmCare>
    </section>
  );
}

/** What is wrong in each database, as the server names it, for whoever repairs it. */
function Defects({ check }: { check: IsolationCheckEntry }) {
  const { t } = useTranslation('admin');
  const wrong = check.databases.filter((d) => d.defects.length > 0 || d.error !== undefined);
  return (
    <details className="group">
      <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-md font-semibold underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50">
        {t('alerts.check.details')}
        <Chevron className="group-open:rotate-180" />
      </summary>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {wrong.map((database) => (
          <li key={database.id} className="flex min-w-0 flex-col gap-1">
            <span className="font-semibold">{t('alerts.about.database', { id: database.id })}</span>
            {database.error === undefined ? null : (
              <span>{t('alerts.check.notChecked', { code: database.error })}</span>
            )}
            {database.defects.map((defect, at) => (
              <span key={at} className="break-words">
                {[defect.code, defect.relation, defect.role, defect.detail]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </details>
  );
}
