// The answers of the SCIM server (docs/design/part-12.md 2.21; RFC 7644 sections 3.1 and 3.12; step
// T12ES12a): `application/scim+json`, never kept by a cache, and one error shape. The texts are
// English by the protocol's standard and go to the directory's log; they hold no stored value.

/** Where the SCIM server lives on a workspace's host. */
export const SCIM_PATH = '/api/scim/v2';
export const SCIM_CONTENT_TYPE = 'application/scim+json';
/** The largest body the SCIM server reads. */
export const SCIM_BODY_BYTES = 1024 * 1024;
export const ERROR_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:Error';

/** The detail keywords of RFC 7644, table 9, that this server uses. */
export type ScimType =
  | 'invalidFilter'
  | 'invalidPath'
  | 'invalidSyntax'
  | 'invalidValue'
  | 'noTarget'
  | 'uniqueness';

export type ScimStatus = 400 | 401 | 403 | 404 | 409 | 412 | 413 | 429;

/** A refusal; the route answers it with `errorAnswer`. */
export class ScimError extends Error {
  constructor(
    readonly status: ScimStatus,
    readonly detail: string,
    readonly scimType?: ScimType,
    readonly headers: Readonly<Record<string, string>> = {},
  ) {
    super(`scim ${status}${scimType ? ` ${scimType}` : ''}: ${detail}`);
    this.name = 'ScimError';
  }
}

export const invalidFilter = (detail: string) => new ScimError(400, detail, 'invalidFilter');
export const invalidPath = (detail: string) => new ScimError(400, detail, 'invalidPath');
export const invalidSyntax = (detail: string) => new ScimError(400, detail, 'invalidSyntax');
export const invalidValue = (detail: string) => new ScimError(400, detail, 'invalidValue');
export const uniqueness = (detail: string) => new ScimError(409, detail, 'uniqueness');
export const notFound = () => new ScimError(404, 'Resource not found');
export const unauthorized = () =>
  new ScimError(401, 'A valid bearer token of this workspace is required', undefined, {
    'www-authenticate': 'Bearer',
  });
export const tooManyScimRequests = (retryAfterSeconds: number) =>
  new ScimError(429, 'Too many requests', undefined, { 'retry-after': String(retryAfterSeconds) });
export const scimTooLarge = () => new ScimError(413, 'The request body is larger than 1 MB');

/** A SCIM answer with a body. */
export function scimAnswer(
  body: unknown,
  status = 200,
  headers: Readonly<Record<string, string>> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': SCIM_CONTENT_TYPE, 'cache-control': 'no-store', ...headers },
  });
}

/** The error answer of a refusal: `status` is a string in the body (RFC 7644 section 3.12). */
export function errorAnswer(error: ScimError): Response {
  const { status, scimType, detail, headers } = error;
  const body = {
    schemas: [ERROR_SCHEMA],
    status: String(status),
    ...(scimType === undefined ? {} : { scimType }),
    detail,
  };
  return scimAnswer(body, status, headers);
}
