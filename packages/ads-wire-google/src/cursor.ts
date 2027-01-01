// The cursor of a list (Q41.611): `g1.<stage>.<token>` in base64url, opaque to the caller. It is
// not signed, so a token that comes back is not trusted: whoever puts it into a query checks it
// again with `digits` (ids.ts).
import { digits, holdsPlaceholder } from './ids.ts';
import { type JsonObject, optText, Unreadable } from './read.ts';

const STAGE = /^[a-z][a-z_]*$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const CURSOR = /^g1\.([a-z][a-z_]*)\.([\s\S]*)$/;
/** Half a character pair; it has no bytes of its own and would not come back as it was. */
const LONE_SURROGATE = /\p{Surrogate}/u;

export function writeCursor(stage: string, token: string): string {
  if (typeof stage !== 'string' || !STAGE.test(stage)) {
    throw new TypeError('stage is not a stage name');
  }
  if (typeof token !== 'string' || LONE_SURROGATE.test(token)) {
    throw new TypeError('token is not a text');
  }
  const bytes = new TextEncoder().encode(`g1.${stage}.${token}`);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** The text inside the base64url, or null when it is none. */
function decoded(text: string): string | null {
  if (typeof text !== 'string' || !BASE64URL.test(text)) return null;
  try {
    const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}

export function readCursor(
  text: string,
  stages: readonly string[],
): { stage: string; token: string } {
  const match = CURSOR.exec(decoded(text) ?? '');
  const stage = match?.[1] ?? '';
  const token = match?.[2] ?? '';
  // Written again it must be the same text: there is one way to write a cursor.
  const isOurs = match !== null && stages.includes(stage) && writeCursor(stage, token) === text;
  if (!isOurs || holdsPlaceholder(token)) {
    throw new TypeError('cursor is not one of this list');
  }
  return { stage, token };
}

/** The last id given of a list of one stage, `0` at its start. */
export const lastIdOf = (cursor: string | null, stage: string): string =>
  cursor === null ? '0' : digits(readCursor(cursor, [stage]).token, 'cursor');

/** The ids must rise from `last` on, else a page could come back for ever or leave a row out. */
export function risen(id: string, last: string): string {
  if (BigInt(id) <= BigInt(last)) throw new Unreadable('results is out of order');
  return id;
}

/** Google's token of the next page, or null. `sent` again would give the same page for ever. */
export function nextPageToken(json: JsonObject, sent: string | null): string | null {
  const token = optText(json, 'nextPageToken') || null;
  if (token !== null && token === sent) {
    throw new Unreadable('nextPageToken is the one that was sent');
  }
  return token;
}
