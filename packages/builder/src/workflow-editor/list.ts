// The workflows of the draft as list rows (step T08DS03, docs/design/part-08.md 4.4, Q8.40): the
// data the "Workflows" section draws; the screen words it later (autobuild/UI_DEFERRED.md).
import type { LiveObject, LocalizedText } from '@erp/config';
import { WORKFLOW_EVENTS } from '@erp/workflow';
import type { DraftIssue } from '../source.ts';

export type WorkflowObject = LiveObject<'workflow'>;

const byKeyThenId = (a: WorkflowObject, b: WorkflowObject): number =>
  a.key < b.key ? -1 : a.key > b.key ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/** The live workflows among `objects`, by key, then id. */
export function workflowObjectsOf(objects: readonly LiveObject[]): WorkflowObject[] {
  return objects
    .flatMap((o) => (o.kind === 'workflow' ? [o as WorkflowObject] : []))
    .sort(byKeyThenId);
}

/** The key facts of a trigger, with every optional list present. */
export type WorkflowTriggerFacts =
  | {
      kind: 'record';
      typeId: string;
      on: ('created' | 'updated' | 'deleted')[];
      fieldIds: string[];
    }
  | {
      kind: 'schedule';
      every: 'hour' | 'day' | 'week' | 'month';
      minute: number;
      hour?: number;
      weekday?: number;
      monthDay?: number;
      timeZone: string;
    }
  | { kind: 'button'; typeId?: string; roleIds: string[] }
  | { kind: 'webhook'; inputNames: string[] }
  | { kind: 'event'; topic: string; inputNames: string[] };

export interface WorkflowListRow {
  id: string;
  key: string;
  name: LocalizedText;
  enabled: boolean;
  trigger: WorkflowTriggerFacts;
  stepCount: number;
  issueCount: number;
  issueCodes: string[];
}

function triggerFacts(trigger: WorkflowObject['body']['trigger']): WorkflowTriggerFacts {
  switch (trigger.kind) {
    case 'record':
      return {
        kind: 'record',
        typeId: trigger.typeId,
        on: [...trigger.on],
        fieldIds: [...(trigger.fields ?? [])],
      };
    case 'schedule':
      return {
        kind: 'schedule',
        every: trigger.every,
        minute: trigger.minute,
        ...(trigger.hour === undefined ? {} : { hour: trigger.hour }),
        ...(trigger.weekday === undefined ? {} : { weekday: trigger.weekday }),
        ...(trigger.monthDay === undefined ? {} : { monthDay: trigger.monthDay }),
        timeZone: trigger.timeZone,
      };
    case 'button':
      return {
        kind: 'button',
        ...(trigger.typeId === undefined ? {} : { typeId: trigger.typeId }),
        roleIds: [...(trigger.roles ?? [])],
      };
    case 'webhook':
      return { kind: 'webhook', inputNames: trigger.inputs.map((i) => i.name) };
    case 'event':
      return {
        kind: 'event',
        topic: trigger.topic,
        inputNames:
          WORKFLOW_EVENTS.find((e) => e.topic === trigger.topic)?.inputs.map((i) => i.name) ?? [],
      };
  }
}

/** Whether a draft issue's path is the workflow's own: `objects.<id>` or below it. */
function isAt(path: string, id: string): boolean {
  const own = `objects.${id}`;
  return path === own || path.startsWith(`${own}.`);
}

/**
 * One row per live workflow (by key, then id): its name, trigger facts, whether it is enabled, its
 * step count and the draft issues at its own path (count and codes, each code once, in order).
 */
export function workflowListRows(
  objects: readonly LiveObject[],
  issues: readonly DraftIssue[],
): WorkflowListRow[] {
  return workflowObjectsOf(objects).map((w) => {
    const own = issues.filter((i) => isAt(i.path, w.id));
    return {
      id: w.id,
      key: w.key,
      name: { ...w.body.name },
      enabled: w.body.enabled,
      trigger: triggerFacts(w.body.trigger),
      stepCount: w.body.steps.length,
      issueCount: own.length,
      issueCodes: [...new Set(own.map((i) => i.code))],
    };
  });
}
