// "Document preview" of the page editor (QU10.7): the draft of a print or e-mail template with a
// real record, as the person building it may see that record. The draft's configuration and the
// document come through the read-only preview client, after the store has sent its edits, so
// nothing here changes anything. No PDF is made here: a kept file comes from the published page.
// Loaded lazily by the page editor, so `@erp/blocks/document` is in no first load.

import { BlockChunkError, type BlockRegistry, migrateNode, usePrint } from '@erp/blocks';
import { DocumentPreview, EmailPreview, RecordSearch } from '@erp/blocks/document';
import type { BlockNode, LocalizedText, ResolvedConfig } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { AppRuntime } from '@erp/runtime';
import { Button } from '@erp/ui';
import { useQueryClient } from '@tanstack/react-query';
import {
  Component,
  type ReactNode,
  Suspense,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useBuilder } from '../context.tsx';
import type { PreviewApi } from '../preview/Preview.tsx';
import { templateTypeOf } from './registry.ts';

const noNavigation = () => {};

export interface DocumentPreviewPanelProps {
  /**
   * Beside the editor only from 1920 px: the visual editor has two side bars of its own, and a
   * column next to it would leave its canvas no room.
   */
  wideEditor?: boolean;
}

export default function DocumentPreviewPanel({ wideEditor = false }: DocumentPreviewPanelProps) {
  const { t } = useTranslation('builder');
  const { store, pageId } = useBuilder();
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const root = store.pages.find((p) => p.id === pageId)?.body.root;
  if (!pageId || !root) return null;
  const beside = wideEditor
    ? `min-[120rem]:shrink-0 ${open ? 'min-[120rem]:w-[40%]' : ''}`
    : `xl:shrink-0 ${open ? 'xl:w-[45%]' : ''}`;
  return (
    <div data-slot="document-preview-panel" className={`flex min-w-0 flex-col gap-3 ${beside}`}>
      <Button
        type="button"
        variant="outline"
        className="self-start max-sm:h-11"
        aria-expanded={open}
        aria-controls={open ? bodyId : undefined}
        onClick={() => setOpen(!open)}
      >
        {open ? t('documentPreview.hide') : t('documentPreview.show')}
      </Button>
      {open ? (
        <div id={bodyId} className="flex min-w-0 flex-col gap-3">
          <h3 className="m-0 text-base font-medium">{t('documentPreview.title')}</h3>
          <Draft pageId={pageId} root={root} />
        </div>
      ) : null}
    </div>
  );
}

function Note({ children }: { children: string }) {
  return <p className="m-0 text-sm text-muted-foreground">{children}</p>;
}

/** Whether every block of the tree has settings its own schema accepts; an unknown type has none. */
function settingsValid(registry: BlockRegistry, node: BlockNode): boolean {
  const def = registry.get(node.type);
  if (def) {
    try {
      migrateNode(def, node);
    } catch {
      return false;
    }
  }
  return [node.children ?? [], ...Object.values(node.slots ?? {})].every((nodes) =>
    nodes.every((child) => settingsValid(registry, child)),
  );
}

/** The chosen record and its type: with another type of the template it is no longer the choice. */
interface Choice {
  typeId: string;
  recordId: string;
}

/** What stops a request before it is made, else the draft read from the preview client. */
function Draft({ pageId, root }: { pageId: string; root: BlockNode }) {
  const { t } = useTranslation('builder');
  const { store, registry, previewApi } = useBuilder();
  // Kept here, so that a setting that is not valid for a moment does not lose the choice.
  const [choice, setChoice] = useState<Choice | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const valid = useMemo(() => settingsValid(registry, root), [registry, root]);
  if (store.held.has(pageId) || !valid) return <Note>{t('documentPreview.invalid')}</Note>;
  if (!previewApi) return <Note>{t('documentPreview.noClient')}</Note>;
  return (
    <div ref={box} tabIndex={-1} className="flex min-w-0 flex-col gap-3 outline-none">
      <Read
        client={previewApi}
        pageId={pageId}
        root={root}
        choice={choice}
        onChoose={setChoice}
        // The button that was pressed goes away: the focus stays in the panel.
        onRetry={() => box.current?.focus()}
      />
    </div>
  );
}

function Failed({ onRetry }: { onRetry(): void }) {
  const { t } = useTranslation('builder');
  return (
    <div className="flex flex-col items-start gap-3">
      <p role="alert" className="m-0 text-sm text-destructive">
        {t('documentPreview.failed')}
      </p>
      <Button type="button" variant="outline" className="max-sm:h-11" onClick={onRetry}>
        {t('documentPreview.tryAgain')}
      </Button>
    </div>
  );
}

/**
 * The runtime loads the code that reads a document at its first use. While it comes only the
 * document waits, not the search beside it; when it does not come, that is said here and the
 * builder stays.
 */
class Reading extends Component<
  { loading: ReactNode; onRetry(): void; children: ReactNode },
  { error: unknown }
> {
  override state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  override render() {
    const { error } = this.state;
    const { loading, onRetry, children } = this.props;
    if (error === null) return <Suspense fallback={loading}>{children}</Suspense>;
    if (!(error instanceof BlockChunkError)) throw error;
    return (
      <Failed
        onRetry={() => {
          onRetry();
          this.setState({ error: null });
        }}
      />
    );
  }
}

interface Drawn {
  config: ResolvedConfig;
  /** The record type of the template as the draft held it when it was read. */
  typeId: string | undefined;
  /** Counts the reads: each one after the first asks for the document again. */
  seq: number;
}

interface ReadProps {
  client: PreviewApi;
  pageId: string;
  root: BlockNode;
  choice: Choice | null;
  onChoose(choice: Choice | null): void;
  onRetry(): void;
}

function Read({ client, pageId, root, choice, onChoose, onRetry }: ReadProps) {
  const { t } = useTranslation('builder');
  const { store, registry } = useBuilder();
  const { flush, state } = store;
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const rootRef = useRef(root);
  rootRef.current = root;

  // Read again for another state of the draft; what stands stays until the answer.
  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        await flush();
        // The type that was sent, not one edited since: that one is read with the next state.
        const typeId = templateTypeOf(rootRef.current);
        const { config } = await client.config.resolved();
        if (!current) return;
        setFailed(false);
        setDrawn((before) => ({ config, typeId, seq: (before?.seq ?? 0) + 1 }));
      } catch {
        if (current) setFailed(true);
      }
    })();
    return () => {
      current = false;
    };
  }, [client, flush, state, attempt]);

  if (failed) {
    return (
      <Failed
        onRetry={() => {
          onRetry();
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  const loading = (
    <p role="status" className="m-0 text-sm text-muted-foreground">
      {t('documentPreview.loading')}
    </p>
  );
  if (!drawn) return loading;
  const { typeId } = drawn;
  if (typeId !== undefined && !drawn.config.recordTypes.some((type) => type.id === typeId)) {
    return <Note>{t('documentPreview.noType')}</Note>;
  }
  const chosen = choice !== null && choice.typeId === typeId ? choice.recordId : null;
  const email = root.type === 'email.document';
  return (
    <AppRuntime
      config={drawn.config}
      registry={registry}
      api={client}
      location="/"
      navigate={noNavigation}
      fallback={loading}
    >
      <Reread seq={drawn.seq} />
      {typeId === undefined ? null : (
        <RecordSearch
          key={typeId}
          typeId={typeId}
          recordTypes={drawn.config.recordTypes}
          value={chosen}
          onChange={(recordId) => onChoose(recordId === null ? null : { typeId, recordId })}
          label={t('documentPreview.record')}
        />
      )}
      <Reading loading={loading} onRetry={onRetry}>
        {email ? (
          <EmailPreview
            pageId={pageId}
            recordId={typeId === undefined ? null : chosen}
            withoutRecord={typeId === undefined}
          />
        ) : (
          <>
            {chosen ? <HiddenFields pageId={pageId} recordId={chosen} /> : null}
            <DocumentPreview
              pageId={pageId}
              typeId={typeId ?? ''}
              recordId={chosen}
              actions={false}
            />
            <Note>{t('documentPreview.pdf')}</Note>
          </>
        )}
      </Reading>
    </AppRuntime>
  );
}

/** Asks the runtime's reads again after the draft was read again; the old answers stay meanwhile. */
function Reread({ seq }: { seq: number }) {
  const queries = useQueryClient();
  const last = useRef(seq);
  useEffect(() => {
    if (last.current === seq) return;
    last.current = seq;
    // A first read still on its way is of the draft before; `invalidateQueries` alone would let it
    // stand as the answer, so it is dropped before all is asked again.
    void queries.cancelQueries().then(() => queries.invalidateQueries());
  }, [queries, seq]);
  return null;
}

/**
 * The fields of a legal template hidden from this person, as the preview answers them: by name
 * when the draft as they were given it names every one, else their number. The same read as the
 * sheet's, so it asks nothing of its own.
 */
function HiddenFields({ pageId, recordId }: { pageId: string; recordId: string }) {
  const print = usePrint();
  return print ? <Hidden print={print} pageId={pageId} recordId={recordId} /> : null;
}

function Hidden({
  print,
  pageId,
  recordId,
}: {
  print: NonNullable<ReturnType<typeof usePrint>>;
  pageId: string;
  recordId: string;
}) {
  const { t, i18n } = useTranslation('builder');
  const { store } = useBuilder();
  const hidden = print.usePreview({ pageId, recordId }).doc?.strictProblems ?? [];
  if (hidden.length === 0) return null;
  const names = hidden.map((fieldId) => {
    const found = store.objects.find((o) => o.kind === 'field' && o.id === fieldId);
    return found ? text((found.body as { name: LocalizedText }).name, i18n.language) : '';
  });
  return (
    <p role="status" data-slot="document-hidden" className="m-0 text-sm text-destructive">
      {names.every(Boolean)
        ? t('documentPreview.hiddenNames', { names: names.join(', ') })
        : t('documentPreview.hiddenCount', { count: hidden.length })}
    </p>
  );
}
