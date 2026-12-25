// The account a finished request acts on (Q41.908, design A16). In the managed way one credential
// reaches every tenant's account, so the server compares this answer with the tenant's own account
// before it sends anything. Whatever could be read in two ways therefore throws.
import type { WireRequest } from './wire.ts';

type Owner = 'advertiser' | 'bc' | 'library';

/** Host and prefix as `request.ts` writes them; what follows is TikTok's path, then the query. */
const URL_FORM =
  /^https:\/\/business-api\.tiktok\.com\/open_api\/v1\.3((?:\/[a-z0-9_]+)+\/)(?:\?(.*))?$/;
/** The three paths that name no account. */
const NO_ACCOUNT = ['/bc/get/', '/bc/industry/get/', '/event/track/'];
const FIELD_NAME = /^[a-z][a-z0-9_]*$/;

/**
 * The fields that say whose data a request touches. Sharing pictures or audiences names the other
 * account as `shared_advertiser_ids` (docs 1773192725768193, 1740245803888706): whatever ends like
 * an advertiser's id is one. `identity_authorized_bc_id` is a party of an ad and no owner. A form
 * library is no account of ours.
 */
function ownerOf(key: string): Owner | undefined {
  if (/(?:^|_)advertiser_ids?$/.test(key)) return 'advertiser';
  if (key === 'bc_id') return 'bc';
  return key === 'library_id' ? 'library' : undefined;
}

/**
 * The Business Center for `/bc/*` and the balance list, else the advertiser; null for the three
 * paths that name no account. A transfer also names the account that gets the money, and other
 * paths of `/bc/` the account they change: the answer is the Business Center. TikTok names no
 * account in a header. Throws a `TypeError` for every request that names two, none where one
 * belongs, or is not written the way `request.ts` writes it.
 */
export function accountOf(request: WireRequest): string | null {
  const [, path = '', query] = URL_FORM.exec(request.url) ?? fail('another address');
  const parts = [readQuery(query), readBody(request)];

  const found: Record<Owner, Set<string>> = {
    advertiser: new Set(),
    bc: new Set(),
    library: new Set(),
  };
  for (const part of parts) collect(part, found);

  if (found.library.size > 0) fail('a form library in place of an account');
  for (const ids of Object.values(found)) if (ids.size > 1) fail('two different accounts');
  if (NO_ACCOUNT.includes(path)) {
    if (found.bc.size + found.advertiser.size > 0) fail('an account where none belongs');
    return null;
  }
  const byCenter = path.startsWith('/bc/') || path === '/advertiser/balance/get/';
  if (!byCenter && found.bc.size > 0) fail('a Business Center beside an account');
  // An id deeper inside must agree, but does not say whose request it is.
  const names = byCenter ? ['bc_id'] : ['advertiser_id', 'advertiser_ids'];
  if (!parts.some((part) => names.some((name) => Object.hasOwn(part, name)))) fail('no account');
  const [id] = byCenter ? found.bc : found.advertiser;
  return id ?? fail('no account');
}

type Fields = Record<string, unknown>;

function readQuery(query: string | undefined): Fields {
  const fields: Fields = {};
  for (const part of query?.split('&') ?? []) {
    const cut = part.indexOf('=');
    if (cut < 0) fail('the query');
    const name = decode(part.slice(0, cut));
    const value = decode(part.slice(cut + 1));
    if (!FIELD_NAME.test(name)) fail('the name of a field');
    if (Object.hasOwn(fields, name)) fail('a field twice');
    // JSON after a space is still JSON for TikTok; `readExact` refuses it.
    fields[name] = /^\s*[[{]/.test(value) ? readExact(value) : value;
  }
  return fields;
}

function decode(text: string): string {
  let value: string;
  let again: string;
  try {
    value = decodeURIComponent(text);
    again = encodeURIComponent(value);
  } catch {
    return fail('the query');
  }
  // Another spelling (`+`, `;`, `#`, a code for a plain letter) is where two readers part ways.
  if (again !== text) fail('the query');
  return value;
}

function readBody({ body, headers }: WireRequest): Fields {
  if (body === undefined) return {};
  for (const [name, value] of Object.entries(headers)) {
    // Read as a form, a JSON text can hold other fields.
    if (name.toLowerCase() === 'content-type' && value !== 'application/json') {
      fail('a body that is not JSON');
    }
  }
  const fields = readExact(typeof body === 'string' ? body : utf8(body));
  if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) {
    return fail('the body');
  }
  if (!Object.keys(fields).every((name) => FIELD_NAME.test(name))) fail('the name of a field');
  return fields as Fields;
}

function utf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return fail('the body');
  }
}

/**
 * JSON text written exactly as `JSON.stringify` writes it, which is how this package writes all of
 * it. `JSON.parse` keeps the last of two equal keys and hides the first; written again, such a
 * text is shorter. The same goes for an escaped key and a number that lost digits.
 */
function readExact(text: string): unknown {
  let value: unknown;
  let again: string;
  try {
    value = JSON.parse(text);
    again = JSON.stringify(value);
  } catch {
    return fail('JSON that cannot be read');
  }
  if (again !== text) fail('JSON written in another way, or a key twice');
  return value;
}

/** Puts every id under a name `ownerOf` knows, at any depth, into `found`. */
function collect(value: unknown, found: Record<Owner, Set<string>>): void {
  if (typeof value !== 'object' || value === null) return;
  for (const [key, entry] of Object.entries(value)) {
    const owner = Array.isArray(value) ? undefined : ownerOf(key);
    if (owner === undefined) collect(entry, found);
    else found[owner].add(oneId(key, entry));
  }
}

function oneId(key: string, value: unknown): string {
  let id = value;
  if (key.endsWith('advertiser_ids')) {
    if (!Array.isArray(value) || value.length !== 1) fail('not one account in the list');
    id = (value as unknown[])[0];
  }
  return typeof id === 'string' && /^\d+$/.test(id) ? id : fail('an id that is not digits');
}

/** Names what is wrong and never quotes the request. */
function fail(what: string): never {
  throw new TypeError(`ads-wire-tiktok: account_of: ${what}`);
}
