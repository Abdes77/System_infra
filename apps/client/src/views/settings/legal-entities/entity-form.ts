// The pure parts of the company drawer: the values of the form, which of them the person typed,
// what a save sends and what a newer stored entity does to the form.
import type { api } from '../../../api';
import type { LegalEntity } from './queries';

export const ADDRESS_FIELDS = ['line1', 'line2', 'postalCode', 'city', 'region'] as const;

export const ENTITY_FIELDS = [
  'name',
  'code',
  'legalName',
  'country',
  'registrationNumber',
  'vatNumber',
  ...ADDRESS_FIELDS,
  'baseCurrency',
  'fiscalYearStartMonth',
  'timeZone',
] as const;

export type EntityField = (typeof ENTITY_FIELDS)[number];
export type EntityValues = Record<EntityField, string>;

export type FormState = {
  values: EntityValues;
  /** The fields the person typed or chose something in; the others may be filled for them. */
  typed: Partial<Record<EntityField, true>>;
  /** A newer stored entity was read: the form shows what differs from it. */
  conflicted: boolean;
};

export type FormAction =
  | { type: 'type'; field: EntityField; value: string }
  /** Values a country's pack proposes; dropped when `country` is no longer the chosen one. */
  | { type: 'prefill'; country: string; values: Partial<EntityValues> }
  /** A newer stored entity was read; `was` is the one the form compared against until now. */
  | { type: 'rebase'; was: EntityValues; stored: EntityValues };

/** The values of a new entity: the server's own defaults, nothing else chosen. */
export const emptyValues = (): EntityValues => ({
  name: '',
  code: '',
  legalName: '',
  country: '',
  registrationNumber: '',
  vatNumber: '',
  line1: '',
  line2: '',
  postalCode: '',
  city: '',
  region: '',
  baseCurrency: '',
  fiscalYearStartMonth: '1',
  timeZone: 'UTC',
});

export function valuesOf(entity: LegalEntity): EntityValues {
  const values = emptyValues();
  for (const key of ADDRESS_FIELDS) values[key] = entity.address[key] ?? '';
  return {
    ...values,
    name: entity.name,
    code: entity.code,
    legalName: entity.legalName,
    country: entity.country ?? '',
    registrationNumber: entity.registrationNumber,
    vatNumber: entity.vatNumber,
    baseCurrency: entity.baseCurrency,
    fiscalYearStartMonth: String(entity.fiscalYearStartMonth),
    timeZone: entity.timeZone,
  };
}

export const startForm = (values: EntityValues): FormState => ({
  values,
  typed: {},
  conflicted: false,
});

/** The fields a country's pack may fill. */
const PREFILLED = ['baseCurrency', 'fiscalYearStartMonth', 'timeZone'] as const;

export function formReducer(state: FormState, action: FormAction): FormState {
  if (action.type === 'type') {
    return {
      ...state,
      values: { ...state.values, [action.field]: action.value },
      typed: { ...state.typed, [action.field]: true },
    };
  }
  if (action.type === 'prefill') {
    if (state.values.country !== action.country) return state;
    const values = { ...state.values };
    for (const field of PREFILLED) {
      const value = action.values[field];
      if (value !== undefined && !state.typed[field]) values[field] = value;
    }
    return { ...state, values };
  }
  // What was typed stays; every other field takes the newer stored value, also one that was typed
  // in and put back as it was: sending that would undo the other person's change.
  const values = { ...action.stored };
  for (const field of ENTITY_FIELDS) {
    const value = state.values[field];
    if (state.typed[field] && value !== action.was[field]) values[field] = value;
  }
  return { ...state, values, conflicted: true };
}

const addressOf = (values: EntityValues) => {
  const address: Partial<Record<(typeof ADDRESS_FIELDS)[number], string>> = {};
  for (const key of ADDRESS_FIELDS) if (values[key] !== '') address[key] = values[key];
  return address;
};

export type CreateInput = Parameters<typeof api.money.entities.create>[0];
export type EntityPatch = Parameters<typeof api.money.entities.update>[0]['patch'];

/** The input of `money.entities.create`. */
export const createInput = (values: EntityValues): CreateInput => ({
  code: values.code,
  name: values.name,
  baseCurrency: values.baseCurrency,
  legalName: values.legalName,
  country: values.country === '' ? null : values.country,
  registrationNumber: values.registrationNumber,
  vatNumber: values.vatNumber,
  address: addressOf(values),
  fiscalYearStartMonth: Number(values.fiscalYearStartMonth),
  timeZone: values.timeZone,
});

/**
 * The members of `values` that differ from the stored ones; the address goes whole when one of
 * its lines changed. A locked base currency or country is never sent.
 */
export function patchOf(
  stored: EntityValues,
  values: EntityValues,
  currencyLocked: boolean,
  countryLocked = false,
): EntityPatch {
  const all = createInput(values);
  const patch: Record<string, unknown> = {};
  for (const field of ENTITY_FIELDS) {
    if (values[field] === stored[field]) continue;
    if (field === 'baseCurrency' && currencyLocked) continue;
    if (field === 'country' && countryLocked) continue;
    const member = (ADDRESS_FIELDS as readonly string[]).includes(field) ? 'address' : field;
    patch[member] = all[member as keyof CreateInput];
  }
  return patch as EntityPatch;
}

/** The fields the form cannot be saved without. */
export const missingFields = (values: EntityValues): EntityField[] =>
  (['name', 'code', 'baseCurrency'] as const).filter((field) => values[field].trim() === '');
