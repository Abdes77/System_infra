// The only place that makes a request (Q41.604): address, headers, the placeholder of the
// credential, and the size of the body. The server puts the credential in at its gate.
import { digits } from './ids.ts';
import type { JsonObject } from './read.ts';
import type { WireContext, WireRequest } from './wire.ts';

export const ADS_HOST = 'googleads.googleapis.com';
export const DATA_HOST = 'datamanager.googleapis.com';
export const API_VERSION = 'v26';
export const DATA_VERSION = 'v1';

/** The most bytes the gate takes in a body. */
export const BODY_BYTES = 262_144;
/** The same for `uploadImage`, which asks for it with `maxRequestBytes`. */
export const IMAGE_BODY_BYTES = 6_291_456;
/** For answers whose size Google fixes by rows. */
export const BIG_ANSWER_BYTES = 8_388_608;

/** The credential of every request, and the type of every body. */
export const AUTHORIZATION = 'Bearer {{secret:oauthAccessToken}}';
export const JSON_TYPE = 'application/json';

/** `/googleAds:search` or `:createCustomerClient`: no dot, query, or second number. */
const PATH = /^(?:\/[A-Za-z]+)?:[A-Za-z]+$/;

type Accounts = Pick<WireContext, 'accountId' | 'managerId'>;

interface PostOptions {
  /** The account in the address. Default `ctx.accountId`. */
  account?: string;
  /** `login-customer-id`. Default `ctx.managerId`; null: no header. Wins over `manager`. */
  login?: string | null;
  /** An operation of our manager account: the login is `ctx.managerId ?? ctx.accountId`. */
  manager?: boolean;
  maxRequestBytes?: number;
  maxResponseBytes?: number;
}

function request(
  address: string,
  body: JsonObject | null,
  login: string | null,
  limits: Pick<WireRequest, 'maxRequestBytes' | 'maxResponseBytes'> = {},
): WireRequest {
  const { maxRequestBytes, maxResponseBytes } = limits;
  const headers: Record<string, string> = { Authorization: AUTHORIZATION };
  if (body !== null) headers['Content-Type'] = JSON_TYPE;
  if (login !== null) headers['login-customer-id'] = digits(login, 'login');
  const made: WireRequest = {
    method: body === null ? 'GET' : 'POST',
    url: `https://${address}`,
    headers,
    secrets: ['oauthAccessToken'],
  };
  if (body !== null) {
    made.body = JSON.stringify(body);
    if (new TextEncoder().encode(made.body).length > (maxRequestBytes ?? BODY_BYTES)) {
      throw new TypeError('body is larger than the gate takes');
    }
  }
  if (maxRequestBytes !== undefined) made.maxRequestBytes = maxRequestBytes;
  if (maxResponseBytes !== undefined) made.maxResponseBytes = maxResponseBytes;
  return made;
}

function checkPath(path: string): string {
  if (typeof path !== 'string' || !PATH.test(path)) {
    throw new TypeError('path does not have the expected form');
  }
  return path;
}

/** `POST …/v26/customers/<account><path>` on Google Ads. */
export function adsPost(
  ctx: Accounts,
  path: string,
  body: JsonObject,
  options: PostOptions = {},
): WireRequest {
  const account = digits(options.account ?? ctx.accountId, 'accountId');
  const login =
    options.login !== undefined
      ? options.login
      : (ctx.managerId ?? (options.manager === true ? ctx.accountId : null));
  const address = `${ADS_HOST}/${API_VERSION}/customers/${account}${checkPath(path)}`;
  return request(address, body, login, options);
}

export function search(
  ctx: Accounts,
  query: string,
  options: PostOptions & { pageToken?: string } = {},
): WireRequest {
  const { pageToken } = options;
  const body = pageToken === undefined ? { query } : { query, pageToken };
  return adsPost(ctx, '/googleAds:search', body, options);
}

export function mutate(
  ctx: Accounts,
  operations: readonly JsonObject[],
  options: PostOptions & { partialFailure?: boolean } = {},
): WireRequest {
  const { partialFailure } = options;
  const body: JsonObject = { mutateOperations: operations };
  if (partialFailure !== undefined) body.partialFailure = partialFailure;
  return adsPost(ctx, '/googleAds:mutate', body, options);
}

/** The accounts the signed-in person reaches. The only GET, and the only request without account. */
export function accessibleCustomers(): WireRequest {
  return request(`${ADS_HOST}/${API_VERSION}/customers:listAccessibleCustomers`, null, null);
}

/** `POST …/v1<path>` on Data Manager. The account stands in the body's destinations. */
export function dataPost(
  ctx: Pick<WireContext, 'accountId'>,
  path: string,
  body: JsonObject,
): WireRequest {
  digits(ctx.accountId, 'accountId');
  return request(`${DATA_HOST}/${DATA_VERSION}${checkPath(path)}`, body, null);
}
