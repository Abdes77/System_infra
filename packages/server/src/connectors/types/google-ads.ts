// The `google_ads` connector (autobuild/SPEC.md Q41.405): the sign-in for the Google Ads API and
// the Data Manager API. It has no operation: the advertising transport sends the requests. The API
// host stands first and the order of the hosts never changes, because the first one is part of the
// owner of the connection's secret box. The vendor facts: docs/research/advertising-sign-in.md.

import { defineConnector } from '../registry.ts';

export const googleAds = defineConnector({
  key: 'google_ads',
  feature: 'advertising.google',
  nameKey: 'connectors:google_ads.name',
  hosts: {
    fixed: [
      'googleads.googleapis.com',
      'datamanager.googleapis.com',
      'oauth2.googleapis.com',
      'accounts.google.com',
    ],
  },
  settings: [],
  secrets: [],
  operations: [],
  oauth: {
    flow: 'code',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
    scopes: [
      'https://www.googleapis.com/auth/adwords',
      'https://www.googleapis.com/auth/datamanager',
    ],
    // Without both, Google gives no refresh token on a repeated sign-in.
    extraParams: { access_type: 'offline', prompt: 'consent' },
    clientIdEnv: 'OAUTH_GOOGLE_ADS_ID',
    clientSecretEnv: 'OAUTH_GOOGLE_ADS_SECRET',
    clientAuth: 'body',
  },
});
