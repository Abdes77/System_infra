// The plans of the platform, for the staff page that lists them.
import { defineModuleParts, defineView } from '@erp/module-registry';

/**
 * Stands for `plans.list`, in its order: by the plan's own `sort`, then by key. The id of a row is
 * the plan's key. It has no version: a plan's is a text. The description, the limits and the names
 * of the features are maps and lists, which the page of a plan shows.
 */
export const plansAll = defineView({
  module: 'plans',
  name: 'all',
  kind: 'rows',
  labelKey: 'admin:plans',
  columns: {
    name: { type: 'text', labelKey: 'admin:plansPage.name' },
    key: { type: 'text', labelKey: 'admin:plansPage.key' },
    status: {
      type: 'choice',
      labelKey: 'admin:plansPage.status',
      options: [
        { value: 'active', labelKey: 'admin:plansPage.statusValue.active', tone: 'good' },
        { value: 'retired', labelKey: 'admin:plansPage.statusValue.retired', tone: 'neutral' },
      ],
    },
    /** Customers see it in their list of plans while it is active. */
    public: { type: 'boolean', labelKey: 'admin:plansPage.public' },
    seatMin: { type: 'number', labelKey: 'admin:plansPage.seatMin' },
    /** No value: no upper bound. */
    seatMax: { type: 'number', labelKey: 'admin:plansPage.seatMax' },
    /** No value: the default policy. */
    billingPolicy: { type: 'text', labelKey: 'admin:plansPage.billingPolicy' },
    featureCount: { type: 'number', labelKey: 'admin:plansPage.features' },
    /** Closed customers included. */
    tenantCount: { type: 'number', labelKey: 'admin:plansPage.tenants' },
  },
  title: 'name',
});

export const plans = defineModuleParts('plans', { views: [plansAll], operations: [] });
