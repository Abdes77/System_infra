// The run of an operation (design part 60, 4.3): what one press does, from the first refusal to what
// follows a run that ended well. A chunk of its own, loaded with the first run together with its texts
// (the namespace `modules`, in no list of those loaded at the start). `OperationsProvider` settles at
// the press what must not wait for this file: whose press it is, the guard, and a copy of all it was
// given.
//
// Everything that is waited for goes through `askFor` of that person: once somebody else is signed in,
// or the session has ended, the run ends there without a word.
import type { EventPayload, ModuleRow, ModulesAccess, OperationOutcome } from '@erp/blocks';
import type { ResolvedRecordType } from '@erp/config';
import { newId } from '@erp/db/id';
import { namespacesOf, type useTranslation } from '@erp/i18n';
import type { CatalogueOperation } from '@erp/module-registry/catalogue';
import { toast } from '@erp/ui';
import { type ProblemMap, problemOf } from '@erp/ui/problem';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import type { PageFacts } from '../render/page-of.ts';
import {
  type OwnCache,
  offlineOf,
  onClientLeft,
  onRuntimeCacheCleared,
  rereadType,
} from './cache.ts';
import { errorCodeOf, OfflineError, RuntimeDataError, toDataError } from './errors.ts';
import { ME_KEY } from './keys.ts';
import { type OperationsStore, operationFor, type PersonRights } from './modules-operations.ts';
import { askFor } from './own.ts';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

type Values = Readonly<Record<string, unknown>>;

/** What was pressed: a copy made at the press, which nobody else holds. */
export interface Press {
  readonly name: string;
  readonly args: Values;
  /** The args the person is asked for. */
  readonly ask?: readonly string[] | undefined;
  readonly row?: ModuleRow | undefined;
  readonly version?: number | undefined;
  /** What a version is read from in the payload of the event. */
  readonly event?: { readonly id?: unknown; readonly version?: unknown } | undefined;
  /** What follows a run that ended well, given the members of the answer's row. */
  readonly after?: ((row: EventPayload) => unknown) | undefined;
}

/**
 * The parts that ask the person. Each answers null or false when the person takes it back. An
 * operation that needs one that is not there does not run.
 */
export interface RunParts {
  /** Asks for the args `names`; answers all values, those it did not ask for among them. */
  form?(ask: {
    entry: CatalogueOperation;
    names: readonly string[];
    values: Values;
  }): Promise<Values | null>;
  /** Asks whether it shall be done with exactly these values, which are then sent. */
  question?(ask: {
    entry: CatalogueOperation;
    values: Values;
    row?: ModuleRow | undefined;
  }): Promise<boolean>;
}

/** A client that can call a procedure by its path. */
export type CallingApi = RuntimeApi & Required<Pick<RuntimeApi, 'call'>>;

/** What surrounds a run. */
export interface RunAround {
  /** The cache of the person who pressed, taken at the press. */
  readonly own: OwnCache;
  readonly client: QueryClient;
  readonly tenantId: string;
  readonly api: CallingApi;
  readonly i18n: ReturnType<typeof useTranslation>['i18n'];
  readonly page: PageFacts;
  readonly preview: boolean;
  readonly recordTypes: readonly Pick<ResolvedRecordType, 'id' | 'key'>[];
  readonly operations: OperationsStore;
  /** What is there of the modules: TBLK2 gives `reread`, which reads views again by their names. */
  readonly modules:
    | (Partial<ModulesAccess> & { reread?(views: readonly string[]): void })
    | undefined;
  readonly parts: RunParts;
  /** The guard of this press once more, for *Try again*: null when the same one is under way. */
  again<T>(work: () => Promise<T>): Promise<T> | null;
}

const CANCELLED: OperationOutcome = { status: 'cancelled' };
const UNAVAILABLE: OperationOutcome = { status: 'unavailable' };
const UNKNOWN: OperationOutcome = { status: 'unknown' };
const DONE: OperationOutcome = { status: 'done' };

/** How long *Try again* is offered. */
const OFFER_MS = 60_000;

/** The general words of a refusal, for what the operation has no words of its own. */
const GENERAL: ProblemMap = {
  FORBIDDEN: 'modules:run.errors.forbidden',
  NOT_FOUND: 'modules:run.errors.notFound',
  VALIDATION: 'modules:run.errors.validation',
  CONFLICT: 'modules:run.errors.conflict',
  RATE_LIMITED: 'modules:run.errors.busy',
  TENANT_BUSY: 'modules:run.errors.busy',
  TENANT_MOVING: 'modules:run.errors.moving',
};

/**
 * Refusals the app itself tells the person of, whoever called. It does so of `SERVICE_UNAVAILABLE` too,
 * but that is no refusal: whether it was done, and *Try again*, only the run can say.
 */
const SAID_BY_THE_APP: ReadonlySet<unknown> = new Set([
  'QUOTA_EXCEEDED',
  'TENANT_READ_ONLY',
  'UNAUTHENTICATED',
]);

const NO_ANSWER_CODES: ReadonlySet<unknown> = new Set([
  'INTERNAL_SERVER_ERROR',
  'BAD_GATEWAY',
  'SERVICE_UNAVAILABLE',
  'GATEWAY_TIMEOUT',
]);

/**
 * True when nobody can say whether the operation was done: no answer, one of 500 and above, also of a
 * proxy in between, or one that cannot be read. Only a refusal says that it was not.
 */
function nobodyKnows(error: unknown): boolean {
  const code = errorCodeOf(error);
  if (NO_ANSWER_CODES.has(code)) return true;
  const status = (error as { status?: unknown } | null | undefined)?.status;
  return typeof status === 'number' ? status < 400 || status >= 500 : code === undefined;
}

/** *Try again* as it stands on the screen, by the id of its message: whose it is. */
const offered = new Map<string, () => boolean>();
const withdraw = () => {
  for (const [id, mine] of offered) {
    if (mine()) continue;
    offered.delete(id);
    toast.dismiss(id);
  }
};
onClientLeft(withdraw);
onRuntimeCacheCleared(withdraw);

const own = (values: Values, name: string): unknown =>
  Object.hasOwn(values, name) ? values[name] : undefined;

/** The version that is sent: that of a row only when the operation runs on that very row. */
function versionOf({ version, row, event }: Press, id: unknown): number | undefined {
  const versionOfRow = (one: Press['event']) =>
    typeof id === 'string' && one?.id === id ? one.version : undefined;
  const given = [version, versionOfRow(row), versionOfRow(event)];
  return given.find((one): one is number => typeof one === 'number' && Number.isFinite(one));
}

/** The input an operation with its own `toInput` makes; its declaration is loaded for it. */
async function ownInput(
  name: string,
  values: Values,
  context: { version?: number; commandId?: string },
): Promise<unknown> {
  const { MODULE_PARTS } = await import('@erp/module-registry');
  const spec = MODULE_PARTS.flatMap(({ operations }) => operations).find(
    ({ fullName }) => fullName === name,
  );
  if (!spec) throw new Error(`operation "${name}" is not declared`);
  return spec.toInput(values as never, context);
}

/** Never rejects once the operation was called; before that only when nothing can be said at all. */
export async function runOperation(press: Press, around: RunAround): Promise<OperationOutcome> {
  const { i18n, page, parts, operations, client } = around;
  const { mine } = around.own;
  const ask = askFor(around.own);

  const end = (word: 'preview' | 'offline' | 'unavailable', outcome: OperationOutcome) => {
    toast.error(i18n.t(`modules:run.${word}`));
    return outcome;
  };
  const unavailable = (why?: string) => {
    if (why) console.warn(`operation "${press.name}" did not run: ${why}`);
    return end('unavailable', UNAVAILABLE);
  };
  const isAway = () =>
    (offlineOf(client)?.connection.state() ?? (onlineManager.isOnline() ? '' : 'offline')) ===
    'offline';
  const away = () => end('offline', { status: 'refused', error: new OfflineError() });
  /** The entry, as long as this person may use it: by what `me` says at this moment. */
  const allowed = (): CatalogueOperation | undefined => {
    const me = around.own.getQueryData<PersonRights>(ME_KEY);
    return me && operationFor(operations.get(), press.name, me)?.entry;
  };

  /** Steps 2 to 6; the outcome, or the call, which is not made here. */
  const prepare = async (): Promise<OperationOutcome | (() => Promise<OperationOutcome>)> => {
    await ask(() => i18n.loadNamespaces('modules'));
    if (around.preview) {
      return end('preview', {
        status: 'refused',
        error: new RuntimeDataError('PREVIEW', 'Nothing runs in a preview'),
      });
    }
    // The browser's rule and no wall: the server checks the feature and the grant of the procedure.
    if (!page.ours && !page.general) return unavailable();
    if (isAway()) return away();

    await ask(() => operations.ask());
    const entry = allowed();
    if (!entry) return unavailable();
    const declared = (name: unknown) => typeof name === 'string' && Object.hasOwn(entry.args, name);
    const stranger = [...Object.keys(press.args), ...(press.ask ?? [])].find((n) => !declared(n));
    if (stranger !== undefined) return unavailable(`it declares no arg "${String(stranger)}"`);

    const names = Object.keys(entry.args).filter(
      (name) =>
        press.ask?.includes(name) ||
        (entry.args[name]?.field.kind !== 'nullable' && (own(press.args, name) ?? null) === null),
    );
    const isAsked = entry.confirm !== undefined || (!page.ours && entry.quiet !== true);
    // TBLK3S05 shows what comes back; until then only the words.
    const isShown = (entry.result ?? 'none') !== 'none';
    if ((names.length > 0 && !parts.form) || (isAsked && !parts.question) || isShown) {
      return unavailable();
    }

    let values = press.args;
    if (names.length > 0) {
      const typed = await ask(async () => parts.form?.({ entry, names, values }));
      if (!typed) return CANCELLED;
      values = structuredClone(typed);
    }
    // Whatever the form gave back: only declared args are shown, asked and sent.
    values = Object.fromEntries(Object.entries(values).filter(([name]) => declared(name)));

    const needsVersion = entry.row?.version === true;
    const version = needsVersion
      ? versionOf(press, own(values, entry.row?.idArg ?? ''))
      : undefined;
    if (needsVersion && version === undefined)
      return unavailable('the version of its row is missing');

    if (isAsked) {
      const isSure = await ask(async () => parts.question?.({ entry, values, row: press.row }));
      if (isSure !== true) return CANCELLED;
    }

    // One id for the press: whatever is sent again is the same command.
    const context = {
      ...(version === undefined ? {} : { version }),
      ...(entry.commandId ? { commandId: newId() } : {}),
    };
    const input = entry.toInput
      ? await ask(() => ownInput(press.name, values, context))
      : { ...values, ...context };
    // The words of the end are there before there is an end.
    const texts = Object.values(entry.errors ?? {}).map((textKey) => ({ textKey }));
    await ask(() => i18n.loadNamespaces(namespacesOf([{ textKey: entry.doneKey }, texts])));
    // It may have taken long: what allowed it at the start is asked once more.
    if (allowed() !== entry) return unavailable();
    if (isAway()) return away();
    return () => call(entry, input, false);
  };

  const readAgain = ({ refresh }: CatalogueOperation) => {
    try {
      const views: string[] = [];
      for (const name of refresh) {
        const key = name.startsWith('records:') ? name.slice('records:'.length) : null;
        if (key === null) views.push(name);
        const type = around.recordTypes.find((one) => one.key === key);
        if (type) rereadType(client, around.own, around.tenantId, type.id);
      }
      if (views.length > 0 && mine()) around.modules?.reread?.(views);
    } catch (error) {
      console.warn(`what "${press.name}" changed could not be read again`, error);
    }
  };

  /** Says that nobody knows, and offers the same call again where it cannot be done twice. */
  const unknown = (entry: CatalogueOperation, input: unknown): OperationOutcome => {
    if (!entry.commandId && !entry.row?.version) {
      toast.error(i18n.t('modules:run.unknownLook'), { duration: OFFER_MS });
      return UNKNOWN;
    }
    const id = newId();
    const forget = () => void offered.delete(id);
    offered.set(id, mine);
    toast.error(i18n.t('modules:run.unknown'), {
      id,
      duration: OFFER_MS,
      onDismiss: forget,
      onAutoClose: forget,
      action: {
        label: i18n.t('modules:run.tryAgain'),
        onClick: (event) => {
          // The same button runs once more by now: the offer stays.
          if (mine() && !around.again(() => call(entry, input, true))) event.preventDefault();
        },
      },
    });
    return UNKNOWN;
  };

  /** Steps 6 to 9. Nothing is waited for between its start and the call. */
  const call = async (
    entry: CatalogueOperation,
    input: unknown,
    isRepeated: boolean,
  ): Promise<OperationOutcome> => {
    // What was sent before is still unknown, so this is no refusal.
    if (isRepeated && allowed() !== entry) {
      toast.error(i18n.t('modules:run.unknownLook'), { duration: OFFER_MS });
      return UNKNOWN;
    }
    try {
      await ask(async () => around.api.call(entry.procedure, input));
    } catch (error) {
      if (!mine()) return UNKNOWN;
      const isUnknown = nobodyKnows(error);
      const code = errorCodeOf(error);
      if (isUnknown || isRepeated || code === 'CONFLICT') readAgain(entry);
      if (isUnknown) return unknown(entry, input);
      if (!SAID_BY_THE_APP.has(code)) {
        const map = { ...GENERAL, ...entry.errors };
        const { key, values } = problemOf(error, map, 'modules:run.errors.generic');
        toast.error(i18n.t(key, values ?? {}));
      }
      return { status: 'refused', error: toDataError(error) };
    }
    if (!mine()) return UNKNOWN;
    readAgain(entry);
    toast.success(i18n.t(entry.doneKey));
    try {
      // An answer without a row (`none`) has no members.
      if (mine()) await press.after?.({});
    } catch (error) {
      console.warn(`what follows "${press.name}" failed`, error);
    }
    return DONE;
  };

  let ready: Awaited<ReturnType<typeof prepare>>;
  try {
    ready = await prepare();
  } catch (error) {
    if (!mine()) return CANCELLED;
    console.warn(`operation "${press.name}" did not run`, error);
    return unavailable();
  }
  if (typeof ready !== 'function') return ready;
  return ready();
}
