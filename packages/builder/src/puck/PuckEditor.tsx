// The visual page editor (R57): Puck, configured from the block registry, editing the open page
// by drag and drop. Puck's data lives only here, in the browser, while the editor is open: it is
// made from the page (`toPuck`) and every change is converted back (`fromPuck`) and handed to the
// draft store as an edit of the page. Nothing here calls the API; the store sends the edit as
// `DraftOp`s, and holds the page back while a block's settings are invalid (save.ts).
// Loaded lazily by the page editor, only for a tenant that has the feature `editor.visual`.
import { text, useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { createUsePuck, Puck } from '@puckeditor/core';
import '@puckeditor/core/no-external.css';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBuilder } from '../context.tsx';
import { TypeScopeProvider } from '../forms/context.tsx';
import { lazySection } from '../lazy-section.tsx';
import { draftModes, lookupsOf, useSame } from '../page-editor/lookups.ts';
import { previewsDocument, templateTypeOf } from '../print/registry.ts';
import { limitsOf } from '../source.ts';
import { puckConfig, slotSignature } from './config.tsx';
import { fromPuck, toPuck } from './convert.ts';
import { DesignRuntime, designRecordTypes, VisualEnvProvider } from './env.tsx';
import { canonical, saveVisual, textWrapper } from './save.ts';

const usePuckSelector = createUsePuck();

// When its code cannot be loaded it says so in its place: the canvas beside it stays.
const DocumentPreviewPanel = lazySection(() =>
  import('../print/DocumentPreviewPanel.tsx').then(({ default: Panel }) => () => (
    <Panel wideEditor />
  )),
);

function SaveNow({ onSave }: { onSave(data: unknown): Promise<void> }) {
  const { t } = useTranslation('builder');
  const data = usePuckSelector((s) => s.appState.data);
  return (
    <Button type="button" size="sm" data-slot="visual-save" onClick={() => onSave(data)}>
      {t('pages.visual.save')}
    </Button>
  );
}

export function PuckEditor() {
  const { t } = useTranslation('builder');
  const { store, pageId } = useBuilder();
  const page = store.pages.find((p) => p.id === pageId);
  if (!page || !pageId) {
    return <p className="text-sm text-muted-foreground">{t('pages.choose')}</p>;
  }
  return <Canvas key={pageId} pageId={pageId} />;
}

function Canvas({ pageId }: { pageId: string }) {
  const { t, i18n } = useTranslation('builder');
  const { store, registry, features, viewsNote } = useBuilder();
  const limits = limitsOf(store.state);
  const page = store.pages.find((p) => p.id === pageId);
  const body = page?.body;
  const lastBody = useRef(body);
  const ids = useRef(new Map<string, string>());
  const [generation, setGeneration] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const bodyRef = useRef(body);
  bodyRef.current = body;

  const signature = body ? slotSignature(body, registry) : '';
  // `store.objects` is made from `store.state`, so both change together.
  const lookups = useSame(
    useMemo(
      () => ({
        ...lookupsOf(store.objects, { modes: draftModes(store.state), features }),
        viewsNote,
      }),
      [store.objects, store.state, features, viewsNote],
    ),
  );
  // The canvas finds the draft's views, so a block with one says nothing of a missing view.
  const views = useMemo(
    () =>
      lookups.views?.map(({ body: { roles: _, ...body }, id, key, name, typeId }) => ({
        ...body,
        id,
        key,
        name,
        typeId,
      })),
    [lookups],
  );
  // Made again only when a record type or a field changes, not with every edit of the page.
  const typesSignature = useMemo(
    () =>
      JSON.stringify(store.objects.filter((o) => o.kind === 'record_type' || o.kind === 'field')),
    [store.objects],
  );
  const objectsRef = useRef(store.objects);
  objectsRef.current = store.objects;
  const recordTypes = useMemo(
    () => (typesSignature === '' ? [] : designRecordTypes(objectsRef.current)),
    [typesSignature],
  );
  const config = useMemo(() => {
    const current = bodyRef.current;
    if (!current) return null;
    return puckConfig({
      registry,
      features,
      page: current,
      label: (key) => t(`pages.${key}`, { defaultValue: key.replace(/^block\./, '') }),
      categoryTitle: t('pages.blocks'),
    });
    // The page is read through `bodyRef`: only a change of the slots a type has needs a new config.
  }, [registry, features, signature, t]);
  const data = useMemo(() => {
    const current = lastBody.current;
    return current ? toPuck(current, registry) : null;
    // A new generation or new slots start Puck again from the page.
  }, [registry, generation, signature]);

  // A change of the page that did not come from here (discard, the tree editor) starts Puck again.
  useEffect(() => {
    if (!body || !lastBody.current) return;
    if (canonical(body) !== canonical(lastBody.current)) {
      lastBody.current = body;
      ids.current = new Map();
      setGeneration((g) => g + 1);
    }
  }, [body]);

  const wrap = useMemo(() => textWrapper(registry), [registry]);

  const onChange = useCallback(
    (puckData: unknown) => {
      const base = lastBody.current;
      if (!base) return;
      const result = saveVisual(store, pageId, base, puckData, {
        registry,
        limits,
        ids: ids.current,
        ...(wrap ? { wrap } : {}),
      });
      if (result.status === 'saved') {
        lastBody.current = result.body;
        setNotice(null);
      } else if (result.status === 'refused') {
        setNotice(t('pages.limit', { nodes: limits.pageNodes, depth: 12 }));
        setGeneration((g) => g + 1);
      }
    },
    [store, pageId, registry, wrap, limits, t],
  );

  const onSave = useCallback(
    async (puckData: unknown) => {
      onChange(puckData);
      await store.flush();
    },
    [onChange, store],
  );

  const overrides = useMemo(() => ({ headerActions: () => <SaveNow onSave={onSave} /> }), [onSave]);

  if (!body || !config || !data) return null;
  return (
    <div className="flex min-w-0 flex-col gap-4 min-[120rem]:flex-row min-[120rem]:items-start">
      <div data-slot="visual-editor" className="flex min-w-0 flex-1 flex-col gap-2">
        {notice ? (
          <p role="alert" className="text-sm text-destructive">
            {notice}
          </p>
        ) : null}
        <VisualEnvProvider value={{ lookups, registry, page: body, features }}>
          <DesignRuntime
            features={features}
            pageId={pageId}
            recordTypes={recordTypes}
            {...(views ? { views } : {})}
          >
            <TypeScopeProvider value={templateTypeOf(body.root)}>
              <Puck
                key={`${generation}:${signature}`}
                config={config}
                data={data}
                onChange={onChange}
                overrides={overrides}
                iframe={{ enabled: false }}
                headerTitle={text(body.title, i18n.language)}
                height="75vh"
              />
            </TypeScopeProvider>
          </DesignRuntime>
        </VisualEnvProvider>
      </div>
      {previewsDocument(body.root.type, features) ? (
        <Suspense fallback={null}>
          <DocumentPreviewPanel />
        </Suspense>
      ) : null}
    </div>
  );
}

// Kept for tests that convert without the editor.
export { fromPuck, toPuck };
