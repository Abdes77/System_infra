// The `meta_ads` connector (autobuild/SPEC.md Q41.405): the sign-in with Facebook Login for
// Business for the Marketing API. It sends no scope: the configuration at Meta names the
// permissions, and its id comes from `ADS_META_CONFIG_ID` (the dialect in `oauth/dialects.ts`).
// No revoke URL: Meta's endpoints are not those of RFC 7009. It has no operation. The API host
// stands first and the order of the hosts never changes (part of the secret box's owner).

import { defineConnector } from '../registry.ts';

export const metaAds = defineConnector({
  key: 'meta_ads',
  feature: 'advertising.meta',
  nameKey: 'connectors:meta_ads.name',
  hosts: { fixed: ['graph.facebook.com', 'www.facebook.com'] },
  settings: [],
  secrets: [],
  operations: [],
  oauth: {
    flow: 'code',
    authorizeUrl: 'https://www.facebook.com/v27.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v27.0/oauth/access_token',
    scopes: [],
    extraParams: { override_default_response_type: 'true' },
    clientIdEnv: 'OAUTH_META_ADS_ID',
    clientSecretEnv: 'OAUTH_META_ADS_SECRET',
    clientAuth: 'body',
  },
});
