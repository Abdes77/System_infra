// The `meta_social` connector (design part 58, 7.3): one sign-in for the Facebook Pages and the
// Instagram accounts a workspace posts on, with Facebook Login for Business. The app at Meta is the
// one of `meta_ads`, the configuration another: its id comes from `POSTS_META_CONFIG_ID` (the
// dialect in `oauth/dialects.ts`). The facts: docs/research/posts-sign-in.md.
//
// It sends no scope: the configuration at Meta names the permissions. It must hold (12.TPO-1)
// - `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `pages_read_user_content`,
//   `pages_manage_engagement`, `pages_manage_metadata`, `read_insights`;
// - `instagram_basic`, `instagram_content_publish`, `instagram_manage_contents`,
//   `instagram_manage_comments`, `instagram_manage_insights`;
// - `business_management`, which Meta asks for when a system user calls the Pages API;
// - the token kind "System-user access token" with the expiry "never": a person's token would have
//   to be exchanged for a longer one, which nothing here does.
// So `integration_oauth.scopes` is always empty and proves nothing: whoever needs to know what was
// granted asks Meta.
//
// No revoke URL: no page of Meta names one for the tokens of Login for Business. The customer
// removes the app in the business settings, which ends advertising too.
//
// The feature is `posts.core`, not a network's own: the module asks for that one, and a sign-in
// goes on working while a network is off, so that a post can be taken back. It has no operation.
// The API host stands first and the order of the hosts never changes (part of the secret box's
// owner).

import { defineConnector } from '../registry.ts';

export const metaSocial = defineConnector({
  key: 'meta_social',
  feature: 'posts.core',
  nameKey: 'connectors:meta_social.name',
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
