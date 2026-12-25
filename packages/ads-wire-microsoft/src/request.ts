// What every operation shares: the request with its credentials by name only, the way to refuse an
// input, and the readers for the values Microsoft puts into JSON.
import { API_VERSION, HOSTS } from './constants.ts';
import { isUrl } from './url.ts';
import type { WireContext, WireError, WireRequest, WireResponse, WireSecretName } from './wire.ts';

const [CAMPAIGN_HOST, REPORTING_HOST, CUSTOMER_HOST] = HOSTS;
const CAMPAIGN = `https://${CAMPAIGN_HOST}/CampaignManagement/${API_VERSION}/`;
const REPORTING = `https://${REPORTING_HOST}/Reporting/${API_VERSION}/`;
const CUSTOMER = `https://${CUSTOMER_HOST}/CustomerManagement/${API_VERSION}/`;

/** The gate's limit for a request body. */
const MAX_BODY_BYTES = 262_144;
const SECRETS: readonly WireSecretName[] = ['oauthAccessToken', 'developerToken'];

/** The error of an input that is not sent. The message is ours and never quotes the input. */
export const refusal = (code: string, field: string | null, message: string): WireError => ({
  class: 'invalid',
  code,
  message,
  retryAfterMs: null,
  field,
  outcome: 'not_applied',
});

/** Refuses an input that breaks the contract. */
export function refuse(code: string, field: string | null, message: string): never {
  throw new TypeError(`${code}: ${message}`, { cause: refusal(code, field, message) });
}

/** An id for a header, an address or a body: digits only, so it cannot break out of any of them. */
export function idText(value: unknown, field: string): string {
  if (typeof value === 'string' && /^[0-9]{1,19}$/.test(value)) return value;
  return refuse('bad_id', field, 'An id must be a text of 1 to 19 digits.');
}

function jsonRequest(
  base: string,
  ids: Readonly<Record<string, string>>,
  method: WireRequest['method'],
  path: string,
  body: object,
  maxResponseBytes: number | undefined,
): WireRequest {
  if (!/^[A-Za-z]+(\/[A-Za-z]+)*$/.test(path)) {
    refuse('bad_path', null, 'The path of an operation has letters and single slashes only.');
  }
  const url = base + path;
  const headers = {
    Authorization: 'Bearer {{secret:oauthAccessToken}}',
    DeveloperToken: '{{secret:developerToken}}',
    'Content-Type': 'application/json',
    ...ids,
  };
  const text = JSON.stringify(body);
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    refuse('too_large', null, 'The request is larger than 262,144 bytes.');
  }
  const holders = [url, ...Object.values(headers)].join('\n');
  return {
    method,
    url,
    headers,
    body: text,
    secrets: SECRETS.filter((name) => holders.includes(`{{secret:${name}}}`)),
    ...(maxResponseBytes === undefined ? {} : { maxResponseBytes }),
  };
}

/**
 * For a `build` that checks a member and uses it, and a `parse` that looks at the context: every member
 * read once, and none when there is no context or one that cannot be read. It never throws, so what is
 * missing is found by what needs it.
 */
export function heldContext(ctx: WireContext): WireContext {
  try {
    const { accountId, managerId, currency, currencyDigits, timeZone, identityId, now } = ctx;
    return { accountId, managerId, currency, currencyDigits, timeZone, identityId, now };
  } catch {
    return {} as WireContext;
  }
}

function accountHeaders(ctx: WireContext): Record<string, string> {
  if (ctx.managerId === null) {
    refuse('missing_field', 'managerId', "The manager account's id is missing.");
  }
  return {
    CustomerId: idText(ctx.managerId, 'managerId'),
    CustomerAccountId: idText(ctx.accountId, 'accountId'),
  };
}

/** Campaign Management. `path` follows the version: `Campaigns/QueryByIds`. */
export function campaignRequest(
  ctx: WireContext,
  method: WireRequest['method'],
  path: string,
  body: object,
  maxResponseBytes?: number,
): WireRequest {
  return jsonRequest(CAMPAIGN, accountHeaders(ctx), method, path, body, maxResponseBytes);
}

/** Reporting. */
export function reportingRequest(
  ctx: WireContext,
  method: WireRequest['method'],
  path: string,
  body: object,
  maxResponseBytes?: number,
): WireRequest {
  return jsonRequest(REPORTING, accountHeaders(ctx), method, path, body, maxResponseBytes);
}

/** Customer Management. Its pages list no header with an id, so none is sent. */
export function customerRequest(
  _ctx: WireContext,
  method: WireRequest['method'],
  path: string,
  body: object,
  maxResponseBytes?: number,
): WireRequest {
  return jsonRequest(CUSTOMER, {}, method, path, body, maxResponseBytes);
}

// Printable ASCII only: a URL parser drops line breaks and tabs, and reads `\` as `/`.
const STORE_ADDRESS =
  /^https:\/\/(?:[a-z0-9-]+\.)+blob\.core\.windows\.net(?::443)?(?:[/?][!-[\]-~]*)?$/i;
/** `{{`, each brace as it stands or URL-encoded once or more often (`%7B`, `%257b`). */
const PLACEHOLDER = /(?:\{|%(?:25)*7b){2}/i;

/** A file from Microsoft's store. The link itself gives access, so a refusal never quotes it. */
export function downloadRequest(url: string, maxResponseBytes: number): WireRequest {
  const isAddress = typeof url === 'string' && STORE_ADDRESS.test(url) && !PLACEHOLDER.test(url);
  // `xn--a.` has the form of a host and is none: a URL parser throws, and its error quotes the link.
  if (!isAddress || !isUrl(url)) {
    refuse('unexpected_host', null, "The address is not one of Microsoft's file store.");
  }
  return { method: 'GET', url, headers: {}, secrets: [], maxResponseBytes };
}

/** Is this a JSON object (no list, not null)? */
export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The body as a JSON value; undefined when it is not UTF-8 or not JSON. */
export function readJson(response: WireResponse): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(response.body));
  } catch {
    return undefined;
  }
}

/**
 * An id in an answer. A number over the safe range has lost digits and would name another object;
 * 0, as a number or as text, is Microsoft's word for "none".
 */
export function idFrom(value: unknown): string | null {
  if (typeof value === 'string') return /^(?!0+$)[0-9]{1,19}$/.test(value) ? value : null;
  return Number.isSafeInteger(value) && (value as number) > 0 ? String(value) : null;
}

/** Several values of one enumeration field, as Microsoft's own client writes them. */
export const flags = (values: readonly string[]): string => values.join(', ');

export function boolFrom(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  const word = typeof value === 'string' ? value.toLowerCase() : '';
  if (word === 'true') return true;
  return word === 'false' ? false : null;
}

/** Is this a day that exists, written `2027-01-31`? */
export function isDay(text: string): boolean {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(text) || text.startsWith('0000')) return false;
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text);
}

export interface VendorDay {
  Day: number;
  Month: number;
  Year: number;
}

/** `2027-01-31` as Microsoft's object. */
export function dayObject(day: string, field: string): VendorDay {
  if (!isDay(day)) refuse('bad_day', field, 'The day must exist and be written as YYYY-MM-DD.');
  return {
    Day: Number(day.slice(8)),
    Month: Number(day.slice(5, 7)),
    Year: Number(day.slice(0, 4)),
  };
}

/** Microsoft's object as `2027-01-31`; null when it names no day that exists. */
export function dayFrom(value: unknown): string | null {
  if (!isObject(value)) return null;
  const parts = [value.Year, value.Month, value.Day];
  if (!parts.every((part) => Number.isInteger(part))) return null;
  const [year, month, day] = parts.map(String) as [string, string, string];
  const text = `${year.padStart(4, '0')}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  return isDay(text) ? text : null;
}
