// Which account a finished request touches (Q41.608). The server sends no request whose account is
// not the tenant's, so this reads the request itself, never the input, and throws for whatever it
// cannot name for certain: a request in another form than request.ts makes is not ours.
import { accountNamed, digits } from './ids.ts';
import { isObject, type JsonObject, member } from './read.ts';
import {
  ADS_HOST,
  API_VERSION,
  AUTHORIZATION,
  DATA_HOST,
  DATA_VERSION,
  JSON_TYPE,
} from './request.ts';
import { isUrl } from './url.ts';
import type { WireRequest } from './wire.ts';

const LIST = `/${API_VERSION}/customers:listAccessibleCustomers`;
const ADS_PATH = new RegExp(
  `^/${API_VERSION}/customers/([1-9]\\d{0,18})(?:/[A-Za-z]+)?:[A-Za-z]+$`,
);
const DATA_PATH = new RegExp(`^/${DATA_VERSION}(?:/[A-Za-z]+)?:[A-Za-z]+$`);
const DESTINATION = ['operatingAccount', 'loginAccount', 'productDestinationId'];
const OPERATING_ACCOUNT = ['accountType', 'accountId'];

/**
 * The body as JSON, with every text in it. Written again it must be the same text, so no member can
 * stand twice.
 */
function bodyOf({ body }: WireRequest): { value: JsonObject; texts: string[] } {
  let value: unknown;
  let same = false;
  try {
    const text =
      typeof body === 'string'
        ? body
        : new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body);
    value = JSON.parse(text);
    same = JSON.stringify(value) === text;
  } catch {
    // Not JSON: the error of JSON.parse would quote the body.
  }
  if (!same || !isObject(value)) throw new TypeError('body is not a JSON object as we write it');
  return { value, texts: textsOf(value) };
}

/** The names in which Google's requests have a member for the account, in its two spellings. */
const ACCOUNT_MEMBERS = ['customerid', 'customer_id'];

/**
 * Every text in the body, the names of members included; without recursion, because it may be deep.
 * Throws for a member that names an account by its number alone, wherever it stands.
 */
function textsOf(body: JsonObject): string[] {
  const texts: string[] = [];
  const left: unknown[] = [body];
  while (left.length > 0) {
    const value = left.pop();
    if (typeof value === 'string') texts.push(value);
    else if (Array.isArray(value)) for (const item of value) left.push(item);
    else if (typeof value === 'object' && value !== null) {
      for (const [name, item] of Object.entries(value)) {
        if (ACCOUNT_MEMBERS.includes(name.trim().toLowerCase())) {
          throw new TypeError('body names an account beside the url');
        }
        left.push(name, item);
      }
    }
  }
  return texts;
}

/**
 * The headers as request.ts writes them: another one, `linked-customer-id` say, could name a second
 * account. The login may be our manager's id, so it is not compared, but it must be a number.
 */
function checkHeaders({ headers }: WireRequest): void {
  for (const [name, value] of Object.entries(headers)) {
    if (name === 'login-customer-id') digits(value, 'login-customer-id');
    else if (
      !(name === 'Authorization' && value === AUTHORIZATION) &&
      !(name === 'Content-Type' && value === JSON_TYPE)
    ) {
      throw new TypeError('headers are not as we write them');
    }
  }
}

/** True for an object that has no other members than these. */
const hasOnly = (value: unknown, names: readonly string[]): boolean =>
  isObject(value) && Object.keys(value).every((name) => names.includes(name));

/**
 * The operating account of one destination. Any member we do not write could name a second account:
 * `linkedAccount`, or `operating_account`, because Google also takes the names of its proto file.
 * The same number in another type is another account.
 */
function operatingAccountOf(destination: unknown): string {
  const operating = member(destination, 'operatingAccount');
  if (
    !hasOnly(destination, DESTINATION) ||
    !hasOnly(operating, OPERATING_ACCOUNT) ||
    member(operating, 'accountType') !== 'GOOGLE_ADS'
  ) {
    throw new TypeError('body names an operating account not as we write it');
  }
  return digits(member(operating, 'accountId'), 'operatingAccount');
}

function dataAccount(body: JsonObject): string {
  const destinations = member(body, 'destinations');
  const accounts = (Array.isArray(destinations) ? destinations : []).map(operatingAccountOf);
  const [account] = accounts;
  if (account === undefined) throw new TypeError('body names no operating account');
  if (accounts.some((other) => other !== account)) {
    throw new TypeError('body names two operating accounts');
  }
  return account;
}

/** The account's number; null only for the list of accounts, which names none. */
export function accountOf(request: WireRequest): string | null {
  checkHeaders(request);
  if (!isUrl(request.url)) throw new TypeError('url is not an address');
  const { origin, pathname } = new URL(request.url);
  // No user, port, query, `..` or other spelling: the address is the origin and the path.
  if (request.url !== `${origin}${pathname}`) throw new TypeError('url is not as we write it');

  const isData = origin === `https://${DATA_HOST}` && DATA_PATH.test(pathname);
  if (!isData && origin !== `https://${ADS_HOST}`) {
    throw new TypeError('url is not on a host of this wire');
  }
  if (pathname === LIST && request.method === 'GET' && request.body === undefined) return null;
  const named = ADS_PATH.exec(pathname)?.[1];
  if (!isData && named === undefined) throw new TypeError('url names no account');
  const { value, texts } = bodyOf(request);
  const account = named ?? dataAccount(value);
  for (const text of texts) {
    const other = accountNamed(text);
    if (other !== null && other !== account) {
      throw new TypeError('body names another account than the url');
    }
  }
  return account;
}
