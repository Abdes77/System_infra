// The secrets of the advertising platforms (autobuild/SPEC.md Q41.421): which a request of each may
// name, and Microsoft's developer token, which only advertising has. How the values are made, and
// searched for in every form a platform can send one back in, is `connectors/send/secrets.ts`.
import type { SenderName } from '../../connectors/send/outcome.ts';
import { gateSecrets, type SecretRules } from '../../connectors/send/secrets.ts';
import { ADS_PLATFORMS, type BuiltAdsPlatform } from './platforms.ts';
import type { WireSecretName } from './wire-types.ts';

export { appSecretProof, cleanAnswer, secretForms } from '../../connectors/send/secrets.ts';

/** Advertising in the fixed texts and log keys of the sender. */
export const ADS_NAME: SenderName = Object.freeze({ text: 'advertising', log: 'ads' });

/** The secrets a request of the platform may name (Q41.418). */
export const PLATFORM_SECRETS: Readonly<Record<BuiltAdsPlatform, readonly WireSecretName[]>> =
  Object.freeze({
    google: Object.freeze<WireSecretName[]>(['oauthAccessToken']),
    meta: Object.freeze<WireSecretName[]>(['oauthAccessToken', 'appSecretProof']),
    microsoft: Object.freeze<WireSecretName[]>(['oauthAccessToken', 'developerToken']),
    tiktok: Object.freeze<WireSecretName[]>(['oauthAccessToken', 'clientId']),
    linkedin: Object.freeze<WireSecretName[]>(['oauthAccessToken']),
  });

const OWN = Object.freeze({
  developerToken: () => process.env.ADS_MICROSOFT_DEVELOPER_TOKEN ?? '',
});

/** What the sender must know to make the secrets of a platform's request. */
export const secretsOf = (platform: BuiltAdsPlatform): SecretRules => ({
  connector: ADS_PLATFORMS[platform].connector,
  secrets: PLATFORM_SECRETS[platform],
  own: OWN,
  name: ADS_NAME,
});

export interface WireSecrets {
  /** For the gate: exactly the values the request names. Never an app secret or refresh token. */
  gate: Readonly<Partial<Record<WireSecretName, string>>>;
  /** For `checkBodyForSecrets` and `cleanAnswer`: these, and every value they were made from. */
  all: readonly string[];
}

/**
 * The values for the placeholders `names` of one request. A platform that is not configured, or a
 * name it does not have, is a `TypeError`: `platformAvailable` and `checkRequest` come first.
 */
export const wireSecrets = (
  platform: BuiltAdsPlatform,
  names: readonly WireSecretName[],
  accessToken: string,
): WireSecrets => gateSecrets(secretsOf(platform), names, accessToken);
