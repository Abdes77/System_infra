// What a plan reads and needs (docs/FORMULAS.md, "The plan"): the own fields (`deps`,
// `filterOps`), one `via` need per distinct path, one rollup need per distinct rollup in order of
// first appearance, and whether the plan is volatile or reads other records (`cross`).
import { whereToExpr } from '../expr.ts';
import { rollupKey } from '../keys.ts';
import { countNodes } from '../tree.ts';
import type { FieldInfo, FType, Need, Node, Plan } from '../types.ts';

type RollupNode = Extract<Node, { k: 'rollup' }>;

/** The condition operators of the fields a rollup's `WHERE` reads, by field id. */
export type WhereOps = Record<string, readonly string[]>;

/**
 * The translation of a rollup's `WHERE` into a version 1 condition for `Need.where`: the one
 * call site of that translation (`whereToExpr` of `src/expr.ts`). A condition outside the subset
 * of docs/FORMULAS.md "toExpr", or over the limits a `Need.where` keeps, fails covering the
 * whole condition (`where_not_filterable`).
 */
export function rollupWhere(
  where: Node,
  ops: WhereOps,
): { ok: true; where?: unknown } | { ok: false; from: number; to: number } {
  const r = whereToExpr(where, ops);
  return r.ok ? { ok: true, where: r.expr } : { ok: false, from: r.from, to: r.to };
}

/** Collects what the walk reads; `build` gives the plan. */
export class PlanBuilder {
  private readonly deps = new Set<string>();
  private readonly ops = new Map<string, readonly string[]>();
  private readonly via = new Map<string, { path: string[]; fields: string[] }>();
  private readonly rollups = new Map<string, Need>();
  private readonly order: { kind: 'via' | 'rollup'; key: string }[] = [];
  volatile = false;
  cross = false;

  /** An own field read directly or as the first hop of a path. */
  ownField(info: FieldInfo): void {
    this.deps.add(info.id);
    if (info.filterOps !== undefined && !this.ops.has(info.id)) {
      this.ops.set(info.id, [...info.filterOps]);
    }
  }

  /** A field read through the reference field ids `path`. */
  viaField(path: string[], fieldId: string): void {
    this.cross = true;
    const key = JSON.stringify(path);
    let need = this.via.get(key);
    if (need === undefined) {
      need = { path: [...path], fields: [] };
      this.via.set(key, need);
      this.order.push({ kind: 'via', key });
    }
    if (!need.fields.includes(fieldId)) need.fields.push(fieldId);
  }

  /** A field of a record variable. */
  recordVar(): void {
    this.cross = true;
  }

  /** A rollup, with the translated `where` of `rollupWhere`. */
  rollup(node: RollupNode, where: unknown): void {
    this.cross = true;
    const key = rollupKey(node);
    if (this.rollups.has(key)) return;
    const need: Need = {
      k: 'rollup',
      key,
      fn: node.fn,
      typeId: node.typeId,
      fieldId: node.fieldId,
    };
    if (node.measure !== undefined) need.measure = node.measure;
    if (where !== undefined) need.where = where;
    this.rollups.set(key, need);
    this.order.push({ kind: 'rollup', key });
  }

  build(ast: Node, type: FType): Plan {
    const needs: Need[] = this.order.map(({ kind, key }) => {
      if (kind === 'rollup') return this.rollups.get(key) as Need;
      const v = this.via.get(key) as { path: string[]; fields: string[] };
      return { k: 'via', path: v.path, fields: v.fields };
    });
    const plan: Plan = {
      v: 1,
      ast,
      type,
      deps: [...this.deps].sort(),
      needs,
      volatile: this.volatile,
      cross: this.cross,
      nodes: countNodes(ast),
    };
    if (this.ops.size > 0) {
      const ids = [...this.ops.keys()].sort();
      plan.filterOps = Object.fromEntries(ids.map((id) => [id, this.ops.get(id) as string[]]));
    }
    return plan;
  }
}
