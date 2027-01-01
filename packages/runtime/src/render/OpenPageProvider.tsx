// One open page: its parameters (read from the address by the caller), its variables (component
// state seeded from their `initial` values), the scope expressions and operands read, and the
// actions its blocks run. Provides `PageCtx`, which `usePageScope` and `useAction` read, and the block
// runtime above with its `modules` bound to this page.
import {
  type BlockNode,
  type BlockRegistry,
  BlockRuntimeContext,
  type DataNeed,
  migrateNode,
  type PageScope,
  useBlockRuntime,
} from '@erp/blocks';
import type { ResolvedPage, ResolvedRecordType } from '@erp/config';
import { newId } from '@erp/db/id';
import { useTranslation } from '@erp/i18n';
import type { Scope, ScopeValue } from '@erp/records/expr';
import type { RecordRow } from '@erp/records/model';
import { toast } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type ActionEnv, createActionRunner } from '../actions.ts';
import { ownCache } from '../data/cache.ts';
import { browserTimeZone, RuntimeDataError, toDataError, useRecordChanges } from '../data/index.ts';
import { ME_KEY, recordKey } from '../data/keys.ts';
import { askedThrough, askFor } from '../data/own.ts';
import { isVisible } from './BlockTree.tsx';
import { type OpenPage, PageCtx, useRuntime } from './context.tsx';
import { drawerHref, modalHref, pageHref } from './location.ts';
import { useOperationsOfPage } from './OperationsProvider.tsx';
import { createOnce } from './once.ts';
import { awaitsPeriods, loadPeriods, periodsFor } from './periods.ts';

/**
 * The variables of a page as they start: `initial`, else null; then the initial period of each
 * period of its report parameters, for the day it is in `timeZone` at `now` (ISO). The page and its
 * prefetch both start here, so a report asks its first figures under one key. A page that
 * `awaitsPeriods` needs `loadPeriods()` first, and throws without it. A tab whose feature is not in
 * `features` sets nothing; absent, every tab counts.
 */
export function initialVars(
  page: Pick<ResolvedPage, 'vars' | 'root'>,
  { now, timeZone, features }: { now: string; timeZone: string; features?: readonly string[] },
): Record<string, ScopeValue> {
  const out: Record<string, ScopeValue> = {};
  for (const v of page.vars) out[v.name] = v.initial ?? null;
  const periods = periodsFor(page.root);
  if (!periods) return out;
  return periods.withInitialPeriods(page.root, out, periods.dayIn(now, timeZone), [], features);
}

/** The catalog key (under `workflows:startErrors`) of what `workflows.start` refused with. */
export function startErrorKey(error: unknown): string {
  const code = toDataError(error).code;
  if (code === 'FORBIDDEN') return 'forbidden';
  if (code === 'NOT_FOUND') return 'not_found';
  if (code === 'TENANT_MOVING') return 'moving';
  const issues = (error as { data?: { issues?: unknown } } | null)?.data?.issues;
  if (
    code === 'VALIDATION' &&
    Array.isArray(issues) &&
    issues.some((i) => (i as { code?: unknown } | null)?.code === 'limit_runs')
  ) {
    return 'limit_runs';
  }
  return 'generic';
}

/** What a print loads: records. A module's view prints without rows (`print/tree.ts`). */
type RecordNeed = Extract<DataNeed, { source: 'records' }>;

/**
 * Whether a PDF of the page is refused whatever its records hold: exporting its own record is not
 * allowed, or nothing it reads may be exported. A condition is for the print to judge.
 */
function printRefused(
  page: ResolvedPage,
  registry: BlockRegistry,
  features: readonly string[],
  scope: Scope,
  types: readonly ResolvedRecordType[],
): boolean {
  const refused = (need: RecordNeed) =>
    types.some((t) => t.id === need.typeId && t.access.export?.allow === false);
  const needs: RecordNeed[] = [];
  const visit = (node: BlockNode) => {
    if (!isVisible(node.visibleWhen, scope)) return;
    const def = registry.get(node.type);
    if (def?.print && def.data && features.includes(def.feature)) {
      try {
        const own = def.data(migrateNode(def, node).settings, scope, types);
        needs.push(...own.filter((need): need is RecordNeed => need.source === 'records'));
      } catch {
        // a block whose settings do not open prints nothing
      }
    }
    for (const child of [node.children, ...Object.values(node.slots ?? {})]) child?.forEach(visit);
  };
  if (types.some((t) => t.access.export?.allow === false)) visit(page.root);
  return (
    needs.some((n) => n.kind === 'record' && refused(n)) ||
    (needs.length > 0 && needs.every(refused))
  );
}

function useMe() {
  const { api } = useRuntime('an open page');
  // `RuntimeDataProvider` renders its children only once `me.get` has answered.
  const me = useQuery({ queryKey: ME_KEY, queryFn: () => api.me.get() });
  return { userId: me.data?.user.id ?? null, tenantId: me.data?.tenant.id ?? '' };
}

export interface OpenPageProviderProps {
  page: ResolvedPage;
  params: Record<string, ScopeValue>;
  drawer?: boolean;
  children: ReactNode;
}

/**
 * Key it by page id: a page opened anew starts with fresh variables. A report page opened before the
 * code of its periods is there shows nothing of itself, and asks nothing, until it is; when that
 * cannot be loaded the page fails as one whose code is missing.
 */
export function OpenPageProvider(props: OpenPageProviderProps) {
  // Asked once: a page that gets such a bar while it is open keeps the variables it has.
  const [waits, setWaits] = useState(() => awaitsPeriods(props.page.root));
  useEffect(() => {
    if (!waits) return;
    loadPeriods().then(
      () => setWaits(false),
      (error: unknown) =>
        setWaits(() => {
          throw error;
        }),
    );
  }, [waits]);
  return waits ? <div data-slot="page-loading" aria-busy="true" /> : <StartedPage {...props} />;
}

function StartedPage({ page, params, drawer = false, children }: OpenPageProviderProps) {
  const rt = useRuntime('an open page');
  const { userId, tenantId } = useMe();
  const queryClient = useQueryClient();
  const changes = useRecordChanges();
  const blocks = useBlockRuntime('an open page');
  const { run, blocks: ownBlocks } = useOperationsOfPage(rt, blocks);
  const { features } = blocks;
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const { t: tw } = useTranslation('workflows');
  const [once] = useState(createOnce);
  const [vars, setVars] = useState(() =>
    initialVars(page, {
      now: new Date().toISOString(),
      timeZone: browserTimeZone() ?? 'UTC',
      features,
    }),
  );

  const paramsKey = JSON.stringify(params);
  // The parameters count as changed when their JSON does.
  const stableParams = useMemo(() => params, [paramsKey]);

  const scope = useMemo<Scope>(
    () => ({ user: { id: userId }, now: new Date().toISOString(), page: stableParams, vars }),
    [userId, stableParams, vars],
  );

  // One function for as long as the page is open, also when its configuration changes meanwhile:
  // blocks keep by it what they know of the open page (the start values of the report parameters).
  const pageNow = useRef(page);
  pageNow.current = page;
  const setVariable = useCallback((name: string, value: ScopeValue) => {
    const { key, vars: declared } = pageNow.current;
    if (!declared.some((v) => v.name === name)) {
      console.warn(`setVariable ignored: page "${key}" has no variable "${name}"`);
      return;
    }
    setVars((prev) => (Object.is(prev[name], value) ? prev : { ...prev, [name]: value }));
  }, []);

  const { api, location, navigate, config } = rt;
  // What follows an operation runs later than the press: with the variables and the address of then.
  const now = useRef({ scope, location });
  now.current = { scope, location };
  const runner = useMemo(() => {
    const env: ActionEnv = {
      scope: () => ({ ...now.current.scope, now: new Date().toISOString() }),
      openPage: (pageId, p) => navigate(pageHref(pageId, p)),
      openDrawer: (pageId, p) => navigate(drawerHref(now.current.location, pageId, p)),
      openModal: (pageId, p) => navigate(modalHref(now.current.location, pageId, p)),
      setVariable,
      changes,
      ...(run ? { runOperation: run } : {}),
      runWorkflow: async (workflowId, recordId) => {
        // Of whoever pressed: the next person is not told how it ended.
        const own = ownCache(queryClient);
        // One at a time on a page, whichever button it is.
        await once('runWorkflow', async () => {
          try {
            const { workflows } = api;
            if (!workflows) throw new Error('no workflows client');
            await askFor(own)(() =>
              workflows.start({
                workflowId,
                ...(recordId ? { recordId } : {}),
                commandId: newId(),
              }),
            );
            toast.success(tw('started'));
          } catch (error) {
            if (!own.mine()) return;
            toast.error(tw(`startErrors.${startErrorKey(error)}`));
          }
        });
      },
      currentVersion: async (typeId, id) => {
        let row: RecordRow | null;
        try {
          row = await queryClient.fetchQuery({
            queryKey: recordKey(tenantId, typeId, id),
            queryFn: async () => (await api.records.get({ typeId, id })) as RecordRow | null,
            staleTime: 0,
          });
        } catch (error) {
          throw toDataError(error);
        }
        if (!row) throw new RuntimeDataError('NOT_FOUND', `record ${id} was not found`);
        return row.version;
      },
    };
    const base = createActionRunner(env);
    if (
      !features.includes('records.pdf') ||
      printRefused(page, rt.registry, features, scope, config.recordTypes)
    )
      return base;
    // The PDF of the open page, through the block print renderer (feature `records.pdf`).
    const printPage = () => {
      // A page of this user's records is no file of the next one's, and what it still reads is not
      // asked in their name (`ownCache`).
      const own = ownCache(queryClient);
      const { mine } = own;
      const env = {
        page,
        registry: rt.registry,
        api: askedThrough(api, askFor(own)),
        features,
        scope: { ...scope, now: new Date().toISOString() },
        recordTypes: config.recordTypes,
        lang,
        t: (key: string) => t(key),
      };
      // Loaded with the first print: no page needs it to be drawn.
      import('../print/printPage.ts')
        .then(({ savePagePdf }) => savePagePdf(env, mine))
        .catch((error: unknown) => {
          if (!mine()) return;
          // The message is `EXPORT_REFUSED` of printPage.ts, which is loaded with the print only.
          const refused = (error as Error | null)?.message === 'export_refused';
          toast.error(t(refused ? 'pdf.refused' : 'pdf.failed'));
          if (!refused) console.warn('the PDF could not be made', error);
        });
    };
    return { ...base, printPage };
  }, [
    scope,
    navigate,
    location,
    setVariable,
    changes,
    run,
    queryClient,
    tenantId,
    api,
    once,
    features,
    page,
    lang,
    t,
    tw,
    rt.registry,
    config.recordTypes,
  ]);

  const pageScope = useMemo<PageScope>(
    () => ({ pageId: page.id, scope, recordTypes: config.recordTypes, setVariable }),
    [page.id, scope, config.recordTypes, setVariable],
  );

  const value = useMemo<OpenPage>(
    () => ({ page, drawer, scope, pageScope, runner }),
    [page, drawer, scope, pageScope, runner],
  );
  return (
    <PageCtx.Provider value={value}>
      <BlockRuntimeContext.Provider value={ownBlocks}>{children}</BlockRuntimeContext.Provider>
    </PageCtx.Provider>
  );
}
