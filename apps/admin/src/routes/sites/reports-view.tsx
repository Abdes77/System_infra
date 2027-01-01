// What visitors reported of the websites: the choice by state, the reports and the question before
// one is worked off. Everything comes by props (QU19.20). The text, the address of the sender and
// the names are a stranger's or a company's own: text, and nothing in it can be pressed.
import type { StaffSiteReport } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Badge, Button } from '@erp/ui';
import { type ReactNode, useEffect, useRef } from 'react';
import { LoadMore, useKeepFocus } from '../../views/care/keep-focus';
import { Field, PageState } from '../../views/page-parts';
import { CARD, type Read, Stale, Told, type ToldMessage } from '../catalogue/parts';
import { useFormat } from '../operations/format';
import { Ask, type AskState, PageLink } from './parts';
import { REASON, type ReportsShow, siteHref } from './words';

export interface SiteReportsViewProps {
  show: ReportsShow;
  onShow: (show: ReportsShow) => void;
  /** Opens a page of the console. */
  onNavigate: (href: string) => void;
  told: ToldMessage | null;
  list: Read<readonly StaffSiteReport[]>;
  more: { busy: boolean; failed: boolean; onLoad: () => void } | null;
  /** Opens the question about one report; null for a reader who may not work one off. */
  onClose: ((id: string) => void) | null;
  question: AskState;
}

const SHOWN = ['open', 'done', 'all'] as const;

const SELECT =
  'h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function SiteReportsView(props: SiteReportsViewProps) {
  const { t } = useTranslation('admin');
  const { show, list, question } = props;
  const rows = useRef<HTMLUListElement>(null);
  const keepFocus = useKeepFocus();
  const count = list.data?.length;
  /** The report the question is about. Its button goes with the change: the card takes the focus. */
  const asked = useRef<string | null>(null);
  const done = !question.open && props.told?.tone === 'done';
  useEffect(() => {
    if (!done) return;
    const card = [...(rows.current?.children ?? [])].find(
      (one) => (one as HTMLElement).dataset.report === asked.current,
    );
    (card as HTMLElement | undefined)?.focus();
  }, [done]);
  const onClose = props.onClose;
  const ask = onClose
    ? (id: string) => {
        asked.current = id;
        onClose(id);
      }
    : null;
  return (
    <section
      {...keepFocus}
      tabIndex={-1}
      aria-label={t('sites.reports.label')}
      data-slot="site-reports"
      className="flex min-w-0 flex-col gap-4 outline-none"
    >
      <Told told={props.told} />
      <div className="w-full max-w-48">
        <Field id="sites-reports-show" label={t('sites.reports.show')}>
          {(control) => (
            <select
              {...control}
              className={SELECT}
              value={show}
              onChange={(event) =>
                props.onShow(SHOWN.find((one) => one === event.target.value) ?? 'open')
              }
            >
              {SHOWN.map((one) => (
                <option key={one} value={one}>
                  {t(`sites.reports.shown.${one}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      {onClose === null ? (
        <p className="m-0 text-sm text-muted-foreground">{t('sites.reports.readOnly')}</p>
      ) : null}
      <p role="status" data-slot="reports-found" className="sr-only">
        {count === undefined ? '' : t('sites.reports.found', { count })}
      </p>
      <PageState
        query={list}
        ownNotice
        loading={t('sites.reports.loading')}
        failed={t('sites.reports.failed')}
        empty={(reports) =>
          reports.length > 0
            ? null
            : {
                title: t(`sites.reports.empty.${show}.title`),
                text: t(`sites.reports.empty.${show}.text`),
              }
        }
      >
        {(reports) => (
          <>
            <Stale read={list} />
            <ul ref={rows} className="m-0 flex min-w-0 list-none flex-col gap-3 p-0">
              {reports.map((report) => (
                <Report
                  key={report.id}
                  report={report}
                  onClose={ask}
                  onNavigate={props.onNavigate}
                />
              ))}
            </ul>
          </>
        )}
      </PageState>
      <LoadMore
        more={list.data ? props.more : null}
        label={t('sites.reports.more')}
        failed={t('sites.reports.moreFailed')}
        rows={rows}
      />
      <Ask
        state={question}
        title={t('sites.reports.ask.title')}
        subject={t('sites.reports.ask.text')}
        confirm={t('sites.reports.ask.confirm')}
        reason={{
          label: t('sites.reports.ask.note'),
          hint: t('sites.reports.ask.noteHint'),
          ...REASON,
          refuse: (why) =>
            why !== '' && [...why].length < REASON.min
              ? t('care.tooShort', { count: REASON.min })
              : undefined,
        }}
      />
    </section>
  );
}

function Report({
  report,
  onClose,
  onNavigate,
}: {
  report: StaffSiteReport;
  onClose: SiteReportsViewProps['onClose'];
  onNavigate: (href: string) => void;
}) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const heading = `report-${report.id}`;
  const name = report.mainAddress ?? t('sites.noAddress');
  return (
    <li data-report={report.id} tabIndex={-1} className={CARD} aria-labelledby={heading}>
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
        <h2 id={heading} className="m-0 text-base font-bold">
          {t(`sites.reportReason.${report.reason}`)}
        </h2>
        <span className="text-[13px] text-muted-foreground">{when(report.at)}</span>
      </div>
      <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-2 text-sm">
        <PageLink
          href={siteHref(report.tenantId, report.siteId)}
          onNavigate={onNavigate}
          label={t('sites.openOne', { name: report.mainAddress ?? report.tenantName })}
        >
          <bdi dir="ltr">{name}</bdi>
        </PageLink>
        <bdi className="wrap-anywhere">{report.tenantName}</bdi>
      </p>
      {/* `dir="auto"` on a block of its own: its marks of direction turn nothing around it. */}
      <p
        dir="auto"
        data-slot="report-text"
        className="m-0 text-sm whitespace-pre-wrap wrap-anywhere"
      >
        {report.text}
      </p>
      <dl className="m-0 flex min-w-0 flex-col gap-1 text-sm">
        <Line label={t('sites.reports.email')}>
          {report.email === null ? (
            t('sites.reports.noEmail')
          ) : (
            <bdi dir="ltr" className="select-all">
              {report.email}
            </bdi>
          )}
        </Line>
        <Line label={t('sites.reports.page')}>
          <bdi>{report.page}</bdi>
        </Line>
      </dl>
      <div className="flex flex-wrap gap-2 empty:hidden">
        {report.suspect ? <Mark>{t('sites.reports.suspect')}</Mark> : null}
        {report.newSender ? null : <Mark>{t('sites.reports.sameSender')}</Mark>}
        {report.private ? <Mark>{t('sites.reports.private')}</Mark> : null}
      </div>
      {report.state === 'done' ? (
        <div data-slot="report-done" className="flex min-w-0 flex-col gap-1 border-t pt-3 text-sm">
          <p className="m-0 font-semibold">
            {report.doneAt === null
              ? t('sites.reports.shown.done')
              : t('sites.reports.doneAt', { time: when(report.doneAt) })}
          </p>
          {report.note === null ? null : (
            <p dir="auto" className="m-0 whitespace-pre-wrap wrap-anywhere">
              {report.note}
            </p>
          )}
        </div>
      ) : onClose ? (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          aria-describedby={heading}
          onClick={() => onClose(report.id)}
        >
          {t('sites.reports.close')}
        </Button>
      ) : null}
    </li>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap gap-x-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0 min-w-0 wrap-anywhere">{children}</dd>
    </div>
  );
}

const Mark = ({ children }: { children: ReactNode }) => (
  <Badge variant="outline" className="h-auto whitespace-normal">
    {children}
  </Badge>
);
