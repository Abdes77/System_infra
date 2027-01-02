// The figures of one website and time, as `siteVisitors.figures` answers them: the numbers of the
// chosen days, and below them, for the days `told`, where visitors came from, what it led to, the
// forms, the answers to the question, and one table by page and version.
import { text, useTranslation } from '@erp/i18n';
import { usePhone } from '@erp/ui/page-parts';
import { useId } from 'react';
import { Rows } from '../settings/currencies/Rows';
import type { Days, Figures } from './queries';

type Page = Figures['pages'][number];

/** Numbers, and days that begin and end in UTC, as the person's language writes them. */
export function useWords() {
  const lang = useTranslation('sites').i18n.language;
  const number = new Intl.NumberFormat(lang);
  const percent = new Intl.NumberFormat(lang, { style: 'percent' });
  const day = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone: 'UTC' });
  return {
    lang,
    n: (value: number) => number.format(value),
    percent: (value: number) => percent.format(value / 100),
    /**
     * One day or a stretch of days, set apart (FSI, PDI): inside a text that runs from right to left
     * its numbers would else change places.
     */
    days: ({ from, to }: Days) => `\u2068${day.formatRange(new Date(from), new Date(to))}\u2069`,
  };
}

const HEADING = 'text-base font-bold';
const NOTE = 'text-sm text-muted-foreground';
const CARD = 'flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 text-card-foreground';

/** Numbers that belong together, each with its name. */
function Sums({
  title,
  note,
  items,
}: {
  title: string;
  note?: string;
  items: readonly (readonly [name: string, value: number])[];
}) {
  const { t } = useTranslation('sites');
  const { n } = useWords();
  const id = useId();
  return (
    <section aria-labelledby={id} className={CARD}>
      <h3 id={id} className="text-sm font-bold">
        {title}
      </h3>
      {items.length === 0 ? <p className={NOTE}>{t('visitors.noneCounted')}</p> : null}
      {items.length > 0 ? (
        <dl className="flex flex-col gap-1.5 text-sm">
          {items.map(([name, value]) => (
            <div key={name} className="flex items-baseline justify-between gap-4">
              <dt className="min-w-0">{name}</dt>
              <dd className="font-bold tabular-nums">{n(value)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {note === undefined ? null : <p className="text-[13px] text-muted-foreground">{note}</p>}
    </section>
  );
}

export function FiguresView({
  figures,
  asked,
  longest,
}: {
  figures: Figures;
  asked: Days;
  /** No longer time can be chosen. */
  longest: boolean;
}) {
  const { t } = useTranslation('sites');
  const { n, days } = useWords();
  const { totals, answers, told, pages } = figures;
  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3" data-slot="visitors-totals">
        <h2 className={HEADING}>{days(asked)}</h2>
        <dl className="grid grid-cols-2 gap-4 sm:max-w-md">
          {(['visits', 'views'] as const).map((key) => (
            <div key={key} className="flex flex-col gap-1 rounded-xl border bg-card p-4">
              <dt className={NOTE}>{t(`visitors.totals.${key}`)}</dt>
              <dd className="text-2xl font-bold tabular-nums">{n(totals[key])}</dd>
            </div>
          ))}
        </dl>
        <p className={NOTE}>
          {t('visitors.leftOut')} {t('visitors.utc')}
        </p>
      </section>
      {told === null ? (
        <p data-slot="visitors-too-few" className="rounded-xl border bg-card p-4 text-sm">
          {t('visitors.tooFew')} {t(longest ? 'visitors.tryLater' : 'visitors.tryLonger')}
        </p>
      ) : (
        <section className="flex flex-col gap-4" data-slot="visitors-told">
          <div className="flex flex-col gap-1">
            <h2 className={HEADING}>{t('visitors.told.title', { days: days(told) })}</h2>
            <p className={NOTE}>{t('visitors.told.help')}</p>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Sums
              title={t('visitors.arrivals.title')}
              items={totals.arrivals.map((one) => [t(`visitors.arrivals.${one.channel}`), one.n])}
            />
            <Sums
              title={t('visitors.outcomes.title')}
              note={t('visitors.outcomes.note')}
              items={totals.outcomes.map((one) => [t(`visitors.outcomes.${one.via}`), one.n])}
            />
            <Sums
              title={t('visitors.forms.title')}
              items={(['begun', 'sent', 'givenUp'] as const).map((key) => [
                t(`visitors.forms.${key}`),
                totals.forms[key],
              ])}
            />
            <Sums
              title={t('visitors.answers.title')}
              note={t('visitors.answers.note')}
              items={(['yes', 'no', 'notAsked'] as const).map((key) => [
                t(`visitors.answers.${key}`),
                answers[key],
              ])}
            />
          </div>
          <PageTable pages={pages} more={figures.more} />
        </section>
      )}
    </div>
  );
}

const COLUMNS = [
  'page',
  'version',
  'visits',
  'views',
  'read',
  'partsSeen',
  'clicks',
  'formsBegun',
  'formsSent',
] as const;
const DEPTHS = [25, 50, 75, 100] as const;

/** One line for each page of each version: numbers of two versions are never added up. */
function PageTable({ pages, more }: { pages: readonly Page[]; more: boolean }) {
  const { t } = useTranslation('sites');
  const { lang, n, percent } = useWords();
  const phone = usePhone();
  if (pages.length === 0) return null;

  const titles = pages.map((page) => (page.title ? text(page.title, lang) : ''));
  /** Two pages of one title: their keys tell them apart. */
  const shared = (title: string, key: string) =>
    pages.some((other, i) => titles[i] === title && other.pageKey !== key);
  const nameOf = (page: Page, title: string) => {
    if (title === '') return t('visitors.pages.gone', { key: page.pageKey });
    return shared(title, page.pageKey) ? `${title} (${page.pageKey})` : title;
  };
  const column = (key: (typeof COLUMNS)[number]) => t(`visitors.pages.${key}`);
  /** A card has no head of a column above the number, so its name stands beside it. */
  const cell = (key: (typeof COLUMNS)[number], value: string) =>
    phone ? (
      `${column(key)}: ${value}`
    ) : (
      <span className="whitespace-nowrap tabular-nums">{value}</span>
    );

  return (
    <div className="flex flex-col gap-3" data-slot="visitors-pages">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-bold">{t('visitors.pages.title')}</h3>
        <p className={NOTE}>{t('visitors.pages.help')}</p>
      </div>
      <Rows
        label={t('visitors.pages.title')}
        columns={COLUMNS.map(column)}
        rows={pages.map((page, i) => ({
          key: `${page.pageKey} ${page.versionId}`,
          head: (
            <span className="block wrap-break-word sm:min-w-32">
              {nameOf(page, titles[i] ?? '')}
            </span>
          ),
          cells: [
            cell(
              'version',
              page.versionNumber === null ? t('visitors.pages.versionGone') : n(page.versionNumber),
            ),
            cell('visits', n(page.visits)),
            cell('views', n(page.views)),
            <div key="read" className="flex gap-x-3 max-sm:flex-wrap sm:flex-col">
              {phone ? <span>{column('read')}:</span> : null}
              {DEPTHS.map((depth) => (
                <span key={depth} className="whitespace-nowrap tabular-nums">
                  {t('visitors.pages.depth', { part: percent(depth), n: n(page.read[depth]) })}
                </span>
              ))}
            </div>,
            cell('partsSeen', n(page.partsSeen)),
            cell('clicks', n(page.clicks)),
            cell('formsBegun', n(page.formsBegun)),
            cell('formsSent', n(page.formsSent)),
          ],
        }))}
      />
      {more ? <p className={NOTE}>{t('visitors.pages.more', { count: pages.length })}</p> : null}
    </div>
  );
}
