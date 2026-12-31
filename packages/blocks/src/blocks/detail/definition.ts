// The detail block: one record read-only, its fields in sections, with an edit event.
import { text as pickText } from '@erp/i18n';
import { defineBlock, type PrintNode } from '../../contract.ts';
import { printValue } from '../../fields/printValue.ts';
import { recordNeeds, resolveRecordId, resolveSections, storedValue } from '../form/model.ts';
import { type DetailSettings, detailSettings } from './settings.ts';

export const detailBlock = defineBlock<DetailSettings>({
  type: 'detail',
  version: 1,
  feature: 'core',
  audiences: ['members', 'portal'],
  settings: detailSettings,
  migrate: (settings) => detailSettings.parse(settings),
  data: (settings, scope) => recordNeeds(settings.typeId, settings.recordId, scope),
  events: ['edit', 'deleted'],
  // One record as sections of label and value; only the fields the user sees (the resolved
  // type has no hidden field, and the record store removed their values).
  print: ({ settings }, ctx) => {
    const type = ctx.recordTypes.find((x) => x.id === settings.typeId);
    const id = resolveRecordId(settings.recordId, ctx.scope);
    const row = type && id ? ctx.record(settings.typeId, id) : null;
    if (!type || !row) return { kind: 'stack', children: [] };
    const children: PrintNode[] = [];
    for (const section of resolveSections(type, settings.sections, false)) {
      if (section.title) {
        children.push({ kind: 'text', text: pickText(section.title, ctx.lang), style: 'heading' });
      }
      for (const f of section.fields) {
        const label = f.system ? ctx.t(`list.system.${f.ref}`) : pickText(f.name ?? {}, ctx.lang);
        children.push({
          kind: 'field',
          label: label || f.ref,
          value: printValue(f.field, storedValue(row, f), ctx),
        });
      }
    }
    return { kind: 'stack', children };
  },
  component: () => import('./Component.tsx'),
});
