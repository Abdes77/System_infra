// The part of the stand-in for results (Q41.1584): the event sets and TikTok's Events API. The
// speaker sees hashes only, and refuses a request that holds what looks like a plain identifier.
import type { WireResponse } from '../../../../../ads-wire-tiktok/src/wire.ts';
import type { Asked, SpeakerPart, SpeakerWorld } from './speaker.ts';
import { fail, may, need, type PathRule } from './speaker-request.ts';
import type { Heard, Json } from './speaker-types.ts';

/** Traits of TikTok, each off by default. */
export interface ResultTraits {
  /** Every request with events is answered 20001, partially successful. */
  partlyRejected?: boolean;
  /** Keys TikTok does not take: with `partlyRejected` the others count, else none does. */
  rejectsEvent?: readonly string[];
  /** A repeated event counts once inside this time and again after it. */
  forgetsAfterHours?: number;
}

/** A batch of the wire holds at most 650 events and 262,144 bytes (Q41.1584, 5). */
const MAX_EVENTS = 650;
const MAX_BYTES = 262_144;

const paths: Record<string, PathRule> = {
  'GET /crm/list/': { advertiser_id: need('id') },
  'GET /offline/get/': { advertiser_id: need('id') },
  'POST /crm/create/': { advertiser_id: need('id'), name: need('text') },
  'POST /event/track/': {
    event_source: need({ one: ['crm', 'offline'] }),
    event_source_id: need('id'),
    data: need({
      // The wire sends an empty list when it has left every result out.
      min: 0,
      max: MAX_EVENTS,
      list: {
        object: {
          event: need('text'),
          event_time: need({ int: [0, 4_102_444_800] }),
          event_id: need('text'),
          user: may({ object: { email: may('text'), phone: may('text') } }),
          properties: may({
            object: { currency: need('text'), value: need('number') },
          }),
          lead: may({
            object: {
              lead_id: need('id'),
              lead_event_source: need({ one: ['crm'] }),
            },
          }),
        },
      },
    }),
  },
};

/** The kind of a result by the event's name, per source. */
const KINDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  crm: { qualified: 'qualified', won: 'won', lost: 'lost' },
  offline: { Purchase: 'won' },
};

interface Event {
  event: string;
  event_time: number;
  event_id: string;
  user?: { email?: string; phone?: string };
  properties?: { currency: string; value: number };
  lead?: { lead_id: string };
}

/** Fails on a text that looks like an e-mail address or a phone number, wherever it stands. */
function onlyHashes(value: Json, where: string): void {
  if (typeof value === 'string') {
    const digits = value.replace(/\D/g, '').length;
    const phone = /^[+(]?[\d ().-]+$/.test(value) && digits >= 7 && digits <= 15;
    if (value.includes('@') || phone || /\+\d{7}/.test(value)) {
      fail(where, 'a plain e-mail address or phone number');
    }
  } else if (value !== null && typeof value === 'object') {
    for (const [name, entry] of Object.entries(value)) {
      onlyHashes(entry as Json, `${where}.${name}`);
    }
  }
}

function resultOf(source: string, event: Event): Json {
  const where = `event ${event.event_id}`;
  const kind = KINDS[source]![event.event] ?? fail(where, `${event.event} from ${source}`);
  const { email = null, phone = null } = event.user ?? {};
  for (const hash of [email, phone]) {
    if (hash !== null && !/^[0-9a-f]{64}$/.test(hash)) fail(where, 'an identifier not hashed');
  }
  if (source === 'crm' && !event.lead) fail(where, 'a CRM event without its lead');
  if (source === 'offline' && email === null && phone === null) fail(where, 'nobody to match');
  const money = event.properties;
  let valueMinor: number | null = null;
  if (money) {
    if (!/^[A-Z]{3}$/.test(money.currency)) fail(where, `the currency ${money.currency}`);
    const format = new Intl.NumberFormat('en', {
      style: 'currency',
      currency: money.currency,
    });
    valueMinor = Math.round(money.value * 10 ** format.resolvedOptions().maximumFractionDigits!);
  }
  return {
    key: event.event_id,
    kind,
    at: new Date(event.event_time * 1000).toISOString(),
    valueMinor,
    currency: money?.currency ?? null,
    clickIds: {},
    platformLeadId: event.lead?.lead_id ?? null,
    email,
    phone,
    consent: event.user ? 'granted' : 'unknown',
  };
}

export function resultsPart(traits: ResultTraits = {}): SpeakerPart {
  /** `<set> <event> <id>` -> when it was last counted: TikTok's key against doubles. */
  const counted = new Map<string, number>();
  const counts = { events: 0 };
  const forgets = (traits.forgetsAfterHours ?? 48) * 3_600_000;

  function hears(asked: Asked, world: SpeakerWorld): Heard {
    const { path, fields } = asked;
    const track = path === '/event/track/';
    const accountId = track ? null : (fields.advertiser_id as string);
    if (accountId !== null && !world.account(accountId)) {
      fail(`account ${accountId}`, 'does not exist');
    }
    const heard = (operation: string, input: Json, objectIds: string[] = []): Heard => ({
      operation,
      accountId,
      managerId: null,
      asPage: null,
      objectIds,
      input,
    });
    if (path === '/crm/list/') return heard('listConversions', { cursor: null });
    if (path === '/offline/get/') return heard('listConversions', { cursor: 'offline' });
    if (path === '/crm/create/') {
      // An event set of CRM events takes both kinds.
      return heard('createConversion', { name: fields.name!, kind: 'won' });
    }
    if (asked.bytes > MAX_BYTES) fail(path, `more than ${MAX_BYTES} bytes`);
    onlyHashes(fields as Json, path);
    const source = fields.event_source as string;
    const set = fields.event_source_id as string;
    const results = (fields.data as unknown as Event[]).map((event) => resultOf(source, event));
    return heard('sendResults', { conversionId: `${source}:${set}`, results }, [set]);
  }

  /** The platform's ids of one kind of set, without the wire's prefix. */
  const setsOf = (heard: Heard, value: Json) => {
    const prefix = (heard.input as { cursor: string | null }).cursor ?? 'crm';
    const { items, nextCursor } = value as {
      items: { id: string; name: string }[];
      nextCursor: string | null;
    };
    if (nextCursor !== null && nextCursor !== 'offline') {
      throw new Error('TikTok gives every event set at once');
    }
    return items
      .filter((set) => set.id.startsWith(`${prefix}:`))
      .map((set) => ({ id: set.id.slice(prefix.length + 1), name: set.name }));
  };

  function sayResults(heard: Heard, value: Json, world: SpeakerWorld) {
    const { conversionId, results } = heard.input as unknown as {
      conversionId: string;
      results: { key: string; kind: string }[];
    };
    const answer = (code: number, message: string): WireResponse => {
      const request_id = world.now().replace(/\D/g, '').padEnd(32, '0').slice(0, 32);
      return {
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: new TextEncoder().encode(JSON.stringify({ code, message, request_id, data: {} })),
      };
    };
    // What the platform answers with a code of TikTok; the wire's own codes are not TikTok's.
    const said = (value as { error: { code: string } | null }[])
      .map((one) => one.error?.code ?? '')
      .find((code) => /^\d+$/.test(code));
    const rejected = results.filter((r) => traits.rejectsEvent?.includes(r.key));
    let code = Number(said ?? 0);
    if (rejected.length > 0) code = traits.partlyRejected ? 20001 : 40002;
    else if (traits.partlyRejected && results.length > 0) code = 20001;
    if (code !== 0 && code !== 20001) return answer(code, 'The events were not accepted');
    const now = Date.parse(world.now());
    for (const result of results) {
      if (rejected.includes(result)) continue;
      const key = `${conversionId} ${result.kind} ${result.key}`;
      const before = counted.get(key);
      if (before !== undefined && now - before < forgets) continue;
      counted.set(key, now);
      counts.events += 1;
    }
    return code === 0 ? { data: {} } : answer(code, 'Partially successful.');
  }

  return {
    operations: ['listConversions', 'createConversion', 'sendResults'],
    paths,
    hears,
    says: {
      listConversions: (heard, value): { data: Json } => {
        const sets = setsOf(heard, value);
        if ((heard.input as { cursor: string | null }).cursor === null) {
          const rows = sets.map(({ id, name }) => ({
            event_set_id: id,
            name,
            create_time: '2026-10-06T08:42:36Z',
          }));
          // TikTok says null for none.
          return { data: { crm_event_sets: rows.length ? rows : null } };
        }
        const rows = sets.map(({ id, name }) => ({
          name,
          advertiser_id: heard.accountId,
          update_time: '2026-11-08T06:50:37Z',
          create_time: '2026-11-06T08:42:36Z',
          event_set_id: id,
          auto_tracking: true,
          description: '',
        }));
        return { data: { event_set_list: rows } };
      },
      createConversion: (heard, value, world) => {
        const { id } = value as { id: string };
        const { name } = heard.input as { name: string };
        const create_time = world.now().replace('.000Z', 'Z');
        return {
          data: { event_set_id: id.replace(/^crm:/, ''), name, create_time },
        };
      },
      sendResults: sayResults,
    },
    unheard: {
      createConversion: { kind: 'an event set has no kind' },
      'createConversion/build.json': {
        name: 'the wire sends the name without outer spaces',
      },
      sendResults: {
        'results.at': 'TikTok takes whole seconds',
        'results.email': 'hashed: the speaker hears the hash as it is',
        'results.phone': 'hashed: the speaker hears the hash as it is',
        'results.consent': 'not sent: without consent no identifier is',
      },
      'sendResults/build-crm.json': {
        'results.currency': 'not sent without a value',
      },
      'sendResults/build-currencies.json': {
        'results.valueMinor': 'the wire sends no value in a currency TikTok does not take',
        'results.currency': 'as the value',
      },
      'sendResults/build-offline.json': {
        'results.platformLeadId': 'an offline event set takes no lead id',
        'results.currency': 'not sent without a value',
      },
      'sendResults/build-left-out.json': {
        results: 'the wire leaves out what TikTok refuses',
      },
      'sendResults/build-none-left.json': {
        results: 'the wire leaves out what TikTok refuses',
      },
    },
    seen: () => counts,
  };
}
