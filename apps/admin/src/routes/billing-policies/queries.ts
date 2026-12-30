// The queries of `/billing-policies`, and the values of its form: what the fields hold, how a
// policy becomes those values and how they become the input of `billingPolicies.save`.
import type { BillingPolicy, BillingPolicySaveInput } from '@erp/api-contract-admin';
import { type QueryClient, queryOptions } from '@tanstack/react-query';
import { api } from '../../api';

export const policiesQuery = () =>
  queryOptions({
    queryKey: ['billingPolicies', 'list'],
    queryFn: () => api.billingPolicies.list(),
  });

/** `default` first, then by key: the order in which `billingPolicies.list` answers. */
const inOrder = (a: BillingPolicy, b: BillingPolicy): number => {
  if (a.key === 'default' || b.key === 'default') return a.key === 'default' ? -1 : 1;
  return a.key < b.key ? -1 : 1;
};

/** Puts a policy answered by `save` in the cached list, new or changed, so no read is needed. */
export function storePolicy(client: QueryClient, policy: BillingPolicy): void {
  client.setQueryData(policiesQuery().queryKey, (old) =>
    old
      ? { policies: [...old.policies.filter((p) => p.key !== policy.key), policy].sort(inOrder) }
      : old,
  );
}

/** What the form holds: days as they are typed. */
export type PolicyValues = {
  key: string;
  name: string;
  graceDays: string;
  shutDays: string;
  trialReadonlyDays: string;
  reminderDays: string;
  trialReminderDays: string;
  /** The features that stay on while read-only, sorted; `null`: all of them. */
  readonlyFeatures: string[] | null;
};

export const valuesOf = (policy: BillingPolicy): PolicyValues => ({
  key: policy.key,
  name: policy.name,
  graceDays: String(policy.graceDays),
  shutDays: String(policy.shutDays),
  trialReadonlyDays: String(policy.trialReadonlyDays),
  reminderDays: policy.reminderDays.join(', '),
  trialReminderDays: policy.trialReminderDays.join(', '),
  readonlyFeatures: policy.readonlyFeatures === null ? null : [...policy.readonlyFeatures].sort(),
});

/** A whole number as typed, or the code of what is wrong with it. */
function wholeNumber(text: string): number | 'not_whole' | 'out_of_range' {
  if (!/^[+-]?\d+$/.test(text)) return 'not_whole';
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : 'out_of_range';
}

/**
 * The input of `billingPolicies.save`, or the fields that are no whole numbers with their codes
 * (the contract takes numbers only; every other rule is the server's answer). Reminder days may be
 * typed in any order, with commas or spaces; they are sent sorted, each once.
 */
export function readValues(
  values: PolicyValues,
  expectedUpdatedAt: string,
): { input: BillingPolicySaveInput } | { codes: Record<string, string> } {
  const codes: Record<string, string> = {};
  const days = (field: 'graceDays' | 'shutDays' | 'trialReadonlyDays'): number => {
    const value = wholeNumber(values[field].trim());
    if (typeof value === 'number') return value;
    codes[field] = value;
    return 0;
  };
  const list = (field: 'reminderDays' | 'trialReminderDays'): number[] => {
    const typed = values[field].split(/[\s,;،]+/).filter((part) => part !== '');
    const out = new Set<number>();
    for (const part of typed) {
      const value = wholeNumber(part);
      if (typeof value === 'number') out.add(value);
      else codes[field] ??= value;
    }
    return [...out].sort((a, b) => a - b);
  };
  const input: BillingPolicySaveInput = {
    key: values.key.trim(),
    name: values.name.trim(),
    graceDays: days('graceDays'),
    shutDays: days('shutDays'),
    trialReadonlyDays: days('trialReadonlyDays'),
    reminderDays: list('reminderDays'),
    trialReminderDays: list('trialReminderDays').reverse(),
    readonlyFeatures: values.readonlyFeatures,
    expectedUpdatedAt,
  };
  return Object.keys(codes).length > 0 ? { codes } : { input };
}
