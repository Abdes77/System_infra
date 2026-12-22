// The `linkedin_ads` connector (autobuild/SPEC.md Q41.405; the scopes from "Differs from the
// spec" of docs/research/advertising-sign-in.md): LinkedIn's authorization code flow for the
// advertising, conversions, lead forms and Page APIs. LinkedIn refuses the whole sign-in when one
// scope is not granted to the app, and a later change of the list ends every access token given
// before. No revoke URL: LinkedIn documents none. It has no operation. The API host stands first
// and the order of the hosts never changes (part of the secret box's owner).

import { defineConnector } from '../registry.ts';

export const linkedinAds = defineConnector({
  key: 'linkedin_ads',
  feature: 'advertising.linkedin',
  nameKey: 'connectors:linkedin_ads.name',
  hosts: { fixed: ['api.linkedin.com', 'www.linkedin.com'] },
  settings: [],
  secrets: [],
  operations: [],
  oauth: {
    flow: 'code',
    authorizeUrl: 'https://www.linkedin.com/oauth/v2/authorization',
    tokenUrl: 'https://www.linkedin.com/oauth/v2/accessToken',
    scopes: [
      'rw_ads',
      'r_ads',
      'r_ads_reporting',
      'rw_conversions',
      'r_marketing_leadgen_automation',
      'rw_organization_admin',
      'w_organization_social',
    ],
    clientIdEnv: 'OAUTH_LINKEDIN_ADS_ID',
    clientSecretEnv: 'OAUTH_LINKEDIN_ADS_SECRET',
    clientAuth: 'body',
  },
});
