// The releases of the catalogue of businesses (QU19.21): what each holds, which one is in use, and
// the question before another one is put into use for every customer at once. Everything comes by
// props (QU19.20).
import type { FinderCatalogueRelease } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Badge, Button } from '@erp/ui';
import { ConfirmCare } from '../../views/care/confirm';
import { useKeepFocus } from '../../views/care/keep-focus';
import { PageState } from '../../views/page-parts';
import { useFormat } from '../operations/format';
import { CARD, Cell, type Read, Stale, Told, type ToldMessage } from './parts';
import { countryWords, figureWords, reasonRule, sizeWords, whyNot } from './words';

/** The server answers the newest releases, at most this many. */
export const MOST_RELEASES = 60;

/** The release in use of a list; `unknown` when the list was cut and holds none. */
export type InUse = FinderCatalogueRelease | 'none' | 'unknown';

export const inUseOf = (releases: readonly FinderCatalogueRelease[]): InUse =>
  releases.find((one) => one.state === 'active') ??
  (releases.length < MOST_RELEASES ? 'none' : 'unknown');

export interface ReleasesViewProps {
  list: Read<readonly FinderCatalogueRelease[]>;
  told: ToldMessage | null;
  /** Opens the question about a release; null for a reader who may not put one into use. */
  onAsk: ((release: FinderCatalogueRelease) => void) | null;
  question: {
    open: boolean;
    /** The two releases as they were shown when the question opened. */
    about: { comes: FinderCatalogueRelease; inUse: InUse } | null;
    busy: boolean;
    problem: string | undefined;
    onClose: () => void;
    onConfirm: (reason: string) => void;
  };
}

export function ReleasesView({ list, told, onAsk, question }: ReleasesViewProps) {
  const { t } = useTranslation('admin');
  const keepFocus = useKeepFocus();
  return (
    <div {...keepFocus} className="flex min-w-0 flex-col gap-4">
      <Told told={told} />
      <PageState
        query={list}
        ownNotice
        loading={t('catalogue.releases.loading')}
        failed={t('catalogue.releases.failed')}
        empty={(releases) =>
          releases.length === 0
            ? { title: t('catalogue.releases.empty'), text: t('catalogue.releases.emptyText') }
            : null
        }
      >
        {(releases) => <Releases releases={releases} list={list} onAsk={onAsk} />}
      </PageState>
      <Question {...question} />
    </div>
  );
}

function Releases({
  releases,
  list,
  onAsk,
}: {
  releases: readonly FinderCatalogueRelease[];
  list: ReleasesViewProps['list'];
  onAsk: ReleasesViewProps['onAsk'];
}) {
  const { t } = useTranslation('admin');
  const inUse = inUseOf(releases);
  return (
    <>
      <Stale read={list} />
      <p data-slot="in-use" className="m-0 text-sm font-semibold">
        {typeof inUse === 'string'
          ? t(`catalogue.releases.inUse.${inUse}`, { max: MOST_RELEASES })
          : t('catalogue.releases.inUse.one', { release: inUse.release })}
      </p>
      {releases.length < MOST_RELEASES ? null : (
        <p data-slot="cut" className="m-0 text-sm text-muted-foreground">
          {t('catalogue.releases.cut', { max: MOST_RELEASES })}
        </p>
      )}
      <ul
        aria-label={t('catalogue.releases.listLabel')}
        className="m-0 flex list-none flex-col gap-3 p-0"
      >
        {releases.map((release, at) => (
          <Release
            key={release.release}
            release={release}
            // The one in use shows its countries, else the newest.
            shown={typeof inUse === 'string' ? at === 0 : release === inUse}
            onAsk={onAsk}
          />
        ))}
      </ul>
    </>
  );
}

function Release({
  release,
  shown,
  onAsk,
}: {
  release: FinderCatalogueRelease;
  shown: boolean;
  onAsk: ReleasesViewProps['onAsk'];
}) {
  const { t, i18n } = useTranslation('admin');
  const { when } = useFormat();
  const { state, countries, importedAt, activatedAt } = release;
  const why = whyNot(release);
  return (
    <li data-release={release.release} tabIndex={-1} className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="m-0 text-base font-bold break-words">{release.release}</h2>
          <Badge variant={state === 'active' ? 'default' : 'outline'}>
            {t(`catalogue.releases.state.${state}`)}
          </Badge>
        </div>
        {why === null && onAsk ? (
          <Button
            type="button"
            variant="outline"
            aria-label={t('catalogue.releases.useNamed', { release: release.release })}
            onClick={() => onAsk(release)}
          >
            {t('catalogue.releases.use')}
          </Button>
        ) : null}
      </div>
      {why === null ? null : (
        <p data-slot="why-not" className="m-0 text-sm">
          {t(`catalogue.releases.why.${why}`)}
        </p>
      )}
      <dl className="m-0 grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Cell label={t('catalogue.releases.places')}>
          {figureWords(release.places, i18n.language, t)}
        </Cell>
        <Cell label={t('catalogue.releases.source')}>
          {t(`catalogue.releases.from.${release.source}`, { defaultValue: release.source })}
        </Cell>
        <Cell label={t('catalogue.releases.imported')}>
          {importedAt === null
            ? t(`catalogue.releases.notImported.${state === 'importing' ? 'importing' : 'other'}`)
            : when(importedAt)}
        </Cell>
        <Cell label={t('catalogue.releases.lastUsed')}>
          {activatedAt === null
            ? t(
                `catalogue.releases.notUsed.${state === 'active' || state === 'old' ? 'unknown' : 'sinceImport'}`,
              )
            : when(activatedAt)}
        </Cell>
      </dl>
      {countries.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('catalogue.releases.noCountry')}</p>
      ) : (
        <details open={shown} className="min-w-0">
          <summary className="cursor-pointer text-sm font-semibold max-md:py-3">
            {t('catalogue.releases.countries', { number: countries.length })}
          </summary>
          <div className="pt-2">
            <Countries release={release.release} countries={countries} />
          </div>
        </details>
      )}
    </li>
  );
}

/** A list and no table: five columns would have to scroll sideways on a phone. */
function Countries({ release, countries }: Pick<FinderCatalogueRelease, 'release' | 'countries'>) {
  const { t, i18n } = useTranslation('admin');
  const figure = (value: number | null) => figureWords(value, i18n.language, t);
  return (
    <ul
      aria-label={t('catalogue.releases.countriesOf', { release })}
      className="m-0 flex list-none flex-col divide-y rounded-[10px] border p-0"
    >
      {countries.map((one) => (
        <li
          key={one.country}
          data-country={one.country}
          className="grid min-w-0 gap-2 p-3 lg:grid-cols-5 lg:items-center"
        >
          <h3 className="m-0 text-sm font-semibold wrap-anywhere">
            {countryWords(one.country, i18n.language)}
          </h3>
          <dl className="m-0 grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4 lg:col-span-4">
            <Cell label={t('catalogue.releases.column.places')}>{figure(one.places)}</Cell>
            <Cell label={t('catalogue.releases.column.withSite')}>{figure(one.withSite)}</Cell>
            <Cell label={t('catalogue.releases.column.withPhone')}>{figure(one.withPhone)}</Cell>
            <Cell label={t('catalogue.releases.column.packedBytes')}>
              {sizeWords(one.packedBytes, i18n.language, t)}
            </Cell>
          </dl>
        </li>
      ))}
    </ul>
  );
}

function Question({
  open,
  about,
  busy,
  problem,
  onClose,
  onConfirm,
}: ReleasesViewProps['question']) {
  const { t, i18n } = useTranslation('admin');
  const words = (release: FinderCatalogueRelease) =>
    t('catalogue.use.release', {
      release: release.release,
      places: figureWords(release.places, i18n.language, t),
    });
  return (
    <ConfirmCare
      open={open}
      onClose={onClose}
      title={t('catalogue.use.title', { release: about?.comes.release ?? '' })}
      subject={t('catalogue.use.text')}
      reason={reasonRule(t)}
      confirm={t('catalogue.use.confirm')}
      busy={busy}
      problem={problem}
      onConfirm={onConfirm}
    >
      {about ? (
        <dl data-slot="both-releases" className="m-0 flex flex-col gap-3">
          <Cell label={t('catalogue.use.now')}>
            {typeof about.inUse === 'string'
              ? t(`catalogue.use.${about.inUse}`)
              : words(about.inUse)}
          </Cell>
          <Cell label={t('catalogue.use.then')}>{words(about.comes)}</Cell>
        </dl>
      ) : null}
    </ConfirmCare>
  );
}
