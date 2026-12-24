// The one way to build a request (Q41.903). The credential is named here once, as the gate's
// placeholder in a header; it never stands in the URL or the body.
import { refuse } from './refuse.ts';
import type { WireRequest } from './wire.ts';

const BASE = 'https://business-api.tiktok.com/open_api/v1.3';
const MAX_BODY_BYTES = 262_144;
const MAX_RESPONSE_BYTES = 8_388_608;
/** The gate fills `{{secret:<name>}}`; this is wider, so that no spelling comes near it. */
const PLACEHOLDER = /\{\{\s*secret\s*:/i;
const OWN_HEADERS = ['access-token', 'content-type'];

export type Json =
  | string
  | number
  | boolean
  | null
  | readonly Json[]
  | { readonly [key: string]: Json | undefined };
/** A parameter that is undefined is left out. */
export type Query = Readonly<Record<string, Exclude<Json, null> | undefined>>;
export type Body = Readonly<Record<string, Json | undefined>>;

export interface RequestOptions {
  /** Beside `Access-Token` and `Content-Type`, which cannot be replaced. */
  headers?: Readonly<Record<string, string>>;
  maxResponseBytes?: number;
}

/** A `GET`; an object or array in `query` becomes JSON text. */
export function get(path: string, query: Query, options: RequestOptions = {}): WireRequest {
  const parts: string[] = [];
  for (const [name, value] of Object.entries(query)) {
    if (value === undefined) continue;
    checkText(name, 'query');
    if (value === null) refuse('not_supported', name);
    checkJson(value, name);
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    parts.push(`${encodeURIComponent(name)}=${encodeURIComponent(text)}`);
  }
  const url = parts.length === 0 ? urlOf(path) : `${urlOf(path)}?${parts.join('&')}`;
  return finish('GET', url, {}, options);
}

/** A `POST` with `body` as JSON, at most 262,144 bytes. */
export function post(path: string, body: Body, options: RequestOptions = {}): WireRequest {
  for (const [name, value] of Object.entries(body)) {
    checkText(name, 'body');
    if (value !== undefined) checkJson(value, name);
  }
  const text = JSON.stringify(body);
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) refuse('body_too_large', 'body');
  const request = finish('POST', urlOf(path), { 'Content-Type': 'application/json' }, options);
  return { ...request, body: text };
}

/** Every path of TikTok ends in `/`; without it the answer is "404 page not found". */
function urlOf(path: string): string {
  if (!/^\/(?:[a-z0-9_]+\/)+$/.test(path)) refuse('not_supported', 'path');
  return BASE + path;
}

function finish(
  method: 'GET' | 'POST',
  url: string,
  own: Readonly<Record<string, string>>,
  { headers = {}, maxResponseBytes }: RequestOptions,
): WireRequest {
  for (const [name, value] of Object.entries(headers)) {
    if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(name)) refuse('not_supported', 'headers');
    if (OWN_HEADERS.includes(name.toLowerCase())) refuse('not_supported', name);
    checkText(value, name);
    if (!/^[ -~]*$/.test(value)) refuse('not_supported', name);
  }
  const request: WireRequest = {
    method,
    url,
    headers: { ...headers, ...own, 'Access-Token': '{{secret:oauthAccessToken}}' },
    secrets: ['oauthAccessToken'],
  };
  if (maxResponseBytes === undefined) return request;
  const good = Number.isInteger(maxResponseBytes) && maxResponseBytes > 0;
  if (!good || maxResponseBytes > MAX_RESPONSE_BYTES) refuse('not_supported', 'maxResponseBytes');
  return { ...request, maxResponseBytes };
}

/** Refuses a text that could be filled with a credential, or that holds half a character. */
function checkText(text: string, field: string): void {
  if (PLACEHOLDER.test(text)) refuse('not_supported', field);
  if (/\p{Cs}/u.test(text)) refuse('text_not_supported', field);
}

/** Refuses what JSON would change or drop without a word. `field` names the outermost field. */
function checkJson(value: Json | undefined, field: string): void {
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'string') {
    checkText(value, field);
    return;
  }
  if (typeof value === 'number') {
    // An id must be text: beyond 2^53 a number is no longer the one that was written.
    const lossy =
      !Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value));
    if (lossy) refuse('not_supported', field);
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) checkJson(entry, field);
    return;
  }
  if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) {
    refuse('not_supported', field);
  }
  for (const [key, entry] of Object.entries(value)) {
    checkText(key, field);
    if (entry !== undefined) checkJson(entry, field);
  }
}
