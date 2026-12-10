// The print walk (design part 10, section 4.1): a print definition is the pure half of a block,
// and the walk turns a page's block tree into one `DocNode` tree. It follows the MVP walk of
// `packages/runtime/src/print/tree.ts`. Pure: no React, no API, no database. Browser-safe: it
// imports only `@erp/config`, `zod` and the `/expr` and `/model` entries of `@erp/records`.
import { type BlockNode, isFeatureKey, type ResolvedRecordType } from '@erp/config';
import { type Expr, evaluate, type Scope } from '@erp/records/expr';
import type { RecordRow } from '@erp/records/model';
import { z } from 'zod';
import type { FormatField } from './format.ts';
import type { DocNode, ImageData } from './model.ts';

export type { BlockNode, Scope };

// ---------- needs ----------

// Redeclared from `packages/blocks/src/contract.ts` (blocks imports print, not the reverse).
export type PrintFieldRef = string;
export interface PrintRecordSort {
  field: PrintFieldRef;
  dir: 'asc' | 'desc';
}
export type PrintPeriod = 'day' | 'week' | 'month' | 'quarter' | 'year';
export interface PrintGroupBy {
  field: PrintFieldRef;
  period?: PrintPeriod;
}
export type PrintMeasure = { fn: 'count' } | { fn: 'sum' | 'avg'; field: PrintFieldRef };

/** A page of records of one type. */
export interface RecordsQuery {
  typeId: string;
  filter?: Expr;
  sort?: PrintRecordSort[];
  limit?: number;
}
/** Server-side totals of one type. */
export interface TotalsQuery {
  typeId: string;
  filter?: Expr;
  groupBy?: PrintGroupBy;
  measures: PrintMeasure[];
}

// Redeclared from `TotalsResult` of `packages/records/src/contract.ts` (not exported from
// `@erp/records/model`).
export interface PrintMoneyTotal {
  currency: string;
  amount: number;
}
export type PrintMeasureValue = number | null | PrintMoneyTotal[];
export interface PrintTotalsGroup {
  key: string | number | boolean | null;
  values: PrintMeasureValue[];
}
export interface PrintTotalsResult {
  groups: PrintTotalsGroup[];
  truncated: boolean;
}

/** What a print block reads; the data loader of the caller fills `PrintCtx` from these. */
export type PrintNeed =
  | {
      source: 'records';
      kind: 'record';
      typeId: string;
      id: string;
      /** The field ids the block prints from the record at the end of the path. */
      fields?: string[];
      /** 1 or 2 reference field ids followed from the record, in order. */
      via?: string[];
    }
  | ({
      source: 'records';
      kind: 'list';
      max: number;
      /** The field ids the block prints from each row (for `strict` and hidden detection). */
      fields?: string[];
      /**
       * Formulas of purpose `value` on the list's type that the loader evaluates on every row
       * it loads; the block reads them with `ctx.formula(typeId, row.id, formula)`.
       */
      formulas?: string[];
    } & RecordsQuery)
  | ({ source: 'records'; kind: 'totals' } & TotalsQuery)
  | { source: 'formula'; typeId: string; id: string; formula: string }
  | {
      source: 'image';
      ref:
        | { kind: 'logo' }
        | { kind: 'field'; typeId: string; id: string; fieldId: string; index: number };
    };

export type PrintListNeed = Extract<PrintNeed, { kind: 'list' }>;
export type PrintTotalsNeed = Extract<PrintNeed, { kind: 'totals' }>;
export type PrintImageRef = Extract<PrintNeed, { source: 'image' }>['ref'];

// ---------- context and definition ----------

export interface PrintCtx {
  lang: string;
  timeZone: string;
  dir: 'ltr' | 'rtl';
  scope: Scope;
  recordTypes: readonly ResolvedRecordType[];
  record(typeId: string, id: string): RecordRow | null;
  list(need: PrintListNeed): RecordRow[] | null;
  totals(need: PrintTotalsNeed): PrintTotalsResult | null;
  label(typeId: string, id: string): string | undefined;
  person(userId: string): string | undefined;
  formula(typeId: string, id: string, formula: string): { text: string; value: unknown } | null;
  image(ref: PrintImageRef): ImageData | null;
  t(key: string, vars?: Record<string, string | number>): string;
  format(field: FormatField, value: unknown): string;
}

/** The pure half of a block: what it reads and what it puts on paper. */
export interface PrintDef<S> {
  type: string;
  version: number;
  feature: string;
  settings: z.ZodType<S>;
  migrate(settings: unknown, fromVersion: number): S;
  slots?: 'children' | readonly string[];
  needs?(settings: S, scope: Scope): PrintNeed[];
  print(settings: S, ctx: PrintCtx, children: Readonly<Record<string, DocNode[]>>): DocNode | null;
}

const TYPE_PATTERN = /^[a-z][A-Za-z0-9_.-]{0,63}$/;
const SLOT_PATTERN = /^[a-z][A-Za-z0-9_-]{0,39}$/;

/** A print definition that breaks the contract. */
export class PrintDefinitionError extends Error {
  constructor(
    readonly type: string,
    message: string,
  ) {
    super(`print "${type}": ${message}`);
    this.name = 'PrintDefinitionError';
  }
}

/** Checks a definition against the contract and returns it; throws `PrintDefinitionError`. */
export function definePrint<S>(def: PrintDef<S>): PrintDef<S> {
  const raw = def as unknown as Record<string, unknown>;
  const type = typeof raw.type === 'string' ? raw.type : String(raw.type);
  if (typeof raw.type !== 'string' || !TYPE_PATTERN.test(raw.type)) {
    throw new PrintDefinitionError(type, 'the type must match /^[a-z][A-Za-z0-9_.-]{0,63}$/');
  }
  if (raw.feature === undefined || raw.feature === null || raw.feature === '') {
    throw new PrintDefinitionError(type, 'names no feature key');
  }
  if (!isFeatureKey(raw.feature)) {
    throw new PrintDefinitionError(
      type,
      `feature key ${JSON.stringify(raw.feature)} is not in FEATURES`,
    );
  }
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 1) {
    throw new PrintDefinitionError(type, 'the version must be an integer of at least 1');
  }
  if (!(raw.settings instanceof z.ZodType)) {
    throw new PrintDefinitionError(type, 'the settings must be a Zod schema');
  }
  for (const fn of ['migrate', 'print'] as const) {
    if (typeof raw[fn] !== 'function') {
      throw new PrintDefinitionError(type, `${fn} must be a function`);
    }
  }
  if (raw.needs !== undefined && typeof raw.needs !== 'function') {
    throw new PrintDefinitionError(type, 'needs must be a function when present');
  }
  if (raw.slots !== undefined && raw.slots !== 'children') {
    if (!Array.isArray(raw.slots) || raw.slots.length === 0) {
      throw new PrintDefinitionError(type, "slots must be 'children' or a list of slot names");
    }
    const seen = new Set<string>();
    for (const name of raw.slots as unknown[]) {
      if (typeof name !== 'string' || !SLOT_PATTERN.test(name)) {
        throw new PrintDefinitionError(type, `invalid slot name ${JSON.stringify(name)}`);
      }
      if (seen.has(name)) throw new PrintDefinitionError(type, `slot "${name}" is listed twice`);
      seen.add(name);
    }
  }
  return def;
}

// ---------- registry ----------

export interface PrintRegistry {
  register(def: PrintDef<any>): void;
  get(type: string): PrintDef<any> | undefined;
  types(): string[];
}

export function createPrintRegistry(): PrintRegistry {
  const defs = new Map<string, PrintDef<any>>();
  return {
    register(def) {
      if (defs.has(def.type)) {
        throw new PrintDefinitionError(def.type, 'is registered twice');
      }
      defs.set(def.type, def);
    },
    get: (type) => defs.get(type),
    types: () => [...defs.keys()],
  };
}

// ---------- the walk ----------

export interface PrintWalk {
  registry: PrintRegistry;
  /** The tenant's feature keys; a definition whose feature is missing is left out. */
  features: readonly string[];
  scope: Scope;
}

export interface PrintNotice {
  nodeId: string;
  type: string;
  /**
   * `placement`: a block in a slot it may not stand in (`print.pageNumber` in the body);
   * `truncated`: a list cut at its `maxRows`, set by the server's loader.
   */
  reason: 'error' | 'empty' | 'migrate' | 'placement' | 'truncated';
}

function shows(expr: Expr | undefined, scope: Scope): boolean {
  if (!expr) return true;
  try {
    return evaluate(expr, null, scope);
  } catch {
    return false;
  }
}

/** The node's settings at the definition's version and valid; `null` when they cannot be. */
function migrated(def: PrintDef<any>, node: BlockNode): { settings: unknown } | null {
  if (!Number.isInteger(node.v) || node.v < 1 || node.v > def.version) return null;
  let settings: unknown = node.settings;
  if (node.v < def.version) {
    try {
      settings = def.migrate(structuredClone(node.settings), node.v);
    } catch {
      return null;
    }
  }
  const parsed = def.settings.safeParse(settings);
  return parsed.success ? { settings: parsed.data } : null;
}

/** The children a definition receives, by slot name; a definition without `slots` gets none. */
function slotNodes(def: PrintDef<any>, node: BlockNode): Record<string, BlockNode[]> {
  if (def.slots === undefined) return {};
  if (def.slots === 'children') return { children: node.children ?? [] };
  const out: Record<string, BlockNode[]> = {};
  // Own properties only: a slot named like an `Object.prototype` member (`toString`,
  // `constructor`) that the node does not hold is empty, not the inherited function.
  const slots = node.slots ?? {};
  for (const name of def.slots) out[name] = Object.hasOwn(slots, name) ? (slots[name] ?? []) : [];
  return out;
}

/** Children and slots of a node whose type has no definition, in order. */
function throughNodes(node: BlockNode): BlockNode[] {
  return [...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()];
}

/** The needs of every printed node of the tree, once each. */
export function collectNeeds(root: BlockNode, walk: PrintWalk): PrintNeed[] {
  const out = new Map<string, PrintNeed>();
  const visit = (node: BlockNode): void => {
    if (!shows(node.visibleWhen, walk.scope)) return;
    const def = walk.registry.get(node.type);
    if (!def) {
      for (const child of throughNodes(node)) visit(child);
      return;
    }
    if (!walk.features.includes(def.feature)) return;
    const m = migrated(def, node);
    if (!m) return;
    if (def.needs) {
      try {
        for (const need of def.needs(m.settings, walk.scope)) {
          out.set(JSON.stringify(need), need);
        }
      } catch {
        // a block whose needs cannot be worked out prints without data
      }
    }
    for (const child of Object.values(slotNodes(def, node)).flat()) visit(child);
  };
  visit(root);
  return [...out.values()];
}

/** The page's `DocNode` tree: the `print` of each definition, children first, in page order. */
export function buildTree(
  root: BlockNode,
  walk: PrintWalk,
  ctx: PrintCtx,
): { tree: DocNode; notices: PrintNotice[] } {
  const notices: PrintNotice[] = [];
  const visit = (node: BlockNode): DocNode[] => {
    if (!shows(node.visibleWhen, walk.scope)) return [];
    const def = walk.registry.get(node.type);
    if (!def) return throughNodes(node).flatMap(visit);
    if (!walk.features.includes(def.feature)) return [];
    const m = migrated(def, node);
    if (!m) {
      notices.push({ nodeId: node.id, type: node.type, reason: 'migrate' });
      return [];
    }
    const children: Record<string, DocNode[]> = {};
    for (const [name, nodes] of Object.entries(slotNodes(def, node))) {
      children[name] = nodes.flatMap(visit);
    }
    try {
      const doc = def.print(m.settings, ctx, children);
      if (doc === null || doc === undefined) {
        notices.push({ nodeId: node.id, type: node.type, reason: 'empty' });
        return [];
      }
      return [doc];
    } catch {
      notices.push({ nodeId: node.id, type: node.type, reason: 'error' });
      return [];
    }
  };
  return { tree: { kind: 'stack', children: visit(root) }, notices };
}
