// The five advertising connectors for tests (autobuild/SPEC.md Q41.405), the three of posting (design
// part 58, 7.3) and a fake vendor for each. The connectors are the registered ones; what they must
// be is held by `ads-connectors.test.ts` and `social-connectors.test.ts`.
//
// No request leaves the machine: the gate of `startAdsVendor` maps every host of the connector to
// the local test server, where the token endpoint answers on the connector's own host and path
// only. TikTok's token request is no form: its endpoint stands here, and answers what
// `fixtures/tiktok-token.json` holds of the vendor's pages.
import { readFileSync } from 'node:fs';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import {
  type ConnectorDef,
  type ConnectorOAuth,
  getConnector,
} from '../../src/connectors/index.ts';
import { type FakeVendor, type OwnTokenEndpoint, startFakeVendor } from './oauth-fake.ts';

export const ADS_KEYS = [
  'google_ads',
  'meta_ads',
  'microsoft_ads',
  'tiktok_ads',
  'linkedin_ads',
] as const;
export type AdsKey = (typeof ADS_KEYS)[number];

/** The connectors of posting. */
export const SOCIAL_KEYS = ['meta_social', 'linkedin_social', 'google_business'] as const;
export type SocialKey = (typeof SOCIAL_KEYS)[number];

/** The registered advertising or posting connector of a key. */
export function adsConnector(key: AdsKey | SocialKey): ConnectorDef {
  const def = getConnector(key);
  if (def === undefined) throw new Error(`adsConnector: ${key} is not registered`);
  return def;
}

/** The features a sign-in of the connector needs, all on; never a fixed list. */
export const adsFeatures = (def: ConnectorDef): Record<string, boolean> => ({
  'connectors.core': true,
  'connectors.oauth': true,
  [def.feature]: true,
});

/** An answer of TikTok's pages: where it stands, when it was read, and the answer. */
export interface TiktokFixture {
  title: string;
  page: string;
  read: string;
  note: string;
  status: number;
  body: { code: number; message: string; data?: Record<string, unknown>; request_id: string };
}

export const TIKTOK_ANSWERS = JSON.parse(
  readFileSync(new URL('./fixtures/tiktok-token.json', import.meta.url), 'utf8'),
) as Readonly<
  Record<'success' | 'wrongCode' | 'usedCode' | 'missingPermission', Readonly<TiktokFixture>>
>;

/** An answer as TikTok sends one: JSON, whatever is in it. */
export const tiktokReply = (body: unknown, status = 200): TestReply => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export interface AdsVendorOptions {
  /** TikTok only: what is sent in place of the good answer to a good request. */
  tiktokAnswer?: (good: TiktokFixture['body'], sent: Record<string, string>) => TestReply;
}

/** TikTok's token endpoint: JSON with exactly three texts, and the `auth_code` good once. */
function tiktokToken(
  req: RecordedRequest,
  vendor: OwnTokenEndpoint,
  answer: AdsVendorOptions['tiktokAnswer'],
): TestReply {
  const { success, wrongCode, usedCode } = TIKTOK_ANSWERS;
  // No page prints the answer to a request of another shape: any code but 0 will do.
  const refuse = (message: string) => tiktokReply({ code: 40002, message, request_id: 'fake' });
  if (req.method !== 'POST') return refuse('method');
  if (req.headers['content-type'] !== 'application/json') return refuse('content type');
  if (req.headers.authorization !== undefined || req.url.includes('?')) return refuse('proof');
  let body: Record<string, string>;
  try {
    body = JSON.parse(req.body) as Record<string, string>;
  } catch {
    return refuse('not JSON');
  }
  if (Object.keys(body).sort().join() !== 'app_id,auth_code,secret') return refuse('members');
  if (!Object.values(body).every((v) => typeof v === 'string' && v !== '')) return refuse('types');
  if (body.app_id !== vendor.clientId || body.secret !== vendor.clientSecret) {
    return tiktokReply(wrongCode.body, wrongCode.status);
  }
  const code = vendor.takeCode(body.auth_code ?? '');
  if (code === 'unknown') return tiktokReply(wrongCode.body, wrongCode.status);
  if (code === 'used') return tiktokReply(usedCode.body, usedCode.status);
  const data = { ...success.body.data, access_token: vendor.issueAccess() };
  const good = { ...success.body, data };
  return answer?.(good, body) ?? tiktokReply(good, success.status);
}

/** A fake vendor on the connector's hosts and addresses, with its answers' known differences. */
export async function startAdsVendor(
  def: ConnectorDef,
  redirectUri: string,
  options: AdsVendorOptions = {},
): Promise<FakeVendor> {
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
    pkce: ['google_ads', 'microsoft_ads', 'google_business'].includes(def.key),
    refreshTokens: def.key !== 'meta_ads' && def.key !== 'meta_social',
    ...(def.key === 'tiktok_ads'
      ? { tokenEndpoint: (req, vendor) => tiktokToken(req, vendor, options.tiktokAnswer) }
      : {}),
  });
}
