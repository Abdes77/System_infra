// The websites' setting (order 977, docs/OPEN_QUESTIONS.md C45-6): what becomes of the websites of a
// company that does not pay. Declared on the module settings registry for staff alone: they choose it
// for a plan or for one company with `staff.settingPresets`, and the company neither sees nor changes
// it. The gate (`serve.ts`) reads it, after it asked whether the company is closed.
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

export const sitesSettings = defineModule(SITES_MODULE, [unpaidWebsite]);
