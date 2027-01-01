// Gives the blocks `BlockRuntime.modules` (design part 60, 4.3) where the client can call a procedure
// by its path: which operations there are for this person, and the run of one, which knows the open
// page it is for. What other parts of the runtime put into `modules` stays as it is.
import {
  type BlockRuntime,
  BlockRuntimeContext,
  type ModulesAccess,
  useBlockRuntime,
} from '@erp/blocks';
import { useQuery } from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useMemo, useSyncExternalStore } from 'react';
import { ME_KEY } from '../data/keys.ts';
import {
  clientCatalogue,
  type LoadCatalogue,
  operationAccess,
  operationsStore,
  type PersonRights,
  withOperations,
} from '../data/modules-operations.ts';
import { type RuntimeShared, useRuntime } from './context.tsx';
import { NO_PAGE, type PageFacts, pageOf } from './page-of.ts';

/** `ModulesAccess.run` for one page. */
export type RunFor = (page: PageFacts) => ModulesAccess['run'];

/** Nothing runs yet (TBLK3S02b). */
const nothingRuns: RunFor = () => async () => ({ status: 'unavailable' });

/** The run each open page binds to itself; a context of the runtime that blocks do not see. */
const RunCtx = createContext<RunFor | null>(null);
RunCtx.displayName = 'RunCtx';

const NO_RIGHTS: PersonRights = { features: [], grants: {} };

export interface OperationsProviderProps {
  children: ReactNode;
  /** The catalogue to look names up in, by default that of the tenant app. */
  catalogue?: LoadCatalogue;
  runFor?: RunFor;
}

/** Inside `RuntimeDataProvider`, around everything that draws blocks. */
export function OperationsProvider({
  children,
  catalogue = clientCatalogue,
  runFor = nothingRuns,
}: OperationsProviderProps) {
  const { api } = useRuntime('OperationsProvider');
  const blocks = useBlockRuntime('OperationsProvider');
  // A bare oRPC client answers any property (`RuntimeApi.call`).
  const canCall = Object.hasOwn(api, 'call');
  // Only looks: `RuntimeDataProvider` reads `me.get`, and draws its children once it has answered.
  const me = useQuery({ queryKey: ME_KEY, queryFn: () => api.me.get(), enabled: false });
  const { features, grants } = me.data ?? NO_RIGHTS;
  const store = operationsStore(catalogue);
  const operations = useSyncExternalStore(store.subscribe, store.get);
  const there = blocks.modules;
  const modules = useMemo(
    () =>
      canCall
        ? withOperations(there, {
            operation: operationAccess(store, operations, { features, grants }),
            run: runFor(NO_PAGE),
          })
        : undefined,
    [canCall, there, store, operations, features, grants, runFor],
  );
  const value = useMemo(() => (modules ? { ...blocks, modules } : blocks), [blocks, modules]);
  return (
    <RunCtx.Provider value={canCall ? runFor : null}>
      <BlockRuntimeContext.Provider value={value}>{children}</BlockRuntimeContext.Provider>
    </RunCtx.Provider>
  );
}

/**
 * The block runtime for the tree of an open page: that above it, with the run bound to this page. One
 * without `modules`, as that of an `AnswerScreen`, gets none.
 */
export function useBlocksOfPage(rt: RuntimeShared, blocks: BlockRuntime): BlockRuntime {
  const runFor = useContext(RunCtx);
  const { ours, general } = pageOf(rt, blocks);
  return useMemo(() => {
    const { modules } = blocks;
    if (!modules || !runFor) return blocks;
    return { ...blocks, modules: { ...modules, run: runFor({ ours, general }) } };
  }, [blocks, runFor, ours, general]);
}
