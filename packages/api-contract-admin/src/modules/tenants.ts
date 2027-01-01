// The customers of the platform, for the staff page that lists them.
import { defineModuleParts, defineView } from '@erp/module-registry';

/**
 * Stands for `tenants.list`, without its total, its free text search and the reasons of a health
 * state. The page of a customer shows the reasons.
 */
export const tenantsAll = defineView({
  module: 'tenants',
  name: 'all',
  kind: 'rows',
  labelKey: 'admin:tenants',
  columns: {
    /** Sorted without regard to case. */
    name: { type: 'text', labelKey: 'admin:tenantsList.name', sort: true },
    subdomain: { type: 'text', labelKey: 'admin:tenantsList.subdomain' },
    status: {
      type: 'choice',
      labelKey: 'admin:tenantsList.status',
      filter: true,
      options: [
        { value: 'active', labelKey: 'admin:status.active', tone: 'good' },
        { value: 'closed', labelKey: 'admin:status.closed', tone: 'neutral' },
      ],
    },
    planKey: { type: 'text', labelKey: 'admin:tenantsList.plan', filter: true },
    region: { type: 'text', labelKey: 'admin:tenantsList.region', filter: true },
    databaseId: { type: 'text', labelKey: 'admin:tenantsList.database', filter: true },
    /**
     * No value: never measured. A closed customer keeps the state it had, and a filter does not
     * count it: there it has none.
     */
    health: {
      type: 'choice',
      labelKey: 'admin:tenantsList.healthColumn',
      filter: true,
      options: [
        { value: 'ok', labelKey: 'admin:careParts.health.ok', tone: 'good' },
        { value: 'watch', labelKey: 'admin:careParts.health.watch', tone: 'warn' },
        { value: 'bad', labelKey: 'admin:careParts.health.bad', tone: 'bad' },
      ],
    },
    createdAt: { type: 'dateTime', labelKey: 'admin:tenantsList.created', sort: true },
    /** The latest day with a call of the API. */
    lastActiveDay: { type: 'date', labelKey: 'admin:tenantsList.lastActive' },
  },
  title: 'name',
  defaultSort: { column: 'createdAt', dir: 'desc' },
});

export const tenants = defineModuleParts('tenants', { views: [tenantsAll], operations: [] });
