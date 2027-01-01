// The block contract (docs/ARCHITECTURE.md §9). A block type is one object: type, version,
// settings schema, migration, declared data needs, feature key, events, optional print renderer
// and a lazy component. Adding a block type is adding one such object to a registry; nothing in
// the runtime changes. Browser code: imports only the browser-safe entries of its dependencies.
import {
  type Action,
  type BlockNode,
  type FeatureKey,
  isFeatureKey,
  type ResolvedRecordType,
  type ResolvedView,
} from '@erp/config';
import type { Expr, Operand, Scope, ScopeValue } from '@erp/records/expr';
import type { RecordRow } from '@erp/records/model';
import type { ComponentType, ReactNode } from 'react';
import { z } from 'zod';
import type { ModuleValues } from './modules.ts';

export type { Action, BlockNode, FeatureKey, Operand, Scope, ScopeValue };

// ---------- data needs ----------

/** A field id, or a system field name (`created_at`, …), as in records.md. */
export type FieldRef = string;
export interface RecordSort {
  field: FieldRef;
  dir: 'asc' | 'desc';
}
export type Period = 'day' | 'week' | 'month' | 'quarter' | 'year';
export interface RecordGroupBy {
  field: FieldRef;
  period?: Period;
}
export type RecordMeasure = { fn: 'count' } | { fn: 'sum' | 'avg'; field: FieldRef };

/** A page of records of one type: the `records.list` query a block reads. */
export interface RecordsQuery {
  typeId: string;
  filter?: Expr;
  sort?: RecordSort[];
  /** Rows per page; the store's default when absent. */
  limit?: number;
}
/** Server-side totals of one type: the `records.totals` query a block reads. */
export interface TotalsQuery {
  typeId: string;
  filter?: Expr;
  groupBy?: RecordGroupBy;
  /** A second grouping (records.md §6.7); needs `groupBy`. Each group then has `key2`. */
  thenBy?: RecordGroupBy;
  measures: RecordMeasure[];
  /**
   * Converts each money measure to one currency (`records.totals` `convert`; feature
   * `money.currencies`). `currency` defaults to the tenant's base currency. The runtime drops it
   * when the tenant does not have the feature.
   */
  convert?: { currency?: string };
}

/**
 * A saved view of the configuration (`ResolvedView` of `@erp/config`) by its id. A block that
 * names one reads through it: the runtime turns the view into the ordinary `records.list` or
 * `records.totals` query, with the block's own filter joined by `and` (docs/design/part-09.md
 * 2.35), so the view runs with the viewer's permissions through the same store.
 */
export interface ViewRef {
  viewId: string;
}
/** The records of a view: its filter, sort and type, with the block's own filter and page size. */
export type ViewRecordsQuery = ViewRef & {
  /** Joined to the view's filter by `and`; already bound to the page scope by the block. */
  filter?: Expr;
  /** Rows per page; the store's default when absent. */
  limit?: number;
};
/** The totals of a view: its filter, grouping and measures, with the block's own filter. */
export type ViewTotalsQuery = ViewRef & {
  /** Joined to the view's filter by `and`; already bound to the page scope by the block. */
  filter?: Expr;
};

/**
 * What a block declares it reads, computed from its settings and the page scope: records
 * (`source: 'records'`), or a view of a module by its name (`source: 'module'`, design part 60),
 * read as `useRows`, `useModuleRows` (`list`) or `useModuleRow` (`one`) read it. `kind` alone does
 * not tell the two apart: ask `source` first.
 */
export type DataNeed =
  | ({ source: 'records'; kind: 'list' } & RecordsQuery)
  | { source: 'records'; kind: 'record'; typeId: string; id: string }
  | ({ source: 'records'; kind: 'totals' } & TotalsQuery)
  | {
      source: 'module';
      kind: 'list' | 'one';
      /** `<module>.<name>` */
      view: string;
      params?: ModuleValues;
      /** Over the view's columns; this, `sort` and `limit` only of a `list`. */
      filter?: Expr;
      /** `field` is the name of a column, as in the query of `useRows`. */
      sort?: RecordSort[];
      /** Rows per page (`pageSize` of the hook); the view's default when absent. */
      limit?: number;
    };

// ---------- props, events and print ----------

/** What an event hands to its action: named values (`id` of a clicked row, …). */
export type EventPayload = Readonly<Record<string, ScopeValue>>;

export interface BlockProps<S> {
  /** The node's id, unique within the page. */
  id: string;
  /** The settings, migrated to the block's current version and validated. */
  settings: S;
  /** Fires one of the block's declared events; the runtime runs the action bound to it. */
  emit(event: string, payload?: EventPayload): void;
  /**
   * Whether an action is bound to this event of the node. A control whose event leads nowhere is
   * not drawn: the action may have gone with a page the person does not get, and the control would
   * tell of it. Absent (the builder's canvas) means yes: ask with `leads?.(event) !== false`.
   */
  leads?(event: string): boolean;
  /** The rendered child blocks, for a block with `slots: 'children'`. */
  children?: ReactNode;
  /** The rendered blocks of each named slot, for a block with named slots. */
  slots?: Readonly<Record<string, ReactNode>>;
}

/** A print layout: plain data that a print renderer (PDF) turns into output. */
export type PrintNode =
  | { kind: 'text'; text: string; style?: 'title' | 'heading' | 'body' | 'muted' }
  | { kind: 'field'; label: string; value: string }
  | { kind: 'table'; columns: string[]; rows: string[][] }
  | { kind: 'stack'; children: PrintNode[] }
  | { kind: 'row'; children: PrintNode[] }
  | { kind: 'divider' };

/**
 * What a print layout may read, loaded by the print renderer before it calls `print`: the records
 * the block's `data` named (already limited to what the user sees), reference labels, the
 * language and the user's record types. `print` stays a pure function of its props and this.
 */
export interface PrintContext {
  lang: string;
  scope: Scope;
  recordTypes: readonly ResolvedRecordType[];
  /** A record the block's `data` needs named, or `null` when it was not loaded. */
  record(typeId: string, id: string): RecordRow | null;
  /**
   * The rows of a `list` need the block's `data` declared (its first page, what the user may
   * see): the need is found by its `typeId`, `filter`, `sort` and `limit`. `[]` when it was not
   * loaded. Optional so that a context built before lists were printed stays valid.
   */
  list?(query: RecordsQuery): readonly RecordRow[];
  /** The label of a referenced record, when it was loaded. */
  label(typeId: string, id: string): string | undefined;
  /**
   * The name of the company (`legalEntity`) with this id, or `undefined` when the workspace has
   * none. Left out when the names could not be loaded: a `legalEntity` value then prints its id.
   */
  entity?(id: string): string | undefined;
  /**
   * The name of a member: '' when they have none, `undefined` when nobody here has this id. Left
   * out for who gets no list of the members (a customer in the portal): a `user` value then prints
   * as an empty one, as on the screen.
   */
  person?(id: string): string | undefined;
  /** A text of the `records` catalog. */
  t(key: string): string;
}

// ---------- the definition ----------

/** Who a block is made for. */
export type BlockAudience = 'members' | 'portal';

export interface BlockDefinition<S> {
  /** Matches `BLOCK_TYPE_PATTERN`; the `type` of the nodes that use the block. */
  type: string;
  /** The settings version; at least 1. Raised whenever stored settings need `migrate`. */
  version: number;
  /** A key of `FEATURES`; a tenant without it does not see the block at all. */
  feature: FeatureKey;
  /**
   * For whom the block is made (spec Q20.26): `members` of the tenant, `portal` users, or both.
   * Absent: members only, so a new block never reaches outsiders until its author says so.
   */
  audiences?: readonly BlockAudience[];
  /** Settings validation; the builder generates the settings form from it. */
  settings: z.ZodType<S>;
  /** Upgrades settings written for `fromVersion` (older than `version`) to the current form. */
  migrate(settings: unknown, fromVersion: number): S;
  /**
   * The data the block reads (`DataNeed`), of records or of a module's views. `recordTypes`, when the
   * caller has them, are the record types the user sees (a block that types a range by its
   * field needs them); a block that needs them declares nothing without them. `views`, when the
   * caller has them, are the views the user is given: a block that names a view (`viewId`) reads
   * what that view says, and declares nothing without it. `env` is given by the prefetch of a page
   * only: the time zone the block's hooks will read in, which the bounds of a date-time range need.
   */
  data?(
    settings: S,
    scope: Scope,
    recordTypes?: readonly ResolvedRecordType[],
    views?: readonly ResolvedView[],
    env?: { timeZone: string },
  ): DataNeed[];
  /**
   * `data` in a module of its own, for a block whose needs take code that a definition, which is
   * part of the first load, may not bring: `lazyData: () => import('./query.ts')`. Read by the
   * prefetch of a page, which loads the module and waits for its reads as for those of `data`.
   */
  lazyData?(): Promise<{ data: NonNullable<BlockDefinition<S>['data']> }>;
  /**
   * The names of the reads the block begins with that are no records (`data` declares those), as the
   * runtime offers them (`packages/runtime/src/data/ahead.ts`): started when its page is about to
   * open, so that the block's hooks find the answer. An unknown name reads nothing.
   */
  ahead?(settings: S): readonly string[];
  /** The events a node may bind to an `Action` (`on`); unique names. */
  events?: readonly string[];
  /** Child blocks: one list (`'children'`) or named slots. */
  slots?: 'children' | readonly string[];
  /** The block in a printed page (PDF); a block without it is left out of print. */
  print?(props: BlockProps<S>, ctx: PrintContext): PrintNode;
  /** False: this person has nothing to see here. The block is absent and its chunk is not loaded. */
  shown?(
    settings: S,
    view: { features: readonly string[]; recordTypes: readonly ResolvedRecordType[] },
  ): boolean;
  /** Lazy: the chunk is loaded only when the block is rendered. */
  component: () => Promise<{ default: ComponentType<BlockProps<S>> }>;
}

/** Any block definition, whatever its settings type. */
// biome-ignore lint/suspicious/noExplicitAny: a registry holds definitions of every settings type
export type AnyBlockDefinition = BlockDefinition<any>;

/** configuration.md §2.6: the `type` of a block node. */
export const BLOCK_TYPE_PATTERN = /^[a-z][A-Za-z0-9_.-]{0,63}$/;
/** configuration.md §2.6: an event name of `on`. */
export const EVENT_NAME_PATTERN = /^[a-z][A-Za-z0-9]{0,39}$/;
/** configuration.md §2.6: a slot name. */
export const SLOT_NAME_PATTERN = /^[a-z][A-Za-z0-9_-]{0,39}$/;

/** A block definition that breaks the contract. */
export class BlockDefinitionError extends Error {
  constructor(
    readonly type: string,
    message: string,
  ) {
    super(`block "${type}": ${message}`);
    this.name = 'BlockDefinitionError';
  }
}

function uniqueNames(type: string, what: string, names: readonly unknown[], pattern: RegExp): void {
  const seen = new Set<string>();
  for (const name of names) {
    if (typeof name !== 'string' || !pattern.test(name)) {
      throw new BlockDefinitionError(type, `invalid ${what} name ${JSON.stringify(name)}`);
    }
    if (seen.has(name)) throw new BlockDefinitionError(type, `${what} "${name}" is listed twice`);
    seen.add(name);
  }
}

const AUDIENCE_PATTERN = /^(members|portal)$/;
const MEMBERS_ONLY: readonly BlockAudience[] = ['members'];

/** For whom the block is made: its `audiences`, or members only when it names none. */
export function blockAudiences(def: {
  audiences?: readonly BlockAudience[] | undefined;
}): readonly BlockAudience[] {
  return def.audiences ?? MEMBERS_ONLY;
}

/** Checks a definition against the contract and returns it; throws `BlockDefinitionError`. */
export function defineBlock<S>(def: BlockDefinition<S>): BlockDefinition<S> {
  const raw = def as unknown as Record<string, unknown>;
  const type = typeof raw.type === 'string' ? raw.type : String(raw.type);
  if (typeof raw.type !== 'string' || !BLOCK_TYPE_PATTERN.test(raw.type)) {
    throw new BlockDefinitionError(type, 'the type must match BLOCK_TYPE_PATTERN');
  }
  if (raw.feature === undefined || raw.feature === null || raw.feature === '') {
    throw new BlockDefinitionError(type, 'names no feature key');
  }
  if (!isFeatureKey(raw.feature)) {
    throw new BlockDefinitionError(
      type,
      `feature key ${JSON.stringify(raw.feature)} is not in FEATURES`,
    );
  }
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 1) {
    throw new BlockDefinitionError(type, 'the version must be an integer of at least 1');
  }
  if (raw.audiences !== undefined) {
    if (!Array.isArray(raw.audiences) || raw.audiences.length === 0) {
      throw new BlockDefinitionError(type, "audiences must be a list of 'members' and 'portal'");
    }
    uniqueNames(type, 'audience', raw.audiences, AUDIENCE_PATTERN);
  }
  if (!(raw.settings instanceof z.ZodType)) {
    throw new BlockDefinitionError(type, 'the settings must be a Zod schema');
  }
  for (const fn of ['migrate', 'component'] as const) {
    if (typeof raw[fn] !== 'function') {
      throw new BlockDefinitionError(type, `${fn} must be a function`);
    }
  }
  for (const fn of ['data', 'lazyData', 'ahead', 'print', 'shown'] as const) {
    if (raw[fn] !== undefined && typeof raw[fn] !== 'function') {
      throw new BlockDefinitionError(type, `${fn} must be a function when present`);
    }
  }
  if (raw.events !== undefined) {
    if (!Array.isArray(raw.events)) throw new BlockDefinitionError(type, 'events must be a list');
    uniqueNames(type, 'event', raw.events, EVENT_NAME_PATTERN);
  }
  if (raw.slots !== undefined && raw.slots !== 'children') {
    if (!Array.isArray(raw.slots) || raw.slots.length === 0) {
      throw new BlockDefinitionError(type, "slots must be 'children' or a list of slot names");
    }
    uniqueNames(type, 'slot', raw.slots, SLOT_NAME_PATTERN);
  }
  return def;
}
