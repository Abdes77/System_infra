// The GoHighLevel adapter (autobuild/SPEC.md Q37.71; docs/design/part-37.md M2), after the HubSpot
// exemplar: it pushes a mapped payload to a contact or an opportunity of one HighLevel location
// through the `gohighlevel` connector (`connectors/types/gohighlevel.ts`), every call through
// `callConnector` and the gate. A contact is found by HighLevel's own upsert (it matches on email
// and phone); a contact with neither is created. An opportunity is found only by the id an
// earlier push stored, or, when an earlier attempt may have created one without our hearing, by a
// recovery search among the contact's open opportunities of the pipeline. It needs its contact
// first (`parent: { prefix: 'contact', object: 'contacts' }`): the adapter upserts it, then links
// the opportunity to it.
//
// Ported from the owner's repository (https://github.com/Abdes77/customer-support branch
// claude/autobuild, `packages/integrations/src/connectors/gohighlevel.ts`, owner's own code, see
// THIRD_PARTY.md): the upsert-or-create choice by email and phone (`sync`), the opportunity made
// once in the configured pipeline and stage, and its recovery (`findWhatALostPushMade`, C17: look
// for the contact's open opportunity of the pipeline instead of creating another). The recovery
// of notes, `leadTitle` and OAuth are not ported.
//
// The source's default mapping, kept as an example of a rule's mapping (`source` is a field id of
// the rule's record type): the first and last name fields to `firstName` and `lastName`, the
// email field to `email`, the phone field to `phone` (`phone_e164`), the address field to
// `address1` and the postal code field to `postalCode`.
import { GHL_CUSTOM_TARGET, GHL_STANDARD_FIELDS } from '../../connectors/index.ts';
import type { AdapterConnection, AdapterField, AdapterObject, PushPayload } from '../adapter.ts';
import { IntegrationError } from '../adapter.ts';
import { failureOf, outputOf, splitPrefixed, stringify } from '../common.ts';
import { defineAdapter } from '../registry.ts';

const L = (key: string) => `connectors:gohighlevel.${key}`;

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

const CONTACT_TYPES: Record<string, AdapterField['type']> = {
  email: 'email',
  phone: 'phone',
  website: 'text',
};

/**
 * Contacts: at most two calls: an update of the known id answered 404, then HighLevel's upsert
 * (or the create of a contact with neither email nor phone). `GOHIGHLEVEL_TIMEOUT_MS.calls` × 2.
 */
const CONTACTS: AdapterObject = {
  key: 'contacts',
  labelKey: L('objects.contacts.label'),
  fields: [
    ...GHL_STANDARD_FIELDS.map((key) => field('contacts', key, CONTACT_TYPES[key] ?? 'text')),
    field('contacts', 'tags'),
  ],
  customTargets: GHL_CUSTOM_TARGET,
  match: 'email_or_phone',
  maxCalls: 2,
};

/**
 * Opportunities: at most four calls, their contact's included: the contact upsert, the update of
 * the known id answered 404, the recovery search and the create (`calls` × 4 = 15 s).
 */
const OPPORTUNITIES: AdapterObject = {
  key: 'opportunities',
  labelKey: L('objects.opportunities.label'),
  fields: [
    field('opportunities', 'name', 'text', true),
    field('opportunities', 'monetaryValue', 'money'),
    field('opportunities', 'status'),
  ],
  match: 'external_id',
  parent: { prefix: 'contact', object: 'contacts' },
  maxCalls: 4,
};

const idOf = (output: Record<string, unknown>): string | null =>
  typeof output.id === 'string' && output.id !== '' ? output.id : null;

const hasText = (payload: PushPayload, name: string): boolean => {
  const value = payload[name];
  return value !== undefined && stringify(value).trim() !== '';
};

/** True when HighLevel can match the contact: an email or a phone number is mapped. */
const identifies = (payload: PushPayload): boolean =>
  hasText(payload, 'email') || hasText(payload, 'phone');

async function pushContact(
  conn: AdapterConnection,
  payload: PushPayload,
  known?: { externalId: string },
): Promise<{ externalId: string; created: boolean }> {
  const fields = { ...payload };
  if (known !== undefined) {
    const result = await conn.call('update_contact', { id: known.externalId, fields });
    if (result.ok) return { externalId: known.externalId, created: false };
    // Deleted in HighLevel (or another location): go on as if the contact were unknown.
    if (result.code !== 'http_404') throw failureOf(result);
  }
  // The upsert matches on email and phone; a contact with neither can only be created.
  const upsert = identifies(payload);
  const output = outputOf(
    await conn.call(upsert ? 'upsert_contact' : 'create_contact', { fields }),
  );
  const id = idOf(output);
  // The source treats an answer of the wrong shape as passing: usually a vendor's hiccup.
  if (id === null) throw new IntegrationError('invalid_answer', { lasting: false });
  return { externalId: id, created: upsert ? output.new === true : true };
}

const settingText = (conn: AdapterConnection, name: string): string | null => {
  const value = conn.settings[name];
  return typeof value === 'string' && value.trim() !== '' ? value : null;
};

/** The opportunity fields of a write, from the mapped own fields. */
function opportunityInput(own: PushPayload): Record<string, string | number> {
  const name = hasText(own, 'name') ? stringify(own.name ?? '') : '';
  if (name.trim() === '') throw new IntegrationError('invalid_value', { lasting: true });
  const input: Record<string, string | number> = { name };
  if (own.monetaryValue !== undefined) {
    const amount =
      typeof own.monetaryValue === 'number' ? own.monetaryValue : Number(own.monetaryValue);
    if (typeof own.monetaryValue === 'boolean' || !Number.isFinite(amount)) {
      throw new IntegrationError('invalid_value', { lasting: true });
    }
    input.monetaryValue = amount;
  }
  if (hasText(own, 'status')) input.status = stringify(own.status ?? '').trim();
  return input;
}

async function pushOpportunity(
  conn: AdapterConnection,
  payload: PushPayload,
  known: { externalId: string } | undefined,
  recovering: boolean,
): Promise<{ externalId: string; created: boolean }> {
  // An opportunity lives in one pipeline and stage of the connection's settings.
  if (settingText(conn, 'pipelineId') === null || settingText(conn, 'pipelineStageId') === null) {
    throw new IntegrationError('settings_missing', { lasting: true });
  }
  const { own, parent } = splitPrefixed(payload, 'contact');
  const fields = opportunityInput(own);
  const hasContact = Object.keys(parent).length > 0;
  let contactId: string | null = null;
  const contact = async (): Promise<string> => {
    contactId ??= (await pushContact(conn, parent)).externalId;
    return contactId;
  };

  if (known !== undefined) {
    // The contact is kept current when HighLevel can match it; without email or phone it would
    // be created again on every push, so it is left alone.
    if (identifies(parent)) await contact();
    const result = await conn.call('update_opportunity', { id: known.externalId, ...fields });
    if (result.ok) return { externalId: known.externalId, created: false };
    // Deleted in HighLevel (or another location): go on as if the opportunity were unknown.
    if (result.code !== 'http_404') throw failureOf(result);
  }
  // An opportunity is made for a contact: one with no mapped contact field has none to link.
  if (!hasContact) throw new IntegrationError('contact_missing', { lasting: true });
  const linked = await contact();
  // Only an attempt that may have created the opportunity already looks for it: a first push
  // never adopts an open opportunity that another record (or a person) made for the contact.
  if (recovering) {
    const found = outputOf(await conn.call('search_opportunities', { contactId: linked }));
    const ids = Array.isArray(found.ids) ? found.ids : [];
    const only = ids[0];
    if (found.total === 1 && ids.length === 1 && typeof only === 'string') {
      outputOf(await conn.call('update_opportunity', { id: only, ...fields }));
      return { externalId: only, created: false };
    }
  }
  const id = idOf(
    outputOf(await conn.call('create_opportunity', { contactId: linked, ...fields })),
  );
  if (id === null) throw new IntegrationError('invalid_answer', { lasting: false });
  return { externalId: id, created: true };
}

export const gohighlevelAdapter = defineAdapter({
  key: 'gohighlevel',
  connector: 'gohighlevel',
  objects: [CONTACTS, OPPORTUNITIES],
  async push(conn, object, payload, _idempotencyKey, known, options) {
    if (object === CONTACTS.key) return pushContact(conn, payload, known);
    if (object === OPPORTUNITIES.key) {
      return pushOpportunity(conn, payload, known, options?.recovering === true);
    }
    throw new IntegrationError('unknown_object', { lasting: true });
  },
});
