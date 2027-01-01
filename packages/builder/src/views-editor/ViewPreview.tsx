// The live preview of a view as it is edited, saved or not (QU05.61, .62): its records, drawn by the
// list block in the real page runtime, and its totals, or why there are none. It asks through the
// builder's preview client, whose writes are never sent (`readingApi`). A refusal of any read of
// the view stands in place of the records: the list alone would leave out a sort the server
// refuses and show records all the same.
import {
  type BlockDataError,
  modesOf,
  type TotalsState,
  useFormulaPlans,
  useRecords,
  useTotals,
} from '@erp/blocks';
import type { ResolvedConfig, ViewBody } from '@erp/config';
import { newId } from '@erp/db/id';
import { useTranslation } from '@erp/i18n';
import {
  AppRuntime,
  type AppRuntimeProps,
  COMPUTED_STALE_MS,
  createRuntimeQueryClient,
  PageView,
  pageHref,
} from '@erp/runtime';
import { Button } from '@erp/ui';
import { canonicalJson } from '@erp/workflow/canonical';
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { useBuilder } from '../context.tsx';
import type { PreviewApi } from '../preview/Preview.tsx';
import { pageParamsIn } from './condition.ts';
import type { ViewObject } from './model.ts';
import {
  PREVIEW_ROWS,
  previewConfig,
  type Refusal,
  readingApi,
  refusalOf,
} from './preview-config.ts';
import { ViewTotals } from './ViewTotals.tsx';

/** The pause after an edit before the view is asked for. */
export const PREVIEW_PAUSE_MS = 400;
/** The list asks for what was just read for it; within this time the answer is shared. */
const SHARED_MS = 5_000;

const stay = () => {};

function previewClient() {
  const client = createRuntimeQueryClient();
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({
    ...defaults,
    queries: { ...defaults.queries, staleTime: SHARED_MS },
  });
  return client;
}

/**
 * The page runtime with a cache of its own, which goes with it: what was read under an earlier
 * published configuration, or for a person who has signed out since, is not drawn again.
 */
function PreviewRuntime(props: Omit<AppRuntimeProps, 'queryClient' | 'preview'>) {
  const [client] = useState(previewClient);
  return <AppRuntime {...props} queryClient={client} preview />;
}

/** `value` once it has not changed for a pause while `ready`; before that the last one that was. */
function useSettled(value: ViewObject, signature: string, ready: boolean): ViewObject | null {
  const [settled, setSettled] = useState(ready ? { value, signature } : null);
  const latest = useRef(value);
  latest.current = value;
  const same = settled?.signature === signature;
  useEffect(() => {
    if (!ready || same) return;
    const timer = setTimeout(
      () => setSettled({ value: latest.current, signature }),
      PREVIEW_PAUSE_MS,
    );
    return () => clearTimeout(timer);
  }, [ready, same, signature]);
  return settled?.value ?? null;
}

export interface ViewPreviewProps {
  view: ViewObject;
  /** The view as it is edited. */
  body: ViewBody;
  /** False while the body is not valid or a line of its filter is unfinished. */
  ready: boolean;
}

export function ViewPreview({ view, body, ready }: ViewPreviewProps) {
  const { t } = useTranslation('views');
  const { previewApi } = useBuilder();
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <div data-slot="view-preview" className="flex min-w-0 flex-col gap-2 border-t pt-4">
      <h4 ref={heading} tabIndex={-1} className="m-0 text-sm font-medium">
        {t('preview.title')}
      </h4>
      {previewApi ? (
        <LivePreview api={previewApi} view={view} body={body} ready={ready} heading={heading} />
      ) : (
        <Note>{t('preview.none')}</Note>
      )}
    </div>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="m-0 text-sm text-muted-foreground">
      {children}
    </p>
  );
}

function Refused({ children }: { children: ReactNode }) {
  return (
    <p role="alert" data-slot="view-preview-refused" className="m-0 text-sm text-destructive">
      {children}
    </p>
  );
}

interface LiveProps extends ViewPreviewProps {
  api: PreviewApi;
  /** Takes the focus of the button "Try again", which goes when it is pressed. */
  heading: RefObject<HTMLHeadingElement | null>;
}

function LivePreview({ api, view, body, ready, heading }: LiveProps) {
  const { t } = useTranslation(['views', 'builder']);
  const { store, registry } = useBuilder();
  const [ids] = useState(() => ({ page: newId(), node: newId() }));
  // The runtime waits for the person's `me.get` and does not say when it is refused.
  const [unknown, setUnknown] = useState(false);
  const reading = useMemo(() => {
    const reads = readingApi(api);
    const get: typeof reads.me.get = async (...args) => {
      try {
        const me = await reads.me.get(...args);
        setUnknown(false);
        return me;
      } catch (error) {
        setUnknown(true);
        throw error;
      }
    };
    return { ...reads, me: { get } };
  }, [api]);
  const shown = useSettled({ id: view.id, key: view.key, body }, canonicalJson(body), ready);

  // The configuration of the person's own preview, read again when the draft is another one.
  const draft = `${store.state?.baseVersion}:${store.state?.rev}`;
  const [answer, setAnswer] = useState<
    { version: number; config: ResolvedConfig } | 'failed' | null
  >(null);
  /** Rises when the person asks again. */
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    api.config
      .resolved()
      .then(({ version, config }) => current && setAnswer({ version, config }))
      .catch(() => current && setAnswer('failed'));
    return () => {
      current = false;
    };
  }, [api, draft, round]);

  const listVersion = registry.get('list')?.version ?? 1;
  const config = useMemo(
    () =>
      shown && answer && answer !== 'failed'
        ? previewConfig(answer.config, shown, { ...ids, listVersion })
        : null,
    [answer, shown, ids, listVersion],
  );

  let content: ReactNode = null;
  const failed = <Refused>{t('preview.failed')}</Refused>;
  if (answer === 'failed') {
    content = (
      <>
        {failed}
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-start"
          onClick={() => {
            heading.current?.focus();
            setAnswer(null);
            setRound((n) => n + 1);
          }}
        >
          {t('builder:condition.tryAgain')}
        </Button>
      </>
    );
  } else if (!shown) content = null;
  else if (!answer || !config) content = <Note>{t('preview.loading')}</Note>;
  else if ('problem' in config) content = <Refused>{t(`preview.${config.problem}`)}</Refused>;
  else {
    // The name is no part of what is read. Everything else is: another view is drawn anew, so that
    // nothing of the one before stays, such as a sort chosen by a click on a column.
    const { name: _name, roles: _roles, ...read } = shown.body;
    content = (
      <PreviewRuntime
        key={answer.version}
        config={config}
        registry={registry}
        api={reading}
        location={pageHref(ids.page)}
        navigate={stay}
        fallback={unknown ? failed : <Note>{t('preview.loading')}</Note>}
      >
        <ViewAnswer key={canonicalJson(read)} view={shown} config={config} />
      </PreviewRuntime>
    );
  }
  return (
    <>
      {ready ? null : <Note>{t('preview.waiting')}</Note>}
      {content}
    </>
  );
}

interface AnswerProps {
  view: ViewObject;
  config: ResolvedConfig;
}

/** Reads the first records of the view with the very query of the list, whole. */
function useViewRecords({ body }: ViewObject) {
  return useRecords({
    typeId: body.typeId,
    ...(body.filter ? { filter: body.filter } : {}),
    sort: body.sort ?? [],
    limit: PREVIEW_ROWS,
  });
}

function ViewAnswer(props: AnswerProps) {
  return props.view.body.measures ? <WithTotals {...props} /> : <RecordsOnly {...props} />;
}

function RecordsOnly(props: AnswerProps) {
  return <Shown {...props} reads={[useViewRecords(props.view)]} />;
}

function WithTotals(props: AnswerProps) {
  const records = useViewRecords(props.view);
  const totals = useTotals({ viewId: props.view.id });
  return <Shown {...props} reads={[records, totals]} totals={totals} />;
}

interface Read {
  status: 'pending' | 'success' | 'error';
  error: BlockDataError | null;
  refetch?(): void;
}

/** The refusals of the reads; those of before while a refused read is asked again. */
function useRefusals(reads: readonly Read[]): { refusals: readonly Refusal[]; pending: boolean } {
  const now = [
    ...new Set(reads.filter((r) => r.status === 'error' || r.error).map((r) => refusalOf(r.error))),
  ];
  const pending = reads.some((r) => r.status === 'pending');
  const held = useRef<readonly Refusal[]>([]);
  useEffect(() => {
    if (now.length > 0) held.current = now;
    else if (!pending) held.current = [];
  });
  const refusals = now.length === 0 && pending ? held.current : now;

  // A field that is being calculated is ready by itself: asked again as the blocks do.
  const again = useRef(() => {});
  again.current = () => {
    for (const read of reads) if (read.error) read.refetch?.();
  };
  const filling = refusals.includes('fieldNotReady');
  useEffect(() => {
    if (!filling) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') again.current();
    }, COMPUTED_STALE_MS);
    return () => clearInterval(timer);
  }, [filling]);
  return { refusals, pending };
}

/** The records and totals once every read of the view was answered; until then none of them. */
function Shown({
  view,
  config,
  reads,
  totals,
}: AnswerProps & { reads: readonly Read[]; totals?: TotalsState }) {
  const { t } = useTranslation('views');
  const { refusals: said, pending } = useRefusals(reads);
  // The list leaves out a sort by a field it holds for calculated when read, also when the server
  // sorts by it: the formula plans it has may be older than what was published in another window.
  const modes = modesOf(useFormulaPlans(view.body.typeId));
  const unsorted = view.body.sort?.some(({ field }) => modes[field] === 'read') ?? false;
  const refusals: readonly Refusal[] = said.length === 0 && unsorted ? ['unknownField'] : said;
  const type = config.recordTypes.find((r) => r.id === view.body.typeId);
  if (refusals.length > 0) {
    return refusals.map((why) => <Refused key={why}>{t(`preview.refused.${why}`)}</Refused>);
  }
  if (pending || !type) return <Note>{t('preview.loading')}</Note>;
  return (
    <>
      {pageParamsIn(view.body.filter).length > 0 ? (
        <p data-slot="view-preview-param" className="m-0 text-sm text-muted-foreground">
          {t('preview.pageParam')}
        </p>
      ) : null}
      <section
        aria-label={t('preview.title')}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls must be focusable
        tabIndex={0}
        data-slot="view-preview-records"
        // The card of the list cuts what is wider than itself: here it is as wide as its table, and
        // this region scrolls. So the table's own box gives its width on, which it holds back on a page.
        className="min-w-0 overflow-x-auto contain-inline-size [&_[data-slot=list-card]]:w-max [&_[data-slot=list-card]]:min-w-full [&_[data-slot=list-card]_[data-slot=table-container]]:overflow-visible [&_[data-slot=list-card]_[data-slot=table-container]]:contain-none"
      >
        <PageView />
      </section>
      {totals ? <ViewTotals body={view.body} type={type} totals={totals} /> : null}
    </>
  );
}
