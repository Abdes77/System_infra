// The `google_social` connector (design part 58, 3.1 and 7.3): the sign-in for posts on a Google
// Business Profile. The facts: docs/research/posts-sign-in.md.
//
// Three things have a name here, and only this one is `google_social`. The network of a post and the
// vendor of pacing are `google_business`: a connector of that key is advertising's (track TADQ),
// which reads the profile with a sign-in of its own. So never take a network or a vendor for the key
// of its connector. Both connectors use one project at Google, so the variables are the same two,
// and Google's revocation (`revokeUrl`) also ends TADQ's `google_business` for the same person. So it
// does for the imports from Google Sheets and Google Contacts (`google_sheets`, `google_contacts`),
// whose client has variables of its own, when that client is of the same project. They have no
// `revokeUrl` themselves, for this reason (`google.ts`).
//
// The hosts: posts (v4), accounts, places, then the two of the sign-in. The first one is part of the
// owner of the connection's secret box, so the order never changes.
//
// One scope, for which Google shows no checkbox: a person approves the whole request or denies it,
// so the scope asked for is what was given, and `integration_oauth.scopes` may be read that way.
// `include_granted_scopes` is left out on purpose: with it the token would hold the rights given to
// advertising too.
//
// Google names the end of a refresh token only when the person grants access for a time
// (`refreshEnd`); in every other answer there is none.
//
// The feature is `posts.core`, not the network's own: the module asks for that one, and a token is
// renewed while the network is off, so that a post can be taken back. It has no operation.

import { defineConnector } from '../registry.ts';

export const googleSocial = defineConnector({
  key: 'google_social',
  feature: 'posts.core',
  nameKey: 'connectors:google_social.name',
  hosts: {
    fixed: [
      'mybusiness.googleapis.com',
      'mybusinessaccountmanagement.googleapis.com',
      'mybusinessbusinessinformation.googleapis.com',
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
    // It ends every permission the person gave our project at Google: advertising's, that of the
    // connector `google_business`, the calendar's and those of the imports from Google Sheets and
    // Google Contacts too.
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
    scopes: ['https://www.googleapis.com/auth/business.manage'],
    // Without both, Google gives no refresh token on a repeated sign-in.
    extraParams: { access_type: 'offline', prompt: 'consent' },
    clientIdEnv: 'OAUTH_GOOGLE_BUSINESS_ID',
    clientSecretEnv: 'OAUTH_GOOGLE_BUSINESS_SECRET',
    clientAuth: 'body',
  },
});
