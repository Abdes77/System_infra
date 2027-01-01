// The builder (docs/ARCHITECTURE.md §2): the lazy entry the client app loads for `/builder`. It
// holds the draft (a `DraftSource`), the sections, the preview toggle and the publish and discard
// buttons. A section shows only with its grant, the publish and discard buttons only with
// `config.publish` (the grants of the draft state).
import type { BlockRegistry } from '@erp/blocks';
import { text, useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { holdsAny, canPublish as mayPublish } from './access.ts';
import type { AssistTexts } from './assist/AssistPanel.tsx';
import { useAssist } from './assist/entry.tsx';
import { BuilderProvider } from './context.tsx';
import { IssueText } from './datasource-editor/IssueText.tsx';
import { FormulaToolsProvider } from './formulas/tools.tsx';
import { rolePickerRoles } from './portal-notes.tsx';
import { Preview, type PreviewApi, type PreviewApiFor } from './preview/Preview.tsx';
import { builderRegistry } from './print/registry.ts';
import { rolesOf } from './roles-editor/model.ts';
import {
  issueObject,
  otherRefusals,
  publishedRoles,
  type RefusedRole,
  refusedRoles,
} from './roles-editor/refusals.ts';
import { type BuilderSection, defaultSections } from './sections.ts';
import { type BuilderApi, type DraftIssue, type DraftSource, tenantSource } from './source.ts';
import { type DraftStore, objectName, publishIssueText, useDraftStore } from './store.ts';
import { themeColorsOf } from './theme-editor/model.ts';
import { DraftProblems, otherDraftIssues } from './workflow-editor/DraftProblems.tsx';
import { PublishRefusal } from './workflow-editor/PublishRefusal.tsx';
import { isPublishRefusal, partRefusal } from './workflow-editor/right-words.ts';

export interface BuilderProps {
  api: BuilderApi;
  registry: BlockRegistry;
  /** Where the document is: by default the tenant's draft through `api`. */
  source?: DraftSource;
  /** The client whose requests carry `x-config-preview: 1`; without it there is no preview. */
  previewApi?: PreviewApi;
  /**
   * The preview client of a request (`live`: `x-config-preview: live`). With it the preview
   * offers "Live actions" to a holder of `config.publish`; it also gives the read-only client
   * when `previewApi` is not passed.
   */
  previewApiFor?: PreviewApiFor;
  /** The tabs; by default `defaultSections`. */
  sections?: readonly BuilderSection[];
  /** One line shown with the saved views; the caller words it. */
  viewsNote?: string;
  /** Texts of the AI help an app words for itself. */
  assistTexts?: Partial<AssistTexts>;
}

/**
 * What the last refusal says of roles, and what is left of it beside the roles and the workflow cards
 * (`PublishRefusal`). A role is in the draft, or it was removed there and only the published version
 * has its name, which is then asked for. Until that is known one general sentence stands, because
 * the line would show an id.
 */
function useRefusal(
  store: DraftStore,
  api: BuilderApi,
): { roles: RefusedRole[]; inDraft: ReadonlySet<string>; error: string | null } {
  const { t, i18n } = useTranslation('builder');
  const lang = i18n.language;
  const { refused, objects, error, errorOfRefused } = store;
  const [published, setPublished] = useState<{
    of: readonly DraftIssue[];
    roles: Awaited<ReturnType<typeof publishedRoles>>;
  } | null>(null);
  const known = useMemo(() => new Set(objects.map((o) => o.id as string)), [objects]);
  const asks =
    api.config !== undefined &&
    refused.some((issue) => {
      const id = issueObject(issue);
      return id !== undefined && !known.has(id);
    });
  useEffect(() => {
    if (!asks) return;
    let current = true;
    void publishedRoles(api).then((roles) => {
      if (current) setPublished({ of: refused, roles });
    });
    return () => {
      current = false;
    };
  }, [asks, refused, api]);
  return useMemo(() => {
    const drafted = rolesOf(objects);
    const inDraft = new Set(drafted.map((r) => r.id));
    const waiting = asks && published?.of !== refused;
    const before = published?.of === refused ? published.roles : [];
    const names = new Map([
      ...before.map((r) => [r.id, text(r.name, lang) || r.key] as const),
      ...drafted.map((r) => [r.id, text(r.body.name, lang) || r.key] as const),
    ]);
    const say = (key: string, values?: Record<string, string>) => t(key, { ...values });
    const { roles, rest } = refusedRoles(
      waiting ? [] : refused,
      say,
      (id) => names.get(id),
      (id) => objectName(objects, id, lang),
    );
    if (!errorOfRefused || (!waiting && roles.length === 0)) return { roles, inDraft, error };
    const others = otherRefusals(
      t('roles.refused.others'),
      partRefusal(rest, objects).others,
      say,
      (id) => objectName(objects, id, lang),
    );
    return { roles, inDraft, error: waiting ? t('roles.refused.reading') : others };
  }, [objects, asks, published, refused, errorOfRefused, error, lang, t]);
}

export function Builder({
  api,
  registry,
  source,
  previewApi: givenPreviewApi,
  previewApiFor,
  sections = defaultSections,
  viewsNote,
  assistTexts,
}: BuilderProps) {
  const { t, i18n } = useTranslation('builder');
  const [features, setFeatures] = useState<readonly string[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const own = useMemo(() => source ?? tenantSource(api, { features }), [source, api, features]);
  const store = useDraftStore(own, (issue, objects) =>
    publishIssueText(
      (key, values) => t(key, { ...values }),
      issue,
      (id) => objectName(objects, id, i18n.language),
    ),
  );
  // The given blocks and the inner blocks of a template, for the editors and the preview.
  const blocks = useMemo(() => builderRegistry(registry, features), [registry, features]);
  const [pageId, setPageId] = useState<string | null>(null);
  const [newBlockType, setNewBlockType] = useState('');
  const [roleId, setRoleId] = useState<string | null>(null);
  const refusal = useRefusal(store, api);
  const [sectionKey, setSectionKey] = useState(sections[0]?.key ?? '');
  const [previewing, setPreviewing] = useState(false);
  const [openWorkflowId, setOpenWorkflowId] = useState<string | null>(null);
  const openWorkflow = (id: string | null) => {
    setOpenWorkflowId(id);
    if (id === null) return;
    setSectionKey('workflows');
    setPreviewing(false);
  };
  const previewApi = useMemo(
    () => givenPreviewApi ?? previewApiFor?.({}),
    [givenPreviewApi, previewApiFor],
  );

  useEffect(() => {
    let current = true;
    api.me
      .get()
      .then((me) => {
        if (!current) return;
        setFeatures(me.features);
        setUserId(me.user?.id ?? null);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [api]);

  const state = store.state;
  // The sections the user's grants open; the first of them opens when the chosen one is not.
  const shown = useMemo(
    () =>
      state
        ? sections.filter(
            (s) => holdsAny(state.grants, s.grant) && (!s.feature || features.includes(s.feature)),
          )
        : [],
    [sections, state, features],
  );
  const section = shown.find((s) => s.key === sectionKey) ?? shown[0];
  const rolesOpen = shown.some((s) => s.key === 'roles');
  // The draft's roles, for "View as" in the preview.
  const draftRoles = useMemo(() => rolePickerRoles(store.objects), [store.objects]);
  // The colours of the draft's theme, for the preview.
  const themeColors = useMemo(() => themeColorsOf(store.objects), [store.objects]);
  const publishes = state ? mayPublish(state.grants) : false;
  // The problems of workflows are said by name in their own list.
  const otherIssues = otherDraftIssues(state?.issues ?? [], store.objects);
  const blocked = store.invalid.size > 0;
  const canPublish =
    state?.open === true && !store.saving && !blocked && (state?.issues.length ?? 0) === 0;
  const assist = useAssist({
    api,
    source: own,
    state,
    features,
    userId,
    saving: store.saving,
    error: store.error,
    reload: store.reload,
    openPageId: section?.key === 'pages' ? pageId : null,
    texts: assistTexts,
    onApplied(firstPageId) {
      if (firstPageId === null || !shown.some((s) => s.key === 'pages')) return;
      setPreviewing(false);
      setSectionKey('pages');
      setPageId(firstPageId);
    },
  });

  // While a proposal is open nothing else of the builder is usable: an edit on its way would
  // replace what the proposal changes on that page, and nobody publishes past what they read.
  const proposed = assist.proposal !== null;
  const inPreview = previewing && !proposed;
  // Then what the section says of a refusal itself is not seen, so the builder says it.
  const sectionAway = previewing || proposed;

  if (store.status === 'loading') {
    return <p className="text-sm text-muted-foreground">{t('loading')}</p>;
  }
  if (store.status === 'failed' || !state) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {t('loadFailed')} {store.error ?? ''}
      </p>
    );
  }

  return (
    <BuilderProvider
      value={{
        store,
        api,
        source: own,
        registry: blocks,
        previewApi,
        features,
        pageId,
        setPageId,
        roleId,
        setRoleId,
        refusedRoles: refusal.roles,
        openWorkflowId,
        openWorkflow,
        newBlockType,
        setNewBlockType,
        keyPrefix: own.keyPrefix,
        viewsNote,
        locked: proposed,
        errorSaid: assist.saysError,
      }}
    >
      <FormulaToolsProvider>
        <div data-slot="builder" className="flex flex-col gap-4">
          <header className="flex flex-wrap items-center gap-3">
            <h1 className="m-0 me-auto text-xl font-semibold">{t('title')}</h1>
            <span data-slot="draft-state" className="text-sm text-muted-foreground">
              {store.saving
                ? t('saving')
                : state.open || store.dirty
                  ? t('stateOpen')
                  : t('stateClean')}
            </span>
            {assist.button}
            {previewApi ? (
              <Button
                type="button"
                variant={inPreview ? 'secondary' : 'outline'}
                aria-pressed={inPreview}
                disabled={proposed}
                onClick={async () => {
                  if (!previewing) await store.flush();
                  setPreviewing(!previewing);
                }}
              >
                {inPreview ? t('backToEditor') : t('preview')}
              </Button>
            ) : null}
            {publishes ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={proposed || !state.open || store.saving}
                  onClick={async () => {
                    if (await store.discard()) setPreviewing(false);
                  }}
                >
                  {t('discard')}
                </Button>
                <Button
                  type="button"
                  disabled={proposed || !canPublish}
                  onClick={() => void store.publish()}
                >
                  {t('publish')}
                </Button>
              </>
            ) : null}
          </header>
          {assist.status}

          {section && shown.length > 1 ? (
            <nav aria-label={t('sections.label')} className="flex flex-wrap gap-1">
              {shown.map((s) => (
                <Button
                  key={s.key}
                  type="button"
                  size="sm"
                  variant={s.key === section.key ? 'secondary' : 'ghost'}
                  aria-current={s.key === section.key ? 'page' : undefined}
                  disabled={proposed}
                  onClick={() => setSectionKey(s.key)}
                >
                  {t(`sections.${s.key}`, { defaultValue: s.key })}
                </Button>
              ))}
            </nav>
          ) : null}

          {section?.key === 'versions' && !sectionAway ? null : (
            <PublishRefusal refused={store.refused} />
          )}
          {refusal.roles.length > 0 ? (
            <div role="alert" data-slot="roles-refused" className="text-sm text-destructive">
              <p className="m-0 font-medium">
                {t('roles.refused.count', { count: refusal.roles.length })}
              </p>
              <ul className="m-0 mt-2 flex list-none flex-col gap-2 p-0">
                {refusal.roles.map((r) => (
                  <li key={r.roleId}>
                    {rolesOpen && refusal.inDraft.has(r.roleId) ? (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={proposed}
                        onClick={() => {
                          setPreviewing(false);
                          setSectionKey('roles');
                          setRoleId(r.roleId);
                        }}
                      >
                        {t('roles.refused.open', { name: r.name })}
                      </Button>
                    ) : (
                      t(
                        refusal.inDraft.has(r.roleId)
                          ? 'roles.refused.line'
                          : 'roles.refused.removed',
                        { name: r.name, sentence: r.sentence },
                      )
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {refusal.error &&
          !assist.saysError &&
          (sectionAway ||
            section?.key !== 'workflows' ||
            isPublishRefusal(store.refused, store.objects)) ? (
            <p role="alert" data-slot="builder-error" className="text-sm text-destructive">
              {refusal.error}
            </p>
          ) : null}
          {blocked ? (
            <p role="status" className="text-sm text-muted-foreground">
              {t('invalidSettings')}
            </p>
          ) : null}
          <DraftProblems />
          {otherIssues.length > 0 ? (
            <div role="alert" data-slot="draft-issues" className="text-sm text-destructive">
              <p className="m-0 font-medium">{t('issuesTitle')}</p>
              <ul className="m-0 list-disc ps-5">
                {otherIssues.map((i) => (
                  <li key={`${i.path}:${i.code}`}>
                    <IssueText issue={i} objects={store.objects} />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {proposed ? (
            assist.proposal
          ) : previewing && previewApi ? (
            <Preview
              api={previewApi}
              apiFor={previewApiFor}
              canGoLive={publishes}
              registry={blocks}
              pageId={pageId}
              rev={state.rev}
              features={features}
              roles={draftRoles}
              colors={themeColors}
            />
          ) : null}
          {section && !(previewing && previewApi) ? (
            // Out of sight and reach behind a proposal, but not gone: what is half typed in one of
            // its forms is there again after "Discard". It keeps its width: the visual editor
            // measures itself.
            <div
              data-slot="builder-section"
              inert={proposed}
              className={proposed ? 'invisible relative h-0 overflow-hidden' : 'contents'}
            >
              <Suspense fallback={<p className="text-sm text-muted-foreground">{t('loading')}</p>}>
                <section.Component key={assist.written} />
              </Suspense>
            </div>
          ) : null}
          {assist.drawer}
        </div>
      </FormulaToolsProvider>
    </BuilderProvider>
  );
}
