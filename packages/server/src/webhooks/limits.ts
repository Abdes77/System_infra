// The limits of the outgoing webhooks (docs/design/part-09.md 2.20): the quota of calls in a
// calendar month, `webhooks.deliveries_month` (its default is a member of `FAIR_USE`), measured
// from the usage metric `webhook_deliveries` that every call adds one to; and the plan limit
// `webhooks.endpoints` with its default. The quota is grown by a job, so no procedure is named for
// it in `QUOTA_SITES`.
import { defineQuota } from '../limits/quota.ts';

/** Calls made in the UTC month, over all endpoints of the workspace. */
export const WEBHOOK_DELIVERIES_MONTH = defineQuota({
  key: 'webhooks.deliveries_month',
  metric: 'webhook_deliveries',
  period: 'month',
});

/** The plan limits of the outgoing webhooks and their defaults. */
export const WEBHOOK_LIMIT_DEFAULTS = {
  /** Endpoints a workspace may have that are not disabled. */
  'webhooks.endpoints': 10,
} as const;

export type WebhookLimitKey = keyof typeof WEBHOOK_LIMIT_DEFAULTS;

/** The limit `key` of a tenant's limits: its value when it is a number of 0 or more, else the default. */
export function webhookLimit(
  limits: Readonly<Record<string, number>> | null | undefined,
  key: WebhookLimitKey,
): number {
  const value = limits?.[key];
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : WEBHOOK_LIMIT_DEFAULTS[key];
}
