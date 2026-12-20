// Settings of `report.params` (design part 10, 4.3): the parameter bar of a report page, 1 to 8
// items, each setting one or two page variables. Printed, it shows the values.
import { z } from 'zod';
import {
  labeller,
  localizedText,
  type PrintSettingsDef,
  parseWith,
  uuid,
} from '../../blocks/settings/common.ts';
import { fieldRef, REPORT_FEATURE, REPORT_PERIODS, varName } from './common.ts';

const label = labeller('report.params');

export const REPORT_PARAMS_ITEMS_MAX = 8;
export const PARAMS_ITEM_KINDS = ['period', 'record', 'choice', 'user', 'text', 'number'] as const;

const itemLabel = () => localizedText().optional().meta(label('items.label', 'Label'));
const kind = <K extends string>(k: K) => z.literal(k).meta(label('items.kind', 'Kind'));
const variable = () => varName().meta(label('items.var', 'Variable', { 'x-widget': 'variable' }));
const recordType = () =>
  uuid().meta(label('items.typeId', 'Record type', { 'x-widget': 'recordType' }));

export const paramsItem = z.discriminatedUnion('kind', [
  z.object({
    kind: kind('period'),
    fromVar: varName().meta(label('items.fromVar', 'From variable', { 'x-widget': 'variable' })),
    toVar: varName().meta(label('items.toVar', 'To variable', { 'x-widget': 'variable' })),
    label: itemLabel(),
    initial: z.enum(REPORT_PERIODS).meta(label('items.initial', 'Initial period')),
  }),
  z.object({ kind: kind('record'), var: variable(), typeId: recordType(), label: itemLabel() }),
  z.object({
    kind: kind('choice'),
    var: variable(),
    typeId: recordType(),
    fieldId: fieldRef().meta(label('items.fieldId', 'Field', { 'x-widget': 'field' })),
    label: itemLabel(),
  }),
  z.object({ kind: kind('user'), var: variable(), label: itemLabel() }),
  z.object({
    kind: z.enum(['text', 'number']).meta(label('items.kind', 'Kind')),
    var: variable(),
    label: itemLabel(),
  }),
]);
export type ParamsItem = z.output<typeof paramsItem>;

export const paramsSettings = z.object({
  items: z.array(paramsItem).min(1).max(REPORT_PARAMS_ITEMS_MAX).meta(label('items', 'Parameters')),
});
export type ParamsSettings = z.output<typeof paramsSettings>;

export const paramsSettingsDef = {
  type: 'report.params',
  version: 1,
  feature: REPORT_FEATURE,
  settings: paramsSettings,
  migrate: parseWith(paramsSettings),
} satisfies PrintSettingsDef<ParamsSettings>;
