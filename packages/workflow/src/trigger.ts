// What a trigger says about the body (docs/design/part-08.md 2.21). Package-internal.
import type { Trigger } from './types.ts';

/**
 * The trigger record type of a body: a record trigger's `typeId` unless it fires on `deleted`
 * alone (the record is gone), a button trigger's `typeId` when present; none for schedules,
 * incoming calls, events and a button without a record type.
 */
export function triggerTypeOf(trigger: Trigger): string | undefined {
  switch (trigger.kind) {
    case 'record':
      return trigger.on.length === 1 && trigger.on[0] === 'deleted' ? undefined : trigger.typeId;
    case 'button':
      return trigger.typeId;
    default:
      return undefined;
  }
}
