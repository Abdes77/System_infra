// What a workflow reads of an event (docs/design/part-41.md, Q41.2003, Q41.2005). Pure: no I/O.
// Only the members the event's entry of `WORKFLOW_EVENTS` lists are read, only when they are text,
// and cut at 200 characters (code points); nothing else of a payload leaves this file. `where` is
// compared with the inputs, so with the text already cut.
import type { Json } from '@erp/db';
import { WORKFLOW_EVENTS, WORKFLOW_LIMITS, type WorkflowEventDef } from '@erp/workflow';

/** The entry of `topic` in the closed list, compared exactly; undefined for anything else. */
export const eventDefOf = (topic: string): WorkflowEventDef | undefined =>
  WORKFLOW_EVENTS.find((e) => e.topic === topic);

/** The first 200 code points of `text`; of a long text only what can hold them is looked at. */
function cut(text: string): string {
  const max = WORKFLOW_LIMITS.eventInputChars;
  // A code point is one or two UTF-16 units, so `max` of them end within 2 * `max` units.
  return text.length <= max
    ? text
    : Array.from(text.slice(0, 2 * max))
        .slice(0, max)
        .join('');
}

/**
 * The inputs of a run of the event `def` with `payload`, by input name. A member that is missing
 * or no text is absent (an empty text is a text); a payload that is no object gives none.
 */
export function eventInput(def: WorkflowEventDef, payload: unknown): Record<string, Json> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return {};
  const members = payload as Record<string, unknown>;
  const input: [string, Json][] = [];
  for (const { name, member } of def.inputs) {
    const value = Object.hasOwn(members, member) ? members[member] : undefined;
    if (typeof value === 'string') input.push([name, cut(value)]);
  }
  return Object.fromEntries(input);
}

/** Whether every input `where` names is there and equals one of its values; true without `where`. */
export function whereHolds(
  where: Readonly<Record<string, readonly string[]>> | undefined,
  input: Readonly<Record<string, Json>>,
): boolean {
  return Object.entries(where ?? {}).every(([name, values]) => {
    const value = Object.hasOwn(input, name) ? input[name] : undefined;
    return typeof value === 'string' && values.includes(value);
  });
}
