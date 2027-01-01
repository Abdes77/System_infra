// What the page of one website shows: its state, its addresses, what waits for staff, what it
// brought in and what was counted of it. Everything comes by props (QU19.20). The names of the
// company and of the website and every address are foreign text.
import type { StaffSiteDetail } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { type ReactNode, useId } from 'react';
import { CARD, Cell } from '../../catalogue/parts';
import { useFormat } from '../../operations/format';
import { PageLink, SiteAddress, SiteStatus } from '../parts';
import { kindsOf, money, stopWords } from '../words';

export interface SiteViewProps {
  site: StaffSiteDetail;
  mayManage: boolean;
  /** The page of a company is open to this reader; else its name is no link. */
  mayTenants: boolean;
  onNavigate: (href: string) => void;
  /** Opens a waiting version; null for a reader who may not. */
  onLook: ((versionId: string) => void) | null;
  /** The buttons of the changes, and what came of the last one. */
  actions: ReactNode;
}

export function SiteView({
  site,
  mayTenants,
  mayManage,
  onNavigate,
  onLook,
  actions,
}: SiteViewProps) {
  return (
    <div data-slot="site" data-site={site.siteId} className="flex min-w-0 flex-col gap-4">
      <Head site={site} mayTenants={mayTenants} onNavigate={onNavigate} />
      {actions}
      <div className="grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Waiting site={site} mayManage={mayManage} onLook={onLook} />
          <Numbers site={site} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Versions site={site} />
          <Addresses site={site} />
          <Sums site={site} />
        </div>
      </div>
    </div>
  );
}

function Part({ title, slot, children }: { title: string; slot: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} data-slot={slot} tabIndex={-1} className={CARD}>
      <h2 id={id} className="m-0 text-base font-bold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Head({
  site,
  mayTenants,
  onNavigate,
}: Pick<SiteViewProps, 'site' | 'mayTenants' | 'onNavigate'>) {
  const { t } = useTranslation('admin');
  const name = <bdi className="wrap-anywhere">{site.tenantName}</bdi>;
  return (
    <section data-slot="site-head" aria-label={t('sites.one.head')} className={CARD}>
      <h2 className="m-0 text-xl font-bold wrap-anywhere">
        <bdi>{site.name}</bdi>
      </h2>
      <p className="m-0 flex flex-wrap items-center gap-x-2 text-sm">
        <span className="text-muted-foreground">{t('sites.column.tenant')}</span>
        {mayTenants ? (
          <PageLink href={`/tenants/${encodeURIComponent(site.tenantId)}`} onNavigate={onNavigate}>
            {name}
          </PageLink>
        ) : (
          name
        )}
      </p>
      <p className="m-0 flex flex-wrap items-center gap-2 text-sm">
        <SiteStatus status={site.status} />
        {site.stoppedCode === null ? null : (
          <span>{t('sites.one.stoppedBecause', { reason: stopWords(site.stoppedCode, t) })}</span>
        )}
        {site.flagged ? <span className="font-bold">{t('sites.one.flagged')}</span> : null}
      </p>
    </section>
  );
}

function Versions({ site }: { site: StaffSiteDetail }) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const version = (at: StaffSiteDetail['live']) =>
    at === null
      ? t('sites.one.none')
      : t('sites.one.version', { number: at.number, time: when(at.createdAt) });
  return (
    <Part title={t('sites.one.versions')} slot="site-versions">
      <dl className="m-0 flex flex-col gap-3">
        {/* The version that is live, or would be after a pause or a stop. */}
        <Cell label={t(site.status === 'live' ? 'sites.one.live' : 'sites.one.kept')}>
          {version(site.live)}
        </Cell>
        <Cell label={t('sites.one.previous')}>{version(site.previous)}</Cell>
        <Cell label={t('sites.one.lastYes')}>
          {site.lastYes === null
            ? t('sites.one.noYes')
            : t(`sites.one.yes.${site.lastYes.purpose}`, { time: when(site.lastYes.at) })}
        </Cell>
        <Cell label={t('sites.column.changed')}>{when(site.changedAt)}</Cell>
        <Cell label={t('sites.one.automation')}>
          {t(site.canBuild ? 'sites.one.canBuild' : 'sites.one.cannotBuild')}
        </Cell>
      </dl>
    </Part>
  );
}

function Addresses({ site }: { site: StaffSiteDetail }) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  return (
    <Part title={t('sites.one.addresses')} slot="site-addresses">
      {site.addresses.length === 0 ? (
        <p className="m-0 text-sm">{t('sites.noAddress')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {site.addresses.map((address) => (
            <li key={address.hostname} className="flex min-w-0 flex-col gap-0.5 text-sm">
              <span className="font-semibold">
                {address.status === 'active' && address.failingSince === null ? (
                  <SiteAddress hostname={address.hostname} site={site} />
                ) : (
                  // It does not lead to this website: whoever has the name may show anything there.
                  <bdi dir="ltr" className="wrap-anywhere">
                    {address.hostname}
                  </bdi>
                )}
              </span>
              <span className="text-muted-foreground">
                {t(`sites.one.addressKind.${address.kind}`)}
                {' \u00b7 '}
                {address.status === 'active' && address.verifiedAt !== null
                  ? t('sites.one.activeSince', { time: when(address.verifiedAt) })
                  : t('sites.one.pendingSince', { time: when(address.requestedAt) })}
              </span>
              {address.failingSince === null ? null : (
                <span className="font-semibold">
                  {t('sites.one.failing', { time: when(address.failingSince) })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {site.status === 'stopped' || site.flagged ? (
        <p className="m-0 text-[13px] text-muted-foreground">{t('sites.one.noLinks')}</p>
      ) : null}
    </Part>
  );
}

function Waiting({
  site,
  mayManage,
  onLook,
}: Pick<SiteViewProps, 'site' | 'mayManage' | 'onLook'>) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const id = useId();
  return (
    <Part title={t('sites.one.waiting')} slot="site-waiting">
      {site.waiting.length === 0 ? (
        <p className="m-0 text-sm">{t('sites.one.nothingWaits')}</p>
      ) : (
        <>
          {site.flagged ? null : (
            <p className="m-0 text-sm text-muted-foreground">{t('sites.one.oldOnly')}</p>
          )}
          {mayManage ? null : (
            <p className="m-0 text-sm text-muted-foreground">{t('sites.one.mayNotLook')}</p>
          )}
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {site.waiting.map((version) => (
              <li
                key={version.versionId}
                data-version={version.versionId}
                className="flex min-w-0 flex-col items-start gap-2 border-t pt-3 text-sm"
              >
                <h3 id={`${id}-${version.versionId}`} className="m-0 text-sm font-semibold">
                  {t('sites.one.version', {
                    number: version.number,
                    time: when(version.createdAt),
                  })}
                </h3>
                <Findings codes={version.codes} />
                <p className="m-0 text-muted-foreground">
                  {t('sites.one.flaggedAt', { time: when(version.flaggedAt) })}
                </p>
                {onLook ? (
                  <Button
                    type="button"
                    variant="outline"
                    aria-describedby={`${id}-${version.versionId}`}
                    onClick={() => onLook(version.versionId)}
                  >
                    {t('sites.look.open')}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </Part>
  );
}

/** What was found, in words: each kind once, and how often there was something else of it. */
export function Findings({ codes }: { codes: readonly string[] }) {
  const { t } = useTranslation('admin');
  return (
    <ul data-slot="finding-kinds" className="m-0 flex list-disc flex-col gap-0.5 ps-5">
      {kindsOf(codes).map(({ kind, count }) => (
        <li key={kind}>
          {t(`sites.finding.${kind}`)}
          {count > 1 ? ` ${t('sites.finding.several', { count })}` : ''}
        </li>
      ))}
    </ul>
  );
}

function Sums({ site }: { site: StaffSiteDetail }) {
  const { t, i18n } = useTranslation('admin');
  const { days, outcomes, visits } = site.sums;
  return (
    <Part title={t('sites.one.brought', { count: days })} slot="site-sums">
      <dl className="m-0 flex flex-col gap-3">
        {outcomes.map((outcome) => (
          <Cell key={outcome.kind} label={t(`sites.one.outcome.${outcome.kind}`)}>
            {outcome.count.toLocaleString(i18n.language)}
            {outcome.money.map(({ amountMinor, currency }) => (
              <span key={currency} className="block">
                <bdi>{money(amountMinor, currency, i18n.language)}</bdi>
              </span>
            ))}
          </Cell>
        ))}
        <Cell label={t('sites.one.visits')}>
          {visits === null ? t('sites.one.notCounted') : visits.toLocaleString(i18n.language)}
        </Cell>
      </dl>
    </Part>
  );
}

const MEASURES = ['requests', 'errors', 'slow', 'refused', 'failedEntries'] as const;

function Numbers({ site }: { site: StaffSiteDetail }) {
  const { t, i18n } = useTranslation('admin');
  return (
    <Part title={t('sites.one.measured', { count: site.measures.hours })} slot="site-measures">
      <dl className="m-0 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
        {MEASURES.map((key) => (
          <div key={key} data-measure={key} className="flex min-w-0 flex-col text-sm">
            <dt className="font-semibold">{t(`sites.one.measure.${key}.label`)}</dt>
            <dd className="m-0 text-xl font-bold">
              {site.measures[key].toLocaleString(i18n.language)}
            </dd>
            <dd className="m-0 text-muted-foreground">{t(`sites.one.measure.${key}.text`)}</dd>
          </div>
        ))}
      </dl>
    </Part>
  );
}
