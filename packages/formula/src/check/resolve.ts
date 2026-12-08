// Name resolution (docs/FORMULAS.md, "Names", "Choice options"; design 2.19): fields, system
// fields, dot paths through up to two references, variables, reverse relations as the first
// argument of a rollup, and choice options named by id or label.
import type { FieldInfo, FType, Node, TypeEnv } from '../types.ts';
import { FORMULA_LIMITS } from '../types.ts';
import type { PlanBuilder } from './plan.ts';
import { type Allow, checkCross, fail, spanOf } from './rules.ts';

type NameNode = Extract<Node, { k: 'name' }>;
type TextNode = Extract<Node, { k: 'text' }>;
export type Options = { id: string; labels: string[] }[];

/** Where names are looked up: the own type, or inside a rollup's `WHERE` the related type. */
export type Scope = {
  env: TypeEnv;
  /** Set inside a `WHERE`: the condition operators of the related fields it reads. Reads there
   * are not the own record's (`deps`, `needs`). */
  where?: Map<string, readonly string[]>;
};

/** State shared by the whole walk. */
export type CheckCtx = {
  allow: Allow;
  plan: PlanBuilder;
  /** The options of every choice field met, by field id (`{ choice: fieldId }` names them). */
  options: Map<string, Options>;
};

export type Resolved = {
  node: Node;
  type: FType;
  /** A money field (own, `via`, record variable): a rounded part under `moneyRound`. */
  field: boolean;
};

const at = (node: Node) => (node.at === undefined ? {} : { at: node.at });

/** Remembers a field's options so that `{ choice: fieldId }` can name them later. */
function noteField(info: FieldInfo, ctx: CheckCtx): void {
  if (info.options !== undefined && !ctx.options.has(info.id)) {
    ctx.options.set(info.id, info.options);
  }
}

/** A field the language may use; `unusable` is `not_allowed_here` covering the name. */
function usable(info: FieldInfo, name: NameNode): FieldInfo {
  if (info.unusable === true) fail('not_allowed_here', spanOf(name));
  return info;
}

const isRecordVar = (v: FType | { record: TypeEnv }): v is { record: TypeEnv } =>
  typeof v === 'object' && 'record' in v && typeof v.record === 'object';

/**
 * Resolves a name where it stands. One segment: a field (system fields included), then a
 * variable; a reverse relation is no name here (`unknown_name`). More segments walk references
 * (at most two, else `relation_too_deep`) or read one field of a record variable.
 */
export function resolveName(name: NameNode, scope: Scope, ctx: CheckCtx): Resolved {
  const path = name.path;
  const span = spanOf(name);
  const first = path[0] as string;
  const own = scope.env.field(first);
  if (own !== undefined) {
    let info = usable(own, name);
    noteField(info, ctx);
    const via: string[] = [];
    for (let i = 1; i < path.length; i++) {
      const seg = path[i] as string;
      if (info.target === undefined) fail('unknown_name', span, seg);
      if (via.length >= FORMULA_LIMITS.relationDepthMax) fail('relation_too_deep', span);
      via.push(info.id);
      const next = info.target.field(seg);
      if (next === undefined) fail('unknown_name', span, seg);
      info = usable(next, name);
      noteField(info, ctx);
    }
    if (via.length > 0) checkCross(ctx.allow, name);
    if (scope.where !== undefined) {
      if (via.length === 0 && info.filterOps !== undefined) {
        scope.where.set(info.id, [...info.filterOps]);
      }
    } else if (via.length === 0) {
      ctx.plan.ownField(info);
    } else {
      ctx.plan.ownField(own);
      ctx.plan.viaField(via, info.id);
    }
    const node: Node =
      via.length === 0
        ? { k: 'field', id: info.id, ...at(name) }
        : { k: 'field', id: info.id, via, ...at(name) };
    return { node, type: info.type, field: true };
  }
  const variable = scope.env.variable(first);
  if (variable !== undefined) {
    if (!isRecordVar(variable)) {
      if (path.length > 1) fail('unknown_name', span, path[1]);
      return { node: { k: 'var', name: first, ...at(name) }, type: variable, field: false };
    }
    if (path.length === 1) fail('not_allowed_here', span);
    const seg = path[1] as string;
    const found = variable.record.field(seg);
    if (found === undefined) fail('unknown_name', span, seg);
    const info = usable(found, name);
    if (path.length > 2) fail('relation_too_deep', span);
    noteField(info, ctx);
    checkCross(ctx.allow, name);
    ctx.plan.recordVar();
    return {
      node: { k: 'var', name: first, fieldId: info.id, ...at(name) },
      type: info.type,
      field: true,
    };
  }
  return fail('unknown_name', span, first);
}

/**
 * The reverse relation a rollup's first argument names, or undefined when the argument is no
 * rollup (not a name, or a name a field or variable answers first: "Collisions").
 */
export function reverseOf(
  arg: Node,
  scope: Scope,
): { typeId: string; fieldId: string; env: TypeEnv } | undefined {
  if (arg.k !== 'name') return undefined;
  const first = arg.path[0] as string;
  if (scope.env.field(first) !== undefined || scope.env.variable(first) !== undefined) {
    return undefined;
  }
  return scope.env.reverse(first);
}

/**
 * The field a rollup measures (`task.hours`), read in the related type: one field at most. A
 * further segment is `unknown_name` after a field that is no reference, else `relation_too_deep`.
 */
export function resolveMeasure(
  arg: NameNode,
  related: TypeEnv,
  ctx: CheckCtx,
): FieldInfo | undefined {
  if (arg.path.length === 1) return undefined;
  const span = spanOf(arg);
  const seg = arg.path[1] as string;
  const found = related.field(seg);
  if (found === undefined) fail('unknown_name', span, seg);
  const info = usable(found, arg);
  if (arg.path.length > 2) {
    if (info.target === undefined) fail('unknown_name', span, arg.path[2]);
    fail('relation_too_deep', span);
  }
  noteField(info, ctx);
  return info;
}

/**
 * The option of choice field `fieldId` a text literal names, by id or any label, case included
 * (`unknown_option`, `ambiguous_option` covering the literal with its quotes).
 */
export function resolveOption(literal: TextNode, fieldId: string, ctx: CheckCtx): Node {
  const options = ctx.options.get(fieldId) ?? [];
  const text = literal.v;
  const hits = text === '' ? [] : options.filter((o) => o.id === text || o.labels.includes(text));
  if (hits.length === 0) fail('unknown_option', spanOf(literal));
  if (hits.length > 1) fail('ambiguous_option', spanOf(literal));
  return { k: 'option', fieldId, id: (hits[0] as Options[number]).id, ...at(literal) };
}

/** The options of a choice field met during the walk (empty when none is known). */
export function optionsOf(fieldId: string, ctx: CheckCtx): Options {
  return ctx.options.get(fieldId) ?? [];
}
