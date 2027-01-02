// The websites' settings, declared on the module settings registry.
// `unpaid.website` (order 977, docs/OPEN_QUESTIONS.md C45-6): what becomes of the websites of a
// company that does not pay, for staff alone: they choose it for a plan or for one company with
// `staff.settingPresets`, and the company neither sees nor changes it. The gate (`serve.ts`) reads
// it, after it asked whether the company is closed.
// `binding` (track TWS8, autobuild/SPEC.md Q45.805): which record type is a lead, for what is sent
// to a website. The workspace sets it; `entries/binding.ts` reads it.
// `booking.per_day` (track TWS2): how many bookings a website takes in a day from strangers. Staff choose
// it for a plan, the company changes it; `booking/ceilings.ts` reads it.
// This file imports nothing but `@erp/settings-registry`.
import { defineModule, defineSetting, f } from '@erp/settings-registry';

/** The module of the setting. */
export const SITES_MODULE = 'sites';

export const unpaidWebsite = defineSetting({
  module: SITES_MODULE,
  key: 'unpaid.website',
  field: f.choice([
    { value: 'until_shut', labelKey: 'admin:siteUnpaid.untilShut' },
    { value: 'keep', labelKey: 'admin:siteUnpaid.keep' },
    { value: 'until_restricted', labelKey: 'admin:siteUnpaid.untilRestricted' },
  ]),
  default: 'until_shut',
  scopes: ['preset'],
  staffOnly: true,
  labelKey: 'admin:siteUnpaid.website',
  helpKey: 'admin:siteUnpaid.websiteHelp',
});

/** Online until access is shut, also after it, or only until access is restricted. */
export type UnpaidWebsite = (typeof unpaidWebsite)['default'];

/** The id of a record type or of a field: a UUID. */
const id = () => f.text({ minLength: 36, maxLength: 36 });

/** Null: the lead is found by its keys, as `entries/binding.ts` does. */
export const siteBinding = defineSetting({
  module: SITES_MODULE,
  key: 'binding',
  field: f.nullable(
    f.object({
      lead: {
        labelKey: 'shell:siteBinding.lead',
        field: f.object({
          typeId: { labelKey: 'shell:siteBinding.type', field: id() },
          name: { labelKey: 'shell:siteBinding.name', field: id() },
          email: { labelKey: 'shell:siteBinding.email', field: id() },
          phone: { labelKey: 'shell:siteBinding.phone', field: id() },
          assignee: {
            labelKey: 'shell:siteBinding.assignee',
            field: f.nullable(id(), 'shell:siteBinding.noAssignee'),
          },
        }),
      },
    }),
    'shell:siteBinding.byKeys',
  ),
  default: null,
  // Ids of one workspace's own record type: no preset holds them.
  scopes: ['tenant'],
  tenantEditable: true,
  labelKey: 'shell:siteBinding.title',
  helpKey: 'shell:siteBinding.help',
});

/** The ids the workspace set, or null. */
export type SiteBinding = (typeof siteBinding)['default'];

/** Of a UTC day and of each website; 0: nobody books on it. Above it the page says how to reach the company. */
export const bookingsPerDay = defineSetting({
  module: SITES_MODULE,
  key: 'booking.per_day',
  field: f.number({ integer: true, min: 0, max: 500 }),
  default: 30,
  scopes: ['preset', 'tenant'],
  tenantEditable: true,
  labelKey: 'shell:siteBooking.perDay',
  helpKey: 'shell:siteBooking.perDayHelp',
});

export const sitesSettings = defineModule(SITES_MODULE, [
  unpaidWebsite,
  siteBinding,
  bookingsPerDay,
]);
