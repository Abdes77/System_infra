// What `proposePlan` answers for one table, as the scorer of the fixtures reads it (KIMP2b).
import {
  detectColumns,
  loadDictionary,
  proposePlan,
  type SourceTable,
  type TargetType,
} from '../src/index.ts';
import type { Mapped } from './score.ts';

const dictionary = loadDictionary(['en', 'sv']);
const hints = {
  defaultCountry: 'SE',
  defaultCurrency: 'SEK',
  zone: 'Europe/Stockholm',
  allowNewFields: false,
};

export const proposeTable = (table: SourceTable, targets: TargetType[]) =>
  proposePlan({
    tables: [{ table, profiles: detectColumns(table) }],
    targets,
    dictionary,
    hints,
  });

export function mapWithPlan(table: SourceTable, targets: TargetType[]): Mapped {
  const [object] = proposeTable(table, targets).plan.objects;
  const fields = new Map<string, string>(); // the field key by column
  for (const { to, from } of object?.fields ?? []) {
    if ('fieldKey' in to && 'column' in from) fields.set(from.column, to.fieldKey);
  }
  return {
    typeKey: object !== undefined && 'typeKey' in object.target ? object.target.typeKey : null,
    fields: table.columns.map((name) => fields.get(name) ?? null),
  };
}
