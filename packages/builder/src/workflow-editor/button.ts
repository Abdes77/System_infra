// "Run a workflow" (step T08DS03, docs/design/part-08.md 2.23 and 4.4, Q8.45): the draft's
// workflows a button of a block can run, and the `runWorkflow` action that runs one. The server's
// `workflows.start` refuses a record id for a workflow without a record type, so the action of
// such a workflow carries no record operand.
import type { Action, LiveObject, LocalizedText } from '@erp/config';
import type { Operand } from '@erp/records/expr';
import { newAction } from '../forms/ActionEditor.tsx';
import { workflowObjectsOf } from './list.ts';

export interface WorkflowButtonChoice {
  id: string;
  key: string;
  name: LocalizedText;
  enabled: boolean;
  typeId?: string;
  /** Whether the workflow runs on a record: its button trigger names a record type. */
  takesRecord: boolean;
}

/**
 * The live workflows with a button trigger that a block of record type `blockTypeId` can run
 * (by key, then id): those whose trigger names no type, or this one.
 */
export function workflowButtonChoices(
  objects: readonly LiveObject[],
  blockTypeId: string | undefined,
): WorkflowButtonChoice[] {
  return workflowObjectsOf(objects).flatMap((w) => {
    const t = w.body.trigger;
    if (t.kind !== 'button') return [];
    if (t.typeId !== undefined && t.typeId !== blockTypeId) return [];
    return [
      {
        id: w.id,
        key: w.key,
        name: { ...w.body.name },
        enabled: w.body.enabled,
        ...(t.typeId === undefined ? {} : { typeId: t.typeId }),
        takesRecord: t.typeId !== undefined,
      },
    ];
  });
}

type RunWorkflowAction = Extract<Action, { do: 'runWorkflow' }>;

/** The action that runs the chosen workflow; the record operand only when it takes a record. */
export function workflowRunAction(
  choice: WorkflowButtonChoice,
  recordId?: Operand,
): RunWorkflowAction {
  const action = newAction('runWorkflow') as RunWorkflowAction;
  return {
    ...action,
    workflowId: choice.id,
    ...(choice.takesRecord && recordId !== undefined ? { recordId } : {}),
  };
}
