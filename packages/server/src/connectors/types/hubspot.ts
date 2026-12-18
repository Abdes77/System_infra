// The `hubspot` connector (autobuild/SPEC.md Q37.71; docs/design/part-37.md M2): HubSpot's CRM
// API v3 on the fixed host api.hubapi.com, authorized by a private app token (the secret `token`,
// sent as `authorization: Bearer {{secret:token}}`; the gate fills it in). Its operations are the
// calls the HubSpot adapter (`integrations/adapters/hubspot.ts`) makes: search, create and update
// of contacts and deals, and the account call that tests a connection.
//
// Ported from the owner's repository (https://github.com/Abdes77/customer-support branch
// claude/autobuild, `packages/integrations/src/connectors/hubspot.ts`, owner's own code, see
// THIRD_PARTY.md): the endpoints, the search body (one `EQ` filter, limit 1) and the
// `{ properties }` body of a write. The source read the contact create and update from HubSpot's
// developer documentation on 2026-11-12 and wrote the search and account-info endpoints from
// memory; none was checked again here. Not ported: OAuth and token refresh (track TOAU), notes,
// record links and the zod credential and config schemas (a connection's settings and sealed
// secrets hold them). Deals are new code: the source has none.

import type { Json, JsonObject } from '@erp/config';
import type { EgressResponse } from '@erp/egress';
import { ConnectorInputError, type ConnectorOperation, defineConnector } from '../registry.ts';

export const HUBSPOT_HOST = 'api.hubapi.com';
const API = `https://${HUBSPOT_HOST}`;

/** A HubSpot property name, as the API names them (`email`, `hs_lead_status`). */
export const HUBSPOT_PROPERTY = '^[a-z][a-z0-9_]{0,99}$';
const PROPERTY = new RegExp(HUBSPOT_PROPERTY);
/** A HubSpot object id: digits only, so it can never step out of its path segment. */
const OBJECT_ID = /^[0-9]{1,30}$/;
/** Longest value one property or one search carries (the mapping's `MAX_FIELD_LENGTH`). */
const MAX_VALUE = 10_000;
/** Most properties one write sends. */
const MAX_PROPERTIES = 200;

/**
 * The wait for one call. One push makes at most `maxCalls` calls (the adapter's objects), and
 * `maxCalls × timeout ≤ 15 s`: contacts make up to six calls, deals up to three.
 */
export const HUBSPOT_TIMEOUT_MS = { contacts: 2_500, deals: 5_000, account: 5_000 } as const;

const L = (key: string) => `connectors:hubspot.${key}`;

/** The JSON body of an answer; an empty object when it is not a JSON object. */
function answerOf(res: EgressResponse): Record<string, unknown> {
  try {
    const parsed = JSON.parse(Buffer.from(res.body).toString('utf8')) as unknown;
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** An id of an answer as text, when it is a HubSpot object id. */
function idText(value: unknown): string | null {
  const text = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  return typeof text === 'string' && OBJECT_ID.test(text) ? text : null;
}

/** `{ id }` of a create, an update or the account call; `{}` when the answer holds none. */
function readId(field: 'id' | 'portalId') {
  return (res: EgressResponse): Record<string, Json> => {
    const id = idText(answerOf(res)[field]);
    return id === null ? {} : { id };
  };
}

/** `{ total, ids }` of a search: only ids, never a property of the vendor's objects. */
function readSearch(res: EgressResponse): Record<string, Json> {
  const answer = answerOf(res);
  const results = Array.isArray(answer.results) ? answer.results : [];
  const ids = results
    .map((r) => (r !== null && typeof r === 'object' ? idText((r as { id?: unknown }).id) : null))
    .filter((id): id is string => id !== null);
  const total =
    typeof answer.total === 'number' && Number.isSafeInteger(answer.total) && answer.total >= 0
      ? answer.total
      : ids.length;
  return { total, ids };
}

function idOf(input: JsonObject): string {
  const id = input.id;
  if (typeof id !== 'string' || !OBJECT_ID.test(id))
    throw new ConnectorInputError('invalid_id', 'id');
  return id;
}

function propertyOf(input: JsonObject): string {
  const name = input.property;
  if (typeof name !== 'string' || !PROPERTY.test(name)) {
    throw new ConnectorInputError('invalid_property', 'property');
  }
  return name;
}

function searchValueOf(input: JsonObject): string {
  const value = input.value;
  if (typeof value !== 'string' || value.trim() === '' || value.length > MAX_VALUE) {
    throw new ConnectorInputError('invalid_value', 'value');
  }
  return value;
}

/**
 * The `properties` of a write: an object of HubSpot property names whose values are text, a
 * finite number or a boolean, sent as text (HubSpot's properties are strings).
 */
function propertiesOf(input: JsonObject): Record<string, string> {
  const raw = input.properties;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ConnectorInputError('invalid_properties', 'properties');
  }
  const entries = Object.entries(raw);
  if (entries.length > MAX_PROPERTIES) {
    throw new ConnectorInputError('invalid_properties', 'properties');
  }
  const out: [string, string][] = [];
  for (const [name, value] of entries) {
    if (!PROPERTY.test(name))
      throw new ConnectorInputError('invalid_property', `properties.${name}`);
    const text =
      typeof value === 'string'
        ? value
        : (typeof value === 'number' && Number.isFinite(value)) || typeof value === 'boolean'
          ? String(value)
          : null;
    if (text === null || text.length > MAX_VALUE) {
      throw new ConnectorInputError('invalid_value', `properties.${name}`);
    }
    out.push([name, text]);
  }
  // `fromEntries` defines own properties, so a name can never reach a prototype.
  return Object.fromEntries(out);
}

const HEADERS = {
  authorization: 'Bearer {{secret:token}}',
  'content-type': 'application/json',
} as const;

const ID_OUTPUT = [{ name: 'id', type: 'text' as const, labelKey: L('outputs.id') }];
const SEARCH_OUTPUT = [{ name: 'total', type: 'number' as const, labelKey: L('outputs.total') }];

const propertiesInput = (op: string) => ({
  name: 'properties',
  type: 'json' as const,
  labelKey: L(`operations.${op}.properties`),
  required: true,
});
const idInput = (op: string) => ({
  name: 'id',
  type: 'text' as const,
  labelKey: L(`operations.${op}.id`),
  required: true,
  max: 30,
  pattern: '[0-9]{1,30}',
});

/** Search, create and update of one kind of HubSpot object. */
function objectOperations(
  kind: 'contacts' | 'deals',
  search: { key: string; property: (input: JsonObject) => string; byChoice: boolean },
  create: string,
  update: string,
): ConnectorOperation[] {
  const timeoutMs = HUBSPOT_TIMEOUT_MS[kind];
  const base = `${API}/crm/v3/objects/${kind}`;
  return [
    {
      key: search.key,
      labelKey: L(`operations.${search.key}.label`),
      input: [
        search.byChoice
          ? {
              name: 'property',
              type: 'choice',
              labelKey: L(`operations.${search.key}.property`),
              required: true,
              options: ['email', 'phone'],
            }
          : {
              name: 'property',
              type: 'text',
              labelKey: L(`operations.${search.key}.property`),
              required: true,
              max: 100,
              pattern: '[a-z][a-z0-9_]{0,99}',
            },
        {
          name: 'value',
          type: 'text',
          labelKey: L(`operations.${search.key}.value`),
          required: true,
          max: MAX_VALUE,
        },
      ],
      output: SEARCH_OUTPUT,
      build(_conn, input) {
        const propertyName = search.property(input);
        const value = searchValueOf(input);
        return {
          method: 'POST',
          url: `${base}/search`,
          headers: { ...HEADERS },
          body: JSON.stringify({
            filterGroups: [{ filters: [{ propertyName, operator: 'EQ', value }] }],
            properties: [propertyName],
            limit: 1,
          }),
          policy: { timeoutMs },
        };
      },
      read: readSearch,
    },
    {
      key: create,
      labelKey: L(`operations.${create}.label`),
      input: [propertiesInput(create)],
      output: ID_OUTPUT,
      build(_conn, input) {
        return {
          method: 'POST',
          url: base,
          headers: { ...HEADERS },
          body: JSON.stringify({ properties: propertiesOf(input) }),
          policy: { timeoutMs },
        };
      },
      read: readId('id'),
    },
    {
      key: update,
      labelKey: L(`operations.${update}.label`),
      input: [idInput(update), propertiesInput(update)],
      output: ID_OUTPUT,
      build(_conn, input) {
        const id = idOf(input);
        return {
          method: 'PATCH',
          url: `${base}/${encodeURIComponent(id)}`,
          headers: { ...HEADERS },
          body: JSON.stringify({ properties: propertiesOf(input) }),
          policy: { timeoutMs },
        };
      },
      read: readId('id'),
    },
  ];
}

/** `email` or `phone`: the two properties a contact is searched by. */
function contactProperty(input: JsonObject): string {
  const name = input.property;
  if (name !== 'email' && name !== 'phone') {
    throw new ConnectorInputError('invalid_property', 'property');
  }
  return name;
}

export const hubspot = defineConnector({
  key: 'hubspot',
  feature: 'integrations.hubspot',
  nameKey: L('name'),
  hosts: { fixed: [HUBSPOT_HOST] },
  settings: [
    {
      name: 'portalId',
      type: 'text',
      labelKey: L('settings.portalId'),
      max: 20,
      pattern: '[0-9]{1,20}',
    },
  ],
  secrets: [{ name: 'token', labelKey: L('secrets.token') }],
  operations: [
    ...objectOperations(
      'contacts',
      { key: 'search_contacts', property: contactProperty, byChoice: true },
      'create_contact',
      'update_contact',
    ),
    ...objectOperations(
      'deals',
      { key: 'search_deals', property: propertyOf, byChoice: false },
      'create_deal',
      'update_deal',
    ),
    {
      key: 'account',
      labelKey: L('operations.account.label'),
      input: [],
      output: ID_OUTPUT,
      build() {
        return {
          method: 'GET',
          url: `${API}/account-info/v3/details`,
          headers: { authorization: HEADERS.authorization },
          policy: { timeoutMs: HUBSPOT_TIMEOUT_MS.account },
        };
      },
      // The account (portal) id; nothing else of the account is kept.
      read: readId('portalId'),
    },
  ],
  test: { operation: 'account', input: {}, ok: (status) => status >= 200 && status < 300 },
});
