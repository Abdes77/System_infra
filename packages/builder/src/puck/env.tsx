// What the parts of the visual editor share: the tenant's lookups for the settings form and a
// block runtime for the design canvas. The canvas draws the real blocks in preview mode: their
// components run as in the app, but the runtime hands them no records and no network, and an
// action does nothing. Data still reaches a block only through the hooks of `@erp/blocks`.
import {
  type ActionRunner,
  type BlockRegistry,
  type BlockRuntime,
  BlockRuntimeContext,
} from '@erp/blocks';
import type { PageBody, ResolvedView } from '@erp/config';
import { createContext, type ReactNode, useContext, useMemo } from 'react';
import type { FormLookups } from '../forms/index.ts';

export interface VisualEnv {
  lookups: FormLookups;
  registry: BlockRegistry;
  /** The page being edited: what a block's events can hand on to a workflow. */
  page?: PageBody | undefined;
  /** The feature keys that are on: whether an event may run a workflow. */
  features?: readonly string[] | undefined;
}

const Env = createContext<VisualEnv | null>(null);
export const VisualEnvProvider = Env.Provider;

export function useVisualEnv(): VisualEnv {
  const value = useContext(Env);
  if (!value) throw new Error('useVisualEnv must be used inside the visual editor');
  return value;
}

const none = () => {};
const idle: ActionRunner = {
  run: async () => {},
  createRecord: () => Promise.reject(new Error('preview mode: nothing is changed')),
  updateRecord: () => Promise.reject(new Error('preview mode: nothing is changed')),
  removeRecord: () => Promise.reject(new Error('preview mode: nothing is changed')),
};

/**
 * A block runtime for the canvas: no data, no actions, the tenant's features. With the draft's
 * `views` a block that names one finds it, and says of itself only what it says without a view.
 */
export function designRuntime(
  features: readonly string[],
  pageId: string,
  views?: readonly ResolvedView[],
): BlockRuntime {
  const now = new Date().toISOString();
  const scope = { user: { id: null }, now, page: {}, vars: {} };
  return {
    features,
    ...(views ? { views } : {}),
    useRecords: () => ({
      status: 'success',
      rows: [],
      error: null,
      hasMore: false,
      loadMore: none,
      refetch: none,
    }),
    useRecord: () => ({ status: 'success', row: null, error: null, refetch: none }),
    useTotals: () => ({ status: 'success', groups: [], truncated: false, error: null }),
    useLabels: () => ({ status: 'success', labels: {} }),
    useAction: () => idle,
    usePageScope: () => ({ pageId, scope, recordTypes: [], setVariable: none }),
  };
}

export function DesignRuntime({
  features,
  pageId,
  views,
  children,
}: {
  features: readonly string[];
  pageId: string;
  views?: readonly ResolvedView[];
  children: ReactNode;
}) {
  const runtime = useMemo(() => designRuntime(features, pageId, views), [features, pageId, views]);
  return <BlockRuntimeContext.Provider value={runtime}>{children}</BlockRuntimeContext.Provider>;
}
