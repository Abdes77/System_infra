// The text of ours for a refusal of `money.entities.*`, chosen by its code and path; the server's
// message is never shown. Keys are under `money:entities.errors`.
import { errorCode } from '../../../api';
import { conflictReason, issuesOf } from '../parts/problem';
import { ADDRESS_FIELDS, ENTITY_FIELDS, type EntityField } from './entity-form';

const ANY_FIELD = new Set(['too_long', 'invalid_value', 'required']);

/** The codes each path may carry, beside those of `ANY_FIELD`. */
const BY_PATH: Record<string, readonly string[]> = {
  code: ['invalid_code', 'code_taken'],
  country: ['invalid_country', 'locked'],
  vatNumber: ['invalid_vat_number'],
  baseCurrency: ['unknown_currency', 'locked'],
  timeZone: ['invalid_time_zone'],
  fiscalYearStartMonth: ['not_in_pack'],
  id: ['is_default', 'archived'],
  entities: ['too_many'],
};

/** The field of the form an issue of `path` stands at; none when no input has it. */
export function fieldOfPath(path: string): EntityField | undefined {
  if (path === 'address') return 'line1';
  const name = path.startsWith('address.') ? path.slice('address.'.length) : path;
  const isLine = (ADDRESS_FIELDS as readonly string[]).includes(name);
  if (path.startsWith('address.') !== isLine) return undefined;
  return (ENTITY_FIELDS as readonly string[]).includes(name) ? (name as EntityField) : undefined;
}

/** The catalog key of an issue; `general` for a code we have no text for at this path. */
export function issueKey(path: string, code: string): string {
  if (ANY_FIELD.has(code) && fieldOfPath(path) !== undefined) return `entities.errors.${code}`;
  if (BY_PATH[path]?.includes(code) !== true) return 'entities.errors.general';
  return `entities.errors.${code === 'locked' ? `locked_${path}` : code}`;
}

export type Refusal = {
  /** The key of the text at each field. */
  fields: Partial<Record<EntityField, string>>;
  /** The keys of the texts no field shows. */
  general: string[];
};

/** Where the texts of a refused call stand. A version conflict is not one of them. */
export function refusalOf(error: unknown): Refusal {
  const refusal: Refusal = { fields: {}, general: [] };
  if (error === null || error === undefined) return refusal;
  if (errorCode(error) === 'CONFLICT' && conflictReason(error) === 'code_taken') {
    refusal.fields.code = 'entities.errors.code_taken';
    return refusal;
  }
  for (const { path, code } of issuesOf(error)) {
    const field = fieldOfPath(path);
    const key = issueKey(path, code);
    if (field === undefined) refusal.general.push(key);
    else refusal.fields[field] ??= key;
  }
  if (Object.keys(refusal.fields).length === 0 && refusal.general.length === 0) {
    refusal.general.push('entities.errors.general');
  }
  return refusal;
}
