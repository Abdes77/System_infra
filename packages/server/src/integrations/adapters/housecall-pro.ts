// The Housecall Pro adapter (autobuild/SPEC.md Q37.71; docs/design/part-37.md M2), after the
// HubSpot exemplar: it pushes a mapped payload to a customer or a lead of one Housecall Pro
// company through the `housecall_pro` connector (`connectors/types/housecall-pro.ts`), every call
// through `callConnector` and the gate. A customer is found by email or phone with
// `upsertByEmailOrPhone`: Housecall Pro's `q` search is loose (it also matches names and
// addresses), so a hit is reused only when its email or one of its numbers is the searched
// address. A lead is only found by the id an earlier push stored. It needs its customer first
// (`parent: { prefix: 'customer', object: 'customers' }`): the adapter upserts it, then makes the
// lead on it. Housecall Pro has no call that changes a lead, so a later push updates the customer
// and leaves the lead as it is.
//
// Ported from the owner's repository (https://github.com/Abdes77/customer-support branch
// claude/autobuild, `packages/integrations/src/connectors/housecall-pro.ts`, owner's own code, see
// THIRD_PARTY.md): the customer then lead sequence (`push`), the address of the customer on the
// lead (`address_id`), and the recovery of a lost lead create (`findLostLead`: the open lead of
// the customer, newest first), which now runs only when `recovering` (TINTS02) and only for a
// lead made inside `HOUSECALL_RECOVERY_WINDOW_MS`. Not ported: report and transcript notes (a
// mapped `note` replaces them), the duplicates option, `PushRecovery.isKnownRecord` and the zod
// schemas.
//
// The source's default mapping, kept as an example of a rule's mapping (`source` is a field id of
// the rule's record type; for a lead the targets carry the `customer.` prefix): the first and
// last name fields to `first_name` and `last_name`, the email field to `email`, the phone field
// to `mobile_number` (`phone_e164`), the address field to `street` and the postal code field to
// `zip`.
import type { AdapterConnection, AdapterField, AdapterObject, PushPayload } from '../adapter.ts';
import { IntegrationError } from '../adapter.ts';
import {
  type EmailOrPhoneOps,
  outputOf,
  type SearchHit,
  splitPrefixed,
  stringify,
  upsertByEmailOrPhone,
} from '../common.ts';
import { defineAdapter } from '../registry.ts';

const L = (key: string) => `connectors:housecall_pro.${key}`;

/**
 * How far back a lost lead may have been made. A row is retried for 24 hours (TINTS09) and the
 * adapter does not learn when the first attempt was, so a lead the customer got earlier than
 * this is never adopted.
 */
export const HOUSECALL_RECOVERY_WINDOW_MS = 24 * 60 * 60 * 1000;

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

const CUSTOMER_FIELDS: AdapterField[] = [
  field('customers', 'first_name'),
  field('customers', 'last_name'),
  field('customers', 'email', 'email'),
  field('customers', 'mobile_number', 'phone'),
  field('customers', 'home_number', 'phone'),
  field('customers', 'work_number', 'phone'),
  field('customers', 'company'),
  field('customers', 'street'),
  field('customers', 'street_line_2'),
  field('customers', 'city'),
  field('customers', 'state'),
  field('customers', 'zip'),
  field('customers', 'country'),
];

/**
 * Customers: at most four calls: an update of the known id answered 404, the search by email,
 * the search by phone and the create, or the update of a hit
 * (`HOUSECALL_PRO_TIMEOUT_MS.calls` × 4 = 12 s).
 */
const CUSTOMERS: AdapterObject = {
  key: 'customers',
  labelKey: L('objects.customers.label'),
  fields: CUSTOMER_FIELDS,
  match: 'email_or_phone',
  maxCalls: 4,
};

/**
 * Leads: at most five calls, their customer's included: the search by email, the search by phone,
 * the update of the hit, the recovery search and the create (`calls` × 5 = 15 s). A lead found
 * by a search of the phone makes the update, the recovery search and the create too: five.
 */
const LEADS: AdapterObject = {
  key: 'leads',
  labelKey: L('objects.leads.label'),
  fields: [
    field('leads', 'lead_source'),
    field('leads', 'note'),
    // Comma separated; the connector sends the array Housecall Pro takes.
    field('leads', 'tags'),
  ],
  match: 'external_id',
  parent: { prefix: 'customer', object: 'customers' },
  maxCalls: 5,
};

type Hit = { id: string; email: string | null; numbers: string[]; addressId: string | null };

function hitsOf(output: Record<string, unknown>): Hit[] {
  const list = Array.isArray(output.customers) ? output.customers : [];
  const hits: Hit[] = [];
  for (const item of list) {
    if (item === null || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    if (typeof c.id !== 'string') continue;
    hits.push({
      id: c.id,
      email: typeof c.email === 'string' ? c.email : null,
      numbers: Array.isArray(c.numbers)
        ? c.numbers.filter((n): n is string => typeof n === 'string')
        : [],
      addressId: typeof c.addressId === 'string' ? c.addressId : null,
    });
  }
  return hits;
}

const idOf = (output: Record<string, unknown>): string | null =>
  typeof output.id === 'string' && output.id !== '' ? output.id : null;

/**
 * How a customer is searched, created and updated, and where its first address id is kept for
 * the lead (`addresses`, by customer id, from the hits and from a create).
 */
function customerOps(addresses: Map<string, string>): EmailOrPhoneOps {
  return {
    emailField: 'email',
    phoneFields: ['mobile_number', 'home_number', 'work_number'],
    // `q` also matches names and addresses: only an exact email or number is reused.
    exactSearch: false,
    search: (_by, value) => ({ operation: 'search_customers', input: { value } }),
    hits: (output): SearchHit[] =>
      hitsOf(output).map((hit) => {
        if (hit.addressId !== null) addresses.set(hit.id, hit.addressId);
        return {
          id: hit.id,
          values: [...(hit.email === null ? [] : [hit.email]), ...hit.numbers],
        };
      }),
    create: (payload) => ({ operation: 'create_customer', input: { fields: { ...payload } } }),
    update: (id, payload) => ({
      operation: 'update_customer',
      input: { id, fields: { ...payload } },
    }),
    createdId: (output) => {
      const id = idOf(output);
      if (id !== null && typeof output.addressId === 'string') addresses.set(id, output.addressId);
      return id;
    },
  };
}

async function pushCustomer(
  conn: AdapterConnection,
  payload: PushPayload,
  known?: { externalId: string },
  addresses: Map<string, string> = new Map(),
): Promise<{ externalId: string; created: boolean }> {
  return upsertByEmailOrPhone(conn, customerOps(addresses), payload, known);
}

const hasText = (payload: PushPayload, name: string): boolean => {
  const value = payload[name];
  return value !== undefined && stringify(value).trim() !== '';
};

/** True when the customer can be found again: an email or a phone number is mapped. */
const identifies = (payload: PushPayload): boolean =>
  ['email', 'mobile_number', 'home_number', 'work_number'].some((name) => hasText(payload, name));

/** The id of the newest open lead of a search made inside the window; null when there is none. */
function lostLeadOf(output: Record<string, unknown>, now: number): string | null {
  const list = Array.isArray(output.leads) ? output.leads : [];
  let best: { id: string; at: number | null } | null = null;
  for (const item of list) {
    if (item === null || typeof item !== 'object') continue;
    const lead = item as Record<string, unknown>;
    if (typeof lead.id !== 'string') continue;
    const at = typeof lead.at === 'number' ? lead.at : null;
    // Newest first as asked; with times given, the greatest one wins whatever the order.
    if (best === null || (at !== null && (best.at === null || at > best.at))) {
      best = { id: lead.id, at };
    }
  }
  if (best === null) return null;
  // A lead whose time the answer does not name cannot be placed in time: it is the newest open
  // lead of the customer, as the source adopted it.
  if (best.at !== null && now - best.at > HOUSECALL_RECOVERY_WINDOW_MS) return null;
  return best.id;
}

async function pushLead(
  conn: AdapterConnection,
  payload: PushPayload,
  known: { externalId: string } | undefined,
  recovering: boolean,
): Promise<{ externalId: string; created: boolean }> {
  const { own, parent } = splitPrefixed(payload, 'customer');
  const addresses = new Map<string, string>();
  if (known !== undefined) {
    // The customer is kept current when Housecall Pro can find it; without email or phone it
    // would be created again on every push, so it is left alone. The lead has no update call.
    if (identifies(parent)) await pushCustomer(conn, parent, undefined, addresses);
    return { externalId: known.externalId, created: false };
  }
  // A lead is made for a customer: one with no mapped customer field has none to link.
  if (Object.keys(parent).length === 0) {
    throw new IntegrationError('customer_missing', { lasting: true });
  }
  const customer = await pushCustomer(conn, parent, undefined, addresses);
  // Only an attempt that may have created the lead already looks for it, and only for a customer
  // that existed before: a first push never adopts a lead that another record (or a person)
  // made for the customer.
  if (recovering && !customer.created) {
    const found = outputOf(await conn.call('search_leads', { customerId: customer.externalId }));
    const lost = lostLeadOf(found, Date.now());
    if (lost !== null) return { externalId: lost, created: false };
  }
  const addressId = addresses.get(customer.externalId);
  const input: Record<string, string> = { customerId: customer.externalId };
  if (addressId !== undefined) input.addressId = addressId;
  for (const [key, name] of [
    ['lead_source', 'leadSource'],
    ['tags', 'tags'],
    ['note', 'note'],
  ] as const) {
    const value = own[key];
    if (value !== undefined && stringify(value).trim() !== '') input[name] = stringify(value);
  }
  const id = idOf(outputOf(await conn.call('create_lead', input)));
  if (id === null) throw new IntegrationError('invalid_answer', { lasting: false });
  return { externalId: id, created: true };
}

export const housecallProAdapter = defineAdapter({
  key: 'housecall_pro',
  connector: 'housecall_pro',
  objects: [CUSTOMERS, LEADS],
  async push(conn, object, payload, _idempotencyKey, known, options) {
    if (object === CUSTOMERS.key) return pushCustomer(conn, payload, known);
    if (object === LEADS.key) return pushLead(conn, payload, known, options?.recovering === true);
    throw new IntegrationError('unknown_object', { lasting: true });
  },
});
