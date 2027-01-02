// The websites' settings: what becomes of the websites of a company that does not pay (order 977,
// docs/OPEN_QUESTIONS.md C45-6), which the gate (`serve.ts`) reads after it asked whether the company
// is closed; and whether a company's own domains reach us directly (track TWS3, Q45.314), which
// `consent/here.ts` reads. Declared on the module settings registry for staff alone: they choose them
// for a plan or for one company with `staff.settingPresets`, and the company neither sees nor changes
// them.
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

/**
 * Off: an own domain may stand behind a proxy of the company's, the country of a request is then the
 * proxy's, and everybody is asked. A wrong "on" leaves people unasked whom the law wants asked.
 */
export const ownDomainsDirect = defineSetting({
  module: SITES_MODULE,
  key: 'visits.own_domains_direct',
  field: f.boolean(),
  default: false,
  scopes: ['preset'],
  staffOnly: true,
  labelKey: 'admin:siteVisits.ownDomainsDirect',
  helpKey: 'admin:siteVisits.ownDomainsDirectHelp',
});

export const sitesSettings = defineModule(SITES_MODULE, [unpaidWebsite, ownDomainsDirect]);
