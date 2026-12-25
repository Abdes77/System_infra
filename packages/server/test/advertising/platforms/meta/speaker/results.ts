// Datasets and what became of the people an ad brought. Written from
// docs/research/advertising-wire-meta.md, sections `listConversions`, `createConversion` and
// `sendResults`. E-mail and phone are heard as the hashes the request holds; anything else throws.
import type { WireError } from '@erp/ads-wire-meta';
import { cannotSay, jsonAnswer, pageAnswer } from './answer.ts';
import { made } from './creates.ts';
import { errorAnswer } from './errors.ts';
import type { Sayer, Understood } from './look.ts';
import { checkFields, cursorOf, understood } from './reads.ts';
import {
  accountOf,
  entriesOf,
  idOf,
  meaningOf,
  members,
  objectOf,
  type Parts,
  refuse,
  textOf,
} from './request.ts';
import type { Json } from './types.ts';

/** Meta takes no more events in one request. */
const MOST_EVENTS = 1000;
/** Decimals of ISO 4217, in which our minor units count. Only what the fixtures and cases use. */
const DECIMALS: Readonly<Record<string, number>> = {
  BHD: 3,
  CAD: 2,
  EUR: 2,
  JOD: 3,
  JPY: 0,
  PKR: 2,
  USD: 2,
};
/** With a lead id the name is a stage of the lead, without one a standard name or `won`. */
const LEAD_KINDS = { qualified: 'qualified', converted: 'won', lost: 'lost' } as const;
const OTHER_KINDS = { Lead: 'qualified', Purchase: 'won', won: 'won' } as const;
/** The name of our tool. It is not heard, so any other text there, such as a person's, must show here. */
const TOOL = 'ERP';

function hashOf(name: string, value: Json | undefined): string | null {
  if (value === undefined) return null;
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) {
    return refuse(`${name} is not hashed`);
  }
  return value;
}

/** `fb.<subdomain>.<milliseconds>.<fbclid>`, and what Meta's own library may add. */
function clickIdsOf(fbc: Json | undefined): Record<string, string> {
  if (fbc === undefined) return {};
  const form = /^fb\.\d\.\d{13}\.[\w-]+(\.[A-Za-z][\w-]{0,15})?$/;
  if (typeof fbc !== 'string' || !form.test(fbc)) return refuse(`fbc is ${JSON.stringify(fbc)}`);
  return { fbclid: fbc };
}

/** A value in whole units of its currency, as text or number, in our minor units. */
function moneyHeard(value: Json | undefined, currency: Json | undefined) {
  const code = textOf('currency', currency);
  const digits = Object.hasOwn(DECIMALS, code) ? DECIMALS[code] : undefined;
  if (digits === undefined) return refuse(`the currency ${code}`);
  const text = typeof value === 'number' ? String(value) : value;
  const [, whole, part = ''] =
    /^(\d+)(?:\.(\d+))?$/.exec(typeof text === 'string' ? text : '') ?? [];
  if (whole === undefined || part.length > digits) {
    return refuse(`value is ${JSON.stringify(value)} in ${code}`);
  }
  const valueMinor = Number(whole + part.padEnd(digits, '0'));
  if (!Number.isSafeInteger(valueMinor)) refuse(`a value of ${text}`);
  return { valueMinor, currency: code };
}

function eventHeard(entry: Json): Json {
  const event = objectOf('an event', entry, {
    required: ['event_name', 'event_time', 'event_id', 'action_source', 'user_data'],
    optional: ['custom_data'],
  });
  const user = objectOf('user_data', event.user_data, {
    optional: ['lead_id', 'em', 'ph', 'fbc'],
  });
  if (Object.keys(user).length === 0) refuse('user_data is empty');
  let platformLeadId: string | null = null;
  if (user.lead_id !== undefined) {
    const [, digits] = /^#(\d{15,17})$/.exec(String(user.lead_id)) ?? [];
    platformLeadId = digits ?? refuse(`lead_id is ${JSON.stringify(user.lead_id)}`);
  }
  const ofLead = platformLeadId !== null;
  const kind = meaningOf<string>('event_name', event.event_name, ofLead ? LEAD_KINDS : OTHER_KINDS);
  const { event_time: time } = event;
  if (typeof time !== 'number' || !Number.isSafeInteger(time) || time <= 0) {
    refuse(`event_time is ${JSON.stringify(time)}`);
  }
  // `website` wants the address and the browser too, which the wire has not.
  const source = ofLead ? 'system_generated' : 'other';
  if (event.action_source !== source) refuse(`action_source is ${event.action_source}`);

  const custom = objectOf('custom_data', event.custom_data ?? {}, {
    required: ofLead ? ['event_source', 'lead_event_source'] : [],
    optional: ['value', 'currency'],
  });
  if (ofLead) {
    if (custom.event_source !== 'crm') refuse(`event_source is ${custom.event_source}`);
    if (custom.lead_event_source !== TOOL) refuse('lead_event_source is not the name of our tool');
  }
  const hasMoney = custom.value !== undefined || custom.currency !== undefined;
  if (event.event_name === 'Purchase' && !hasMoney) refuse('a Purchase without its value');
  // Meta takes it, but as an event of our own: the value would not count as a sale's.
  if (event.event_name === 'won' && hasMoney) refuse('a sale with a value that is no Purchase');
  return {
    key: textOf('event_id', event.event_id),
    kind,
    at: new Date((time as number) * 1000).toISOString(),
    ...(hasMoney
      ? moneyHeard(custom.value, custom.currency)
      : { valueMinor: null, currency: null }),
    clickIds: clickIdsOf(user.fbc),
    platformLeadId,
    email: hashOf('em', user.em),
    phone: hashOf('ph', user.ph),
  };
}

export function hearResults(parts: Parts): Understood | null {
  const [on = '', edge, ...more] = parts.path;
  const { method, body, query, headers } = parts;
  if (more.length > 0) return null;
  const accountId = edge === 'adspixels' ? accountOf(on) : null;
  if (accountId !== null) {
    members(headers.keys(), {});
    if (method === 'GET') {
      const cursor = cursorOf(parts, ['fields']);
      checkFields(parts, ['id', 'name']);
      return understood('listConversions', { cursor }, { accountId });
    }
    members(query.keys(), {});
    members(Object.keys(body ?? {}), { required: ['name'] });
    const name = textOf('name', body?.name);
    return understood('createConversion', { name }, { accountId });
  }
  if (edge !== 'events' || method !== 'POST' || body === null) return null;
  members(headers.keys(), {});
  members(query.keys(), {});
  members(Object.keys(body), { required: ['data'] });
  const conversionId = idOf(on);
  // The wire sends an empty list when it refused every result; no page says what Meta does with it.
  const data = Array.isArray(body.data) && body.data.length === 0 ? [] : null;
  const results = data ?? entriesOf('data', body.data).map(eventHeard);
  if (results.length > MOST_EVENTS) refuse(`${results.length} events`);
  return understood('sendResults', { conversionId, results }, { objectIds: [conversionId] });
}

/**
 * Meta answers one request as a whole: how many events it counted, or its error. It never refuses one
 * event alone. So of the results that were heard, all are taken, or all carry the one error, or the
 * count differs (`count_mismatch`, whose count only the message holds). Results that are not in the
 * request were refused by the wire itself, and Meta knows nothing of them.
 */
const sentResults: Sayer = (heard, value) => {
  const { results } = heard.input as unknown as { results: readonly { key: string }[] };
  const said = new Map(
    (value as unknown as { key: string; error: WireError | null }[]).map((one) => [one.key, one]),
  );
  const errors = results.map(({ key }) => {
    const one = said.get(key) ?? cannotSay(`nothing about the result ${key}`);
    return one.error;
  });
  const failed = errors.find((error) => error !== null);
  let counted = errors.length;
  if (failed) {
    if (errors.some((error) => error?.code !== failed.code)) {
      cannotSay('an error for some events of a request only');
    }
    if (failed.code !== 'count_mismatch')
      return errorAnswer(failed.code, heard, failed.retryAfterMs, failed.field);
    const [, count] = /counted (\d+) of/.exec(failed.message) ?? [];
    counted = Number(count ?? cannotSay(`the count in "${failed.message}"`));
  }
  return jsonAnswer({ events_received: counted, messages: [], fbtrace_id: 'Aspeaker' });
};

export const resultAnswers: Readonly<Record<string, Sayer>> = {
  listConversions(heard, value) {
    const { items, nextCursor } = value as unknown as {
      items: readonly { id: string; name: string }[];
      nextCursor: string | null;
    };
    const data = items.map(({ id, name }) => ({ id, name }));
    return pageAnswer(`act_${heard.accountId}/adspixels`, data, nextCursor);
  },
  createConversion: made,
  sendResults: sentResults,
};
