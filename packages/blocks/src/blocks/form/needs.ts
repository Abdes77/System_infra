// Which record a form or a detail view is about, and what that asks for. Apart from `model.ts`: the
// definitions of the blocks are part of the first load, and that file brings the values and formats.
import type { Scope, ScopeValue } from '@erp/records/expr';
import type { DataNeed } from '../../contract.ts';
import { type RecordOperand, UUID } from './settings.ts';

/** The record id the operand names in the page scope; `null` when it has no usable value. */
export function resolveRecordId(operand: RecordOperand | undefined, scope: Scope): string | null {
  if (!operand) return null;
  let value: ScopeValue | undefined;
  if ('value' in operand) value = operand.value;
  else {
    const name = operand.var;
    if (name === 'user.id') value = scope.user.id;
    else if (name.startsWith('page.')) value = scope.page?.[name.slice(5)];
    else if (name.startsWith('vars.')) value = scope.vars?.[name.slice(5)];
  }
  return typeof value === 'string' && UUID.test(value) ? value : null;
}

/** The record a form (in edit mode) or a detail view reads before the user acts. */
export function recordNeeds(
  typeId: string,
  operand: RecordOperand | undefined,
  scope: Scope,
  wanted = true,
): DataNeed[] {
  const id = wanted ? resolveRecordId(operand, scope) : null;
  return id ? [{ source: 'records', kind: 'record', typeId, id }] : [];
}
