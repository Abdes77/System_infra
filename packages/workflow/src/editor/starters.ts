// Starting points and step starters (step T08DS02, docs/design/part-08.md 2.18, 2.28, 4.2a,
// Q8.40): the body "New workflow" starts from and the fresh step "Add step" inserts. Pure and
// browser-safe. Every text comes from the caller; nothing here builds a label.
import { workflowBodySchema } from '../schema.ts';
import { defOf } from '../scope.ts';
import { treeIssues } from '../tree.ts';
import { triggerTypeOf } from '../trigger.ts';
import type { LocalizedText, Step, Trigger, WorkflowBody } from '../types.ts';

/** The five ways "New workflow" starts, in the order the screen offers them. */
export const WORKFLOW_STARTER_KINDS = [
  'recordCreated',
  'fieldChanged',
  'schedule',
  'button',
  'outsideCall',
] as const;
export type WorkflowStarterKind = (typeof WORKFLOW_STARTER_KINDS)[number];

/** The trigger kind of each starting point (offers read the feature keys through it). */
export const WORKFLOW_STARTER_TRIGGER: Readonly<Record<WorkflowStarterKind, Trigger['kind']>> = {
  recordCreated: 'record',
  fieldChanged: 'record',
  schedule: 'schedule',
  button: 'button',
  outsideCall: 'webhook',
};

export interface WorkflowStarterInput {
  /** From the caller (the screen's catalog later); never built here. */
  name: LocalizedText;
  /** recordCreated, fieldChanged: required; button: optional. */
  typeId?: string;
  /** fieldChanged: at least one. */
  fieldIds?: string[];
  /** schedule: required. */
  timeZone?: string;
  /** `runAs { kind: 'role' }` when given, else `{ kind: 'trigger' }`. */
  roleId?: string;
}

/** The trigger of a starting point; `null` when a required input is missing. */
function starterTrigger(kind: WorkflowStarterKind, input: WorkflowStarterInput): Trigger | null {
  switch (kind) {
    case 'recordCreated':
      return input.typeId === undefined
        ? null
        : { kind: 'record', typeId: input.typeId, on: ['created'] };
    case 'fieldChanged':
      return input.typeId === undefined ||
        !Array.isArray(input.fieldIds) ||
        input.fieldIds.length === 0
        ? null
        : { kind: 'record', typeId: input.typeId, on: ['updated'], fields: [...input.fieldIds] };
    case 'schedule':
      return input.timeZone === undefined
        ? null
        : { kind: 'schedule', every: 'day', hour: 8, minute: 0, timeZone: input.timeZone };
    case 'button':
      return input.typeId === undefined
        ? { kind: 'button' }
        : { kind: 'button', typeId: input.typeId };
    case 'outsideCall':
      return { kind: 'webhook', inputs: [] };
    default:
      return null;
  }
}

/**
 * The body a starting point gives: its trigger, `enabled: false`, no steps and no `start`. `null`
 * when a required input is missing or the body is not valid (an unknown zone, a bad id). A schedule
 * or an outside call without `roleId` is returned; the draft shows `run_as_required` until a role
 * is chosen.
 */
export function workflowStarterBody(
  kind: WorkflowStarterKind,
  input: WorkflowStarterInput,
): WorkflowBody | null {
  if (typeof input !== 'object' || input === null) return null;
  const trigger = starterTrigger(kind, input);
  if (trigger === null) return null;
  const body: WorkflowBody = {
    name: typeof input.name === 'object' && input.name !== null ? { ...input.name } : input.name,
    enabled: false,
    trigger,
    runAs:
      input.roleId === undefined ? { kind: 'trigger' } : { kind: 'role', roleId: input.roleId },
    steps: [],
  };
  if (!workflowBodySchema.safeParse(body).success || treeIssues(body).length > 0) return null;
  return body;
}

export interface WorkflowStarterStepInput {
  id: string;
  typeId?: string;
  connectionId?: string;
  operation?: string;
  title?: LocalizedText;
  subject?: LocalizedText;
  body?: LocalizedText;
  /** `ai`: the instruction text. */
  instruction?: LocalizedText;
  /** `ai`: the variable that holds the answer (required by the format). */
  saveAs?: string;
}

const copy = (text: LocalizedText): LocalizedText => ({ ...text });

/** The members of a fresh step of `type`; `null` when a required input is missing. */
function starterMembers(
  type: Step['type'],
  input: WorkflowStarterStepInput,
  trigger: Trigger,
): Record<string, unknown> | null {
  switch (type) {
    case 'condition':
      return { when: { formula: '' } };
    case 'createRecord':
      return input.typeId === undefined ? null : { typeId: input.typeId, values: {} };
    case 'updateRecord':
      if (triggerTypeOf(trigger) !== undefined) return { target: { kind: 'trigger' }, values: {} };
      return input.typeId === undefined
        ? null
        : {
            target: { kind: 'formula', typeId: input.typeId, id: { formula: '' } },
            values: {},
          };
    case 'email':
      return input.subject === undefined || input.body === undefined
        ? null
        : {
            to: [],
            sendToUnconfirmed: false,
            subject: copy(input.subject),
            body: copy(input.body),
          };
    case 'notify':
      return input.title === undefined ? null : { to: {}, title: copy(input.title) };
    case 'approval':
      return input.title === undefined
        ? null
        : { approvers: {}, mode: 'any', title: copy(input.title) };
    case 'wait':
      return { hours: 24 };
    case 'callConnector':
      return input.connectionId === undefined || input.operation === undefined
        ? null
        : { connectionId: input.connectionId, operation: input.operation, input: {} };
    case 'ai':
      return input.instruction === undefined || input.saveAs === undefined
        ? null
        : { instruction: copy(input.instruction), output: { kind: 'text' }, saveAs: input.saveAs };
    default:
      return null;
  }
}

/**
 * The fresh step "Add step" inserts for `type`, ready for `workflowTreeInsert`: no links, no
 * `saveAs` (the `ai` step's is the exception: the format requires it), empty formulas (`workflows.check` reports them later). `null` when a required input is
 * missing or the step fails its type's schema.
 */
export function workflowStarterStep(
  type: Step['type'],
  input: WorkflowStarterStepInput,
  trigger: Trigger,
): Step | null {
  if (typeof input !== 'object' || input === null) return null;
  const def = typeof type === 'string' ? defOf(type) : undefined;
  if (def === undefined) return null;
  const members = starterMembers(type, input, trigger);
  if (members === null) return null;
  const step = { id: input.id, type, ...members };
  return def.schema.safeParse(step).success ? (step as Step) : null;
}
