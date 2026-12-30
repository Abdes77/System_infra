// The toy as it hears and answers. It takes nothing from the wire: what the toy knows is written here a
// second time, as every speaker does it (Q41.1504).
import { startOfLocalDay } from '@erp/scheduling';
import type {
  WireRequest,
  WireResponse,
} from '../../../../../src/advertising/transport/wire-types.ts';
import type {
  AccountFacts,
  Heard,
  Json,
  ObjectKind,
  SayResult,
  Speaker,
  SpeakerLook,
} from '../speaker.ts';

type Members = Readonly<Record<string, unknown>>;
function refuse(what: string): never {
  throw new Error(`the toy refuses ${what}`);
}

/** An object with these members and no other; a member with `?` may be missing. */
function read(value: unknown, names: string, where: string): Members {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) refuse(where);
  const known = names.split(' ').filter(Boolean);
  for (const name of Object.keys(value)) {
    if (!known.includes(name) && !known.includes(`${name}?`)) refuse(`${name} in ${where}`);
  }
  for (const name of known) {
    if (!name.endsWith('?') && !Object.hasOwn(value, name)) refuse(`${where} without ${name}`);
  }
  return value as Members;
}
const matching = (value: unknown, form: RegExp, where: string): string =>
  typeof value === 'string' && form.test(value) ? value : refuse(where);
const idIn = (value: unknown, where: string) => matching(value, /^[1-9]\d{0,17}$/, where);
const instantIn = (value: unknown, where: string) =>
  matching(value, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?Z$/, where);
const dayIn = (value: unknown, where: string) => matching(value, /^\d{4}-\d\d-\d\d$/, where);

/** `15.00` of an account with 2 digits is 1500. */
function amountIn(value: unknown, { digits }: AccountFacts, where: string): number {
  const form = digits === 0 ? /^\d+$/ : new RegExp(`^\\d+\\.\\d{${digits}}$`);
  return Number(matching(value, form, where).replace('.', ''));
}
const amountOut = (minor: unknown, { digits }: AccountFacts): string =>
  (Number(minor) / 10 ** digits).toFixed(digits);

const dayAt = (instant: string, timeZone: string) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short' }).format(Date.parse(instant));

const FIELDS = 'id,parent_id,name,status,daily_budget,currency';
const GOALS: Readonly<Record<string, string>> = { TRAFFIC: 'visits', LEADS: 'leads' };

const ERRORS: Readonly<Record<string, [status: number, message: string]>> = {
  TOKEN_EXPIRED: [401, 'The access token is no longer valid.'],
  NOT_FOUND: [404, 'There is no such object.'],
  TOO_MANY_CALLS: [429, 'Too many calls. Wait and try again.'],
  INVALID_FIELD: [400, 'A field has a value we do not take.'],
  DOWN: [503, 'We are working on it.'],
};

const respond = (status: number, body: string, headers: Record<string, string> = {}) => ({
  status,
  headers: { 'content-type': 'application/json', ...headers },
  body: new TextEncoder().encode(body),
});

export function makeToySpeaker(look: SpeakerLook): Speaker {
  const accountOf = (id: string) => look.account(id) ?? refuse(`the account ${id}`);
  const ownerOf = (id: string) => look.owner(id) ?? refuse(`the object ${id}`);

  /** One line for each address the toy has: what stands in it, the query and the body, and what it means. */
  function understood(
    line: string,
    parts: readonly string[],
    query: Members,
    body: Members,
  ): Omit<Heard, 'asPage'> {
    const [, id = ''] = parts;
    const none = { accountId: null, managerId: null, objectIds: [], objectKinds: [] };
    switch (line) {
      case 'GET accounts': {
        const { limit, after } = read(query, 'limit after? state?', 'the query');
        // The toy has this word, and `Heard` has none to pass it on with.
        if (query.state !== undefined) refuse('a list of one state: nobody here can pass it on');
        if (limit !== '2') refuse('another page than two');
        const cursor = after === undefined ? null : matching(after, /^c\d+$/, 'the cursor');
        return { ...none, operation: 'listAccounts', input: { cursor } };
      }
      case 'GET accounts/*/balance':
        read(query, '', 'the query');
        return {
          ...none,
          operation: 'toyAds.extra',
          accountId: idIn(id, 'the account'),
          input: {},
        };
      case 'GET accounts/*/report': {
        const { from, to } = read(query, 'from to', 'the query');
        const input = { from: dayIn(from, 'the first day'), to: dayIn(to, 'the last day') };
        return { ...none, operation: 'readFigures', accountId: idIn(id, 'the account'), input };
      }
      case 'GET campaigns/*':
      case 'GET ad_groups/*': {
        const { fields } = read(query, 'fields', 'the query');
        if (fields !== FIELDS) refuse('chosen fields: nobody here can pass them on');
        const kind: ObjectKind = parts[0] === 'campaigns' ? 'campaign' : 'ad_group';
        const { accountId } = ownerOf(idIn(id, 'the object'));
        const about = { accountId, objectIds: [id], objectKinds: [kind] };
        return { ...none, ...about, operation: 'getObject', input: { kind, id } };
      }
      case 'POST accounts/*/ad_groups': {
        read(query, '', 'the query');
        const names =
          'campaign_id identity_id name goal daily_budget currency start_time place_ids';
        const given = read(body, names, 'the ad group');
        const account = accountOf(idIn(id, 'the account'));
        const campaignId = idIn(given.campaign_id, 'the campaign');
        const startAt = instantIn(given.start_time, 'the start');
        const places = Array.isArray(given.place_ids) ? given.place_ids : refuse('the places');
        const kinds: ObjectKind[] = ['campaign', 'identity'];
        return {
          operation: 'createAdGroup',
          accountId: account.accountId,
          managerId: null,
          objectIds: [campaignId, idIn(given.identity_id, 'the identity')],
          objectKinds: kinds,
          currency: matching(given.currency, /^[A-Z]{3}$/, 'the currency'),
          startAt,
          input: {
            campaignId,
            name: matching(given.name, /^.{1,100}$/, 'the name'),
            goal: GOALS[matching(given.goal, /^(TRAFFIC|LEADS)$/, 'the goal')] as string,
            dailyMinor: amountIn(given.daily_budget, account, 'the budget'),
            startDay: dayAt(startAt, account.timeZone),
            places: places.map((one) => ({ id: idIn(one, 'a place') })),
          },
        };
      }
      case 'POST datasets/*/events': {
        read(query, '', 'the query');
        const { events } = read(body, 'events', 'the body');
        const owner = ownerOf(idIn(id, 'the dataset'));
        const results = (Array.isArray(events) ? events : refuse('the events')).map((one) => {
          const event = read(one, 'event_id time email_sha256? value? currency?', 'an event');
          const { email_sha256: email = null, value, currency = null } = event;
          if ((value === undefined) !== (currency === null)) refuse('a value without a currency');
          return {
            key: matching(event.event_id, /^\S{1,64}$/, 'the key'),
            at: instantIn(event.time, 'the time'),
            email: email === null ? null : matching(email, /^[0-9a-f]{64}$/, 'the hash'),
            valueMinor: value === undefined ? null : amountIn(value, owner, 'the value'),
            currency: currency as string | null,
          };
        });
        const kinds: ObjectKind[] = ['dataset'];
        const about = { accountId: owner.accountId, objectIds: [id], objectKinds: kinds };
        const input = { conversionId: id, results };
        return { ...none, ...about, operation: 'sendResults', input };
      }
      default:
        return refuse(line);
    }
  }

  function hear(request: WireRequest, at: { asPage: string | null }): Heard {
    const url = new URL(request.url);
    if (url.origin !== 'https://ads.toy.example') refuse('the host');
    const [version, ...parts] = url.pathname.slice(1).split('/');
    if (version !== 'v1') refuse('the version');
    const line = `${request.method} ${parts.map((part, at) => (at === 1 ? '*' : part)).join('/')}`;
    const own = line === 'GET accounts/*/balance' ? ' toy-business' : '';
    const json = request.method === 'POST' ? ' content-type' : '';
    const headers = read(request.headers, `authorization${json}${own}`, 'the headers');
    if (headers.authorization !== 'Bearer {{secret:oauthAccessToken}}') refuse('the token');
    if (json && headers['content-type'] !== 'application/json') refuse('the kind of body');
    if (new Set(url.searchParams.keys()).size !== url.searchParams.size) refuse('a name twice');
    if (typeof request.body !== (json ? 'string' : 'undefined')) refuse('the body');
    const body: unknown = json ? JSON.parse(String(request.body)) : {};
    const query = Object.fromEntries(url.searchParams);
    const heard = understood(line, parts, query, body as Members);
    const managerId = own ? idIn(headers['toy-business'], 'the business') : heard.managerId;
    return { ...heard, managerId, asPage: at.asPage };
  }

  /** The body of a success. */
  function answerOf(
    { operation, input, accountId }: Heard,
    { value, received }: Extract<SayResult, { ok: true }>,
  ): string {
    const facts = () => accountOf(accountId ?? refuse('an answer without an account'));
    const one = value as Members;
    if (operation === 'createAdGroup') return JSON.stringify({ id: one.id });
    if (operation === 'toyAds.extra') {
      const { currency, timeZone } = facts();
      const next = new Date(Date.parse(String(one.endDay)) + 86_400_000).toISOString().slice(0, 10);
      const ends_at = startOfLocalDay(next, timeZone).toISOString();
      return JSON.stringify({ balance_minor: one.balanceMinor, currency, ends_at });
    }
    if (operation === 'getObject') {
      const { id, parentId, name, status, dailyMinor } = one;
      const budget = dailyMinor === null ? null : amountOut(dailyMinor, facts());
      const { currency } = facts();
      const state = String(status).toUpperCase();
      return JSON.stringify({
        id,
        parent_id: parentId,
        name,
        status: state,
        daily_budget: budget,
        currency,
      });
    }
    if (operation === 'listAccounts') {
      const accounts = (one.items as readonly Members[]).map((account) => ({
        id: account.accountId,
        name: account.name,
        currency: account.currency,
        time_zone: account.timeZone,
        state: account.usable ? 'OPEN' : 'CLOSED',
      }));
      return JSON.stringify({ accounts, next: one.nextCursor });
    }
    if (operation === 'sendResults') {
      const failed = (value as readonly Members[]).flatMap(({ error }, index) => {
        const { code, message } = (error ?? {}) as Members;
        return error === null ? [] : [{ index, code, message }];
      });
      const { results } = input as { results: readonly Json[] };
      return JSON.stringify({ received: received ?? results.length - failed.length, failed });
    }
    const rows = (value as readonly Members[]).map(({ day, id, spendMinor, clicks }) =>
      [day, id, amountOut(spendMinor, facts()), clicks].join(','),
    );
    return `${['day,campaign_id,spend,clicks', ...rows].join('\n')}\n`;
  }

  function sayError({ code, field, retryAfterMs }: Extract<SayResult, { ok: false }>) {
    if (!Object.hasOwn(ERRORS, code)) return refuse(`to say ${code}, which it does not know`);
    const [status, message] = ERRORS[code] as [number, string];
    const wait = retryAfterMs ? { 'retry-after': String(retryAfterMs / 1000) } : undefined;
    const error = { code, message, ...(field === undefined ? {} : { field }) };
    return respond(status, JSON.stringify({ error }), wait);
  }

  return {
    platform: 'meta',
    hear,
    say(heard, result): WireResponse {
      if (!result.ok) return sayError(result);
      if (heard.operation === 'getObject' && result.value === null) {
        return sayError({ ok: false, code: 'NOT_FOUND' });
      }
      const csv = heard.operation === 'readFigures' ? { 'content-type': 'text/csv' } : undefined;
      const status = heard.operation === 'createAdGroup' ? 201 : 200;
      return respond(status, answerOf(heard, result), csv);
    },
  };
}
