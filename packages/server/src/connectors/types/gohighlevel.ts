// The `gohighlevel` connector (autobuild/SPEC.md Q37.71; docs/design/part-37.md M2): HighLevel's
// API v2 on the fixed host services.leadconnectorhq.com, authorized by a private integration
// token (the secret `token`, sent as `authorization: Bearer {{secret:token}}`; the gate fills it
// in) for one location (sub-account, the setting `locationId`). Its operations are the calls the
// GoHighLevel adapter (`integrations/adapters/gohighlevel.ts`) makes: the contact upsert, create
// and update, the opportunity create, update and search, and the location call that tests a
// connection.
//
// Ported from the owner's repository (https://github.com/Abdes77/customer-support branch
// claude/autobuild, `packages/integrations/src/connectors/gohighlevel.ts`, owner's own code, see
// THIRD_PARTY.md): the endpoints, `STANDARD_FIELDS`, the contact body (standard fields at the top
// level, `customFields` by key, `locationId` on a create), the `version` header
// (`GHL_API_VERSION`), the choice of `/contacts/upsert` (matches on email and phone) or
// `/contacts/` (a contact with neither), the opportunity body and the opportunity search by
// `location_id`, `contact_id` and `pipeline_id`. The source read the contact endpoints from
// HighLevel's marketplace documentation on 2026-11-12 and wrote the base URL, `POST
// /opportunities/` and `GET /locations/{id}` from memory; none was checked again here. Not
// ported: OAuth and the single-use refresh token (track TOAU), notes, `leadTitle` and the zod
// credential and config schemas (a connection's settings and sealed secrets hold them). The
// opportunity update and the `status` filter of the search are new code.

import type { Json, JsonObject } from '@erp/config';
import type { EgressResponse } from '@erp/egress';
import { ConnectorInputError, type ConnectorOperation, defineConnector } from '../registry.ts';

export const GOHIGHLEVEL_HOST = 'services.leadconnectorhq.com';
const API = `https://${GOHIGHLEVEL_HOST}`;
/** The `version` header of every call (the source's `GHL_API_VERSION`). */
export const GHL_API_VERSION = 'v3';

/** A HighLevel id (location, contact, opportunity, pipeline, stage): letters, digits, `_`, `-`. */
const GHL_ID = /^[A-Za-z0-9_-]{1,64}$/;
const GHL_ID_PATTERN = '[A-Za-z0-9_-]{1,64}';
/** The custom field key a mapping may target after `customField.`. */
const CUSTOM_KEY = /^[A-Za-z0-9_]{1,64}$/;
/**
 * The contact fields that go at the top level of the request (the source's `STANDARD_FIELDS`).
 * A `tags` field (a comma-separated list) is sent as the array HighLevel takes.
 */
export const GHL_STANDARD_FIELDS = [
  'firstName',
  'lastName',
  'name',
  'email',
  'phone',
  'address1',
  'city',
  'state',
  'postalCode',
  'country',
  'companyName',
  'website',
  'source',
  'timezone',
] as const;
const STANDARD = new Set<string>(GHL_STANDARD_FIELDS);
/** The target prefix of a custom field in the mapped fields: `customField.<key>`. */
export const GHL_CUSTOM_PREFIX = 'customField.';
/** What a mapping may target as a custom field: `customField.<key>` (anchored, data not code). */
export const GHL_CUSTOM_TARGET = '^customField\\.[A-Za-z0-9_]{1,64}$';
/** The statuses of an opportunity. */
export const GHL_OPPORTUNITY_STATUSES = ['open', 'won', 'lost', 'abandoned'] as const;
const MAX_VALUE = 10_000;
const MAX_TAGS = 50;
const MAX_TAG_LENGTH = 100;
const MAX_FIELDS = 200;

/**
 * The wait for one call. One push makes at most four calls (an opportunity: its contact's
 * upsert, the update of a known id answered 404, the recovery search, the create), so
 * `4 × 3,750 ms = 15 s`; a contact makes two. The location call is made alone.
 */
export const GOHIGHLEVEL_TIMEOUT_MS = { calls: 3_750, location: 5_000 } as const;

const L = (key: string) => `connectors:gohighlevel.${key}`;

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

const objectAt = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const idText = (value: unknown): string | null =>
  typeof value === 'string' && GHL_ID.test(value) ? value : null;

/** `{ id }` of the object an answer holds under `key` (`contact`, `opportunity`, `location`). */
function readId(key: 'contact' | 'opportunity' | 'location') {
  return (res: EgressResponse): Record<string, Json> => {
    const answer = answerOf(res);
    const id = idText(objectAt(answer[key]).id);
    if (id === null) return {};
    // `new` of the contact upsert says whether it created the contact (a boolean, no vendor text).
    return typeof answer.new === 'boolean' && key === 'contact' ? { id, new: answer.new } : { id };
  };
}

/**
 * `{ total, ids }` of an opportunity search: only ids, never a field of the vendor's objects.
 * As the source's recovery does, an opportunity whose `status` is not `open` is left out (and
 * not counted) even though the query asks for open ones only: a closed opportunity is never
 * adopted should HighLevel ignore the filter.
 */
function readSearch(res: EgressResponse): Record<string, Json> {
  const answer = answerOf(res);
  const list = Array.isArray(answer.opportunities) ? answer.opportunities : [];
  const open = list.filter((o) => {
    const status = objectAt(o).status;
    return status === undefined || status === null || status === 'open';
  });
  const closed = list.length - open.length;
  const ids = open.map((o) => idText(objectAt(o).id)).filter((id): id is string => id !== null);
  const total = objectAt(answer.meta).total;
  return {
    total:
      typeof total === 'number' && Number.isSafeInteger(total) && total - closed >= ids.length
        ? total - closed
        : ids.length,
    ids,
  };
}

function idOf(input: JsonObject, name = 'id'): string {
  const id = input[name];
  if (typeof id !== 'string' || !GHL_ID.test(id)) throw new ConnectorInputError('invalid_id', name);
  return id;
}

/** A setting the call needs, as a HighLevel id; `settings_missing` when it is not set. */
function settingOf(settings: JsonObject, name: string): string {
  const value = settings[name];
  if (typeof value !== 'string' || !GHL_ID.test(value)) {
    throw new ConnectorInputError('settings_missing', `settings.${name}`);
  }
  return value;
}

const scalar = (value: unknown): string | number | boolean | null =>
  typeof value === 'string' || typeof value === 'boolean'
    ? value
    : typeof value === 'number' && Number.isFinite(value)
      ? value
      : null;

/**
 * The contact body of the mapped `fields` (a JSON object): the standard fields as text at the
 * top level, `customField.<key>` as `customFields: [{ key, field_value }]`, `tags` (comma
 * separated) as an array; any other name is left out, as the source does.
 */
function contactBodyOf(input: JsonObject): Record<string, Json> {
  const raw = input.fields;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ConnectorInputError('invalid_fields', 'fields');
  }
  const entries = Object.entries(raw);
  if (entries.length > MAX_FIELDS) throw new ConnectorInputError('invalid_fields', 'fields');
  const body: Record<string, Json> = {};
  const customFields: { key: string; field_value: string | number | boolean }[] = [];
  for (const [name, value] of entries) {
    const kept = scalar(value);
    if (kept === null || String(kept).length > MAX_VALUE) {
      throw new ConnectorInputError('invalid_value', `fields.${name}`);
    }
    if (STANDARD.has(name)) {
      body[name] = String(kept);
    } else if (name === 'tags') {
      const tags = String(kept)
        .split(',')
        .map((tag) => tag.trim())
        .filter((tag) => tag !== '');
      if (tags.length > MAX_TAGS || tags.some((tag) => tag.length > MAX_TAG_LENGTH)) {
        throw new ConnectorInputError('invalid_value', 'fields.tags');
      }
      if (tags.length > 0) body.tags = tags;
    } else if (name.startsWith(GHL_CUSTOM_PREFIX)) {
      const key = name.slice(GHL_CUSTOM_PREFIX.length);
      if (!CUSTOM_KEY.test(key))
        throw new ConnectorInputError('invalid_property', `fields.${name}`);
      customFields.push({ key, field_value: kept });
    }
  }
  if (customFields.length > 0) body.customFields = customFields;
  return body;
}

const HEADERS = {
  authorization: 'Bearer {{secret:token}}',
  'content-type': 'application/json',
  version: GHL_API_VERSION,
} as const;
const READ_HEADERS = { authorization: HEADERS.authorization, version: GHL_API_VERSION } as const;

const ID_OUTPUT = [{ name: 'id', type: 'text' as const, labelKey: L('outputs.id') }];
const policy = { timeoutMs: GOHIGHLEVEL_TIMEOUT_MS.calls };

const fieldsInput = (op: string) => ({
  name: 'fields',
  type: 'json' as const,
  labelKey: L(`operations.${op}.fields`),
  required: true,
});
const idInput = (op: string, name: string) => ({
  name,
  type: 'text' as const,
  labelKey: L(`operations.${op}.${name}`),
  required: true,
  max: 64,
  pattern: GHL_ID_PATTERN,
});

/** The opportunity fields of a write: `name`, `status` and `monetaryValue`, each when given. */
function opportunityFieldsOf(input: JsonObject): Record<string, Json> {
  const out: Record<string, Json> = {};
  const name = input.name;
  if (name !== undefined) {
    if (typeof name !== 'string' || name.trim() === '' || name.length > MAX_VALUE) {
      throw new ConnectorInputError('invalid_value', 'name');
    }
    out.name = name;
  }
  const status = input.status;
  if (status !== undefined) {
    if (
      typeof status !== 'string' ||
      !(GHL_OPPORTUNITY_STATUSES as readonly string[]).includes(status)
    ) {
      throw new ConnectorInputError('invalid_value', 'status');
    }
    out.status = status;
  }
  const value = input.monetaryValue;
  if (value !== undefined) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new ConnectorInputError('invalid_value', 'monetaryValue');
    }
    out.monetaryValue = value;
  }
  return out;
}

const opportunityInputs = (op: string): ConnectorOperation['input'] => [
  {
    name: 'name',
    type: 'text',
    labelKey: L(`operations.${op}.name`),
    max: MAX_VALUE,
  },
  {
    name: 'status',
    type: 'choice',
    labelKey: L(`operations.${op}.status`),
    options: [...GHL_OPPORTUNITY_STATUSES],
  },
  { name: 'monetaryValue', type: 'number', labelKey: L(`operations.${op}.monetaryValue`) },
];

export const gohighlevel = defineConnector({
  key: 'gohighlevel',
  feature: 'integrations.gohighlevel',
  nameKey: L('name'),
  hosts: { fixed: [GOHIGHLEVEL_HOST] },
  settings: [
    {
      name: 'locationId',
      type: 'text',
      labelKey: L('settings.locationId'),
      required: true,
      max: 64,
      pattern: GHL_ID_PATTERN,
    },
    {
      name: 'pipelineId',
      type: 'text',
      labelKey: L('settings.pipelineId'),
      max: 64,
      pattern: GHL_ID_PATTERN,
    },
    {
      name: 'pipelineStageId',
      type: 'text',
      labelKey: L('settings.pipelineStageId'),
      max: 64,
      pattern: GHL_ID_PATTERN,
    },
  ],
  secrets: [{ name: 'token', labelKey: L('secrets.token') }],
  operations: [
    {
      key: 'upsert_contact',
      labelKey: L('operations.upsert_contact.label'),
      input: [fieldsInput('upsert_contact')],
      output: [...ID_OUTPUT, { name: 'new', type: 'boolean', labelKey: L('outputs.new') }],
      build(conn, input) {
        return {
          method: 'POST',
          url: `${API}/contacts/upsert`,
          headers: { ...HEADERS },
          // The upsert matches on email and phone; `false` never makes a second contact for one
          // the location already has, whatever its duplicate setting says.
          body: JSON.stringify({
            ...contactBodyOf(input),
            locationId: settingOf(conn.settings, 'locationId'),
            createNewIfDuplicateAllowed: false,
          }),
          policy,
        };
      },
      read: readId('contact'),
    },
    {
      key: 'create_contact',
      labelKey: L('operations.create_contact.label'),
      input: [fieldsInput('create_contact')],
      output: ID_OUTPUT,
      build(conn, input) {
        return {
          method: 'POST',
          url: `${API}/contacts/`,
          headers: { ...HEADERS },
          body: JSON.stringify({
            ...contactBodyOf(input),
            locationId: settingOf(conn.settings, 'locationId'),
          }),
          policy,
        };
      },
      read: readId('contact'),
    },
    {
      key: 'update_contact',
      labelKey: L('operations.update_contact.label'),
      input: [idInput('update_contact', 'id'), fieldsInput('update_contact')],
      output: ID_OUTPUT,
      build(_conn, input) {
        const id = idOf(input);
        return {
          method: 'PUT',
          url: `${API}/contacts/${encodeURIComponent(id)}`,
          headers: { ...HEADERS },
          body: JSON.stringify(contactBodyOf(input)),
          policy,
        };
      },
      read: readId('contact'),
    },
    {
      key: 'create_opportunity',
      labelKey: L('operations.create_opportunity.label'),
      input: [
        idInput('create_opportunity', 'contactId'),
        ...opportunityInputs('create_opportunity'),
      ],
      output: ID_OUTPUT,
      build(conn, input) {
        const fields = opportunityFieldsOf(input);
        if (fields.name === undefined) throw new ConnectorInputError('invalid_value', 'name');
        return {
          method: 'POST',
          url: `${API}/opportunities/`,
          headers: { ...HEADERS },
          body: JSON.stringify({
            locationId: settingOf(conn.settings, 'locationId'),
            pipelineId: settingOf(conn.settings, 'pipelineId'),
            pipelineStageId: settingOf(conn.settings, 'pipelineStageId'),
            contactId: idOf(input, 'contactId'),
            status: 'open',
            ...fields,
          }),
          policy,
        };
      },
      read: readId('opportunity'),
    },
    {
      key: 'update_opportunity',
      labelKey: L('operations.update_opportunity.label'),
      input: [idInput('update_opportunity', 'id'), ...opportunityInputs('update_opportunity')],
      output: ID_OUTPUT,
      build(_conn, input) {
        const id = idOf(input);
        return {
          method: 'PUT',
          url: `${API}/opportunities/${encodeURIComponent(id)}`,
          headers: { ...HEADERS },
          body: JSON.stringify(opportunityFieldsOf(input)),
          policy,
        };
      },
      read: readId('opportunity'),
    },
    {
      key: 'search_opportunities',
      labelKey: L('operations.search_opportunities.label'),
      input: [idInput('search_opportunities', 'contactId')],
      output: [{ name: 'total', type: 'number', labelKey: L('outputs.total') }],
      build(conn, input) {
        const query = new URLSearchParams({
          location_id: settingOf(conn.settings, 'locationId'),
          contact_id: idOf(input, 'contactId'),
          pipeline_id: settingOf(conn.settings, 'pipelineId'),
          // Only open opportunities: the one a lost create made is still open.
          status: 'open',
        });
        return {
          method: 'GET',
          url: `${API}/opportunities/search?${query.toString()}`,
          headers: { ...READ_HEADERS },
          policy,
        };
      },
      read: readSearch,
    },
    {
      key: 'location',
      labelKey: L('operations.location.label'),
      input: [],
      output: ID_OUTPUT,
      build(conn) {
        return {
          method: 'GET',
          url: `${API}/locations/${encodeURIComponent(settingOf(conn.settings, 'locationId'))}`,
          headers: { ...READ_HEADERS },
          policy: { timeoutMs: GOHIGHLEVEL_TIMEOUT_MS.location },
        };
      },
      // The location id; its name and the rest of the account are not kept.
      read: readId('location'),
    },
  ],
  test: { operation: 'location', input: {}, ok: (status) => status >= 200 && status < 300 },
});
