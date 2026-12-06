// One open page: its parameters (read from the address by the caller), its variables (component
// state seeded from their `initial` values), the scope expressions and operands read, and the
// actions its blocks run. Provides `PageCtx`, which `usePageScope` and `useAction` read.
import type { PageScope } from '@erp/blocks';
import type { PageVariable, ResolvedPage } from '@erp/config';
import type { Scope, ScopeValue } from '@erp/records/expr';
import type { RecordRow } from '@erp/records/model';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { type ActionEnv, createActionRunner } from '../actions.ts';
import { RuntimeDataError, toDataError, useRecordChanges } from '../data/index.ts';
import { ME_KEY, recordKey } from '../data/keys.ts';
import { type OpenPage, PageCtx, useRuntime } from './context.tsx';
import { drawerHref, pageHref } from './location.ts';

/** The variables of a page as they start: `initial`, else null. */
export function initialVars(vars: readonly PageVariable[]): Record<string, ScopeValue> {
  const out: Record<string, ScopeValue> = {};
  for (const v of vars) out[v.name] = v.initial ?? null;
  return out;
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

/** Key it by page id: a page opened anew starts with fresh variables. */
export function OpenPageProvider({
  page,
  params,
  drawer = false,
  children,
}: OpenPageProviderProps) {
  const rt = useRuntime('an open page');
  const { userId, tenantId } = useMe();
  const queryClient = useQueryClient();
  const changes = useRecordChanges();
  const [vars, setVars] = useState(() => initialVars(page.vars));

  const paramsKey = JSON.stringify(params);
  // The parameters count as changed when their JSON does.
  const stableParams = useMemo(() => params, [paramsKey]);

  const scope = useMemo<Scope>(
    () => ({ user: { id: userId }, now: new Date().toISOString(), page: stableParams, vars }),
    [userId, stableParams, vars],
  );

  const setVariable = useCallback(
    (name: string, value: ScopeValue) => {
      if (!page.vars.some((v) => v.name === name)) {
        console.warn(`setVariable ignored: page "${page.key}" has no variable "${name}"`);
        return;
      }
      setVars((prev) => (Object.is(prev[name], value) ? prev : { ...prev, [name]: value }));
    },
    [page],
  );

  const { api, location, navigate, config } = rt;
  const runner = useMemo(() => {
    const env: ActionEnv = {
      scope: () => ({ ...scope, now: new Date().toISOString() }),
      openPage: (pageId, p) => navigate(pageHref(pageId, p)),
      openDrawer: (pageId, p) => navigate(drawerHref(location, pageId, p)),
      setVariable,
      changes,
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
    return createActionRunner(env);
  }, [scope, navigate, location, setVariable, changes, queryClient, tenantId, api]);

  const pageScope = useMemo<PageScope>(
    () => ({ pageId: page.id, scope, recordTypes: config.recordTypes, setVariable }),
    [page.id, scope, config.recordTypes, setVariable],
  );

  const value = useMemo<OpenPage>(
    () => ({ page, drawer, scope, pageScope, runner }),
    [page, drawer, scope, pageScope, runner],
  );
  return <PageCtx.Provider value={value}>{children}</PageCtx.Provider>;
}
