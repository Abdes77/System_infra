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
import type { LiveObject, PageBody, ResolvedRecordType, ResolvedView } from '@erp/config';
import { createContext, type ReactNode, useContext, useMemo } from 'react';
import type { FormLookups } from '../forms/index.ts';
import { typesOf } from '../schema-editor/model.ts';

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

const ALL = { allow: true } as const;
const NO_IDS: ReadonlySet<string> = new Set();

/**
 * The record types and fields of the draft the builder was given, as the canvas's blocks read them:
 * they name a field and draw a form, a list or a board as laid out. No record is read and no action
 * runs, so no right is worked out here.
 */
export function designRecordTypes(objects: readonly LiveObject[]): ResolvedRecordType[] {
  return typesOf(objects, NO_IDS).map((type) => ({
    ...type.body,
    id: type.id,
    key: type.key,
    fields: type.fields.map((f) => ({ ...f.body, id: f.id, key: f.key, readonly: false })),
    access: { read: ALL, create: ALL, update: ALL, delete: ALL },
  }));
}

// One value for every render: a block that watches its rows sees no change.
const NO_ROWS = {
  status: 'success',
  rows: [],
  error: null,
  hasMore: false,
  loadMore: none,
  refetch: none,
} as const;
const NO_ROW = { status: 'success', row: null, error: null, refetch: none } as const;
const NO_GROUPS = { status: 'success', groups: [], truncated: false, error: null } as const;
const NO_LABELS = { status: 'success', labels: {} } as const;

/**
 * A block runtime for the canvas: no data, no actions, the tenant's features. With the draft's
 * `views` a block that names one finds it, and says of itself only what it says without a view.
 */
export function designRuntime(
  features: readonly string[],
  pageId: string,
  views?: readonly ResolvedView[],
  recordTypes: readonly ResolvedRecordType[] = [],
): BlockRuntime {
  const now = new Date().toISOString();
  const scope = { user: { id: null }, now, page: {}, vars: {} };
  return {
    features,
    ...(views ? { views } : {}),
    useRecords: () => NO_ROWS as unknown as ReturnType<BlockRuntime['useRecords']>,
    useRecord: () => NO_ROW,
    useTotals: () => NO_GROUPS as unknown as ReturnType<BlockRuntime['useTotals']>,
    useLabels: () => NO_LABELS,
    useAction: () => idle,
    usePageScope: () => ({ pageId, scope, recordTypes, setVariable: none }),
  };
}

export function DesignRuntime({
  features,
  pageId,
  views,
  recordTypes,
  children,
}: {
  features: readonly string[];
  pageId: string;
  views?: readonly ResolvedView[];
  recordTypes?: readonly ResolvedRecordType[];
  children: ReactNode;
}) {
  const runtime = useMemo(
    () => designRuntime(features, pageId, views, recordTypes),
    [features, pageId, views, recordTypes],
  );
  return <BlockRuntimeContext.Provider value={runtime}>{children}</BlockRuntimeContext.Provider>;
}
