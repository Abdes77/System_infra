// The `microsoft_ads` connector (autobuild/SPEC.md Q41.405): the sign-in for the Microsoft
// Advertising API at the identity platform's `common` tenant, so that work and personal accounts
// both sign in. Microsoft asks for a second sign-in factor on its own page. No revoke URL:
// Microsoft names none. It has no operation. The API host stands first and the order of the hosts
// never changes (part of the secret box's owner).

import { defineConnector } from '../registry.ts';

export const microsoftAds = defineConnector({
  key: 'microsoft_ads',
  feature: 'advertising.microsoft',
  nameKey: 'connectors:microsoft_ads.name',
  hosts: {
    fixed: [
      'campaign.api.bingads.microsoft.com',
      'reporting.api.bingads.microsoft.com',
      'clientcenter.api.bingads.microsoft.com',
      'login.microsoftonline.com',
    ],
  },
  settings: [],
  secrets: [],
  operations: [],
  oauth: {
    flow: 'code',
    authorizeUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scopes: ['https://ads.microsoft.com/msads.manage', 'offline_access'],
    clientIdEnv: 'OAUTH_MICROSOFT_ADS_ID',
    clientSecretEnv: 'OAUTH_MICROSOFT_ADS_SECRET',
    clientAuth: 'body',
  },
});
