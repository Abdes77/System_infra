// The seven actions a block event can be bound to (configuration.md §2.7, R40): `openPage`,
// `openDrawer`, `openModal`, `createRecord`, `updateRecord`, `setVariable` and `runWorkflow`, which
// starts the workflow through `workflows.start` (part 8). Operands resolve against the event
// payload (`{ field: name }` reads the payload member `name`), the page parameters, the variables
// and the user (`{ var: … }`). Nothing else can be bound: any other action is ignored with a
// console warning.

import type { ActionRunner, EventPayload } from '@erp/blocks';
import { ACTION_KINDS, type Action, type ActionKind } from '@erp/config';
import type { Operand, Scope, ScopeValue } from '@erp/records/expr';
import type { FieldValue, Values, ValuesPatch } from '@erp/records/model';
import type { RecordChanges } from './data/index.ts';

/** What the actions of one open page act on. */
export interface ActionEnv {
  /** The scope of the page at the moment the action runs. */
  scope(): Scope;
  openPage(pageId: string, params: Record<string, ScopeValue>): void;
  openDrawer(pageId: string, params: Record<string, ScopeValue>): void;
  openModal(pageId: string, params: Record<string, ScopeValue>): void;
  setVariable(name: string, value: ScopeValue): void;
  changes: RecordChanges;
  /** The current version of a record, for an update whose payload does not carry it. */
  currentVersion(typeId: string, id: string): Promise<number>;
  /** Starts a published button workflow (`workflows.start`) and tells the person the outcome. */
  runWorkflow(workflowId: string, recordId: string | null): Promise<void>;
}

/** The kinds this runtime runs: every action kind of the format. */
const KINDS: ReadonlySet<string> = new Set<ActionKind>(ACTION_KINDS);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fromRecord(source: Readonly<Record<string, ScopeValue>> | undefined, name: string) {
  const value = source?.[name];
  return value === undefined ? null : value;
}

/** The value of an operand; a missing payload member or variable is null. */
export function resolveOperand(
  operand: Operand | unknown,
  payload: EventPayload,
  scope: Scope,
): ScopeValue {
  if (!isObject(operand)) return null;
  if ('value' in operand) return (operand.value as ScopeValue) ?? null;
  if ('field' in operand && typeof operand.field === 'string') {
    return fromRecord(payload, operand.field);
  }
  if ('var' in operand && typeof operand.var === 'string') {
    const name = operand.var;
    if (name === 'user.id') return scope.user.id;
    if (name === 'now') return scope.now;
    if (name === 'today') return scope.today ?? scope.now.slice(0, 10);
    if (name.startsWith('page.')) return fromRecord(scope.page, name.slice(5));
    if (name.startsWith('vars.')) return fromRecord(scope.vars, name.slice(5));
  }
  return null;
}

function resolveAll(
  operands: Readonly<Record<string, Operand>> | undefined,
  payload: EventPayload,
  scope: Scope,
): Record<string, ScopeValue> {
  const out: Record<string, ScopeValue> = {};
  for (const [key, operand] of Object.entries(operands ?? {})) {
    out[key] = resolveOperand(operand, payload, scope);
  }
  return out;
}

function ignore(action: unknown, why: string): void {
  console.warn(`action ignored: ${why}`, action);
}

/** Runs one action. An unknown or malformed action is ignored with a warning. */
export async function runAction(
  action: Action | unknown,
  payload: EventPayload,
  env: ActionEnv,
): Promise<void> {
  if (!isObject(action) || typeof action.do !== 'string' || !KINDS.has(action.do)) {
    ignore(
      action,
      'only openPage, openDrawer, openModal, createRecord, updateRecord and setVariable run',
    );
    return;
  }
  const a = action as Action;
  const scope = env.scope();
  switch (a.do) {
    case 'openPage':
    case 'openDrawer':
    case 'openModal': {
      if (typeof a.pageId !== 'string' || a.pageId === '') return ignore(a, 'no pageId');
      const params = resolveAll(a.params, payload, scope);
      if (a.do === 'openPage') env.openPage(a.pageId, params);
      else if (a.do === 'openDrawer') env.openDrawer(a.pageId, params);
      else env.openModal(a.pageId, params);
      return;
    }
    case 'createRecord': {
      if (typeof a.typeId !== 'string') return ignore(a, 'no typeId');
      const values: Values = {};
      for (const [field, value] of Object.entries(resolveAll(a.values, payload, scope))) {
        if (value !== null) values[field] = value as FieldValue;
      }
      await env.changes.createRecord(a.typeId, values);
      return;
    }
    case 'updateRecord': {
      if (typeof a.typeId !== 'string') return ignore(a, 'no typeId');
      const id = resolveOperand(a.id, payload, scope);
      if (typeof id !== 'string' || id === '') return ignore(a, 'the record id is empty');
      const values = resolveAll(a.values, payload, scope) as ValuesPatch;
      const carried = payload.version;
      const version =
        payload.id === id && typeof carried === 'number'
          ? carried
          : await env.currentVersion(a.typeId, id);
      await env.changes.updateRecord(a.typeId, id, version, values);
      return;
    }
    case 'runWorkflow': {
      if (typeof a.workflowId !== 'string' || a.workflowId === '') {
        return ignore(a, 'no workflowId');
      }
      const recordId = resolveOperand(a.recordId, payload, scope);
      await env.runWorkflow(
        a.workflowId,
        typeof recordId === 'string' && recordId !== '' ? recordId : null,
      );
      return;
    }
    case 'setVariable': {
      if (typeof a.name !== 'string') return ignore(a, 'no variable name');
      env.setVariable(a.name, resolveOperand(a.value, payload, scope));
      return;
    }
  }
}

/** The `useAction()` of a page: the record changes plus `run` bound to the page. */
export function createActionRunner(env: ActionEnv): ActionRunner {
  return {
    createRecord: env.changes.createRecord,
    updateRecord: env.changes.updateRecord,
    removeRecord: env.changes.removeRecord,
    run: (action, payload = {}) => runAction(action, payload, env),
  };
}
