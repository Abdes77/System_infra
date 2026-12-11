// The references an object names (configuration.md §4.3). Browser-safe.

import { RULE_ACTIONS } from '@erp/permissions';
import type { Expr, ExprNode, Operand } from '@erp/records/expr';
import { SYSTEM_FIELDS } from '@erp/records/model';
import { workflowRefs } from '@erp/workflow';
import type {
  Action,
  BlockNode,
  ConfigObject,
  LiveObject,
  ObjectKind,
  PageBody,
  RoleBody,
  WorkflowBody,
} from '../contract.ts';
import { byCodeUnit, isPatchEntry } from './issues.ts';

/** An id an object names and what it must be: an object of `kind`, a field of `inType`. */
export interface Ref {
  id: string;
  kind: ObjectKind;
  inType?: string;
}

/** Every block node of a page, the root first; no recursion, so the depth is of no concern. */
export function nodesOf(root: BlockNode): BlockNode[] {
  const out: BlockNode[] = [];
  const stack: BlockNode[] = [root];
  while (stack.length > 0) {
    const node = stack.pop() as BlockNode;
    out.push(node);
    stack.push(...(node.children ?? []));
    for (const list of Object.values(node.slots ?? {})) stack.push(...list);
  }
  return out;
}

function actionRefs(action: Action, refs: Ref[]): void {
  switch (action.do) {
    case 'openPage':
    case 'openDrawer':
    case 'openModal':
      refs.push({ id: action.pageId, kind: 'page' });
      return;
    case 'createRecord':
    case 'updateRecord':
      refs.push({ id: action.typeId, kind: 'record_type' });
      for (const id of Object.keys(action.values)) {
        refs.push({ id, kind: 'field', inType: action.typeId });
      }
      return;
    case 'runWorkflow':
      refs.push({ id: action.workflowId, kind: 'workflow' });
      return;
    case 'setVariable':
      return;
  }
}

function pageRefs(body: PageBody, refs: Ref[]): void {
  for (const id of body.roles ?? []) refs.push({ id, kind: 'role' });
  for (const node of nodesOf(body.root)) {
    for (const id of node.roles ?? []) refs.push({ id, kind: 'role' });
    for (const action of Object.values(node.on ?? {})) actionRefs(action, refs);
  }
}

/** The field operands of an expression that name no system field. */
export function conditionFields(expr: Expr): string[] {
  const out: string[] = [];
  const operand = (o: Operand) => {
    if ('field' in o && !Object.hasOwn(SYSTEM_FIELDS, o.field)) out.push(o.field);
  };
  const stack: ExprNode[] = [expr.root];
  while (stack.length > 0) {
    const n = stack.pop() as ExprNode;
    if ('args' in n) stack.push(...n.args);
    else if ('arg' in n && n.op === 'not') stack.push(n.arg);
    else if ('arg' in n) operand(n.arg);
    else {
      operand(n.left);
      for (const o of Array.isArray(n.right) ? n.right : [n.right]) operand(o);
    }
  }
  return out;
}

function roleRefs(body: RoleBody, refs: Ref[], conditions: string[]): void {
  if (body.homePageId !== undefined) refs.push({ id: body.homePageId, kind: 'page' });
  for (const [typeId, rule] of Object.entries(body.rules)) {
    refs.push({ id: typeId, kind: 'record_type' });
    for (const id of Object.keys(rule.fields ?? {})) {
      refs.push({ id, kind: 'field', inType: typeId });
    }
    for (const action of RULE_ACTIONS) {
      const when = rule[action]?.when;
      if (when) conditions.push(...conditionFields(when));
      // A link rule's field (design part 12, 2.9) is a field of the rule's record type.
      for (const { field } of rule[action]?.via ?? []) {
        refs.push({ id: field, kind: 'field', inType: typeId });
      }
    }
  }
}

/**
 * §4.3, part 8: what `workflowRefs` of `@erp/workflow` lists of the kinds `record_type`, `field`
 * (of the record type in its `typeId`) and `role`. Users and connections are tenant data, not
 * references of the configuration.
 */
function workflowObjectRefs(body: WorkflowBody, refs: Ref[]): void {
  for (const ref of workflowRefs(body)) {
    switch (ref.kind) {
      case 'record_type':
      case 'role':
        refs.push({ id: ref.id, kind: ref.kind });
        break;
      case 'field':
        refs.push(
          ref.typeId === undefined
            ? { id: ref.id, kind: 'field' }
            : { id: ref.id, kind: 'field', inType: ref.typeId },
        );
        break;
      case 'user':
      case 'connection':
        break;
    }
  }
}

/**
 * What a live object names (§4.3): `refs` are checked by `missing_ref`; `conditions` are the
 * field operands of the conditions of a role, which `invalid_condition` judges instead.
 */
export function refsOf(object: LiveObject): { refs: Ref[]; conditions: string[] } {
  const refs: Ref[] = [];
  const conditions: string[] = [];
  switch (object.kind) {
    case 'field':
      refs.push({ id: object.body.typeId, kind: 'record_type' });
      break;
    case 'nav_item': {
      const { parentId, pageId, roles } = object.body;
      if (parentId) refs.push({ id: parentId, kind: 'nav_item' });
      if (pageId) refs.push({ id: pageId, kind: 'page' });
      for (const id of roles ?? []) refs.push({ id, kind: 'role' });
      break;
    }
    case 'page':
      pageRefs(object.body, refs);
      break;
    case 'role':
      roleRefs(object.body, refs, conditions);
      break;
    case 'workflow':
      workflowObjectRefs(object.body, refs);
      break;
    case 'record_type':
    case 'theme':
      break;
  }
  return { refs, conditions };
}

/**
 * configuration.md §4.3: the ids an entry names, each once, ascending; none for a tombstone, and
 * none for a patch entry, whose body is known only on the object below it.
 */
export function referencedIds(object: ConfigObject): string[] {
  if (object.removed === true || isPatchEntry(object)) return [];
  const { refs, conditions } = refsOf(object);
  return [...new Set([...refs.map((r) => r.id), ...conditions])].sort(byCodeUnit);
}
