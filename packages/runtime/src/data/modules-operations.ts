// Which operations of the modules there are for this person (design part 60, 4.3). A name is looked up
// in the catalogue of `@erp/module-registry`, a file of its own that is loaded with the first question
// about a name and never before. Who may use one is read from its entry there and from `me.get`, and
// nowhere else; the server decides again at each call.
import type { ModulesAccess, OperationInfo } from '@erp/blocks';
import type {
  CatalogueEntry,
  CatalogueOperation,
  CatalogueRights,
} from '@erp/module-registry/catalogue';

/** Gives the entries of a catalogue. */
export type LoadCatalogue = () => Promise<readonly CatalogueEntry[]>;

/** The catalogue of the tenant app. */
export const clientCatalogue: LoadCatalogue = async () => {
  const { default: entries } = await import('@erp/module-registry/catalogue.json');
  // The generator wrote the file from these types; TypeScript reads `kind` in it as `string`.
  return entries as unknown as CatalogueEntry[];
};

/** What `me.get` says of a person's rights. */
export interface PersonRights {
  readonly features: readonly string[];
  readonly grants: Readonly<Partial<Record<string, boolean>>>;
}

/** An operation: its entry, and the part of it a block may know. */
export interface KnownOperation {
  readonly entry: CatalogueOperation;
  readonly info: OperationInfo;
}
type Operations = ReadonlyMap<string, KnownOperation>;

/** The operations of one catalogue, as a store of React. */
export interface OperationsStore {
  subscribe(listener: () => void): () => void;
  /** Null until the catalogue is there. */
  get(): Operations | null;
  /**
   * Loads the catalogue, unless it is there or under way; one that failed is tried again. Ends with the
   * load, also with one that failed, and never rejects.
   */
  ask(): Promise<void>;
}

/** The entry as a block sees it: how it is called and who may do so stay here. */
function infoOf(entry: CatalogueOperation): OperationInfo {
  const { name, labelKey, helpKey, args, row, batchArg, confirm, result } = entry;
  return Object.freeze({
    name,
    labelKey,
    args,
    ...(helpKey === undefined ? {} : { helpKey }),
    ...(row === undefined ? {} : { row }),
    ...(batchArg === undefined ? {} : { batchArg }),
    ...(confirm === undefined ? {} : { confirm }),
    ...(result === undefined ? {} : { result }),
  });
}

function createStore(load: LoadCatalogue): OperationsStore {
  let operations: Operations | null = null;
  let loading: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const start = async (): Promise<void> => {
    try {
      const known = new Map<string, KnownOperation>();
      for (const entry of await load()) {
        if (entry.kind === 'operation' && !entry.retired) {
          known.set(entry.name, { entry, info: infoOf(entry) });
        }
      }
      operations = known;
    } catch (error) {
      // Nobody is told: whoever draws again asks again.
      console.warn('the catalogue of the modules could not be loaded', error);
      return;
    }
    for (const listener of [...listeners]) listener();
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get: () => operations,
    async ask() {
      if (operations) return;
      loading ??= start().finally(() => {
        loading = null;
      });
      await loading;
    },
  };
}

const stores = new WeakMap<LoadCatalogue, OperationsStore>();

/** The one store of a loader: a catalogue is code of the app and the same for everybody. */
export function operationsStore(load: LoadCatalogue): OperationsStore {
  let store = stores.get(load);
  if (!store) {
    store = createStore(load);
    stores.set(load, store);
  }
  return store;
}

/** Whether the person may use the part. Nobody may who lacks the key, or where it names none. */
function mayUse(part: CatalogueRights, { features, grants }: PersonRights): boolean {
  const { feature, grant, permission } = part;
  if (feature === undefined || !features.includes(feature)) return false;
  // A right of the staff, of which `me.get` of a tenant says nothing.
  if (permission !== undefined) return false;
  if (grant === undefined) return true;
  const holds = (key: string) => Object.hasOwn(grants, key) && grants[key] === true;
  return typeof grant === 'string' ? holds(grant) : grant.some(holds);
}

/** An operation this person may use; else null. */
export function operationFor(
  operations: Operations | null,
  name: string,
  rights: PersonRights,
): KnownOperation | null {
  const known = operations?.get(name);
  return known && mayUse(known.entry, rights) ? known : null;
}

/**
 * `ModulesAccess.operation` for a person. `operations` is what `store` held when it was made: when the
 * catalogue comes, the provider makes another one.
 */
export function operationAccess(
  store: OperationsStore,
  operations: Operations | null,
  rights: PersonRights,
): ModulesAccess['operation'] {
  return (name) => {
    if (!operations) {
      void store.ask();
      return null;
    }
    return operationFor(operations, name, rights)?.info ?? null;
  };
}

const nothing = () => {};
const ROWS: ReturnType<ModulesAccess['useRows']> = Object.freeze({
  status: 'unavailable',
  rows: [],
  hidden: [],
  error: null,
  hasMore: false,
  loadMore: nothing,
  refetch: nothing,
});
const ROW: ReturnType<ModulesAccess['useOne']> = Object.freeze({
  status: 'unavailable',
  row: null,
  hidden: [],
  error: null,
  refetch: nothing,
});

/** What nobody fills yet, as the hooks of `@erp/blocks` answer without modules. */
const UNAVAILABLE: Omit<ModulesAccess, 'operation' | 'run'> = {
  view: () => null,
  useRows: () => ROWS,
  useOne: () => ROW,
  settings: () => null,
  settingsHref: () => null,
};

/** `there`, what other parts of the runtime gave already, with the two members of operations. */
export function withOperations(
  there: Partial<ModulesAccess> | undefined,
  own: Pick<ModulesAccess, 'operation' | 'run'>,
): ModulesAccess {
  return { ...UNAVAILABLE, ...there, ...own };
}
