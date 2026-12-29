// The requests Meta's connectors send to the Graph API, built but never sent (docs/design/part-36.md
// D7; autobuild/SPEC.md QINB.22). Ported from the owner's repository
// (`packages/channels/meta/src/graph.ts`, see THIRD_PARTY.md): the version constant, the path and
// query building with its checks, and the request shapes of the source's callers. Not ported: its
// client (`fetch`, timeouts, redirects, the media download and its host check); a request here is
// only ever sent by `callConnector`, through the outgoing-call gate. The token is never a value
// here: it is the `{{secret:<name>}}` placeholder of the connector registry, which the gate fills.
import type { EgressRequest } from '@erp/egress';
import type { z } from 'zod';
import { ConnectorInputError } from '../../connectors/registry.ts';
import { type GraphFailure, graphFailure } from './errors.ts';

/** The Graph API version the connectors call (the source's value; HUMAN_TODO checks it). */
export const DEFAULT_GRAPH_API_VERSION = 'v27.0';
export const GRAPH_HOST = 'graph.facebook.com';

const VERSION = /^v\d{1,3}\.\d{1,3}$/;
const SECRET_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
/** A Graph object id (a number, a phone number id, a media id): one path segment. */
const GRAPH_ID = /^[A-Za-z0-9_:-]{1,200}$/;
const QUERY_NAME = /^[A-Za-z0-9_.]{1,64}$/;

export type GraphMethod = 'GET' | 'POST' | 'DELETE';
export type GraphQuery = Readonly<Record<string, string | number | boolean | undefined>>;

export interface GraphRequestSpec {
  readonly method: GraphMethod;
  /** Path below the version, starting with `/`: `/123456/messages`. */
  readonly path: string;
  readonly query?: GraphQuery;
  /** A JSON body (POST). */
  readonly json?: unknown;
  /** The name of the connection's secret that holds the token; null sends no token. */
  readonly secret: string | null;
  readonly version?: string;
}

/** Whether `value` is a Graph object id that may stand as one path segment. */
export function isGraphId(value: unknown): value is string {
  return typeof value === 'string' && GRAPH_ID.test(value);
}

function graphId(value: unknown, path: string): string {
  if (!isGraphId(value)) throw new ConnectorInputError('invalid_id', path);
  return value;
}

/** The `{{secret:<name>}}` placeholder the gate fills with the connection's secret. */
export function secretPlaceholder(name: string): string {
  if (!SECRET_NAME.test(name)) throw new ConnectorInputError('invalid_secret_name', 'secret');
  return `{{secret:${name}}}`;
}

/**
 * The URL of a Graph call: `https://graph.facebook.com/<version><path>?<query>`. Refuses a path
 * that could leave the API (no `..`, no `?`, `#`, `%` or white space, nothing before the first
 * `/`) and a version that is not `v<major>.<minor>`.
 */
export function graphUrl(
  path: string,
  query?: GraphQuery,
  version: string = DEFAULT_GRAPH_API_VERSION,
): string {
  if (!VERSION.test(version)) throw new ConnectorInputError('invalid_version', 'version');
  if (!path.startsWith('/') || path.includes('..') || /[?#%\s\\{}]/.test(path)) {
    throw new ConnectorInputError('invalid_path', 'path');
  }
  const url = new URL(`https://${GRAPH_HOST}/${version}${path}`);
  if (url.hostname !== GRAPH_HOST) throw new ConnectorInputError('invalid_path', 'path');
  for (const [name, value] of Object.entries(query ?? {})) {
    if (!QUERY_NAME.test(name)) throw new ConnectorInputError('invalid_query', name);
    if (value === undefined) continue;
    // A value never names a secret: only the header carries the token's placeholder.
    if (String(value).includes('{{')) throw new ConnectorInputError('invalid_query', name);
    url.searchParams.set(name, String(value));
  }
  return url.toString();
}

/**
 * A Graph call as the gate takes it: the token only as `Authorization: Bearer {{secret:…}}`,
 * never in the URL; a JSON body serialized once, here.
 */
export function graphRequest(spec: GraphRequestSpec): EgressRequest {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (spec.secret !== null) headers['authorization'] = `Bearer ${secretPlaceholder(spec.secret)}`;
  const request: EgressRequest = {
    method: spec.method,
    url: graphUrl(spec.path, spec.query, spec.version),
    headers,
  };
  if (spec.json !== undefined) {
    if (spec.method === 'GET') throw new ConnectorInputError('body_on_get', 'json');
    headers['content-type'] = 'application/json';
    request.body = JSON.stringify(spec.json);
  }
  return request;
}

/**
 * `POST /{account}/messages`: a WhatsApp send, read receipt or typing indicator (the account is
 * the phone number id), or a Messenger and Instagram send or sender action (the Page id).
 */
export function messagesRequest(options: {
  readonly accountId: string;
  readonly body: Readonly<Record<string, unknown>>;
  readonly secret: string;
  readonly version?: string;
}): EgressRequest {
  return graphRequest({
    method: 'POST',
    path: `/${graphId(options.accountId, 'accountId')}/messages`,
    json: options.body,
    secret: options.secret,
    ...(options.version === undefined ? {} : { version: options.version }),
  });
}

/**
 * `GET /{media-id}`: the media's short-lived URL, type and size (`MediaInfo`). WhatsApp answers
 * only when the media belongs to `phoneNumberId`, when given.
 */
export function mediaInfoRequest(options: {
  readonly mediaId: string;
  readonly secret: string;
  readonly phoneNumberId?: string;
  readonly version?: string;
}): EgressRequest {
  return graphRequest({
    method: 'GET',
    path: `/${graphId(options.mediaId, 'mediaId')}`,
    secret: options.secret,
    ...(options.phoneNumberId === undefined
      ? {}
      : {
          query: {
            phone_number_id: graphId(options.phoneNumberId, 'phoneNumberId'),
          },
        }),
    ...(options.version === undefined ? {} : { version: options.version }),
  });
}

/** The fields of a template the sync reads. */
export const TEMPLATE_FIELDS = 'id,name,language,status,category,components,rejected_reason';
/** Templates per page of `GET /{waba}/message_templates`. */
export const TEMPLATE_PAGE_SIZE = 100;
const CURSOR = /^[A-Za-z0-9_=-]{1,512}$/;

/** `GET /{waba-id}/message_templates`, one page, after the cursor of the page before. */
export function templatesListRequest(options: {
  readonly businessAccountId: string;
  readonly secret: string;
  readonly after?: string;
  readonly version?: string;
}): EgressRequest {
  if (options.after !== undefined && !CURSOR.test(options.after)) {
    throw new ConnectorInputError('invalid_cursor', 'after');
  }
  return graphRequest({
    method: 'GET',
    path: `/${graphId(options.businessAccountId, 'businessAccountId')}/message_templates`,
    secret: options.secret,
    query: {
      fields: TEMPLATE_FIELDS,
      limit: TEMPLATE_PAGE_SIZE,
      after: options.after,
    },
    ...(options.version === undefined ? {} : { version: options.version }),
  });
}

/** The most bytes of a JSON answer that are read (template lists are the biggest). */
export const MAX_GRAPH_JSON_BYTES = 5 * 1024 * 1024;

export type GraphAnswer<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly failure: GraphFailure };

/**
 * Reads an answer of the Graph API that `callConnector` received: an error status becomes a
 * judged `GraphFailure`; a 2xx answer is checked against `schema`. A 2xx answer that is not JSON
 * or not of the expected shape is a lasting failure: Meta accepted the request, so trying again
 * could send a message twice.
 */
export function readGraphAnswer<T>(
  answer: {
    readonly status: number;
    readonly body: Uint8Array | string;
    readonly headers?: Readonly<Record<string, string>>;
  },
  schema: z.ZodType<T>,
): GraphAnswer<T> {
  if (answer.status < 200 || answer.status >= 300) {
    return {
      ok: false,
      failure: graphFailure({
        httpStatus: answer.status,
        body: answer.body,
        ...(answer.headers === undefined ? {} : { headers: answer.headers }),
      }),
    };
  }
  const size =
    typeof answer.body === 'string'
      ? Buffer.byteLength(answer.body, 'utf8')
      : answer.body.byteLength;
  let json: unknown;
  try {
    if (size > MAX_GRAPH_JSON_BYTES) throw new RangeError('answer too large');
    json = JSON.parse(
      typeof answer.body === 'string' ? answer.body : new TextDecoder().decode(answer.body),
    );
  } catch {
    return {
      ok: false,
      failure: acceptedButUnreadable(answer.status, 'meta_unreadable'),
    };
  }
  const checked = schema.safeParse(json);
  if (!checked.success) {
    return {
      ok: false,
      failure: acceptedButUnreadable(answer.status, 'meta_unexpected'),
    };
  }
  return { ok: true, data: checked.data };
}

function acceptedButUnreadable(status: number, code: string): GraphFailure {
  return {
    code,
    graphCode: null,
    subcode: null,
    httpStatus: status,
    fbtraceId: null,
    detail: code,
    classification: {
      retryable: false,
      retryAfterSeconds: null,
      windowClosed: false,
      authFailed: false,
      rateLimited: false,
      threadControlled: false,
      recipientUnavailable: false,
    },
    kind: 'lasting',
  };
}
