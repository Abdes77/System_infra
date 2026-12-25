// The secret values of one request (autobuild/SPEC.md Q58.101): made here from the access token and
// the environment, and searched for here, in every form a vendor can send one back in.
// `secretForms` is the only list of those forms: the check of a request body and the cleaning of an
// answer both use it.
//
// Whose app the secrets are of is said by the connector of the connection, not by the vendor: a
// vendor can have two apps of ours. Pure but for the environment, which is read at each use, so a
// changed variable needs no restart. `redactSecrets` is the gate's function on texts; nothing here
// can send. Every error is a fixed text: it names no value and no request.
import { createHmac } from 'node:crypto';
import { redactSecrets } from '@erp/egress';
import { clientSecretValues, oauthClient } from '../oauth/flow.ts';
import { getConnector } from '../types/index.ts';
import type { SenderName, SendResponse } from './outcome.ts';

/** What a request may name, and where its values come from. */
export interface SecretRules {
  /** The connector of the credential: the client of our app is the one it signs in with. */
  connector: string;
  /** The names a request may use: `oauthAccessToken`, `clientId`, `appSecretProof`, those of `own`. */
  secrets: readonly string[];
  /** Secrets only this caller has, read at each use; a blank one is not configured. */
  own?: Readonly<Record<string, () => string>>;
  name: SenderName;
}

/** Meta's `appsecret_proof`: hex HMAC-SHA256 of the access token, with the app secret as key. */
export function appSecretProof(accessToken: string, appSecret: string): string {
  return createHmac('sha256', appSecret).update(accessToken, 'utf8').digest('hex');
}

/** The client of our app that a connector signs in with; null when it is not configured. */
function clientOf(connector: string): { id: string; secret: string } | null {
  const def = getConnector(connector);
  return def === undefined ? null : oauthClient(def);
}

/** What stands for its secret, in every form of a token request; none when it is not configured. */
export function appSecretsOf(connector: string): string[] {
  const def = getConnector(connector);
  return def === undefined ? [] : clientSecretValues(def);
}

export interface GateSecrets {
  /** For the gate: exactly the values the request names. Never an app secret or refresh token. */
  gate: Readonly<Record<string, string>>;
  /** For `checkBodyForSecrets` and `cleanAnswer`: these, and every value they were made from. */
  all: readonly string[];
}

/**
 * The values for the placeholders `names` of one request. A client that is not configured, or a
 * name that is not allowed, is a `TypeError`: the caller's check of what is configured and
 * `checkRequest` come first.
 */
export function gateSecrets(
  rules: SecretRules,
  names: readonly string[],
  accessToken: string,
): GateSecrets {
  const refuse = (text: string): never => {
    throw new TypeError(`${rules.name.text} secrets: ${text}`);
  };
  if (typeof accessToken !== 'string' || accessToken === '') refuse('no access token');
  const gate: Record<string, string> = {};
  const all = new Set([accessToken]);
  const { own = {} } = rules;
  for (const name of names) {
    if (!rules.secrets.includes(name)) refuse('not a secret of the platform');
    if (name === 'oauthAccessToken') gate[name] = accessToken;
    else if (Object.hasOwn(own, name)) {
      const value = own[name]?.() ?? '';
      gate[name] = value.trim() === '' ? refuse('not configured') : value;
    } else {
      const client = clientOf(rules.connector) ?? refuse('not configured');
      if (name === 'clientId') gate[name] = client.id;
      else if (name === 'appSecretProof') {
        gate[name] = appSecretProof(accessToken, client.secret);
        all.add(client.secret);
      } else refuse('not a secret of the platform');
    }
    all.add(gate[name] as string);
  }
  return { gate, all: [...all] };
}

const unicodeEscape = (char: string): string =>
  `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`;

/**
 * A text inside a JSON string as the usual encoders write it: as `JSON.stringify` does; with `\/`
 * (PHP); with the signs of HTML as `\u003d` (Google's Gson); the same in capitals, quotation mark
 * and `+` too (.NET, so Microsoft); with every other script escaped (PHP, Python).
 */
function jsonForms(text: string): string[] {
  const json = JSON.stringify(text).slice(1, -1);
  const ascii = json.replace(/[^\x20-\x7e]/g, unicodeEscape);
  const net = json
    .replaceAll('\\"', '"')
    .replace(/["&'+<>`]|[^\x20-\x7e]/g, (char) =>
      unicodeEscape(char).toUpperCase().replace('\\U', '\\u'),
    );
  return [
    json,
    json.replaceAll('/', '\\/'),
    json.replace(/[<>&='\u2028\u2029]/g, unicodeEscape),
    ascii,
    ascii.replaceAll('/', '\\/'),
    net,
  ];
}

/** Shorter than this, a piece of base64 stands in any answer by chance. */
const LEAST_INSIDE = 8;

/**
 * What the base64 of a longer text (`Bearer <token>`, `<id>:<secret>`) always shows of `value`, for
 * each of the three places it can start at in a group of three bytes: the signs that depend on the
 * value alone.
 */
function insideBase64(value: string): string[] {
  const bytes = Buffer.from(value, 'utf8');
  return [0, 1, 2]
    .map((before) => {
      const text = Buffer.concat([Buffer.alloc(before), bytes]).toString('base64');
      const size = before + bytes.length;
      const end = Math.floor(size / 3) * 4 + (size % 3);
      return text.slice(before === 0 ? 0 : before + 1, end);
    })
    .filter((piece) => piece.length >= LEAST_INSIDE);
}

/**
 * Every form in which `value` counts as leaked: plain, base64 (with and without its `=`, also inside
 * the base64 of a longer text) and base64url, each also percent-encoded (`encodeURI`,
 * `encodeURIComponent`, hex digits of either case) and escaped as JSON (`jsonForms`), each also as
 * its UTF-8 bytes read one by one, which is how headers and bodies are searched.
 */
export function secretForms(value: string): string[] {
  if (typeof value !== 'string' || value === '') return [];
  const base64 = Buffer.from(value, 'utf8').toString('base64');
  const forms = new Set<string>();
  const inside = insideBase64(value);
  const texts = [value, base64, base64.replace(/=+$/, ''), base64url(base64)];
  for (const text of [...texts, ...inside, ...inside.map(base64url)]) {
    forms.add(text);
    try {
      for (const encoded of [encodeURI(text), encodeURIComponent(text)]) {
        forms.add(encoded);
        forms.add(encoded.replace(/%[0-9A-F]{2}/g, (hex) => hex.toLowerCase()));
      }
    } catch {
      // A lone surrogate has no percent-encoded form; the other forms still count.
    }
    for (const form of jsonForms(text)) forms.add(form);
  }
  for (const form of [...forms]) forms.add(Buffer.from(form, 'utf8').toString('latin1'));
  return [...forms];
}

const base64url = (base64: string): string =>
  base64.replace(/=+$/, '').replaceAll('+', '-').replaceAll('/', '_');

/**
 * The answer without any form of any of `values`, in headers and bytes, and without `set-cookie`.
 * `values` are all values of the call, `GateSecrets.all`.
 */
export function cleanAnswer(response: SendResponse, values: readonly string[]): SendResponse {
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
