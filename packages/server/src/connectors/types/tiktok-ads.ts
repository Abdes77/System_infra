// The `tiktok_ads` connector (autobuild/SPEC.md Q41.405): the advertiser authorization of the
// TikTok API for Business. Its sign-in is no standard one (`oauth/dialects.ts`): `app_id`,
// `auth_code` and a JSON token request. No scope is sent: the app's settings at TikTok name them.
// No revoke URL: TikTok's endpoint is not that of RFC 7009. The authorize address is not on any
// page of TikTok (docs/HUMAN_TODO.md, 41-TADH-1). It has no operation.

import { defineConnector } from '../registry.ts';

export const tiktokAds = defineConnector({
  key: 'tiktok_ads',
  feature: 'advertising.tiktok',
  nameKey: 'connectors:tiktok_ads.name',
  hosts: { fixed: ['business-api.tiktok.com'] },
  settings: [],
  secrets: [],
  operations: [],
  oauth: {
    flow: 'code',
    authorizeUrl: 'https://business-api.tiktok.com/portal/auth',
    tokenUrl: 'https://business-api.tiktok.com/open_api/v1.3/oauth2/access_token/',
    scopes: [],
    clientIdEnv: 'OAUTH_TIKTOK_ADS_ID',
    clientSecretEnv: 'OAUTH_TIKTOK_ADS_SECRET',
    clientAuth: 'body',
  },
});
