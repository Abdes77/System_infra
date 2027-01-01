// What starts a workflow, in words: the list's "Starts" column and the card of one workflow.
import { text, type useTranslation } from '@erp/i18n';
import type { FormLookups } from '../forms/index.ts';
import type { WorkflowTriggerFacts } from './list.ts';

/** The `t` of `useTranslation`. */
type Translate = ReturnType<typeof useTranslation>['t'];

const K = 'workflowEditor:list.trigger';

/** Hour and minute as the language writes a time; the numbers are the zone's own wall clock. */
function clock(lang: string, hour: number, minute: number): string {
  return new Intl.DateTimeFormat(lang, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  }).format(Date.UTC(2024, 0, 1, hour, minute));
}

/** 1 is Monday; 1 January 2024 was one. */
export function weekdayName(lang: string, weekday: number): string {
  return new Intl.DateTimeFormat(lang, { weekday: 'long', timeZone: 'UTC' }).format(
    Date.UTC(2024, 0, weekday),
  );
}

export function triggerWords(
  t: Translate,
  trigger: WorkflowTriggerFacts,
  lookups: FormLookups,
  lang: string,
): string {
  const typeOf = (id: string) => lookups.recordTypes.find((r) => r.id === id);
  const typeName = (id: string) => text(typeOf(id)?.name, lang) || t(`${K}.unknownType`);
  const list = (items: string[], type: 'conjunction' | 'disjunction') =>
    new Intl.ListFormat(lang, { type }).format(items);
  switch (trigger.kind) {
    case 'record': {
      const type = typeName(trigger.typeId);
      const events = list(
        trigger.on.map((e) => t(`${K}.on.${e}`)),
        'disjunction',
      );
      const sentence = t(`${K}.record`, { type, events });
      if (trigger.fieldIds.length === 0) return sentence;
      const fields = trigger.fieldIds.map(
        (id) =>
          text(typeOf(trigger.typeId)?.fields.find((f) => f.id === id)?.name, lang) ||
          t(`${K}.unknownField`),
      );
      return t(`${K}.recordFields`, { sentence, fields: list(fields, 'conjunction') });
    }
    case 'schedule': {
      const zone = trigger.timeZone;
      if (trigger.every === 'hour') {
        return t(`${K}.hour`, { minute: trigger.minute, zone });
      }
      const time = clock(lang, trigger.hour ?? 0, trigger.minute);
      if (trigger.every === 'day') return t(`${K}.day`, { time, zone });
      if (trigger.every === 'week') {
        return t(`${K}.week`, { weekday: weekdayName(lang, trigger.weekday ?? 1), time, zone });
      }
      return t(`${K}.month`, { day: trigger.monthDay ?? 1, time, zone });
    }
    case 'button':
      return trigger.typeId === undefined
        ? t(`${K}.button`)
        : t(`${K}.buttonOn`, { type: typeName(trigger.typeId) });
    case 'webhook':
      return t(`${K}.webhook`);
  }
}
