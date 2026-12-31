// What `/upgrades/waves/$rolloutId` draws: one upgrade in waves with its report. Everything comes
// by props (QU19.20): this file and what it imports know neither the staff API nor the router, so
// that it can become the block `console.rollout`.
import type { RolloutDetail } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { inAppHref } from '@erp/ui';
import type { ReactNode } from 'react';
import { useKeepFocus } from '../../../views/care/keep-focus';
import { EmptyBox, PageState } from '../../../views/page-parts';
import { useFormat } from '../../operations/format';
import {
  Cell,
  type Read,
  Stale,
  TargetsView,
  type TargetsViewProps,
  withoutOld,
} from './targets-view';
import { waveName, whomTexts } from './words';

export interface WaveReport {
  rollout: RolloutDetail;
  /** The template's name, or its id for a reader who may not read templates. */
  template: string;
  /** Who made it, in words. */
  createdBy: string;
}

export interface WaveViewProps {
  report: Read<WaveReport>;
  notFound: boolean;
  /** The permission's name when the role may not read templates, else null. */
  noTemplates: string | null;
  /** What stands where staff see the state and, later, act on it. */
  control: (rollout: RolloutDetail) => ReactNode;
  targets: Omit<TargetsViewProps, 'waves' | 'planning'>;
  listHref: string;
  /** Where one customer is upgraded by itself. */
  upgradesHref: string;
  /** Opens an address of the app; other clicks on a link stay with the browser. */
  onNavigate: (href: string) => void;
}

export function WaveView(props: WaveViewProps) {
  const { t } = useTranslation('admin');
  const { report, onNavigate } = props;
  const keepFocus = useKeepFocus();
  const back = (
    <Link href={props.listHref} onNavigate={onNavigate}>
      {t('wave.back')}
    </Link>
  );
  if (props.notFound && !report.data) {
    return (
      <div data-slot="wave-not-found" className="flex flex-col items-center gap-3">
        <EmptyBox title={t('wave.notFound')} text={t('wave.notFoundText')} />
        {back}
      </div>
    );
  }
  return (
    <div {...keepFocus} className="flex min-w-0 flex-col gap-5">
      {back}
      {props.noTemplates === null ? null : (
        <p data-slot="read-only" className="m-0 text-sm text-muted-foreground">
          {t('wave.noTemplates', { permission: props.noTemplates })}
        </p>
      )}
      <Stale read={report} />
      <PageState query={withoutOld(report)} loading={t('wave.loading')} failed={t('wave.failed')}>
        {(data) => <Report {...props} data={data} />}
      </PageState>
    </div>
  );
}

function Report({
  data: { rollout, createdBy },
  control,
  targets,
  upgradesHref,
  onNavigate,
}: WaveViewProps & { data: WaveReport }) {
  const { t, i18n } = useTranslation('admin');
  const { when } = useFormat();
  const number = new Intl.NumberFormat(i18n.language);
  const { counts, state } = rollout;
  const { states } = targets;
  const looked = states.reduce((sum, known) => sum + counts[known], 0);
  return (
    <>
      {control(rollout)}
      {state === 'planning' ? (
        <p data-slot="planning" className="m-0 text-sm">
          {t('wave.planning', { count: looked })}
        </p>
      ) : null}
      {state === 'empty' ? (
        <p data-slot="nobody" className="m-0 text-sm">
          {/* "Nobody needs it" would be wrong for customers who need it and cannot have it. */}
          {counts.blocked > 0
            ? t('wave.nobodyCan', { count: counts.blocked })
            : t('wave.nobodyNeeds')}
        </p>
      ) : null}
      <div className="grid min-w-0 gap-3 rounded-[14px] border bg-card p-4 md:grid-cols-2 xl:grid-cols-4">
        <Cell label={t('waves.column.customers')}>
          {whomTexts(rollout.selector, t).map((line) => (
            <span key={line}>{line}</span>
          ))}
        </Cell>
        <Cell label={t('waves.form.sizes')}>
          <span>
            {t('wave.sizes', {
              sizes: rollout.waveSizes.map((size) => number.format(size)).join(', '),
            })}
          </span>
        </Cell>
        <Cell label={t('waves.form.observe')}>
          <span>{number.format(rollout.observeMinutes)}</span>
        </Cell>
        <Cell label={t('waves.form.maxFailures')}>
          <span>{number.format(rollout.maxFailures)}</span>
        </Cell>
        <Cell label={t('waves.form.errorThreshold')}>
          <span>{number.format(rollout.errorThreshold)}</span>
        </Cell>
        <Cell label={t('waves.column.made')}>
          <span>{t('waves.madeBy', { who: createdBy })}</span>
          <span className="text-muted-foreground">{when(rollout.createdAt)}</span>
        </Cell>
        {rollout.note ? (
          <Cell label={t('waves.form.note')}>
            <span className="whitespace-pre-wrap">{rollout.note}</span>
          </Cell>
        ) : null}
      </div>
      <section aria-labelledby="wave-counts-title" className="flex min-w-0 flex-col gap-3">
        <h2 id="wave-counts-title" className="m-0 text-lg font-bold">
          {t('wave.counts')}
        </h2>
        <dl className="m-0 grid grid-cols-2 gap-3 md:grid-cols-4">
          {states.map((known) => (
            <div key={known} data-count={known} className="rounded-xl border bg-card p-4">
              <dt className="text-[13px] text-muted-foreground">
                {t(`wave.targetState.${known}`)}
              </dt>
              <dd className="m-0 text-2xl font-bold tabular-nums">
                {number.format(counts[known])}
              </dd>
            </div>
          ))}
        </dl>
        {counts.failed > 0 ? (
          <p data-slot="not-retried" className="m-0 text-sm">
            {t('wave.notRetried')}{' '}
            <Link href={upgradesHref} onNavigate={onNavigate}>
              {t('wave.toUpgrades')}
            </Link>
          </p>
        ) : null}
      </section>
      {rollout.waves.length > 0 ? (
        <section aria-labelledby="wave-waves-title" className="flex min-w-0 flex-col gap-3">
          <h2 id="wave-waves-title" className="m-0 text-lg font-bold">
            {t('wave.waves')}
          </h2>
          <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-3">
            {rollout.waves.map((wave) => (
              <li
                key={wave.wave}
                data-wave={wave.wave}
                className="flex flex-col gap-0.5 rounded-xl border bg-card p-4 text-sm break-words"
              >
                <span className="font-semibold">{waveName(wave.wave, t)}</span>
                <span>{t('wave.size', { count: wave.size })}</span>
                <span className="text-muted-foreground">
                  {t('wave.done', {
                    applied: number.format(wave.applied),
                    failed: number.format(wave.failed),
                  })}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <TargetsView
        {...targets}
        waves={rollout.waves.map((wave) => wave.wave)}
        planning={state === 'planning'}
      />
    </>
  );
}

/** A link to an address of the app that opens without a reload. */
function Link({
  href,
  onNavigate,
  children,
}: {
  href: string;
  onNavigate: (href: string) => void;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      className="inline-flex min-h-11 w-fit items-center rounded-md text-sm font-semibold underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      onClick={(event) => {
        const path = inAppHref(event);
        if (path === null) return;
        event.preventDefault();
        onNavigate(path);
      }}
    >
      {children}
    </a>
  );
}
