// `/upgrades/change-sets/$changeSetId`: one change set, what it does to chosen templates, and
// applying it (QU19.6). Read and previewed with `templates.read`, applied with `templates.write`,
// and only to templates of the preview that is shown. This file holds the queries, the changes and
// the address; `change-set-view.tsx` draws what it is handed.
import type { ChangeSetApplyResult } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { api, errorCode } from '../../../api';
import { ConfirmCare } from '../../../views/care/confirm';
import { UpgradeTabs } from '../../../views/care/upgrade-tabs';
import { conflictReason, issueText, StaffPage, useMay } from '../../../views/page-parts';
import { useSameStaff } from '../../../views/same-staff';
import { useStaffName } from '../../alerts/queries';
import { templatesQuery } from '../../templates/queries';
import { TEMPLATES_MAX } from '../ops';
import { CHANGE_SETS_KEY, changeSetQuery, MADE_KEY } from '../queries';
import { ChangeSetView, type ResultRow } from './change-set-view';

export function ChangeSetPage() {
  const { changeSetId = '' } = useParams({ strict: false });
  // Another change set is another page: nothing of the one before stays.
  return <ChangeSet key={changeSetId} changeSetId={changeSetId} />;
}

function ChangeSet({ changeSetId }: { changeSetId: string }) {
  const { t } = useTranslation('admin');
  const may = useMay('templates.read');
  const detail = useQuery({ ...changeSetQuery(changeSetId), enabled: may });
  return (
    <div data-care-page="care-page:change-set" className="flex min-w-0 flex-col gap-4">
      <UpgradeTabs current="changeSets" />
      <StaffPage
        title={(may && detail.data?.name) || t('changeSets.one.title')}
        intro={t('changeSets.one.intro')}
        permission="templates.read"
      >
        <Detail changeSetId={changeSetId} detail={detail} />
      </StaffPage>
    </div>
  );
}

/** The issues that say a template has nothing to apply to. */
const cannotApply = (issue: { path: string; code: string }) =>
  issue.path === 'templateId' &&
  (issue.code === 'no_published_version' || issue.code === 'not_found');

function Detail({
  changeSetId,
  detail,
}: {
  changeSetId: string;
  detail: ReturnType<typeof useQuery<Awaited<ReturnType<typeof api.changeSets.get>>>>;
}) {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const router = useRouter();
  const mayWrite = useMay('templates.write');
  const mayWaves = useMay('upgrades.run');
  const templates = useQuery(templatesQuery());
  const staffName = useStaffName(
    detail.data ? [detail.data.createdBy, ...detail.data.runs.map((r) => r.appliedBy)] : [],
  );
  const nameOf = (id: string) =>
    templates.data?.templates.find((template) => template.id === id)?.name ?? id;

  const [made] = useState(() => client.getQueryData(MADE_KEY) === changeSetId);
  useEffect(() => {
    if (!made) return;
    client.removeQueries({ queryKey: MADE_KEY });
    // The form that made it is gone with its page: the title takes the focus.
    document.querySelector<HTMLElement>('[data-slot="page-title"]')?.focus();
  }, [made]);

  const [selected, setSelected] = useState<string[]>([]);
  const [choiceProblem, setChoiceProblem] = useState<string | null>(null);
  const [results, setResults] = useState<ChangeSetApplyResult[] | null>(null);
  // `ids` stay after the closing: the closing dialog is still on screen.
  const [asking, setAsking] = useState<{ open: boolean; ids: string[] }>({
    open: false,
    ids: [],
  });

  const preview = useMutation({
    mutationFn: (templateIds: string[]) => api.changeSets.preview({ changeSetId, templateIds }),
  });
  const shown = preview.data?.results ?? null;
  const applicable = shown?.filter((r) => !r.issues.some(cannotApply)) ?? [];

  const sameStaff = useSameStaff(asking.open);
  const apply = useMutation({
    mutationFn: async (templateIds: string[]) => {
      await sameStaff();
      return api.changeSets.apply({ changeSetId, templateIds });
    },
    onSuccess: (answer) => {
      setResults(answer.results);
      // The preview was of the versions before.
      preview.reset();
      setAsking((now) => ({ ...now, open: false }));
    },
    // Also after a failure: each template is applied on its own, some may have a new version.
    onSettled: () => {
      void client.invalidateQueries({ queryKey: CHANGE_SETS_KEY });
      void client.invalidateQueries({ queryKey: ['templates'] });
    },
  });

  const select = (templateId: string, on: boolean) => {
    setSelected((now) => (on ? [...now, templateId] : now.filter((id) => id !== templateId)));
    // A preview is of the choice it was asked for, and of no other.
    preview.reset();
    setResults(null);
    setChoiceProblem(null);
  };

  const runPreview = () => {
    const problem =
      selected.length === 0
        ? t('changeSets.one.chooseOne')
        : selected.length > TEMPLATES_MAX
          ? t('changeSets.one.tooMany', { max: TEMPLATES_MAX })
          : null;
    setChoiceProblem(problem);
    if (problem !== null) return;
    setResults(null);
    preview.mutate(selected);
  };

  const rowOf = (r: {
    templateId: string;
    state: ResultRow['state'];
    version?: number | null | undefined;
    code?: string | null | undefined;
    issues?: ResultRow['issues'] | undefined;
  }): ResultRow => ({
    templateId: r.templateId,
    name: nameOf(r.templateId),
    state: r.state,
    version: r.version ?? null,
    code: r.code ?? null,
    issues: r.issues ?? [],
    wavesHref:
      mayWaves && r.state === 'applied' && r.version != null
        ? `/upgrades/waves?new=1&template=${encodeURIComponent(r.templateId)}&version=${r.version}`
        : null,
  });

  const code = errorCode(apply.error);
  const applyProblem =
    apply.error === null
      ? undefined
      : code === 'FORBIDDEN' || code === 'NOT_FOUND' || code === 'VALIDATION'
        ? t(`changeSets.one.refused.${code}`)
        : ['other_staff', 'who_unread'].includes(conflictReason(apply.error) ?? '')
          ? t(issueText('changeSets', apply.error).problem ?? [])
          : t('changeSets.one.applyUnknown');

  const set = detail.data;
  return (
    <>
      <ChangeSetView
        detail={{
          data: set
            ? {
                name: set.name,
                createdBy: staffName(set.createdBy),
                createdAt: set.createdAt,
                ops: set.ops.map((op, index) => ({ uid: String(index), op })),
                runs: set.runs.map((run) => ({
                  ...rowOf(run),
                  appliedBy: staffName(run.appliedBy),
                  appliedAt: run.appliedAt,
                })),
              }
            : undefined,
          error: detail.error,
          isError: detail.isError,
          refetch: detail.refetch,
        }}
        // An id that is none is refused as `VALIDATION`.
        notFound={['NOT_FOUND', 'VALIDATION'].includes(errorCode(detail.error) ?? '')}
        made={made}
        backHref="/upgrades/change-sets"
        readOnly={mayWrite ? null : t('permissions.templates.write.label')}
        templates={{
          data: templates.data?.templates,
          error: templates.error,
          isError: templates.isError,
          refetch: templates.refetch,
        }}
        selected={selected}
        onSelect={select}
        choiceProblem={choiceProblem}
        onPreview={runPreview}
        previewing={preview.isPending}
        previewProblem={preview.isError ? t('changeSets.one.previewFailed') : null}
        preview={shown?.map((r) => ({ ...r, name: nameOf(r.templateId) })) ?? null}
        applicable={mayWrite ? applicable.length : null}
        onApply={() => {
          apply.reset();
          setAsking({ open: true, ids: applicable.map((r) => r.templateId) });
        }}
        results={results?.map(rowOf) ?? null}
        onNavigate={(href) => router.history.push(href)}
      />
      <ConfirmCare
        open={asking.open}
        title={t('changeSets.one.askTitle', { name: set?.name ?? '' })}
        subject={t('changeSets.one.askAbout')}
        confirm={t('changeSets.one.askConfirm')}
        busy={apply.isPending}
        problem={applyProblem}
        onClose={() => setAsking((now) => ({ ...now, open: false }))}
        onConfirm={() => apply.mutate(asking.ids)}
      >
        <ul
          aria-label={t('changeSets.one.askTemplates')}
          className="m-0 list-none p-0 text-sm font-semibold"
        >
          {asking.ids.map((id) => (
            <li key={id} className="break-words">
              {nameOf(id)}
            </li>
          ))}
        </ul>
      </ConfirmCare>
    </>
  );
}
