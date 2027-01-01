// Gives the blocks `BlockRuntime.modules` (design part 60, 4.3) where the client can call a procedure
// by its path: which operations there are for this person, and the run of one, which knows the open
// page it is for. They are laid over the `modules` of `RuntimeDataProvider` (`data/modules.ts`), whose
// views stay as they are; where it gives none, there are no operations either.
//
// The press is settled here, in the tick in which it happens: whose it is, a copy of what it was
// given, and that it runs once. The run itself (`data/modules-run.ts`) is loaded with the first one.
import {
  type BlockRuntime,
  BlockRuntimeContext,
  type EventPayload,
  type ModulesAccess,
  type ModuleValues,
  type OperationOutcome,
  type OperationRunOptions,
  useBlockRuntime,
} from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { ownCache, ownerOf } from '../data/cache.ts';
import type { RuntimeApi } from '../data/index.ts';
import { ME_KEY } from '../data/keys.ts';
import {
  clientCatalogue,
  type LoadCatalogue,
  operationAccess,
  operationsStore,
  type PersonRights,
} from '../data/modules-operations.ts';
import type { CallingApi, Press, RunAround, RunParts } from '../data/modules-run.ts';
import { type RuntimeShared, useRuntime } from './context.tsx';
import { createOnce } from './once.ts';
import { useFocusReturn } from './opener.ts';
import { NO_PAGE, type PageFacts, pageOf } from './page-of.ts';

/** What a press comes with beside the args: a block gives the first two, a bound event the others. */
export interface PressOptions extends OperationRunOptions {
  /** The args the person is asked for. */
  ask?: readonly string[];
  /** The payload of the event: the row's `id` and `version`, when it has them. */
  event?: EventPayload;
  /** Called once after a run that ended well, with the members of the answer's row. */
  after?(row: EventPayload): unknown;
}
export type PageRun = (
  name: string,
  args: ModuleValues,
  opts?: PressOptions,
) => Promise<OperationOutcome>;

/** The run for one page. */
export type RunFor = (page: PageFacts) => PageRun;

/** What a press finds around it, read anew at each. */
export type Around = Omit<RunAround, 'own' | 'client' | 'tenantId' | 'page' | 'again'>;

const notRun = (name: string, error: unknown): OperationOutcome => {
  console.warn(`operation "${name}" did not run`, error);
  return { status: 'unavailable' };
};

/**
 * The runs of one provider, so of one person: one guard for all its pages. `around` answers null
 * where nothing can be called: a press there starts nothing.
 */
export function createRunFor(client: QueryClient, around: () => Around | null): RunFor {
  const drawnFor = ownCache(client);
  const once = createOnce();
  return (page) =>
    async (name, args, { ask, event, row, version, after } = {}) => {
      const own = ownCache(client);
      const owner = ownerOf(client);
      // Nobody is known yet, or what was pressed was drawn for the person before.
      if (!owner || !drawnFor.mine()) return { status: 'cancelled' };
      let press: Press;
      let key: string;
      try {
        const from = event && { id: event.id, version: event.version };
        press = { ...structuredClone({ name, args, ask, row, version, event: from }), after };
        const sorted = Object.entries(press.args).sort(([a], [b]) => (a < b ? -1 : 1));
        key = JSON.stringify([name, sorted, (press.row ?? press.event)?.id]);
      } catch (error) {
        // It was given what cannot be sent.
        return notRun(name, error);
      }
      const now = around();
      // Also for a block that kept the `run` it was given while the client could still call.
      if (!now) return { status: 'unavailable' };
      const again: RunAround['again'] = (work) => once(key, work);
      const running = once(key, async (): Promise<OperationOutcome> => {
        try {
          const { runOperation } = await import('../data/modules-run.ts');
          const tenantId = owner.tenant.id;
          return await runOperation(press, { ...now, own, client, tenantId, page, again });
        } catch (error) {
          // Nothing was called: the code of the run did not come.
          return notRun(name, error);
        }
      });
      return running ?? { status: 'cancelled' };
    };
}

/** The run each open page binds to itself; a context of the runtime that blocks do not see. */
const RunCtx = createContext<RunFor | null>(null);
RunCtx.displayName = 'RunCtx';

/** What a block gets of a run: what only a bound event may say of itself is left out. */
const runOfBlocks =
  (run: PageRun): ModulesAccess['run'] =>
  (name, args, opts) =>
    run(name, args, { row: opts?.row, version: opts?.version });

/** A bare oRPC client answers any property (`RuntimeApi.call`). */
const canCall = (api: RuntimeApi): api is CallingApi => Object.hasOwn(api, 'call');

const NO_RIGHTS: PersonRights = { features: [] };

const NO_PARTS: RunParts = {};

export interface OperationsProviderProps {
  children: ReactNode;
  /** The catalogue to look names up in, by default that of the tenant app. */
  catalogue?: LoadCatalogue;
  /** What asks the person before an operation runs, in place of the parts of the same name here. */
  parts?: RunParts;
  /** Another run than that of the runtime. */
  runFor?: RunFor;
}

/** Inside `RuntimeDataProvider`, around everything that draws blocks. */
export function OperationsProvider({
  children,
  catalogue = clientCatalogue,
  parts = NO_PARTS,
  runFor: given,
}: OperationsProviderProps) {
  const { api, preview, config } = useRuntime('OperationsProvider');
  const blocks = useBlockRuntime('OperationsProvider');
  const client = useQueryClient();
  const { i18n } = useTranslation();
  // Only looks: `RuntimeDataProvider` reads `me.get`, and draws its children once it has answered.
  const me = useQuery({ queryKey: ME_KEY, queryFn: () => api.me.get(), enabled: false });
  const { features, grants } = me.data ?? NO_RIGHTS;
  const store = operationsStore(catalogue);
  const operations = useSyncExternalStore(store.subscribe, store.get);
  // The data layer gives it for a person who is known, and decides once whether its client can call by
  // a name. The client is asked at each drawing here: one given later that has no `call` of its own
  // runs nothing, and is told of no operation.
  const calling = canCall(api) ? api : undefined;
  const there = calling && blocks.modules;
  // The form of an operation, drawn here and loaded with its first use.
  const [drawn, setDrawn] = useState<ReactNode>(null);
  const back = useFocusReturn(drawn !== null);
  const [asks] = useState<RunParts>(() => ({
    form: async (ask) => {
      // Taken before the code comes: the form is for who pressed, and for nobody after them.
      const own = ownCache(client);
      const { askForm } = await import('./OperationForm.tsx');
      return askForm(ask, own, setDrawn, back);
    },
  }));
  const around = useRef<Around | null>(null);
  around.current = calling
    ? {
        api: calling,
        i18n,
        preview: preview === true,
        recordTypes: config.recordTypes,
        operations: store,
        modules: there,
        parts: { ...asks, ...parts },
      }
    : null;
  const [ownRun] = useState(() => createRunFor(client, () => around.current));
  const runFor = given ?? ownRun;
  const modules = useMemo(
    () =>
      there && {
        ...there,
        operation: operationAccess(store, operations, { features, grants }),
        run: runOfBlocks(runFor(NO_PAGE)),
      },
    [there, store, operations, features, grants, runFor],
  );
  const value = useMemo(() => (modules ? { ...blocks, modules } : blocks), [blocks, modules]);
  return (
    <RunCtx.Provider value={there ? runFor : null}>
      <BlockRuntimeContext.Provider value={value}>{children}</BlockRuntimeContext.Provider>
      {drawn}
    </RunCtx.Provider>
  );
}

/**
 * For the tree of an open page: its run, and the block runtime above it with that run in `modules`.
 * Where the runtime above has no `modules`, as that of an `AnswerScreen`, nothing runs.
 */
export function useOperationsOfPage(
  rt: RuntimeShared,
  blocks: BlockRuntime,
): { run: PageRun | null; blocks: BlockRuntime } {
  const runFor = useContext(RunCtx);
  const { ours, general } = pageOf(rt, blocks);
  return useMemo(() => {
    const { modules } = blocks;
    if (!modules || !runFor) return { run: null, blocks };
    const run = runFor({ ours, general });
    return { run, blocks: { ...blocks, modules: { ...modules, run: runOfBlocks(run) } } };
  }, [blocks, runFor, ours, general]);
}
