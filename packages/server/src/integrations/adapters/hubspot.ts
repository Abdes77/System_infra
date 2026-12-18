// The HubSpot adapter (autobuild/SPEC.md Q37.71; docs/design/part-37.md M2), the exemplar the
// other vendors copy: it pushes a mapped payload to a HubSpot contact or deal through the
// `hubspot` connector (`connectors/types/hubspot.ts`), every call through `callConnector` and the
// gate. Contacts are found by email or phone (`upsertByEmailOrPhone`); deals only by the id an
// earlier push stored, or, when an earlier attempt may have created one without our hearing, by a
// recovery search on its name.
//
// Ported from the owner's repository (https://github.com/Abdes77/customer-support branch
// claude/autobuild, `packages/integrations/src/connectors/hubspot.ts`, owner's own code, see
// THIRD_PARTY.md): the contact properties are exactly the mapped fields as text (`properties`),
// the search by email then phone (`findExisting`, here `upsertByEmailOrPhone`), and the 409
// handling of `writeContact`. HubSpot answers a create of an email it already has with `409`
// ("Contact already exists. Existing ID: <n>"); `callConnector` never hands a vendor's text to an
// adapter, so instead of reading the id from that text the adapter searches by email again (the
// first search can miss a contact HubSpot has not indexed yet) and updates the exact hit. Deals
// are new code: the source has none.
//
// The source's default mapping, kept as an example of a rule's mapping (`source` is a field id
// of the rule's record type): the email field to `email`, a name field to `firstname` and
// `lastname` (transforms `first_name`, `last_name`), the phone field to `phone` (`phone_e164`),
// the address field to `address` and the postal code field to `zip`.
import { HUBSPOT_PROPERTY } from '../../connectors/index.ts';
import type { AdapterConnection, AdapterField, AdapterObject, PushPayload } from '../adapter.ts';
import { IntegrationError } from '../adapter.ts';
import {
  type EmailOrPhoneOps,
  failureOf,
  outputOf,
  stringify,
  upsertByEmailOrPhone,
} from '../common.ts';
import { defineAdapter } from '../registry.ts';

const L = (key: string) => `connectors:hubspot.${key}`;

const field = (
  object: string,
  key: string,
  type: AdapterField['type'] = 'text',
  required = false,
): AdapterField => ({
  key,
  labelKey: L(`objects.${object}.fields.${key}`),
  type,
  ...(required ? { required: true } : {}),
});

/**
 * Contacts: one push makes at most six calls: an update of the known id answered 404, the
 * search by email, the search by phone, the create, the search after a 409 and the update of
 * its hit (`HUBSPOT_TIMEOUT_MS.contacts` × 6 = 15 s).
 */
const CONTACTS: AdapterObject = {
  key: 'contacts',
  labelKey: L('objects.contacts.label'),
  fields: [
    field('contacts', 'email', 'email'),
    field('contacts', 'firstname'),
    field('contacts', 'lastname'),
    field('contacts', 'phone', 'phone'),
    field('contacts', 'mobilephone', 'phone'),
    field('contacts', 'address'),
    field('contacts', 'city'),
    field('contacts', 'state'),
    field('contacts', 'zip'),
    field('contacts', 'country'),
    field('contacts', 'company'),
    field('contacts', 'website'),
    field('contacts', 'jobtitle'),
  ],
  customTargets: HUBSPOT_PROPERTY,
  match: 'email_or_phone',
  maxCalls: 6,
};

/**
 * Deals: at most three calls: an update of the known id answered 404, the recovery search by
 * name and the create or the update of the adopted hit (`HUBSPOT_TIMEOUT_MS.deals` × 3 = 15 s).
 */
const DEALS: AdapterObject = {
  key: 'deals',
  labelKey: L('objects.deals.label'),
  fields: [
    field('deals', 'dealname', 'text', true),
    field('deals', 'amount', 'money'),
    field('deals', 'closedate', 'date'),
    field('deals', 'pipeline'),
    field('deals', 'dealstage'),
    field('deals', 'description'),
  ],
  customTargets: HUBSPOT_PROPERTY,
  match: 'external_id',
  maxCalls: 3,
};

/** The properties of a write: exactly the mapped fields, as text. */
function propertiesOf(payload: PushPayload): Record<string, string> {
  return Object.fromEntries(Object.entries(payload).map(([key, value]) => [key, stringify(value)]));
}

const idsOf = (output: Record<string, unknown>): string[] =>
  Array.isArray(output.ids) ? output.ids.filter((id): id is string => typeof id === 'string') : [];

const idOf = (output: Record<string, unknown>): string | null =>
  typeof output.id === 'string' && output.id !== '' ? output.id : null;

/** How a contact is searched, created and updated; HubSpot's `EQ` filter matches exactly. */
const CONTACT_OPS: EmailOrPhoneOps = {
  emailField: 'email',
  phoneFields: ['phone'],
  exactSearch: true,
  search: (by, value) => ({ operation: 'search_contacts', input: { property: by, value } }),
  hits: (output) => idsOf(output).map((id) => ({ id, values: null })),
  create: (payload) => ({
    operation: 'create_contact',
    input: { properties: propertiesOf(payload) },
  }),
  update: (id, payload) => ({
    operation: 'update_contact',
    input: { id, properties: propertiesOf(payload) },
  }),
  createdId: idOf,
};

async function pushContact(
  conn: AdapterConnection,
  payload: PushPayload,
  known?: { externalId: string },
): Promise<{ externalId: string; created: boolean }> {
  // Only a 409 that answers the create is HubSpot's "already exists"; one of an update is not.
  let createConflict = false;
  const watched: AdapterConnection = {
    ...conn,
    call: async (operation, input) => {
      const result = await conn.call(operation, input);
      if (operation === 'create_contact' && !result.ok && result.code === 'http_409') {
        createConflict = true;
      }
      return result;
    },
  };
  try {
    return await upsertByEmailOrPhone(watched, CONTACT_OPS, payload, known);
  } catch (error) {
    if (!(error instanceof IntegrationError) || error.code !== 'http_409' || !createConflict) {
      throw error;
    }
    const email = payload[CONTACT_OPS.emailField];
    const text = email === undefined ? '' : stringify(email).trim();
    if (text === '') throw error;
    const search = CONTACT_OPS.search('email', text);
    const hit = idsOf(outputOf(await conn.call(search.operation, search.input)))[0];
    // No hit: HubSpot has the contact but its search has not indexed it yet (the reason the first
    // search missed). The 409 stays the failure, passing so a later attempt finds the contact by
    // its first search; a second contact is never created.
    if (hit === undefined) throw new IntegrationError(error.code, { lasting: false });
    const update = CONTACT_OPS.update(hit, payload);
    outputOf(await conn.call(update.operation, update.input));
    return { externalId: hit, created: false };
  }
}

async function pushDeal(
  conn: AdapterConnection,
  payload: PushPayload,
  known: { externalId: string } | undefined,
  recovering: boolean,
): Promise<{ externalId: string; created: boolean }> {
  const properties = propertiesOf(payload);
  const update = (id: string) => conn.call('update_deal', { id, properties });
  if (known !== undefined) {
    const result = await update(known.externalId);
    if (result.ok) return { externalId: known.externalId, created: false };
    // Deleted in HubSpot (or another account): go on as if the deal were unknown.
    if (result.code !== 'http_404') throw failureOf(result);
  }
  // Only an attempt that may have created the deal already looks for it: a first push never
  // adopts a deal of the same name that another record (or a person) made.
  const name = properties.dealname?.trim() ?? '';
  if (recovering && name !== '') {
    const found = outputOf(await conn.call('search_deals', { property: 'dealname', value: name }));
    const ids = idsOf(found);
    if (found.total === 1 && ids.length === 1 && ids[0] !== undefined) {
      outputOf(await update(ids[0]));
      return { externalId: ids[0], created: false };
    }
  }
  const id = idOf(outputOf(await conn.call('create_deal', { properties })));
  if (id === null) throw new IntegrationError('invalid_answer', { lasting: false });
  return { externalId: id, created: true };
}

export const hubspotAdapter = defineAdapter({
  key: 'hubspot',
  connector: 'hubspot',
  objects: [CONTACTS, DEALS],
  async push(conn, object, payload, _idempotencyKey, known, options) {
    if (object === CONTACTS.key) return pushContact(conn, payload, known);
    if (object === DEALS.key) return pushDeal(conn, payload, known, options?.recovering === true);
    throw new IntegrationError('unknown_object', { lasting: true });
  },
});
