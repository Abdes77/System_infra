// What the advertising transport knows of each platform (autobuild/SPEC.md Q41.405, Q41.406,
// Q41.418), as frozen data: its connector and feature keys, the environment variables without
// which nothing can be sent for it, and TADH's own table of hosts, which a request's host list
// must stay inside (design part 41, 14.2). Importable anywhere on the server: no secret box, no
// store, no adapter. Amazon is in `AdsPlatform` and not built.

import type { FeatureKey } from '@erp/config';
import type { AdsPlatform } from './wire-types.ts';

export type BuiltAdsPlatform = Exclude<AdsPlatform, 'amazon'>;

export interface AdsPlatformFacts {
  /** The connector a tenant signs in with. */
  connector: string;
  feature: FeatureKey;
  /** Names of the environment variables the platform needs, never their values. */
  env: readonly string[];
  /** Hosts a request of the platform may go to; `*.` stands for one or more labels before it. */
  hosts: readonly string[];
}

const facts = (
  connector: string,
  feature: FeatureKey,
  env: string[],
  hosts: string[],
): Readonly<AdsPlatformFacts> =>
  Object.freeze({ connector, feature, env: Object.freeze(env), hosts: Object.freeze(hosts) });

export const ADS_PLATFORMS: Readonly<Record<BuiltAdsPlatform, Readonly<AdsPlatformFacts>>> =
  Object.freeze({
    google: facts(
      'google_ads',
      'advertising.google',
      ['OAUTH_GOOGLE_ADS_ID', 'OAUTH_GOOGLE_ADS_SECRET'],
      ['googleads.googleapis.com', 'datamanager.googleapis.com'],
    ),
    meta: facts(
      'meta_ads',
      'advertising.meta',
      ['OAUTH_META_ADS_ID', 'OAUTH_META_ADS_SECRET', 'ADS_META_CONFIG_ID'],
      ['graph.facebook.com'],
    ),
    microsoft: facts(
      'microsoft_ads',
      'advertising.microsoft',
      ['OAUTH_MICROSOFT_ADS_ID', 'OAUTH_MICROSOFT_ADS_SECRET', 'ADS_MICROSOFT_DEVELOPER_TOKEN'],
      [
        'campaign.api.bingads.microsoft.com',
        'reporting.api.bingads.microsoft.com',
        'clientcenter.api.bingads.microsoft.com',
        '*.blob.core.windows.net',
      ],
    ),
    tiktok: facts(
      'tiktok_ads',
      'advertising.tiktok',
      ['OAUTH_TIKTOK_ADS_ID', 'OAUTH_TIKTOK_ADS_SECRET'],
      ['business-api.tiktok.com'],
    ),
    linkedin: facts(
      'linkedin_ads',
      'advertising.linkedin',
      ['OAUTH_LINKEDIN_ADS_ID', 'OAUTH_LINKEDIN_ADS_SECRET'],
      ['api.linkedin.com', 'www.linkedin.com'],
    ),
  });

/**
 * Whether this process holds what the platform needs. `reason` is `not_built` or the names of the
 * missing variables joined by ", ", never a value. A blank variable counts as missing, as for
 * `oauthClient`. The variables are read at each call.
 */
export function platformAvailable(
  platform: AdsPlatform,
): { ok: true } | { ok: false; reason: string } {
  if (!Object.hasOwn(ADS_PLATFORMS, platform)) return { ok: false, reason: 'not_built' };
  const { env } = ADS_PLATFORMS[platform as BuiltAdsPlatform];
  const missing = env.filter((name) => (process.env[name] ?? '').trim() === '');
  return missing.length === 0 ? { ok: true } : { ok: false, reason: missing.join(', ') };
}
