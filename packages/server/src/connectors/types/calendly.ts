// The `calendly` connector (docs/design/part-37.md M2; autobuild/SPEC.md Q37.36): Calendly's API
// at the fixed host api.calendly.com, called with a personal access token that travels only as
// the placeholder `{{secret:token}}` in the authorization header. The request and answer shapes
// are those of Calendly's API v2 (`/users/me`, `/event_types`, `/scheduling_links`,
// `/webhook_subscriptions`) as the owner's scheduling code uses them.
// No operation takes a host, a URL, a path or a header from its input: a Calendly URI an input
// names must start with `https://api.calendly.com/<kind>/` and is reduced to its id, which is then
// written back into the request, so nothing else of the input reaches the request line.
// The webhook signing key is the one value that goes in a body, where the gate fills no
// placeholder: the server makes it and passes it as the input `signingKey`, and names it in
// `ConnectorCallInput.clean` so `callConnector` cleans it from the answer and the call record.

import type { Json, JsonObject } from '@erp/config';
import type { EgressResponse } from '@erp/egress';
import { ConnectorInputError, defineConnector } from '../registry.ts';

export const CALENDLY_HOST = 'api.calendly.com';
const API = `https://${CALENDLY_HOST}`;
/** The events a webhook subscription asks for: the ones that become bookings. */
export const CALENDLY_WEBHOOK_EVENTS = ['invitee.created', 'invitee.canceled'] as const;
const MAX_URL = 2048;
const MAX_KEY = 256;
const MAX_ID = 100;
const ID = new RegExp(`^[A-Za-z0-9_-]{1,${MAX_ID}}$`);

const L = (key: string) => `connectors:calendly.${key}`;

/** The id of the Calendly URI of `kind` (`users`, `event_types`...) in `input[name]`, else refused. */
function idOf(input: JsonObject, name: string, kind: string): string {
  const value = input[name];
  const prefix = `${API}/${kind}/`;
  if (typeof value !== 'string' || value.length > MAX_URL || !value.startsWith(prefix)) {
    throw new ConnectorInputError('invalid_uri', name);
  }
  const id = value.slice(prefix.length);
  if (!ID.test(id)) throw new ConnectorInputError('invalid_uri', name);
  return id;
}

/** The URI of `kind` rebuilt from its id, so only a checked id reaches a request. */
function uriOf(input: JsonObject, name: string, kind: string): string {
  return `${API}/${kind}/${idOf(input, name, kind)}`;
}

/** An https URL without credentials or a fragment: where Calendly posts its events. */
function callbackUrl(input: JsonObject): string {
  const value = input.url;
  if (typeof value !== 'string' || value.length > MAX_URL) {
    throw new ConnectorInputError('invalid_url', 'url');
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ConnectorInputError('invalid_url', 'url');
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.hash !== ''
  ) {
    throw new ConnectorInputError('invalid_url', 'url');
  }
  return parsed.toString();
}

function signingKeyOf(input: JsonObject): string {
  const value = input.signingKey;
  if (typeof value !== 'string' || value.length < 16 || value.length > MAX_KEY) {
    throw new ConnectorInputError('invalid_signing_key', 'signingKey');
  }
  return value;
}

const AUTH = { authorization: 'Bearer {{secret:token}}' };
const JSON_HEADERS = { ...AUTH, 'content-type': 'application/json' };

/** The `resource` object of an answer, `{}` when the answer is not JSON or has none. */
function resourceOf(res: EgressResponse): JsonObject {
  const body = parse(res);
  const resource = body.resource;
  return resource !== null && typeof resource === 'object' && !Array.isArray(resource)
    ? (resource as JsonObject)
    : {};
}

function parse(res: EgressResponse): JsonObject {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(res.body));
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as JsonObject)
      : {};
  } catch {
    return {};
  }
}

const text = (value: unknown): Json => (typeof value === 'string' ? value : null);

const urlField = (name: string, kind: string) => ({
  name,
  type: 'text' as const,
  labelKey: L(`operations.fields.${name}`),
  required: true,
  max: MAX_URL,
  // Documented for the form: the URI of a Calendly resource of this kind.
  pattern: `^${API.replace(/\./g, '\\.')}/${kind}/[A-Za-z0-9_-]+$`,
});

export const calendly = defineConnector({
  key: 'calendly',
  feature: 'schedule.calendly',
  nameKey: L('name'),
  hosts: { fixed: [CALENDLY_HOST] },
  settings: [],
  secrets: [{ name: 'token', labelKey: L('secrets.token') }],
  operations: [
    {
      key: 'current_user',
      labelKey: L('operations.current_user.label'),
      input: [],
      output: [
        { name: 'userUri', type: 'text', labelKey: L('operations.fields.userUri') },
        { name: 'organizationUri', type: 'text', labelKey: L('operations.fields.organizationUri') },
        { name: 'schedulingUrl', type: 'text', labelKey: L('operations.fields.schedulingUrl') },
        { name: 'timezone', type: 'text', labelKey: L('operations.fields.timezone') },
      ],
      build: () => ({ method: 'GET', url: `${API}/users/me`, headers: AUTH }),
      read(res) {
        const r = resourceOf(res);
        return {
          userUri: text(r.uri),
          organizationUri: text(r.current_organization),
          schedulingUrl: text(r.scheduling_url),
          timezone: text(r.timezone),
        };
      },
    },
    {
      key: 'event_types',
      labelKey: L('operations.event_types.label'),
      input: [urlField('userUri', 'users')],
      // A list of `uri`, `name`, `duration`, `schedulingUrl` and `active`: not a scalar output.
      output: [],
      build(_conn, input) {
        const user = uriOf(input, 'userUri', 'users');
        return {
          method: 'GET',
          url: `${API}/event_types?user=${encodeURIComponent(user)}&count=100`,
          headers: AUTH,
        };
      },
      read(res) {
        const collection = parse(res).collection;
        const list = Array.isArray(collection) ? collection : [];
        const eventTypes: Json[] = [];
        for (const item of list) {
          if (item === null || typeof item !== 'object' || Array.isArray(item)) continue;
          const e = item as JsonObject;
          eventTypes.push({
            uri: text(e.uri),
            name: text(e.name),
            duration: typeof e.duration === 'number' ? e.duration : null,
            schedulingUrl: text(e.scheduling_url),
            active: e.active === true,
          });
        }
        return { eventTypes };
      },
    },
    {
      key: 'scheduling_link',
      labelKey: L('operations.scheduling_link.label'),
      input: [urlField('eventTypeUri', 'event_types')],
      output: [{ name: 'bookingUrl', type: 'text', labelKey: L('operations.fields.bookingUrl') }],
      build(_conn, input) {
        const owner = uriOf(input, 'eventTypeUri', 'event_types');
        return {
          method: 'POST',
          url: `${API}/scheduling_links`,
          headers: JSON_HEADERS,
          body: JSON.stringify({ max_event_count: 1, owner, owner_type: 'EventType' }),
        };
      },
      read: (res) => ({ bookingUrl: text(resourceOf(res).booking_url) }),
    },
    {
      key: 'webhook_subscribe',
      labelKey: L('operations.webhook_subscribe.label'),
      input: [
        {
          name: 'url',
          type: 'url',
          labelKey: L('operations.fields.url'),
          required: true,
          max: MAX_URL,
        },
        urlField('organizationUri', 'organizations'),
        urlField('userUri', 'users'),
        {
          name: 'signingKey',
          type: 'text',
          labelKey: L('operations.fields.signingKey'),
          required: true,
          max: MAX_KEY,
        },
      ],
      output: [
        { name: 'uri', type: 'text', labelKey: L('operations.fields.uri') },
        { name: 'state', type: 'text', labelKey: L('operations.fields.state') },
      ],
      build(_conn, input) {
        return {
          method: 'POST',
          url: `${API}/webhook_subscriptions`,
          headers: JSON_HEADERS,
          body: JSON.stringify({
            url: callbackUrl(input),
            events: [...CALENDLY_WEBHOOK_EVENTS],
            organization: uriOf(input, 'organizationUri', 'organizations'),
            user: uriOf(input, 'userUri', 'users'),
            scope: 'user',
            signing_key: signingKeyOf(input),
          }),
        };
      },
      read(res) {
        const r = resourceOf(res);
        return { uri: text(r.uri), state: text(r.state) };
      },
    },
    {
      key: 'webhook_get',
      labelKey: L('operations.webhook_get.label'),
      input: [urlField('uri', 'webhook_subscriptions')],
      output: [
        { name: 'uri', type: 'text', labelKey: L('operations.fields.uri') },
        { name: 'state', type: 'text', labelKey: L('operations.fields.state') },
        { name: 'callbackUrl', type: 'text', labelKey: L('operations.fields.callbackUrl') },
      ],
      build: (_conn, input) => ({
        method: 'GET',
        url: `${API}/webhook_subscriptions/${idOf(input, 'uri', 'webhook_subscriptions')}`,
        headers: AUTH,
      }),
      read(res) {
        const r = resourceOf(res);
        return { uri: text(r.uri), state: text(r.state), callbackUrl: text(r.callback_url) };
      },
    },
    {
      key: 'webhook_delete',
      labelKey: L('operations.webhook_delete.label'),
      input: [urlField('uri', 'webhook_subscriptions')],
      output: [],
      build: (_conn, input) => ({
        method: 'DELETE',
        url: `${API}/webhook_subscriptions/${idOf(input, 'uri', 'webhook_subscriptions')}`,
        headers: AUTH,
      }),
      // Calendly answers 204 with no body.
      read: () => ({}),
    },
  ],
  test: {
    operation: 'current_user',
    input: {},
    ok: (status) => status >= 200 && status < 300,
  },
});
