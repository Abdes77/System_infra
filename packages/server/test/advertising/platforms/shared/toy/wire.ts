// The wire of the toy, a platform that does not exist: seven operations with the traits of the real ones,
// for the tests of what all bindings share. It speaks to `speaker.ts`, which knows nothing of this file.
import { createHash } from 'node:crypto';
import { startOfLocalDay } from '@erp/scheduling';
import type {
  WireAnswer,
  WireContext,
  WireError,
  WireRequest,
  WireResponse,
} from '../../../../../src/advertising/transport/wire-types.ts';
import type { AnyOperation } from '../kit.ts';

export const HOST = 'ads.toy.example';

export interface CreateAdGroupInput {
  campaignId: string;
  name: string;
  goal: 'visits' | 'calls' | 'leads';
  dailyMinor: number;
  startDay: string;
  places: { id: string; label: string }[];
  /** The toy has no field against repeats, so the wire does not send it. */
  requestId: string;
}
export interface GetObjectInput {
  kind: 'campaign' | 'ad_group';
  id: string;
  parentId: string | null;
}
export interface ListInput {
  cursor: string | null;
}
export interface SendResultsInput {
  conversionId: string;
  results: {
    key: string;
    at: string;
    email: string | null;
    valueMinor: number | null;
    currency: string | null;
  }[];
}
export interface FiguresInput {
  from: string;
  to: string;
}

type Data = Record<string, unknown>;

// ---------- out ----------

function request(
  method: WireRequest['method'],
  path: string,
  { query, body, headers }: { query?: Data; body?: Data; headers?: Record<string, string> } = {},
): WireRequest {
  const asked = Object.entries(query ?? {})
    .filter(([, value]) => value !== null)
    .map(([name, value]) => `${name}=${encodeURIComponent(String(value))}`);
  return {
    method,
    url: `https://${HOST}/v1/${path}${asked.length > 0 ? `?${asked.join('&')}` : ''}`,
    headers: {
      authorization: 'Bearer {{secret:oauthAccessToken}}',
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    secrets: ['oauthAccessToken'],
    ...(body ? { body: JSON.stringify(body) } : {}),
  };
}

/** `1500` with 2 digits is `15.00`. */
function decimal(minor: number, digits: number): string {
  if (!Number.isSafeInteger(minor) || minor < 0) throw new TypeError('no amount');
  const text = String(minor).padStart(digits + 1, '0');
  return digits === 0 ? text : `${text.slice(0, -digits)}.${text.slice(-digits)}`;
}
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const GOALS = { visits: 'TRAFFIC', calls: 'TRAFFIC', leads: 'LEADS' } as const;
const FIELDS = 'id,parent_id,name,status,daily_budget,currency';

// ---------- in ----------

/** An answer that is not as the toy writes it. */
class Unreadable extends Error {}
const textOf = ({ body }: WireResponse) => new TextDecoder().decode(body);
function jsonOf(response: WireResponse): Data {
  const value: unknown = JSON.parse(textOf(response));
  if (typeof value !== 'object' || value === null) throw new Unreadable('no object');
  return value as Data;
}
function listOf(value: unknown): Data[] {
  if (!Array.isArray(value)) throw new Unreadable('no list');
  return value;
}
function text(value: unknown): string {
  if (typeof value !== 'string') throw new Unreadable('no text');
  return value;
}
function minorOf(value: unknown, digits: number): number {
  const [, whole, part = ''] = /^(\d+)(?:\.(\d+))?$/.exec(text(value)) ?? [];
  if (whole === undefined || part.length > digits) throw new Unreadable('no amount');
  // As the real platforms write it: decimals that are nought may be left out.
  return Number(whole + part.padEnd(digits, '0'));
}

const CLASSES: Readonly<Record<string, WireError['class']>> = {
  TOKEN_EXPIRED: 'auth',
  TOO_MANY_CALLS: 'rate',
  INVALID_FIELD: 'invalid',
  BAD_HASH: 'invalid',
  DOWN: 'transient',
};
const errorOf = (error: Data, applied: WireError['outcome'], wait?: string): WireError => ({
  class: CLASSES[text(error.code)] ?? 'unknown',
  code: text(error.code),
  message: text(error.message),
  retryAfterMs: wait === undefined ? null : Number(wait) * 1000,
  field: error.field === undefined ? null : text(error.field),
  outcome: applied,
});
const unreadable = (message: string): WireError => ({
  class: 'unknown',
  code: 'unreadable',
  message,
  retryAfterMs: null,
  field: null,
  outcome: 'unknown',
});

/** An operation with the errors every one of them has. */
function operation<Input>(
  effect: AnyOperation['effect'],
  build: (ctx: WireContext, input: Input) => WireRequest,
  read: (ctx: WireContext, input: Input, response: WireResponse) => unknown,
): AnyOperation {
  return {
    effect,
    build: (ctx, input) => build(ctx, input as Input),
    parse(ctx, input, response): WireAnswer<unknown> {
      const { status, headers } = response;
      try {
        if (status < 400) return { ok: true, value: read(ctx, input as Input, response) };
        const error = jsonOf(response).error as Data;
        // Of a fault of the toy itself nobody knows whether something was done.
        const outcome = status >= 500 ? 'unknown' : 'not_applied';
        const known = errorOf(error, outcome, headers['retry-after']);
        if (known.code === 'NOT_FOUND' && effect === 'read') return { ok: true, value: null };
        return { ok: false, error: known };
      } catch (error) {
        return { ok: false, error: unreadable((error as Error).message) };
      }
    },
  };
}

function accountsIn(response: WireResponse) {
  const { accounts, next } = jsonOf(response);
  const items = listOf(accounts).map((one) => ({
    accountId: text(one.id),
    name: text(one.name),
    currency: text(one.currency),
    timeZone: text(one.time_zone),
    usable: one.state === 'OPEN',
  }));
  return { items, nextCursor: next === null ? null : text(next) };
}
const askAccounts = ({ cursor }: ListInput) =>
  request('GET', 'accounts', { query: { limit: 2, after: cursor } });

export const toyOperations: ReadonlyMap<string, AnyOperation> = new Map([
  // An amount with decimals.
  [
    'createAdGroup',
    operation<CreateAdGroupInput>(
      'change',
      ({ accountId, identityId, currency, currencyDigits, timeZone, now }, input) => {
        const start = startOfLocalDay(input.startDay, timeZone).getTime();
        return request('POST', `accounts/${accountId}/ad_groups`, {
          body: {
            campaign_id: input.campaignId,
            identity_id: identityId,
            name: input.name,
            goal: GOALS[input.goal],
            daily_budget: decimal(input.dailyMinor, currencyDigits),
            currency,
            start_time: new Date(Math.max(start, Date.parse(now))).toISOString(),
            place_ids: input.places.map(({ id }) => id),
          },
        });
      },
      (_ctx, _input, response) => ({ id: text(jsonOf(response).id) }),
    ),
  ],
  // The request names an object and no account.
  [
    'getObject',
    operation<GetObjectInput>(
      'read',
      (_ctx, { kind, id }) => request('GET', `${kind}s/${id}`, { query: { fields: FIELDS } }),
      ({ currencyDigits }, { kind }, response) => {
        const one = jsonOf(response);
        return {
          kind,
          id: text(one.id),
          parentId: one.parent_id === null ? null : text(one.parent_id),
          name: text(one.name),
          status: text(one.status).toLowerCase(),
          dailyMinor: one.daily_budget === null ? null : minorOf(one.daily_budget, currencyDigits),
          // The contract has a bid, and the toy says none.
          bidMinor: null,
        };
      },
    ),
  ],
  // Two operations with one request.
  [
    'listAccounts',
    operation<ListInput>(
      'read',
      (_ctx, input) => askAccounts(input),
      (_ctx, _input, response) => accountsIn(response),
    ),
  ],
  [
    'manager.findAccounts',
    operation<ListInput & { marker: string }>(
      'read',
      (_ctx, input) => askAccounts(input),
      (_ctx, { marker }, response) => {
        const { items, nextCursor } = accountsIn(response);
        return { items: items.filter(({ name }) => name.includes(marker)), nextCursor };
      },
    ),
  ],
  // A member that is hashed, and an answer that fails in part.
  [
    'sendResults',
    operation<SendResultsInput>(
      'change',
      ({ currencyDigits }, { conversionId, results }) =>
        request('POST', `datasets/${conversionId}/events`, {
          body: {
            events: results.map(({ key, at, email, valueMinor, currency }) => ({
              event_id: key,
              time: at,
              ...(email === null ? {} : { email_sha256: sha256(email.trim().toLowerCase()) }),
              ...(valueMinor === null
                ? {}
                : { value: decimal(valueMinor, currencyDigits), currency }),
            })),
          },
        }),
      (_ctx, { results }, response) => {
        const { received, failed } = jsonOf(response);
        const errors = new Map(listOf(failed).map((one) => [one.index, one]));
        const isWhole = received === results.length - errors.size;
        return results.map(({ key }, at) => {
          const error = errors.get(at);
          if (error) return { key, error: errorOf(error, 'not_applied') };
          return { key, error: isWhole ? null : unreadable('another count of results') };
        });
      },
    ),
  ],
  // Beside the wire: what the business has in its account, and the last day it is good for.
  [
    'toyAds.extra',
    operation<Record<string, never>>(
      'read',
      ({ accountId, managerId }) =>
        request('GET', `accounts/${accountId}/balance`, {
          headers: { 'toy-business': managerId ?? '' },
        }),
      ({ timeZone }, _input, response) => {
        const { balance_minor: balance, ends_at: ends } = jsonOf(response);
        // Reads a text too: that the toy writes a number is for the speaker's check to see.
        const balanceMinor = Number(balance);
        if (!Number.isSafeInteger(balanceMinor)) throw new Unreadable('no amount');
        const last = Date.parse(text(ends)) - 1;
        const day = new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short' });
        return { balanceMinor, endDay: day.format(last) };
      },
    ),
  ],
  // An answer that is CSV.
  [
    'readFigures',
    operation<FiguresInput>(
      'read',
      ({ accountId }, { from, to }) =>
        request('GET', `accounts/${accountId}/report`, { query: { from, to } }),
      ({ currencyDigits }, _input, response) => {
        const [head, ...rows] = textOf(response).trimEnd().split('\n');
        if (head !== 'day,campaign_id,spend,clicks') throw new Unreadable('another header');
        return rows.map((row) => {
          const [day, id, spend, clicks] = row.split(',');
          return { day, id, spendMinor: minorOf(spend, currencyDigits), clicks: Number(clicks) };
        });
      },
    ),
  ],
]);
