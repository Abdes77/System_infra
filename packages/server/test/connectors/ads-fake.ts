// The five advertising connectors for tests (autobuild/SPEC.md Q41.405) and a fake vendor for each.
// `adsConnector(key)` answers the registered connector when there is one, else one made here from
// the spec's table: the real hosts and addresses, and LinkedIn's scopes from "Differs from the spec"
// of docs/research/advertising-sign-in.md. Its feature is `connectors.oauth` until the connectors
// have keys of their own, so a test turns on `connectors.core`, `connectors.oauth` and `def.feature`.
//
// No request leaves the machine: the gate of `startAdsVendor` maps every host of the connector to
// the local test server, where the token endpoint answers on the connector's own host and path
// only. TikTok's token request is no form, so the vendor here has none for it.
import {
  type ConnectorDef,
  type ConnectorOAuth,
  defineConnector,
  getConnector,
} from '../../src/connectors/index.ts';
import { type FakeVendor, startFakeVendor } from './oauth-fake.ts';

export const ADS_KEYS = [
  'google_ads',
  'meta_ads',
  'microsoft_ads',
  'tiktok_ads',
  'linkedin_ads',
] as const;
export type AdsKey = (typeof ADS_KEYS)[number];

interface AdsSignIn {
  hosts: string[];
  authorizeUrl: string;
  tokenUrl: string;
  revokeUrl?: string;
  scopes: string[];
  extraParams?: Record<string, string>;
}

/** The table of Q41.405; the API host stands first and the order never changes. */
const SIGN_INS: Readonly<Record<AdsKey, AdsSignIn>> = {
  google_ads: {
    hosts: [
      'googleads.googleapis.com',
      'datamanager.googleapis.com',
      'oauth2.googleapis.com',
      'accounts.google.com',
    ],
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
    scopes: [
      'https://www.googleapis.com/auth/adwords',
      'https://www.googleapis.com/auth/datamanager',
    ],
    extraParams: { access_type: 'offline', prompt: 'consent' },
  },
  meta_ads: {
    hosts: ['graph.facebook.com', 'www.facebook.com'],
    authorizeUrl: 'https://www.facebook.com/v27.0/dialog/oauth',
    tokenUrl: 'https://graph.facebook.com/v27.0/oauth/access_token',
    scopes: [],
    extraParams: { override_default_response_type: 'true' },
  },
  microsoft_ads: {
    hosts: [
      'campaign.api.bingads.microsoft.com',
      'reporting.api.bingads.microsoft.com',
      'clientcenter.api.bingads.microsoft.com',
      'login.microsoftonline.com',
    ],
    authorizeUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scopes: ['https://ads.microsoft.com/msads.manage', 'offline_access'],
  },
  tiktok_ads: {
    hosts: ['business-api.tiktok.com'],
    authorizeUrl: 'https://business-api.tiktok.com/portal/auth',
    tokenUrl: 'https://business-api.tiktok.com/open_api/v1.3/oauth2/access_token/',
    scopes: [],
  },
  linkedin_ads: {
    hosts: ['api.linkedin.com', 'www.linkedin.com'],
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
  },
};

/** The advertising connector of a key: the registered one, else one made from the table above. */
export function adsConnector(key: AdsKey): ConnectorDef {
  const existing = getConnector(key);
  if (existing !== undefined) return existing;
  const { hosts, ...signIn } = SIGN_INS[key];
  const env = `OAUTH_${key.toUpperCase()}`;
  return defineConnector({
    key,
    feature: 'connectors.oauth',
    nameKey: `connectors:${key}.name`,
    hosts: { fixed: hosts },
    settings: [],
    secrets: [],
    operations: [],
    oauth: {
      flow: 'code',
      clientIdEnv: `${env}_ID`,
      clientSecretEnv: `${env}_SECRET`,
      clientAuth: 'body',
      ...signIn,
    },
  });
}

/** The features a sign-in of the connector needs, all on; never a fixed list. */
export const adsFeatures = (def: ConnectorDef): Record<string, boolean> => ({
  'connectors.core': true,
  'connectors.oauth': true,
  [def.feature]: true,
});

/** A fake vendor on the connector's hosts and addresses, with its answers' known differences. */
export async function startAdsVendor(def: ConnectorDef, redirectUri: string): Promise<FakeVendor> {
  const { tokenUrl, revokeUrl } = def.oauth as ConnectorOAuth;
  const [host = '', ...hosts] = 'fixed' in def.hosts ? def.hosts.fixed : [];
  return startFakeVendor({
    host,
    hosts,
    tokenUrl,
    revokeUrl,
    redirectUri,
    clientAuth: 'body',
    // Of the vendors' pages, not of `OAUTH_DIALECTS`: a wrong entry there fails here.
    pkce: def.key === 'google_ads' || def.key === 'microsoft_ads',
    refreshTokens: def.key !== 'meta_ads',
  });
}
