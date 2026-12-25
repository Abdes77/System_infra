// The `linkedin_social` connector (design part 58, 3.1 and 7.3): LinkedIn's authorization code flow
// for the posts and comments of a company page (Community Management API). The app at LinkedIn is
// one of its own (12.TPO-2). The facts: docs/research/posts-sign-in.md.
//
// The five scopes are final before the first customer: asking for others later ends every access
// token given before. A person consents to all of them or to none, so the scopes asked for are what
// was given, and `integration_oauth.scopes` may be read that way. What LinkedIn's answer names
// beyond them is dropped (`onlyAsked`).
//
// LinkedIn names the seconds a refresh token still has, at the sign-in and at each renewal
// (`refreshEnd`); a renewal does not make them more. It does not promise us a refresh token: without
// one the sign-in ends with the access token, after 60 days.
//
// No revoke URL: LinkedIn documents none. The member takes the permission away in LinkedIn's
// privacy settings.
//
// The feature is `posts.core`, not the network's own: the module asks for that one, and a token is
// renewed while the network is off, so that a post can be taken back. It has no operation. The API
// host stands first and the order of the hosts never changes (part of the secret box's owner).

import { defineConnector } from '../registry.ts';

export const linkedinSocial = defineConnector({
  key: 'linkedin_social',
  feature: 'posts.core',
  nameKey: 'connectors:linkedin_social.name',
  hosts: { fixed: ['api.linkedin.com', 'www.linkedin.com'] },
  settings: [],
  secrets: [],
  operations: [],
  oauth: {
    flow: 'code',
    authorizeUrl: 'https://www.linkedin.com/oauth/v2/authorization',
    tokenUrl: 'https://www.linkedin.com/oauth/v2/accessToken',
    scopes: [
      'w_organization_social',
      'r_organization_social',
      'rw_organization_admin',
      'w_organization_social_feed',
      'r_organization_social_feed',
    ],
    clientIdEnv: 'OAUTH_LINKEDIN_SOCIAL_ID',
    clientSecretEnv: 'OAUTH_LINKEDIN_SOCIAL_SECRET',
    clientAuth: 'body',
  },
});
