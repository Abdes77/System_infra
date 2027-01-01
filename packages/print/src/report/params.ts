// `report.params` (design part 10, 4.3): the parameter bar of a report page. Printed, it is a
// `keyValues` node of the values the page variables hold (the period from and to, the label of a
// chosen record, a choice's option label, a person's name, text, a number), and in a spreadsheet
// the rows of the sheet "Parameters". A record item with a value needs that record, whose label
// is the value of its type's `labelFieldId`. A record or person that is set but has no name the
// person may read prints the neutral words of `nameText`; an unset one the empty text.

import { pickText } from '../blocks/common.ts';
import type { DocNode, XlsxCell } from '../model.ts';
import {
  definePrint,
  type PrintCtx,
  type PrintNeed,
  type PrintNeedsEnv,
  type Scope,
} from '../walk.ts';
import { nameText, type ReportDef, reportField, valueText } from './common.ts';
import { type ParamsItem, type ParamsSettings, paramsSettingsDef } from './settings/params.ts';

type ParamsDef = ReportDef<ParamsSettings>;

type RecordItem = Extract<ParamsItem, { kind: 'record' }>;

/** The value of a page variable: a string or a finite number; `null` for anything else. */
function varValue(scope: Scope, name: string): string | number | null {
  const vars = scope.vars;
  const value = vars && Object.hasOwn(vars, name) ? vars[name] : null;
  if (typeof value === 'string') return value === '' ? null : value;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** The record id a record item holds, when it has one. */
function recordId(scope: Scope, item: RecordItem): string | null {
  const value = varValue(scope, item.var);
  return typeof value === 'string' ? value : null;
}

/** The record needs of the record items that have a value and a type the person sees. */
export function paramsNeeds(
  settings: ParamsSettings,
  scope: Scope,
  env: PrintNeedsEnv | undefined,
): PrintNeed[] {
  const needs: PrintNeed[] = [];
  for (const item of settings.items) {
    if (item.kind !== 'record') continue;
    const id = recordId(scope, item);
    const type = env?.recordTypes.find((t) => t.id === item.typeId);
    if (id === null || !type) continue;
    needs.push({
      source: 'records',
      kind: 'record',
      typeId: item.typeId,
      id,
      ...(type.labelFieldId ? { fields: [type.labelFieldId] } : {}),
    });
  }
  return needs;
}

/** What an item shows: one cell for most, `from` and `to` for a period. */
export interface ItemValue {
  label: string;
  /** The printed values; a period has two. */
  texts: string[];
  /** The same as sheet cells. */
  cells: XlsxCell[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function itemValue(item: ParamsItem, ctx: PrintCtx): ItemValue {
  const empty = ctx.format({ type: 'text' }, null);
  const title = (key: string) => (item.label ? pickText(item.label, ctx.lang) : ctx.t(key));
  const scope = ctx.scope;
  switch (item.kind) {
    case 'period': {
      const day = (name: string) => {
        const v = varValue(scope, name);
        return typeof v === 'string' && DATE.test(v) ? v : null;
      };
      const [from, to] = [day(item.fromVar), day(item.toVar)];
      return {
        label: title('reports:params.period'),
        texts: [
          from ? ctx.format({ type: 'date' }, from) : empty,
          to ? ctx.format({ type: 'date' }, to) : empty,
        ],
        cells: [from ? { date: from } : null, to ? { date: to } : null],
      };
    }
    case 'record': {
      const label = title('reports:params.record');
      const id = recordId(scope, item);
      if (id === null) return { label, texts: [empty], cells: [null] };
      const type = ctx.recordTypes.find((t) => t.id === item.typeId);
      let text: string | undefined;
      if (type) {
        const labelField = type.labelFieldId
          ? reportField(ctx.recordTypes, item.typeId, type.labelFieldId)
          : undefined;
        const row = ctx.record(item.typeId, id);
        if (row && labelField && type.labelFieldId) {
          const value = Object.hasOwn(row.values, type.labelFieldId)
            ? row.values[type.labelFieldId]
            : null;
          text = value === null ? undefined : valueText(ctx, labelField, value);
        } else if (row && !type.labelFieldId) {
          text = ctx.label(item.typeId, id);
        }
      }
      const shown = nameText(ctx, text);
      return { label, texts: [shown], cells: [shown] };
    }
    case 'choice': {
      const value = varValue(scope, item.var);
      const field = reportField(ctx.recordTypes, item.typeId, item.fieldId);
      const text = field && value !== null ? ctx.format(field, value) : empty;
      return {
        label: title('reports:params.choice'),
        texts: [text],
        cells: [field && value !== null ? text : null],
      };
    }
    case 'user': {
      const value = varValue(scope, item.var);
      const name = typeof value === 'string' ? nameText(ctx, ctx.person(value)) : undefined;
      return {
        label: title('reports:params.user'),
        texts: [name ?? empty],
        cells: [name ?? null],
      };
    }
    case 'text': {
      const value = varValue(scope, item.var);
      const text = value === null ? null : String(value);
      return { label: title('reports:params.text'), texts: [text ?? empty], cells: [text] };
    }
    case 'number': {
      const value = varValue(scope, item.var);
      const n = typeof value === 'number' ? value : null;
      return {
        label: title('reports:params.number'),
        texts: [n === null ? empty : ctx.format({ type: 'number' }, n)],
        cells: [n],
      };
    }
  }
}

export function printParams(settings: ParamsSettings, ctx: PrintCtx): DocNode {
  const rows: { label: string; value: string }[] = [];
  for (const item of settings.items) {
    const v = itemValue(item, ctx);
    if (item.kind === 'period') {
      rows.push({ label: `${v.label} (${ctx.t('reports:params.from')})`, value: v.texts[0] ?? '' });
      rows.push({ label: `${v.label} (${ctx.t('reports:params.to')})`, value: v.texts[1] ?? '' });
    } else {
      rows.push({ label: v.label, value: v.texts[0] ?? '' });
    }
  }
  return { kind: 'keyValues', rows };
}

export const reportParams = definePrint<ParamsSettings, ParamsDef>({
  ...paramsSettingsDef,
  feature: 'reports.pages',
  needs: (settings, scope, env) => paramsNeeds(settings, scope, env),
  print: (settings, ctx) => printParams(settings, ctx),
  sheet: (settings, ctx) => ({
    kind: 'params',
    rows: settings.items.map((item) => {
      const v = itemValue(item, ctx);
      return [v.label, ...v.cells];
    }),
  }),
});
