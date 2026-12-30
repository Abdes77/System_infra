// What the made-up Google vendors share (google-sheets.ts, and the fake of Contacts): the sign-in
// hosts, answers and errors in Google's forms, the token check and a strict reader of the query.
import type { Json, JsonObject } from '@erp/config';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';

export const GOOGLE_SIGN_IN_HOSTS = ['accounts.google.com', 'oauth2.googleapis.com'] as const;

export function json(body: Json, status = 200): TestReply {
  return {
    status,
    headers: { 'content-type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(body),
  };
}

/** `status` is Google's name of the code; a `reason` comes in one `google.rpc.ErrorInfo`. */
export function googleError(
  code: number,
  status: string,
  message: string,
  reason?: string,
): TestReply {
  const error: JsonObject = { code, message, status };
  if (reason !== undefined) {
    error.details = [
      { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, domain: 'googleapis.com' },
    ];
  }
  return json({ error }, code);
}

/** `null` when the request carries one of the tokens the vendor takes now, else the 401. */
export function signedIn(req: RecordedRequest, tokens: ReadonlySet<string>): TestReply | null {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
  if (token !== undefined && tokens.has(token)) return null;
  return googleError(401, 'UNAUTHENTICATED', 'Request had invalid authentication credentials.');
}

export type GoogleQuery =
  | { values: ReadonlyMap<string, readonly string[]>; refused?: undefined }
  | { values?: undefined; refused: TestReply };

/**
 * The query from the request target, repeated names kept in order (`req.query` has only the last).
 * A name that is not in `names`, an empty value, or a second value of a name that may come `once`
 * is a 400.
 */
export function readQuery(
  url: string,
  names: Readonly<Record<string, 'once' | 'repeated'>>,
): GoogleQuery {
  const values = new Map<string, string[]>();
  const refuse = (why: string): GoogleQuery => ({
    refused: googleError(400, 'INVALID_ARGUMENT', why),
  });
  for (const [name, value] of new URL(url, 'https://test.invalid').searchParams) {
    const allowed = Object.hasOwn(names, name) ? names[name] : undefined;
    if (allowed === undefined)
      return refuse(`Unknown name "${name}": Cannot bind query parameter.`);
    if (value === '') return refuse(`The query parameter "${name}" is empty.`);
    const given = values.get(name);
    if (given === undefined) values.set(name, [value]);
    else if (allowed === 'repeated') given.push(value);
    else return refuse(`The query parameter "${name}" is repeated.`);
  }
  return { values };
}
