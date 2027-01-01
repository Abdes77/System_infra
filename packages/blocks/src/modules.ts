// What the runtime gives a block of a module's own data, operations and settings (design part 60,
// 4.3): the types of `BlockRuntime.modules` and the hooks over it. A block names a view, an
// operation or a module by its short name and knows nothing else of it. Blocks import neither the
// module registry nor an API contract, so the types are written out here;
// `packages/blocks/test/modules.test.tsx` ties them to the catalogue of `@erp/module-registry`.
//
// The tracks that fill this in (TBLK2 the views, TBLK3 the operations, TBLK4 the settings) may add
// members to these types and change none: blocks are written against them before they are filled.
import type { Expr } from '@erp/records/expr';
import type { FieldTypeKey, FieldValue } from '@erp/records/model';
import { useMemo } from 'react';
import { type BlockDataError, type LoadStatus, useBlockRuntime } from './hooks.ts';

// ---------- the fields of params, args and settings ----------

/**
 * How a param, an arg or a setting is asked for: the field description of the settings registry,
 * as plain data. `…Key` members are catalog keys.
 */
export type ModuleField =
  | { readonly kind: 'boolean' }
  | {
      readonly kind: 'text';
      readonly format: 'plain' | 'email' | 'url' | 'color' | 'slug' | 'domain';
      readonly multiline: boolean;
      readonly minLength: number;
      readonly maxLength: number;
    }
  | {
      readonly kind: 'number';
      readonly integer: boolean;
      readonly min: number;
      readonly max: number;
      readonly step: number | null;
      readonly unitKey: string | null;
    }
  | {
      readonly kind: 'choice';
      readonly multiple: boolean;
      readonly options: readonly { readonly value: string; readonly labelKey: string }[];
      readonly minItems: number;
      readonly maxItems: number;
    }
  | {
      readonly kind: 'list';
      readonly item: ModuleField;
      readonly itemLabelKey: string | null;
      readonly minItems: number;
      readonly maxItems: number;
      /** Entries must differ: `true` whole values, a string the named property of an object. */
      readonly unique: boolean | string;
    }
  | {
      readonly kind: 'object';
      readonly properties: readonly {
        readonly name: string;
        readonly labelKey: string;
        readonly helpKey: string | null;
        readonly field: ModuleField;
      }[];
    }
  | { readonly kind: 'nullable'; readonly inner: ModuleField; readonly nullLabelKey: string }
  | {
      readonly kind: 'money';
      /** ISO 4217 codes; null: any. */
      readonly currencies: readonly string[] | null;
      /** In minor units, as `max`. */
      readonly min: number | null;
      readonly max: number | null;
    }
  | {
      readonly kind: 'duration';
      readonly unit: 'second';
      readonly min: number;
      readonly max: number;
    }
  | { readonly kind: 'time'; readonly format: 'HH:MM' };

/** A param or an arg, as the catalogue holds it. */
export interface ModuleFieldInfo {
  readonly field: ModuleField;
  readonly labelKey: string;
  readonly helpKey?: string;
}

/** The values of params or args by name, as plain JSON. */
export type ModuleValues = Readonly<Record<string, unknown>>;

// ---------- views ----------

/** One row of a view. */
export interface ModuleRow {
  id: string;
  /** Absent when the thing has none. */
  version?: number;
  /** By column; one this person may not see is absent here and named in `hidden` of the answer. */
  values: Record<string, FieldValue | null | undefined>;
  /**
   * The operations of the module this person may run on this row now; absent when the state of the
   * row does not decide. It is comfort: the server refuses on its own.
   */
  can?: readonly string[];
}

/** `unavailable`: unknown, retired, not for this person, or a runtime without modules. */
export type ModuleStatus = LoadStatus | 'unavailable';

/** The rows of a view, page by page. TBLK2 may add members and changes none. */
export interface ModuleRowsState {
  status: ModuleStatus;
  /** The rows of every page loaded so far. */
  rows: ModuleRow[];
  /** The columns this person may not see. */
  hidden: readonly string[];
  /** Null also when `unavailable`, which is no failure. */
  error: BlockDataError | null;
  /** True when a further page exists. */
  hasMore: boolean;
  /** Present when the view looked at its first rows only: there are more than it can page to. */
  truncated?: true;
  /** Loads the next page; does nothing when there is none. */
  loadMore(): void;
  refetch(): void;
}

/** The answer of a view of kind `one`. TBLK2 may add members and changes none. */
export interface ModuleOneState {
  status: ModuleStatus;
  /** Null when it does not exist or this person may not read it. */
  row: ModuleRow | null;
  hidden: readonly string[];
  error: BlockDataError | null;
  refetch(): void;
}

export interface ModuleRowQuery {
  /** `<module>.<name>` */
  view: string;
  params?: ModuleValues;
}

export interface ModuleRowsQuery extends ModuleRowQuery {
  /** Over the columns marked `filter`. */
  filter?: Expr;
  /** At most two, over the columns marked `sort`. */
  sort?: readonly { column: string; dir: 'asc' | 'desc' }[];
  pageSize?: number;
}

export interface ViewColumnInfo {
  readonly type: FieldTypeKey;
  readonly labelKey: string;
  /** The server can sort by it. */
  readonly sort?: true;
  /** The server can filter by it. */
  readonly filter?: true;
  /** The values of a `choice` or `multiChoice` column. */
  readonly options?: readonly {
    readonly value: string;
    readonly labelKey: string;
    readonly tone?: 'neutral' | 'good' | 'warn' | 'bad';
  }[];
}

/** What a block may know of a view. TBLK2 may add members and changes none. */
export interface ViewInfo {
  /** `<module>.<name>` */
  readonly name: string;
  readonly kind: 'rows' | 'one';
  readonly labelKey: string;
  /** The column that names a row. */
  readonly title: string;
  readonly columns: Readonly<Record<string, ViewColumnInfo>>;
  /** Absent when the view takes none. */
  readonly params?: Readonly<Record<string, ModuleFieldInfo>>;
}

// ---------- operations ----------

/** What a block may know of an operation. TBLK3 may add members and changes none. */
export interface OperationInfo {
  /** `<module>.<name>` */
  readonly name: string;
  readonly labelKey: string;
  readonly helpKey?: string;
  /** Empty when it takes none. */
  readonly args: Readonly<Record<string, ModuleFieldInfo>>;
  /** It is offered on a row: `idArg` takes the row's id, `version` sends the row's version. */
  readonly row?: { readonly idArg: string; readonly version?: true };
  /** The arg that takes many ids at once. */
  readonly batchArg?: string;
  /** The question asked first, in the operation's own words. */
  readonly confirm?: {
    readonly titleKey: string;
    readonly textKey: string;
    readonly tone?: 'danger';
    /** The person types a text before the button works. */
    readonly typed?: true;
    /** A view of kind `one` drawn in the question. */
    readonly preview?: string;
  };
  /** What it answers; absent: nothing a page uses. */
  readonly result?: 'none' | 'secret' | 'redirect' | 'file' | 'row';
}

/** How a run ended. TBLK3 may add members and changes none. */
export type OperationOutcome =
  /** `row`: only of an operation whose `result` is `row`. */
  | { status: 'done'; row?: ModuleRow }
  /** By the server or before it was asked; what the person typed is kept. */
  | { status: 'refused'; error: BlockDataError }
  /** The person took it back; nothing was called. */
  | { status: 'cancelled' }
  /** Unknown, retired, not for this person, or a runtime without modules; nothing was called. */
  | { status: 'unavailable' };

/** The row an operation runs on. TBLK3 may add members and changes none. */
export interface OperationRunOptions {
  row?: ModuleRow;
  /** The version to send where it is not the one of `row`. */
  version?: number;
}

/** An operation in the hands of a block. */
export interface ModuleOperation {
  /** Null when it is unavailable: a block then draws no button. */
  info: OperationInfo | null;
  /** Runs it; asks what is missing and what must be confirmed. Never rejects. */
  run(args: ModuleValues, opts?: OperationRunOptions): Promise<OperationOutcome>;
}

// ---------- settings ----------

/** One setting of a module, as a form draws it. */
export interface SettingInfo {
  readonly key: string;
  readonly field: ModuleField;
  readonly labelKey: string;
  readonly helpKey?: string;
  /** The version a save or a reset of this one names; null: it was never set. Registry only. */
  readonly version?: number | null;
  /** False: set by us, nobody of the customer changes it, whatever `canEdit` says. */
  readonly editable?: boolean;
  /** What applies without the customer's own value. Registry only. */
  readonly inherited?: { readonly value: unknown; readonly source: 'default' | 'preset' };
  /** The customer has a value of their own stored, also one that no longer fits. Registry only. */
  readonly own?: boolean;
  /** Whose stored value no longer fits, so that the one below it applies. Registry only. */
  readonly skipped?: readonly ('preset' | 'tenant')[];
  /** Another page changes this value more easily. */
  readonly elsewhere?: { readonly href: string; readonly labelKey: string };
}

/** What a save or a reset stands on. */
export interface SettingsWriteOptions {
  /**
   * The version the person saw when they began to type, so that a value somebody else stored since
   * is never written over unseen; null: there was none. Without it the newest version read is named.
   */
  version: number | null;
}

/** How a save or a reset ended. */
export type SettingsOutcome =
  | { status: 'saved' }
  /** What is wrong with a value is in `problems`. */
  | { status: 'refused'; error: BlockDataError }
  /** Somebody else saved meanwhile; `current` is what is in force now, by key. */
  | {
      status: 'conflict';
      /** Empty when it could not be read: nothing older is passed off as the newest. */
      current: ModuleValues;
    };

/**
 * The settings of a module in one shape for both sorts: those of the settings registry are saved
 * one at a time (`saveOne`, `reset`), a module that keeps its own is saved as a whole (`saveAll`).
 * What a sort does not have is absent. TBLK4 may add members and changes none.
 */
export interface SettingsAccess {
  status: 'loading' | 'ready' | 'error' | 'unavailable';
  /** Why the status is `error`; beside `ready`, why a later read failed (`values` are then older). */
  error?: BlockDataError;
  refetch(): void;
  /** In the order of the declaration; empty until `ready`. */
  descriptions: readonly SettingInfo[];
  /** The values in force, by key. */
  values: ModuleValues;
  /** Where each value comes from, by key: ours, set by us for this customer, or the customer's own. */
  sources: Readonly<Record<string, 'default' | 'preset' | 'tenant'>>;
  /** The version a whole save names; null where each setting has its own, and before `ready`. */
  version: number | null;
  /** The person may change them. It is comfort: the server refuses on its own. */
  canEdit: boolean;
  /**
   * Never rejects, as the two below. One write at a time per setting, or per module for `saveAll`:
   * the same one pressed twice is one, another one meanwhile is refused with the code `BUSY`.
   */
  saveOne?(key: string, value: unknown, options?: SettingsWriteOptions): Promise<SettingsOutcome>;
  /** A setting that `values` leaves out stays as it is. */
  saveAll?(values: ModuleValues, options?: SettingsWriteOptions): Promise<SettingsOutcome>;
  /** Back to what applies without the customer's own value. */
  reset?(key: string, options?: SettingsWriteOptions): Promise<SettingsOutcome>;
  /** What the last save was refused for; `path` starts with the key (`hours.0.from`). */
  problems: readonly { path: string; code: string }[];
  /** Who keeps them: the settings registry (`saveOne`, `reset`) or the module itself (`saveAll`). */
  keeps?: 'registry' | 'module';
  /** The workspace takes no change now, whoever asks (an overdue payment). */
  readOnly?: boolean;
  /** Stored values that belong to no setting, by key. Registry only. */
  unknownKeys?: readonly string[];
  /** The module's own page, when `unavailable` because these settings are changed only there. */
  page?: string;
}

// ---------- the member of the runtime ----------

/**
 * The modules as the runtime knows them for this person. `useRows`, `useOne` and `settings` are
 * React hooks and are called by the hooks below only; the others are plain functions. The object is
 * a new one when what a person may use changes, and until then `view` and `operation` give the same
 * object for the same name.
 */
export interface ModulesAccess {
  /** Null: unknown, retired, or its feature or grant is missing. */
  view(name: string): ViewInfo | null;
  /** Null reads nothing. */
  useRows(query: ModuleRowsQuery | null): ModuleRowsState;
  /** Null reads nothing. */
  useOne(query: ModuleRowQuery | null): ModuleOneState;
  /** Null as for `view`. */
  operation(name: string): OperationInfo | null;
  /** Never rejects. */
  run(name: string, args: ModuleValues, opts?: OperationRunOptions): Promise<OperationOutcome>;
  /** `params` name what the values belong to where that is not the company (a legal entity). */
  settings(module: string, params?: ModuleValues): SettingsAccess | null;
  /** The address of the page of a module's settings; null when this person may not open it. */
  settingsHref(module: string): string | null;
}

// ---------- the hooks ----------

const nothing = () => {};

/** The state of a view this person is not given, or of a runtime without modules. */
export const MODULE_ROWS_UNAVAILABLE: ModuleRowsState = Object.freeze({
  status: 'unavailable',
  rows: [],
  hidden: [],
  error: null,
  hasMore: false,
  loadMore: nothing,
  refetch: nothing,
});

/** The same for a view of kind `one`. */
export const MODULE_ROW_UNAVAILABLE: ModuleOneState = Object.freeze({
  status: 'unavailable',
  row: null,
  hidden: [],
  error: null,
  refetch: nothing,
});

const OPERATION_UNAVAILABLE: ModuleOperation = Object.freeze({
  info: null,
  run: async () => ({ status: 'unavailable' as const }),
});

const SETTINGS_UNAVAILABLE: SettingsAccess = Object.freeze({
  status: 'unavailable',
  refetch: nothing,
  descriptions: [],
  values: {},
  sources: {},
  version: null,
  canEdit: false,
  problems: [],
});

// A runtime has `modules` or not for as long as it lives (`BlockRuntime.modules`), so a hook of the
// member may stand behind the question whether it is there, as in `useDataSourceRows`.

/** The rows of a view of kind `rows`; `unavailable` when the runtime has no modules. */
export function useModuleRows(query: ModuleRowsQuery | null): ModuleRowsState {
  const { modules } = useBlockRuntime('useModuleRows');
  return modules ? modules.useRows(query) : MODULE_ROWS_UNAVAILABLE;
}

/** The answer of a view of kind `one`; `unavailable` when the runtime has no modules. */
export function useModuleRow(query: ModuleRowQuery | null): ModuleOneState {
  const { modules } = useBlockRuntime('useModuleRow');
  return modules ? modules.useOne(query) : MODULE_ROW_UNAVAILABLE;
}

/**
 * An operation by its name. One this person may not use, or a runtime without modules, gives
 * `info: null` and a `run` that calls nothing and answers `unavailable`.
 */
export function useOperation(name: string): ModuleOperation {
  const { modules } = useBlockRuntime('useOperation');
  const info = modules?.operation(name) ?? null;
  return useMemo(
    () =>
      modules && info
        ? { info, run: (args, opts) => modules.run(name, args, opts) }
        : OPERATION_UNAVAILABLE,
    [modules, info, name],
  );
}

/**
 * The settings of a module; `unavailable` for a module that is unknown or not for this person, and
 * when the runtime has no modules.
 */
export function useModuleSettings(module: string, params?: ModuleValues): SettingsAccess {
  const { modules } = useBlockRuntime('useModuleSettings');
  return modules?.settings(module, params) ?? SETTINGS_UNAVAILABLE;
}
