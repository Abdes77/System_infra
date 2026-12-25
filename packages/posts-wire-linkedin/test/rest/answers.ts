// What the small LinkedIn says no with, in the forms of docs/research/posting-linkedin.md, "Forms of an error
// body" and the tables after it: `message` and `status` in every one, `code` where a page shows a name.
export interface Said {
  status: number;
  headers?: Record<string, string>;
  /** Missing: the page promises no body. */
  body?: unknown;
}

/** Ends a request with this answer, from however deep. */
export class Refused extends Error {
  readonly said: Said;
  constructor(said: Said) {
    super(`answered ${said.status}`);
    this.said = said;
  }
}
export const no = (status: number, message: string, code?: string): Refused =>
  new Refused({ status, body: { message, status, ...(code === undefined ? {} : { code }) } });

/** The words by which a test knows that the front has no idea what was asked. */
export const UNKNOWN = 'The small LinkedIn does not know this request';
export const unknown = (what: string): Refused => no(400, `${UNKNOWN}: ${what}`);
export const badQuery = (): Refused => no(400, 'Invalid query parameters passed to request');
export const badPath = (): Refused =>
  no(400, 'Syntax exception in path variables. Try again with a share or ugcPost URN.');
export const badField = (field: string): Refused =>
  no(400, `${field} cannot be set to this value.`, 'INVALID_VALUE_FOR_FIELD');
export const missing = (field: string): Refused =>
  no(400, `A required field is missing: ${field}`, 'MISSING_FIELD');
export const badUrn = (field: string, type: string): Refused =>
  no(400, `${field} must be a ${type} URN`, 'INVALID_URN_TYPE');
export const tooLong = (field: string): Refused =>
  no(400, `${field} length exceeds the allowed maximum.`, 'FIELD_LENGTH_TOO_LONG');
export const noPost = (): Refused => no(404, 'The requested post was not found.', 'NOT_FOUND');
export const noEntity = (): Refused => no(404, 'Resource Not Found');
export const waiting = (): Refused =>
  no(400, 'Media asset is waiting upload', 'MEDIA_ASSET_WAITING_UPLOAD');
export const noToken = (): Refused =>
  no(401, 'Empty or missing OAuth2 access token', 'EMPTY_ACCESS_TOKEN');
export const forbidden = (what: 'image' | 'video'): Refused =>
  no(
    403,
    `Accessing this ${what} resource is forbidden. Please check your permissions for this resource`,
  );

export const signedOut = (): Refused =>
  new Refused({
    status: 401,
    body: { message: 'Invalid access token', serviceErrorCode: 401, status: 401 },
  });
/** No page names a `retry-after`, so there is none. */
export const tooMany = (): Refused =>
  no(
    429,
    'Resource level throttle DAY limit for calls to this resource is reached.',
    'TOO_MANY_REQUESTS',
  );
export const broken = (): Refused => no(500, 'Internal Server Error', 'INTERNAL_SERVER_ERROR');

/** A refusal of the pretended network, by its status and its code, as LinkedIn would say it. */
export function translated(status: number, code: string): Refused {
  if (status === 401) return signedOut();
  if (status === 429) return tooMany();
  if (status >= 500) return broken();
  if (status === 403) {
    return no(403, 'Insufficient permissions to perform the requested action.', 'ACCESS_DENIED');
  }
  if (status === 404) return code === 'unknown_post' ? noPost() : noEntity();
  if (code === 'empty') return no(400, 'commentary cannot be blank.', 'INVALID_VALUE_BLANK_FIELD');
  if (code.endsWith('too_long')) return tooLong(code);
  if (code === 'not_ready') return waiting();
  return badField(code);
}
