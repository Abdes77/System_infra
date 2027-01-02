// The queries of `/plans`: the plans as staff manage them (`plans.list`, `plans.get`). A change of a
// plan answers with the plan after the change, which replaces both answers. The values of the form
// of a plan stand here too: what the fields hold and how they become the input of `plans.save`.
import type { Plan, PlanSaveInput } from '@erp/api-contract-admin';
import { SWITCH_LANGUAGES } from '@erp/i18n';
import { type QueryClient, queryOptions } from '@tanstack/react-query';
import { api, plansQuery } from '../../api';

export const plansListQuery = () =>
  queryOptions({ queryKey: ['plans', 'list'], queryFn: () => api.plans.list() });

export const planQuery = (key: string) =>
  queryOptions({ queryKey: ['plans', 'plan', key], queryFn: () => api.plans.get({ key }) });

/** The prices of a plan (`plans.prices`); every write of a price answers with them. */
export const pricesQuery = (key: string) =>
  queryOptions({ queryKey: ['plans', 'prices', key], queryFn: () => api.plans.prices({ key }) });

/** By `sort`, then key: the order in which `plans.list` answers. */
const inOrder = (a: Plan, b: Plan): number => a.sort - b.sort || (a.key < b.key ? -1 : 1);

/**
 * Puts a plan answered by a change, new or changed, in both cached answers, so no read is needed
 * after it; the plan names that the customer pages offer are read again.
 */
export function storePlan(client: QueryClient, plan: Plan): void {
  client.setQueryData(planQuery(plan.key).queryKey, plan);
  // The `version` of the prices changes with the plan's.
  void client.invalidateQueries({ queryKey: pricesQuery(plan.key).queryKey });
  client.setQueryData(plansListQuery().queryKey, (old) =>
    old ? { plans: [...old.plans.filter((p) => p.key !== plan.key), plan].sort(inOrder) } : old,
  );
  void client.invalidateQueries({ queryKey: plansQuery().queryKey });
}

/**
 * The changes of one plan are sent one after the other. Every answer is the whole plan, so of two
 * on their way at once the older one could be kept last and hide what the other changed.
 */
export const planScope = (key: string) => ({ id: `plan:${key}` });

/**
 * What the form holds: all as typed; `public` is 'true' or 'false', `billingPolicy` and `nextFamily` '' are null.
 */
export type PlanValues = {
  key: string;
  name: string;
  public: string;
  sort: string;
  seatMin: string;
  seatMax: string;
  billingPolicy: string;
  /** The family of the offer after a cancellation. */
  nextFamily: string;
  status: string;
  /** One per language: `description_en`. */
  [description: `description_${string}`]: string;
};

const PREFIX = 'description_';

/** The languages the form has a description field for, in the order of its values. */
export const languagesOf = (values: PlanValues): string[] =>
  Object.keys(values)
    .filter((field) => field.startsWith(PREFIX))
    .map((field) => field.slice(PREFIX.length));

/** The values of a plan, or of a new one: the app's languages and every other the plan holds. */
export function valuesOf(plan: Plan | null): PlanValues {
  const values: PlanValues = {
    key: plan?.key ?? '',
    name: plan?.name ?? '',
    public: String(plan?.public ?? false),
    sort: String(plan?.sort ?? 0),
    seatMin: String(plan?.seatMin ?? 1),
    seatMax: plan?.seatMax === null || plan === null ? '' : String(plan.seatMax),
    billingPolicy: plan?.billingPolicy ?? '',
    nextFamily: plan?.nextFamily ?? '',
    status: plan?.status ?? 'active',
  };
  const held = plan?.description ?? {};
  for (const tag of new Set<string>([...SWITCH_LANGUAGES, ...Object.keys(held)])) {
    values[`${PREFIX}${tag}`] = held[tag] ?? '';
  }
  return values;
}

/** A whole number as typed, or the code of what is wrong with it. */
export function wholeNumber(text: string): number | 'required' | 'not_whole' | 'out_of_range' {
  if (text === '') return 'required';
  if (!/^[+-]?\d+$/.test(text)) return 'not_whole';
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : 'out_of_range';
}

/**
 * The input of `plans.save`, or the fields that are no whole numbers with their codes (every other
 * rule is the server's answer). An empty "most seats" is no upper bound; a language without a text
 * is left out.
 */
export function readValues(
  values: PlanValues,
  expectedVersion: string,
): { input: PlanSaveInput } | { codes: Record<string, string> } {
  const codes: Record<string, string> = {};
  const number = (field: 'sort' | 'seatMin' | 'seatMax'): number => {
    const value = wholeNumber(values[field].trim());
    if (typeof value === 'number') return value;
    codes[field] = value;
    return 0;
  };
  const description: Record<string, string> = {};
  for (const tag of languagesOf(values)) {
    const text = values[`${PREFIX}${tag}`] ?? '';
    if (text.trim() !== '') description[tag] = text;
  }
  const input: PlanSaveInput = {
    key: values.key.trim(),
    name: values.name.trim(),
    description,
    public: values.public === 'true',
    sort: number('sort'),
    seatMin: number('seatMin'),
    seatMax: values.seatMax.trim() === '' ? null : number('seatMax'),
    billingPolicy: values.billingPolicy === '' ? null : values.billingPolicy,
    nextFamily: values.nextFamily === '' ? null : values.nextFamily,
    status: values.status === 'retired' ? 'retired' : 'active',
    expectedVersion,
  };
  return Object.keys(codes).length > 0 ? { codes } : { input };
}
