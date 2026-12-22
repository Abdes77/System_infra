// The secret values of one advertising request (autobuild/SPEC.md Q41.421): made here from the
// access token and the environment, and searched for here, in every form a platform can send one
// back in. `secretForms` is the only list of those forms: the check of a request body and the
// cleaning of an answer both use it.
//
// Pure but for the environment, which is read at each use, so a changed variable needs no
// restart. `redactSecrets` is the gate's function on texts; nothing here can send. Every error is
// a fixed text: it names no value and no request.
import { createHmac } from 'node:crypto';
import { redactSecrets } from '@erp/egress';
import { oauthClient } from '../../connectors/oauth/flow.ts';
import { getConnector } from '../../connectors/types/index.ts';
import { ADS_PLATFORMS, type BuiltAdsPlatform } from './platforms.ts';
import type { WireResponse, WireSecretName } from './wire-types.ts';

/** The secrets a request of the platform may name (Q41.418). */
export const PLATFORM_SECRETS: Readonly<Record<BuiltAdsPlatform, readonly WireSecretName[]>> =
  Object.freeze({
    google: Object.freeze<WireSecretName[]>(['oauthAccessToken']),
    meta: Object.freeze<WireSecretName[]>(['oauthAccessToken', 'appSecretProof']),
    microsoft: Object.freeze<WireSecretName[]>(['oauthAccessToken', 'developerToken']),
    tiktok: Object.freeze<WireSecretName[]>(['oauthAccessToken', 'clientId']),
    linkedin: Object.freeze<WireSecretName[]>(['oauthAccessToken']),
  });

/** Meta's `appsecret_proof`: hex HMAC-SHA256 of the access token, with the app secret as key. */
export function appSecretProof(accessToken: string, appSecret: string): string {
  return createHmac('sha256', appSecret).update(accessToken, 'utf8').digest('hex');
}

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
export function wireSecrets(
  platform: BuiltAdsPlatform,
  names: readonly WireSecretName[],
  accessToken: string,
): WireSecrets {
  if (typeof accessToken !== 'string' || accessToken === '') {
    throw new TypeError('advertising secrets: no access token');
  }
  const gate: Partial<Record<WireSecretName, string>> = {};
  const all = new Set([accessToken]);
  for (const name of names) {
    if (!PLATFORM_SECRETS[platform].includes(name)) {
      throw new TypeError('advertising secrets: not a secret of the platform');
    }
    if (name === 'oauthAccessToken') gate[name] = accessToken;
    else if (name === 'developerToken') gate[name] = developerToken();
    else {
      const client = appOf(platform);
      if (name === 'clientId') gate[name] = client.id;
      else {
        gate[name] = appSecretProof(accessToken, client.secret);
        all.add(client.secret);
      }
    }
    all.add(gate[name] as string);
  }
  return { gate, all: [...all] };
}

function developerToken(): string {
  const value = process.env.ADS_MICROSOFT_DEVELOPER_TOKEN ?? '';
  if (value.trim() === '') throw new TypeError('advertising secrets: not configured');
  return value;
}

function appOf(platform: BuiltAdsPlatform): { id: string; secret: string } {
  const def = getConnector(ADS_PLATFORMS[platform].connector);
  const client = def ? oauthClient(def) : null;
  if (client === null) throw new TypeError('advertising secrets: not configured');
  return client;
}

/**
 * Every form in which `value` counts as leaked: plain, base64 (with and without its `=`) and
 * base64url, each also percent-encoded (`encodeURI`, `encodeURIComponent`, hex digits of either
 * case) and escaped as JSON (also with `\/`), each also as its UTF-8 bytes read one by one, which
 * is how headers and bodies are searched.
 */
export function secretForms(value: string): string[] {
  if (typeof value !== 'string' || value === '') return [];
  const base64 = Buffer.from(value, 'utf8').toString('base64');
  const forms = new Set<string>();
  for (const text of [value, base64, base64.replace(/=+$/, ''), base64url(base64)]) {
    forms.add(text);
    try {
      for (const encoded of [encodeURI(text), encodeURIComponent(text)]) {
        forms.add(encoded);
        forms.add(encoded.replace(/%[0-9A-F]{2}/g, (hex) => hex.toLowerCase()));
      }
    } catch {
      // A lone surrogate has no percent-encoded form; the other forms still count.
    }
    const json = JSON.stringify(text).slice(1, -1);
    forms.add(json);
    forms.add(json.replaceAll('/', '\\/'));
  }
  for (const form of [...forms]) forms.add(Buffer.from(form, 'utf8').toString('latin1'));
  return [...forms];
}

const base64url = (base64: string): string =>
  base64.replace(/=+$/, '').replaceAll('+', '-').replaceAll('/', '_');

/**
 * The answer without any form of any of `values`, in headers and bytes, and without `set-cookie`.
 * `values` are all values of the call, `WireSecrets.all`.
 */
export function cleanAnswer(response: WireResponse, values: readonly string[]): WireResponse {
  const forms = Object.fromEntries(values.flatMap(secretForms).map((form, i) => [i, form]));
  const clean = (text: string) => redactSecrets(text, forms);
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(response.headers)) {
    const lower = name.toLowerCase();
    if (lower !== 'set-cookie') headers[clean(lower)] = clean(value);
  }
  const bytes = Buffer.from(
    response.body.buffer,
    response.body.byteOffset,
    response.body.byteLength,
  );
  const body = new Uint8Array(Buffer.from(clean(bytes.toString('latin1')), 'latin1'));
  return { status: response.status, headers, body };
}
