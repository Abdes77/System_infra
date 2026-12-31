// What `/upgrades/change-sets/$changeSetId` draws: the operations, the choice of templates, the
// preview, what applying did and the earlier runs. Everything comes by props (QU19.20).
import { useTranslation } from '@erp/i18n';
import { Badge, Button, Checkbox } from '@erp/ui';
import type { ReactNode } from 'react';
import { ChoiceRow, PageState } from '../../../views/page-parts';
import { useFormat } from '../../operations/format';
import { AppLink, Issues, type OpItem, OpList } from '../parts';
import { failureWords } from '../words';

type Query<T> = {
  data: T | undefined;
  error: unknown;
  isError: boolean;
  refetch: () => unknown;
};

export interface TemplateChoice {
  id: string;
  name: string;
  key: string;
  latestVersion: number | null;
  draftOpen: boolean;
}

export interface PreviewRow {
  templateId: string;
  name: string;
  ok: boolean;
  draftOpen: boolean;
  baseVersion: number | null;
  counts: { added: number; changed: number; removed: number };
  issues: readonly { path: string; code: string }[];
}

export interface ResultRow {
  templateId: string;
  name: string;
  state: 'applied' | 'failed' | 'skipped';
  version: number | null;
  code: string | null;
  issues: readonly { path: string; code: string }[];
  /** Where the waves of the new version are started; null when they are not offered. */
  wavesHref: string | null;
}

export interface RunRow extends ResultRow {
  appliedBy: string;
  appliedAt: string;
}

export interface SetDetail {
  name: string;
  createdBy: string;
  createdAt: string;
  ops: readonly OpItem[];
  runs: readonly RunRow[];
}

export interface ChangeSetViewProps {
  detail: Query<SetDetail>;
  /** The change set does not exist. */
  notFound: boolean;
  /** It was just made. */
  made: boolean;
  backHref: string;
  /** The permission's name when the role may not write, else null. */
  readOnly: string | null;
  templates: Query<readonly TemplateChoice[]>;
  selected: readonly string[];
  onSelect: (templateId: string, on: boolean) => void;
  /** Why the choice cannot be previewed. */
  choiceProblem: string | null;
  onPreview: () => void;
  previewing: boolean;
  previewProblem: string | null;
  preview: readonly PreviewRow[] | null;
  /** How many of the preview can be applied to; null for a reader who cannot apply. */
  applicable: number | null;
  onApply: () => void;
  results: readonly ResultRow[] | null;
  onNavigate: (href: string) => void;
}

const SECTION = 'flex min-w-0 flex-col gap-3';
const HEADING = 'm-0 text-base font-bold';
const CARD = 'flex min-w-0 flex-col gap-2 rounded-[14px] border bg-card p-4 text-sm break-words';

export function ChangeSetView(props: ChangeSetViewProps) {
  const { t } = useTranslation('admin');
  const { detail } = props;
  return (
    <>
      <AppLink href={props.backHref} onNavigate={props.onNavigate}>
        {t('changeSets.one.back')}
      </AppLink>
      {props.notFound ? (
        <p role="alert" data-slot="not-found" className="m-0 text-sm">
          {t('changeSets.one.notFound')}
        </p>
      ) : (
        <PageState
          query={detail}
          ownNotice
          loading={t('changeSets.one.loading')}
          failed={t('changeSets.one.failed')}
        >
          {(set) => (
            <div className="flex min-w-0 flex-col gap-6">
              {detail.isError ? (
                <div role="alert" data-slot="stale" className="flex flex-wrap items-center gap-3">
                  <p className="m-0 text-sm text-destructive">{t('changeSets.one.stale')}</p>
                  <Button type="button" variant="outline" onClick={() => void detail.refetch()}>
                    {t('pageParts.retry')}
                  </Button>
                </div>
              ) : null}
              <Body {...props} set={set} />
            </div>
          )}
        </PageState>
      )}
    </>
  );
}

function Body(props: ChangeSetViewProps & { set: SetDetail }) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const { set, preview, results, applicable } = props;
  // A template that was skipped as already applied keeps its earlier run: only that one names the
  // version and leads to its waves.
  const shown = new Set(
    results?.filter((r) => r.code !== 'already_applied').map((r) => r.templateId),
  );
  const earlier = set.runs.filter((run) => !shown.has(run.templateId));
  return (
    <>
      <p role="status" className={props.made ? 'm-0 text-sm' : 'sr-only'}>
        {props.made ? t('changeSets.one.made', { name: set.name }) : ''}
      </p>
      {props.readOnly === null ? null : (
        <p data-slot="read-only" className="m-0 text-sm text-muted-foreground">
          {t('changeSets.readOnly', { permission: props.readOnly })}
        </p>
      )}
      <p className="m-0 text-sm text-muted-foreground">
        {t('changeSets.madeBy', { who: set.createdBy })}, {when(set.createdAt)}
      </p>
      <section className={SECTION}>
        <h2 className={HEADING}>{t('changeSets.ops.count', { count: set.ops.length })}</h2>
        <OpList items={set.ops} />
      </section>

      <section className={SECTION}>
        <h2 className={HEADING}>{t('changeSets.one.templates')}</h2>
        <PageState
          query={props.templates}
          loading={t('changeSets.one.templatesLoading')}
          failed={t('changeSets.one.templatesFailed')}
          empty={(items) =>
            items.length > 0
              ? null
              : {
                  title: t('changeSets.one.noTemplates'),
                  text: t('changeSets.one.noTemplatesText'),
                }
          }
        >
          {(items) => (
            <>
              <fieldset
                className="m-0 flex min-w-0 flex-col border-0 p-0"
                aria-describedby={props.choiceProblem ? 'change-set-choice' : undefined}
              >
                <legend className="mb-1.5 p-0 text-sm text-muted-foreground">
                  {t('changeSets.one.choose')}
                </legend>
                {items.map((template) => (
                  <ChoiceRow
                    key={template.id}
                    control={
                      <Checkbox
                        checked={props.selected.includes(template.id)}
                        onCheckedChange={(on) => props.onSelect(template.id, on === true)}
                      />
                    }
                  >
                    {template.name} ({template.key})
                    <span className="text-muted-foreground">
                      {' '}
                      {template.latestVersion === null
                        ? t('changeSets.one.unpublished')
                        : t('waves.versionN', { version: template.latestVersion })}
                      {template.draftOpen ? `, ${t('changeSets.one.draftOpen')}` : ''}
                    </span>
                  </ChoiceRow>
                ))}
              </fieldset>
              <p role="status" className="m-0 text-sm">
                {t('changeSets.one.chosen', { count: props.selected.length })}
              </p>
              {props.choiceProblem ? (
                <p id="change-set-choice" role="alert" className="m-0 text-sm text-destructive">
                  {props.choiceProblem}
                </p>
              ) : null}
              <Button
                type="button"
                variant="outline"
                className="self-start"
                aria-disabled={props.previewing || undefined}
                aria-busy={props.previewing}
                onClick={() => (props.previewing ? undefined : props.onPreview())}
              >
                {t('changeSets.one.preview')}
              </Button>
              {props.previewProblem ? (
                <p role="alert" className="m-0 text-sm text-destructive">
                  {props.previewProblem}
                </p>
              ) : null}
            </>
          )}
        </PageState>
        <p role="status" className="sr-only">
          {props.previewing
            ? t('changeSets.one.previewing')
            : preview
              ? t('changeSets.one.previewed', { count: preview.length })
              : ''}
        </p>
      </section>

      {preview ? (
        <section className={SECTION} data-slot="preview">
          <h2 className={HEADING}>{t('changeSets.one.previewTitle')}</h2>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {preview.map((row) => (
              <li key={row.templateId} data-preview={row.templateId} className={CARD}>
                <p className="m-0 font-semibold">{row.name}</p>
                <Badge variant="outline" className="w-fit whitespace-normal">
                  {row.ok ? t('changeSets.one.fits') : t('changeSets.one.fitsNot')}
                </Badge>
                {row.draftOpen ? <p className="m-0">{t('changeSets.one.draftSkips')}</p> : null}
                <p className="m-0 text-muted-foreground">
                  {row.baseVersion === null
                    ? t('changeSets.one.noBase')
                    : t('changeSets.one.base', { version: row.baseVersion })}
                </p>
                <p className="m-0">{t('changeSets.one.counts', row.counts)}</p>
                {row.issues.length > 0 ? (
                  <Issues label={t('changeSets.one.issues')} issues={row.issues} />
                ) : null}
              </li>
            ))}
          </ul>
          {applicable === null ? null : applicable === 0 ? (
            <p className="m-0 text-sm">{t('changeSets.one.noneApplicable')}</p>
          ) : (
            <Button type="button" className="self-start" onClick={props.onApply}>
              {t('changeSets.one.apply', { count: applicable })}
            </Button>
          )}
        </section>
      ) : null}

      <div role="status" data-slot="applied-said" className={results ? 'text-sm' : 'sr-only'}>
        {results
          ? t('changeSets.one.applied', {
              made: results.filter((r) => r.state === 'applied').length,
              total: results.length,
            })
          : ''}
      </div>
      {results ? (
        <section className={SECTION} data-slot="results">
          <h2 className={HEADING}>{t('changeSets.one.resultsTitle')}</h2>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {results.map((row) => (
              <li key={row.templateId} data-result={row.templateId} className={CARD}>
                <Result row={row} onNavigate={props.onNavigate} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {earlier.length > 0 ? (
        <section className={SECTION} data-slot="runs">
          <h2 className={HEADING}>{t('changeSets.one.runsTitle')}</h2>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {earlier.map((run) => (
              <li key={run.templateId} data-run={run.templateId} className={CARD}>
                <Result row={run} onNavigate={props.onNavigate}>
                  <p className="m-0 text-muted-foreground">
                    {t('changeSets.one.appliedBy', { who: run.appliedBy })}, {when(run.appliedAt)}
                  </p>
                </Result>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Result({
  row,
  onNavigate,
  children,
}: {
  row: ResultRow;
  onNavigate: (href: string) => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation('admin');
  return (
    <>
      <p className="m-0 font-semibold">{row.name}</p>
      <p className="m-0">
        {row.state === 'applied'
          ? t('changeSets.one.newVersion', { version: row.version })
          : row.state === 'skipped'
            ? row.code === 'already_applied'
              ? t('changeSets.one.alreadyApplied')
              : t('changeSets.one.skippedDraft')
            : t('changeSets.one.failedWith', {
                why: failureWords(row.code ?? 'unknown', t),
              })}
      </p>
      {row.issues.length > 0 ? (
        <Issues label={t('changeSets.one.issues')} issues={row.issues} />
      ) : null}
      {children}
      {row.wavesHref === null ? null : (
        <AppLink href={row.wavesHref} onNavigate={onNavigate}>
          {t('changeSets.one.startWaves', { version: row.version })}
        </AppLink>
      )}
    </>
  );
}
