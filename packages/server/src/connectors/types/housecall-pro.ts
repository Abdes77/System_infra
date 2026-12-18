// The `housecall_pro` connector (autobuild/SPEC.md Q37.71; docs/design/part-37.md M2): Housecall
// Pro's public REST API on the fixed host api.housecallpro.com, authorized by an API key (the
// secret `apiKey`, sent as `authorization: Token {{secret:apiKey}}`; the gate fills it in). It has
// no settings. Its operations are the calls the Housecall Pro adapter
// (`integrations/adapters/housecall-pro.ts`) makes: customer search, create and update, lead
// create and search, and the company call that tests a connection.
//
// Ported from the owner's repository (https://github.com/Abdes77/customer-support branch
// claude/autobuild, `packages/integrations/src/connectors/housecall-pro.ts`, owner's own code, see
// THIRD_PARTY.md): the endpoints, `CUSTOMER_FIELDS` and the address fields, the customer body
// (`addresses[]`, `notifications_enabled: false` on a create only: an update takes no addresses),
// the lead body and the lead list newest first. The source checked them on 2026-11-12 against
// Housecall Pro's OpenAPI file; none was checked again here. Not ported: the zod credential
// and config schemas (a connection's sealed secrets hold the key), report and transcript notes.

import type { Json, JsonObject } from '@erp/config';
import type { EgressResponse } from '@erp/egress';
import { ConnectorInputError, type ConnectorOperation, defineConnector } from '../registry.ts';

export const HOUSECALL_PRO_HOST = 'api.housecallpro.com';
const API = `https://${HOUSECALL_PRO_HOST}`;

/** A Housecall Pro id (`cus_…`, `lea_…`, `adr_…`): letters, digits, `_` and `-`. */
const HCP_ID = /^[A-Za-z0-9_-]{1,100}$/;
const HCP_ID_PATTERN = '[A-Za-z0-9_-]{1,100}';

/** The customer fields of a write (the source's `CUSTOMER_FIELDS`), sent at the top level. */
export const HOUSECALL_CUSTOMER_FIELDS = [
  'first_name',
  'last_name',
  'email',
  'mobile_number',
  'home_number',
  'work_number',
  'company',
] as const;
/** The address fields of a customer create (`CustomerCreate.addresses[]`). */
export const HOUSECALL_ADDRESS_FIELDS = [
  'street',
  'street_line_2',
  'city',
  'state',
  'zip',
  'country',
] as const;
const CUSTOMER = new Set<string>(HOUSECALL_CUSTOMER_FIELDS);
const ADDRESS = new Set<string>(HOUSECALL_ADDRESS_FIELDS);

const MAX_VALUE = 10_000;
const MAX_NOTE = 60_000;
const MAX_FIELDS = 200;
const MAX_TAGS = 50;
const MAX_TAG_LENGTH = 100;
/** Most customers or leads a search read keeps. */
const MAX_HITS = 10;

/**
 * The wait for one call. One push makes at most `maxCalls` calls (a lead's: two customer
 * searches, the customer update or create, the recovery search and the lead create = 5), so
 * `5 × 3,000 ms = 15 s`; a customer makes at most four. The company call is made alone.
 */
export const HOUSECALL_PRO_TIMEOUT_MS = { calls: 3_000, company: 5_000 } as const;

const L = (key: string) => `connectors:housecall_pro.${key}`;

/** The JSON body of an answer; an empty object when it is not a JSON object. */
function answerOf(res: EgressResponse): Record<string, unknown> {
  try {
    const parsed = JSON.parse(Buffer.from(res.body).toString('utf8')) as unknown;
    return objectAt(parsed);
  } catch {
    return {};
  }
}

const objectAt = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const idText = (value: unknown): string | null =>
  typeof value === 'string' && HCP_ID.test(value) ? value : null;

/** An email or a phone number of an answer, bounded; null when it holds none. */
const addressText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' && value.length <= 254 ? value : null;

/** `{ id }` of a create, an update or the company call; `{}` when the answer holds none. */
function readId(res: EgressResponse): Record<string, Json> {
  const id = idText(answerOf(res).id);
  return id === null ? {} : { id };
}

/** `{ id, addressId? }` of a customer create or update: the id of its first address too. */
function readCustomer(res: EgressResponse): Record<string, Json> {
  const answer = answerOf(res);
  const id = idText(answer.id);
  if (id === null) return {};
  const addresses = Array.isArray(answer.addresses) ? answer.addresses : [];
  const addressId = idText(objectAt(addresses[0]).id);
  return addressId === null ? { id } : { id, addressId };
}

/**
 * `{ total, customers }` of a customer search: for each hit its id, its email, its numbers and
 * the id of its first address, nothing else, so the adapter can check for an exact match (`q`
 * also matches names and addresses).
 */
function readCustomers(res: EgressResponse): Record<string, Json> {
  const answer = answerOf(res);
  const list = Array.isArray(answer.customers) ? answer.customers : [];
  const customers: Json[] = [];
  for (const item of list.slice(0, MAX_HITS)) {
    const customer = objectAt(item);
    const id = idText(customer.id);
    if (id === null) continue;
    const numbers = [customer.mobile_number, customer.home_number, customer.work_number]
      .map(addressText)
      .filter((n): n is string => n !== null);
    const addresses = Array.isArray(customer.addresses) ? customer.addresses : [];
    customers.push({
      id,
      email: addressText(customer.email),
      numbers,
      addressId: idText(objectAt(addresses[0]).id),
    });
  }
  return { total: customers.length, customers };
}

/**
 * `{ total, leads }` of a lead search, newest first as asked: for each open lead its id and the
 * time it was created (milliseconds since the epoch; null when the answer names none). A lead
 * whose `status` is not `open` is left out, so a closed one is never adopted.
 */
function readLeads(res: EgressResponse): Record<string, Json> {
  const answer = answerOf(res);
  const list = Array.isArray(answer.leads) ? answer.leads : [];
  const leads: Json[] = [];
  for (const item of list.slice(0, MAX_HITS)) {
    const lead = objectAt(item);
    const id = idText(lead.id);
    const status = lead.status;
    if (id === null || !(status === undefined || status === null || status === 'open')) continue;
    const at = typeof lead.created_at === 'string' ? Date.parse(lead.created_at) : Number.NaN;
    leads.push({ id, at: Number.isFinite(at) ? at : null });
  }
  return { total: leads.length, leads };
}

function idOf(input: JsonObject, name = 'id'): string {
  const id = input[name];
  if (typeof id !== 'string' || !HCP_ID.test(id)) throw new ConnectorInputError('invalid_id', name);
  return id;
}

function optionalIdOf(input: JsonObject, name: string): string | undefined {
  return input[name] === undefined ? undefined : idOf(input, name);
}

function textOf(input: JsonObject, name: string, max = MAX_VALUE): string {
  const value = input[name];
  if (typeof value !== 'string' || value.trim() === '' || value.length > max) {
    throw new ConnectorInputError('invalid_value', name);
  }
  return value;
}

const scalarText = (value: unknown): string | null =>
  typeof value === 'string'
    ? value
    : typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : typeof value === 'boolean'
        ? String(value)
        : null;

/**
 * The customer body of the mapped `fields` (a JSON object): the customer fields at the top level
 * and, on a create, the address fields as one `addresses` entry; any other name is left out, as
 * the source does. A blank value is left out.
 */
function customerBodyOf(input: JsonObject, withAddress: boolean): Record<string, Json> {
  const raw = input.fields;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ConnectorInputError('invalid_fields', 'fields');
  }
  const entries = Object.entries(raw);
  if (entries.length > MAX_FIELDS) throw new ConnectorInputError('invalid_fields', 'fields');
  const body: Record<string, Json> = {};
  const address: Record<string, Json> = {};
  for (const [name, value] of entries) {
    const known = CUSTOMER.has(name) || ADDRESS.has(name);
    if (!known) continue;
    const text = scalarText(value);
    if (text === null || text.length > MAX_VALUE) {
      throw new ConnectorInputError('invalid_value', `fields.${name}`);
    }
    if (text.trim() === '') continue;
    if (CUSTOMER.has(name)) body[name] = text;
    else address[name] = text;
  }
  if (withAddress && Object.keys(address).length > 0) body.addresses = [address];
  return body;
}

/** `tags` as the array Housecall Pro takes, from text separated by commas. */
function tagsOf(input: JsonObject): string[] {
  if (input.tags === undefined) return [];
  const tags = textOf(input, 'tags')
    .split(',')
    .map((tag) => tag.trim())
    .filter((tag) => tag !== '');
  if (tags.length > MAX_TAGS || tags.some((tag) => tag.length > MAX_TAG_LENGTH)) {
    throw new ConnectorInputError('invalid_value', 'tags');
  }
  return tags;
}

const HEADERS = {
  authorization: 'Token {{secret:apiKey}}',
  'content-type': 'application/json',
} as const;
const READ_HEADERS = { authorization: HEADERS.authorization } as const;

const policy = { timeoutMs: HOUSECALL_PRO_TIMEOUT_MS.calls };

const ID_OUTPUT = [{ name: 'id', type: 'text' as const, labelKey: L('outputs.id') }];
const SEARCH_OUTPUT = [{ name: 'total', type: 'number' as const, labelKey: L('outputs.total') }];

const fieldsInput = (op: string): ConnectorOperation['input'][number] => ({
  name: 'fields',
  type: 'json',
  labelKey: L(`operations.${op}.fields`),
  required: true,
});
const idInput = (
  op: string,
  name: string,
  required = true,
): ConnectorOperation['input'][number] => ({
  name,
  type: 'text',
  labelKey: L(`operations.${op}.${name}`),
  required,
  max: 100,
  pattern: HCP_ID_PATTERN,
});

export const housecallPro = defineConnector({
  key: 'housecall_pro',
  feature: 'integrations.housecall_pro',
  nameKey: L('name'),
  hosts: { fixed: [HOUSECALL_PRO_HOST] },
  settings: [],
  secrets: [{ name: 'apiKey', labelKey: L('secrets.apiKey') }],
  operations: [
    {
      key: 'search_customers',
      labelKey: L('operations.search_customers.label'),
      input: [
        {
          name: 'value',
          type: 'text',
          labelKey: L('operations.search_customers.value'),
          required: true,
          max: 254,
        },
      ],
      output: SEARCH_OUTPUT,
      build(_conn, input) {
        // `q` searches names, emails, numbers and addresses: the adapter checks every hit.
        const value = textOf(input, 'value', 254);
        return {
          method: 'GET',
          url: `${API}/customers?q=${encodeURIComponent(value)}&page_size=10`,
          headers: { ...READ_HEADERS },
          policy,
        };
      },
      read: readCustomers,
    },
    {
      key: 'create_customer',
      labelKey: L('operations.create_customer.label'),
      input: [fieldsInput('create_customer')],
      output: ID_OUTPUT,
      build(_conn, input) {
        return {
          method: 'POST',
          url: `${API}/customers`,
          headers: { ...HEADERS },
          // The customer is not opted into Housecall Pro's own texts and emails.
          body: JSON.stringify({ ...customerBodyOf(input, true), notifications_enabled: false }),
          policy,
        };
      },
      read: readCustomer,
    },
    {
      key: 'update_customer',
      labelKey: L('operations.update_customer.label'),
      input: [idInput('update_customer', 'id'), fieldsInput('update_customer')],
      output: ID_OUTPUT,
      build(_conn, input) {
        const id = idOf(input);
        return {
          method: 'PUT',
          url: `${API}/customers/${encodeURIComponent(id)}`,
          headers: { ...HEADERS },
          // `CustomerUpdate` takes no addresses.
          body: JSON.stringify(customerBodyOf(input, false)),
          policy,
        };
      },
      read: readCustomer,
    },
    {
      key: 'create_lead',
      labelKey: L('operations.create_lead.label'),
      input: [
        idInput('create_lead', 'customerId'),
        idInput('create_lead', 'addressId', false),
        {
          name: 'leadSource',
          type: 'text',
          labelKey: L('operations.create_lead.leadSource'),
          max: MAX_VALUE,
        },
        {
          name: 'tags',
          type: 'text',
          labelKey: L('operations.create_lead.tags'),
          max: MAX_VALUE,
        },
        {
          name: 'note',
          type: 'text',
          labelKey: L('operations.create_lead.note'),
          max: MAX_NOTE,
        },
      ],
      output: ID_OUTPUT,
      build(_conn, input) {
        const addressId = optionalIdOf(input, 'addressId');
        const tags = tagsOf(input);
        return {
          method: 'POST',
          url: `${API}/leads`,
          headers: { ...HEADERS },
          body: JSON.stringify({
            customer_id: idOf(input, 'customerId'),
            ...(addressId === undefined ? {} : { address_id: addressId }),
            ...(input.leadSource === undefined ? {} : { lead_source: textOf(input, 'leadSource') }),
            ...(tags.length > 0 ? { tags } : {}),
            ...(input.note === undefined ? {} : { note: textOf(input, 'note', MAX_NOTE) }),
          }),
          policy,
        };
      },
      read: readId,
    },
    {
      key: 'search_leads',
      labelKey: L('operations.search_leads.label'),
      input: [idInput('search_leads', 'customerId')],
      output: SEARCH_OUTPUT,
      build(_conn, input) {
        // Newest first: the lead a lost create made is the first open one.
        const query = `customer_id=${encodeURIComponent(idOf(input, 'customerId'))}&sort_by=created_at&sort_direction=desc`;
        return {
          method: 'GET',
          url: `${API}/leads?${query}`,
          headers: { ...READ_HEADERS },
          policy,
        };
      },
      read: readLeads,
    },
    {
      key: 'company',
      labelKey: L('operations.company.label'),
      input: [],
      output: ID_OUTPUT,
      build() {
        return {
          method: 'GET',
          url: `${API}/company`,
          headers: { ...READ_HEADERS },
          policy: { timeoutMs: HOUSECALL_PRO_TIMEOUT_MS.company },
        };
      },
      // The company id; nothing else of the company is kept.
      read: readId,
    },
  ],
  test: { operation: 'company', input: {}, ok: (status) => status >= 200 && status < 300 },
});
