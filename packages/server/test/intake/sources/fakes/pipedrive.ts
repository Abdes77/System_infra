// A made-up Pipedrive for the kit (kit.ts): it answers as the section "Pipedrive facts" of the report
// of TIMPV1S01 says the vendor does, in the shapes of the types of the npm package `pipedrive` 43.0.2
// (read, not copied). Version 2 is read by cursor, version 1 by `start`; archived deals and leads
// are only in lists of their own; converted leads are left out; choices come as option ids. Where
// the facts leave two forms open, leads and lead fields say directly in `additional_data` that there is
// more, notes and files one level down with `next_start`.
// Stricter than the vendor: a query name, a limit or an order it does not know is a 400, so that
// nothing the connector sends goes unseen. Every name, address and number is invented.
import type { Json, JsonObject } from '@erp/config';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import type { AnswerChange, FakeObject, FakeRow, FakeWorld, SourceFake } from '../kit.ts';

const HOST = 'api.pipedrive.com';
export const PIPEDRIVE_TOKEN = 'pd-token-planted-5c1e77a09b3d4f28';

/** The lists read by `start`: a row deleted between two pages moves the rest (V9). */
export const LISTS_BY_START = ['leads', 'archived_leads', 'notes', 'files'] as const;

/** The codes of the custom fields: 40 characters, different in every account. */
export const CUSTOM = {
  region: '3f9c1a7be05d42c8916fa0b7d3e25c4481aa6f10',
  services: '91d07c3e5ab84f2f8e6b1c90d4f7a2358be0c617',
  budget: 'c25e8f14a90b4d37b6718ce3f05a9d2247b1ea98',
  site: '07ab6d92e41f4c5d9a38b7f0c61e2d5593fc8a4b',
  period: 'e8430b5fd2a7461c8f95ca0e13b76d42a96f27d1',
  callAt: '5b72f0c9a6384e1db04c97e8a1d35f6620ce94b7',
  openHours: 'ad164e83c7f0452b95d8e2bb0c6a7f3198d25e0c',
  reference: '68f1c5a2093e4db7ac50e7d4b98216f3cb7a40de',
  secondOwner: 'f03da94b617c4e28b5e1067fc98d32a5714c8be6',
  personNumber: '24cb87e6f19d4035a8d2f5b06e7c931a40df8b52',
  orgSize: 'b96a30d7e8f24c1590cb4a7ed1658f20e37c4d9b',
} as const;

// ---------- the data ----------

/** Minutes after a fixed morning, as the parts of a time. */
function moment(minute: number): string {
  return new Date(Date.UTC(2026, 2, 2, 8, minute, 5)).toISOString();
}
/** The forms of time: version 2, leads with parts of a second, notes and files without a zone. */
const v2Time = (minute: number): string => moment(minute).replace('.000Z', 'Z');
const leadTime = (minute: number): string => moment(minute).replace('.000Z', '.250Z');
const spaceTime = (minute: number): string => v2Time(minute).replace('T', ' ').replace('Z', '');

/** A lead's id: a UUID that does not grow with time. */
const leadId = (n: number): string => {
  const head = (Math.imul(n, 0x9e3779b1) >>> 0).toString(16).padStart(8, '0');
  return `${head}-6c1e-11f1-9d2b-${n.toString(16).padStart(12, '0')}`;
};
const LABEL_HOT = 'a1f0c2d4-7be3-11f0-8c5a-3d9e6b20f714';
const LABEL_COLD = 'd7b35e90-7be3-11f0-91c4-a25f08c6e3bd';

const address = (street: string, number: string, code: string, city: string): JsonObject => ({
  value: `${street} ${number}, ${code} ${city}`,
  country: 'Sweden',
  admin_area_level_1: null,
  admin_area_level_2: null,
  locality: city,
  sublocality: null,
  route: street,
  street_number: number,
  subpremise: null,
  postal_code: code,
});

const FIRST = ['Alva', 'Bosse', 'Cilla', 'Didrik', 'Elsa', 'Folke', 'Greta', 'Hugo'];
const LAST = ['Aspvik', 'Brolund', 'Castberg', 'Dalstrand', 'Ekmyr', 'Forsby', 'Granlo'];

const person = (id: number, more: JsonObject = {}): JsonObject => {
  const first = FIRST[id % FIRST.length] as string;
  const last = LAST[id % LAST.length] as string;
  return {
    id,
    name: `${first} ${last}`,
    first_name: first,
    last_name: last,
    owner_id: 11 + (id % 2),
    org_id: id % 3 === 0 ? null : 101 + (id % 4),
    add_time: v2Time(id),
    update_time: v2Time(id + 30),
    emails: [
      {
        value: `${first}.${last}.${id}@example.com`.toLowerCase(),
        primary: true,
        label: 'work',
      },
    ],
    phones: [],
    is_deleted: false,
    visible_to: 3,
    label_ids: [],
    picture_id: null,
    custom_fields: { [CUSTOM.personNumber]: null },
    ...more,
  };
};

const organization = (id: number, name: string, more: JsonObject = {}): JsonObject => ({
  id,
  name,
  owner_id: 11,
  add_time: v2Time(id),
  update_time: v2Time(id + 60),
  is_deleted: false,
  visible_to: 3,
  address: null,
  label_ids: [],
  website: null,
  linkedin: null,
  industry: null,
  annual_revenue: null,
  employee_count: null,
  custom_fields: { [CUSTOM.orgSize]: null },
  ...more,
});

const NO_CUSTOM: JsonObject = Object.fromEntries(
  Object.entries(CUSTOM)
    .filter(([name]) => name !== 'personNumber' && name !== 'orgSize')
    .map(([, code]) => [code, null]),
);

const deal = (id: number, title: string, stage: number, more: JsonObject = {}): JsonObject => ({
  id,
  title,
  owner_id: 11,
  person_id: id - 200,
  org_id: 101,
  pipeline_id: stage < 24 ? 1 : 2,
  stage_id: stage,
  value: 1000,
  currency: 'SEK',
  add_time: v2Time(id),
  update_time: v2Time(id + 90),
  stage_change_time: null,
  is_deleted: false,
  is_archived: false,
  status: 'open',
  probability: null,
  lost_reason: null,
  visible_to: 3,
  close_time: null,
  won_time: null,
  lost_time: null,
  expected_close_date: null,
  label_ids: [],
  origin: 'ManuallyCreated',
  origin_id: null,
  channel: null,
  channel_id: null,
  custom_fields: { ...NO_CUSTOM },
  ...more,
});

/** Custom fields as version 2 writes them: a value of its own type, or an object. */
const ALL_CUSTOM: JsonObject = {
  [CUSTOM.region]: 31,
  [CUSTOM.services]: [41, 43],
  [CUSTOM.budget]: { value: 125000.5, currency: 'EUR' },
  [CUSTOM.site]: {
    ...address('Tegelgatan', '7', '118 20', 'Stockholm'),
    formatted_address: 'Tegelgatan 7, 118 20 Stockholm, Sweden',
  },
  [CUSTOM.period]: { value: '2026-05-04', until: '2026-05-29' },
  [CUSTOM.callAt]: { value: '09:30:00', timezone_id: 1, timezone_name: 'Europe/Stockholm' },
  [CUSTOM.openHours]: {
    value: '08:00:00',
    until: '16:30:00',
    timezone_id: 1,
    timezone_name: 'Europe/Stockholm',
  },
  [CUSTOM.reference]: 'Ref 17/B',
  [CUSTOM.secondOwner]: 12,
};

const lead = (n: number, title: string, more: JsonObject = {}): JsonObject => ({
  id: leadId(n),
  title,
  owner_id: 11,
  creator_id: 11,
  label_ids: [],
  person_id: n,
  organization_id: null,
  source_name: 'Manually created',
  origin: 'ManuallyCreated',
  origin_id: null,
  channel: null,
  channel_id: null,
  source_deal_id: null,
  deal_id: null,
  is_archived: false,
  archive_reason: null,
  was_seen: true,
  value: null,
  expected_close_date: null,
  next_activity_id: null,
  // Two leads share a time, so that only the second name of the order tells them apart.
  add_time: leadTime(n - (n % 2)),
  update_time: leadTime(n + 120),
  visible_to: '3',
  cc_email: `lead${n}@example.com`,
  ...more,
});

const note = (id: number, content: string, more: JsonObject = {}): JsonObject => ({
  id,
  active_flag: true,
  add_time: spaceTime(id),
  update_time: spaceTime(id + 15),
  content,
  user_id: 11,
  last_update_user_id: null,
  deal_id: null,
  person_id: 1 + (id % 40),
  org_id: null,
  lead_id: null,
  project_id: null,
  task_id: null,
  pinned_to_deal_flag: false,
  pinned_to_organization_flag: false,
  pinned_to_person_flag: false,
  user: { email: 'maja.lind@example.com', icon_url: null, is_you: true, name: 'Maja Lind' },
  ...more,
});

const file = (id: number, name: string, more: JsonObject = {}): JsonObject => ({
  id,
  user_id: 11,
  deal_id: null,
  person_id: 1 + (id % 40),
  org_id: null,
  product_id: null,
  activity_id: null,
  lead_id: null,
  add_time: spaceTime(id),
  update_time: spaceTime(id + 5),
  file_name: `${id}_${name}`,
  file_size: 1024 * (1 + (id % 9)),
  active_flag: true,
  inline_flag: false,
  remote_location: 's3',
  remote_id: null,
  mail_message_id: null,
  name,
  description: null,
  ...more,
});

const activity = (id: number, subject: string, more: JsonObject = {}): JsonObject => ({
  id,
  subject,
  type: 'call',
  owner_id: 11,
  creator_user_id: 11,
  is_deleted: false,
  add_time: v2Time(id),
  update_time: v2Time(id + 10),
  deal_id: null,
  lead_id: null,
  person_id: null,
  org_id: null,
  project_id: null,
  due_date: null,
  due_time: null,
  duration: null,
  busy: false,
  done: false,
  marked_as_done_time: null,
  location: null,
  participants: [],
  attendees: [],
  public_description: null,
  priority: null,
  note: null,
  custom_fields: {},
  ...more,
});

const product = (id: number, name: string, prices: JsonObject[]): JsonObject => ({
  id,
  name,
  code: `ART-${id}`,
  description: null,
  unit: 'h',
  tax: 25,
  category: null,
  is_linkable: true,
  is_deleted: false,
  visible_to: 3,
  owner_id: 11,
  add_time: v2Time(id),
  update_time: v2Time(id + 20),
  prices,
  custom_fields: {},
});

const line = (
  id: number,
  dealId: number,
  productId: number,
  more: JsonObject = {},
): JsonObject => ({
  id,
  deal_id: dealId,
  product_id: productId,
  product_variation_id: null,
  name: 'Hull cleaning',
  order_nr: 1,
  quantity: 2,
  item_price: 450,
  sum: 900,
  currency: 'SEK',
  discount: 0,
  discount_type: 'percentage',
  tax: 25,
  tax_method: 'exclusive',
  comments: '',
  is_enabled: true,
  add_time: v2Time(id),
  update_time: v2Time(id),
  billing_frequency: 'one-time',
  billing_frequency_cycles: null,
  billing_start_date: null,
  custom_fields: {},
  ...more,
});

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Leads archived long ago, by number from 1001. */
const OLD_LEADS = 510;
const oldLeads = (count: number): JsonObject[] =>
  range(1001, 1000 + count).map((n) =>
    lead(n, `Old request ${n}`, {
      is_archived: true,
      add_time: leadTime(n % 50),
      update_time: leadTime(60),
    }),
  );

/**
 * The rows of every list, by the connector's own names; each call gives new ones. With `old`, that
 * many more archived leads.
 */
function rowsOfAll(old: number): Record<string, JsonObject[]> {
  return {
    organizations: [
      organization(101, 'Nordkaj Varv AB', {
        address: address('Kajvägen', '3', '451 34', 'Uddevalla'),
        website: 'https://nordkaj.example.com',
        annual_revenue: 4200000,
        employee_count: 14,
        label_ids: [51],
        custom_fields: { [CUSTOM.orgSize]: 'Medium' },
      }),
      organization(102, 'Ö & Å Bygg'),
      organization(103, 'Fyrens "Café"', { owner_id: 13 }),
      organization(104, 'Sundets Rör'),
      organization(105, 'Gamla Bruket', { is_deleted: true, update_time: v2Time(900) }),
    ],
    // The largest list: three pages of the vendor's 500 (V9).
    persons: [
      person(1, {
        emails: [
          { value: 'alva.privat@example.com', primary: false, label: 'home' },
          { value: 'alva@example.com', primary: true, label: 'work' },
        ],
        phones: [
          { value: '+46 31 555 01 01', primary: true, label: 'work' },
          { value: '0705550102', primary: false, label: 'mobile' },
        ],
        label_ids: [61, 62],
        custom_fields: { [CUSTOM.personNumber]: 'K-0001' },
      }),
      person(2, { emails: [], org_id: 102 }),
      ...range(3, 1120).map((id) => person(id)),
    ],
    deals: [
      deal(201, 'New pier', 21, {
        value: 98500.75,
        label_ids: [71],
        expected_close_date: '2026-06-30',
        custom_fields: { ...ALL_CUSTOM },
      }),
      deal(202, 'Winter storage', 22, {
        status: 'won',
        won_time: v2Time(400),
        close_time: v2Time(400),
      }),
      deal(203, 'Crane rental', 23, {
        status: 'lost',
        lost_time: v2Time(410),
        close_time: v2Time(410),
        lost_reason: 'Too expensive',
      }),
      deal(204, 'Yearly service', 24),
      deal(205, 'Pump repair', 25, { person_id: null, owner_id: 13 }),
    ],
    archived_deals: [
      deal(190, 'Old jetty', 22, { is_archived: true, person_id: 4, status: 'lost' }),
      deal(206, 'Paused refit', 25, { is_archived: true }),
    ],
    leads: [
      // Not in the order they are asked for, and more than one page of 500.
      ...range(3, 520)
        .reverse()
        .map((n) => lead(n, `Request ${n}`)),
      lead(1, 'Boat lift for spring', {
        label_ids: [LABEL_HOT, LABEL_COLD],
        value: { amount: 15000, currency: 'SEK' },
        expected_close_date: '2026-04-15',
        organization_id: 101,
        // The custom fields of deals, at the top level and as version 1 writes them; empty ones
        // are left out of a lead.
        [CUSTOM.region]: '32',
        [CUSTOM.services]: '41,42',
        [CUSTOM.budget]: 80000,
        [`${CUSTOM.budget}_currency`]: 'SEK',
        [CUSTOM.period]: '2026-04-01',
        [`${CUSTOM.period}_until`]: '2026-04-30',
        [CUSTOM.site]: 'Bryggan 2, Smögen',
        [`${CUSTOM.site}_locality`]: 'Smögen',
      }),
      lead(2, 'Quote for ropes', { label_ids: [LABEL_COLD] }),
      lead(700, 'Became a deal', { deal_id: 204 }),
    ],
    archived_leads: [
      lead(802, 'No answer', { is_archived: true, archive_reason: 'No reply' }),
      lead(801, 'Asked twice', { is_archived: true }),
      lead(803, 'Archived after it became a deal', { is_archived: true, deal_id: 202 }),
      ...oldLeads(old),
    ],
    activities: [
      activity(301, 'Call about the pier', {
        deal_id: 201,
        person_id: 1,
        org_id: 101,
        due_date: '2026-03-20',
        due_time: '09:00:00',
        duration: '00:30:00',
        participants: [{ person_id: 1, primary: true }],
        location: address('Kajvägen', '3', '451 34', 'Uddevalla'),
      }),
      activity(302, 'Lunch with Bosse', {
        type: 'lunch',
        done: true,
        marked_as_done_time: v2Time(500),
        note: '<p>Likes the <b>blue</b> one</p>',
      }),
      activity(303, 'Mail the drawing', { type: 'email', lead_id: leadId(1) }),
    ],
    notes: [
      ...range(403, 910).map((id) => note(id, `<p>Note ${id}</p>`)),
      note(401, '<p>Wants an offer<br>before Easter</p>', { deal_id: 201, person_id: 1 }),
      note(402, 'Gate code 4 | 7', { person_id: null, lead_id: leadId(1) }),
    ],
    products: [
      product(501, 'Hull cleaning', [
        { product_id: 501, price: 450, currency: 'SEK', cost: 200, direct_cost: null },
        { product_id: 501, price: 42.5, currency: 'EUR', cost: 20, direct_cost: null },
      ]),
      product(502, 'Rope, 10 m', []),
      product(503, 'Buoy', [
        { product_id: 503, price: 99.9, currency: 'SEK', cost: 0, direct_cost: null },
      ]),
    ],
    deal_products: [
      line(601, 201, 501),
      line(602, 201, 503, { name: 'Buoy', order_nr: 2, quantity: 1.5, item_price: 99.9 }),
      line(603, 206, 502, { name: 'Rope, 10 m', discount: 10 }),
    ],
    files: [
      file(702, 'photo.jpg', { person_id: 1 }),
      file(701, 'drawing.pdf', { deal_id: 201, person_id: null }),
      ...range(703, 821).map((id) => file(id, `scan-${id}.pdf`)),
    ],
    users: [
      {
        id: 11,
        name: 'Maja Lind',
        email: 'maja.lind@example.com',
        phone: null,
        active_flag: true,
        is_deleted: false,
        role_id: 1,
        is_you: true,
        timezone_name: 'Europe/Stockholm',
        default_currency: 'SEK',
      },
      {
        id: 12,
        name: 'Nils Åberg',
        email: 'nils.aberg@example.com',
        phone: '+46 31 555 01 12',
        active_flag: true,
        is_deleted: false,
        role_id: 2,
        is_you: false,
        timezone_name: 'Europe/Stockholm',
        default_currency: 'SEK',
      },
      // Has left, and still owns records.
      {
        id: 13,
        name: 'Olga Berg',
        email: 'olga.berg@example.com',
        phone: null,
        active_flag: false,
        is_deleted: false,
        role_id: 2,
        is_you: false,
        timezone_name: 'Europe/Stockholm',
        default_currency: 'SEK',
      },
    ],
    // One stage name stands in both pipelines.
    pipelines: [
      { id: 1, name: 'Sales', order_nr: 0, is_deleted: false, is_deal_probability_enabled: true },
      {
        id: 2,
        name: 'Service',
        order_nr: 1,
        is_deleted: false,
        is_deal_probability_enabled: false,
      },
    ],
    stages: [
      { id: 21, name: 'Asked', pipeline_id: 1, order_nr: 0, deal_probability: 10 },
      { id: 22, name: 'Offer sent', pipeline_id: 1, order_nr: 1, deal_probability: 50 },
      { id: 23, name: 'Decided', pipeline_id: 1, order_nr: 2, deal_probability: 90 },
      { id: 24, name: 'Booked', pipeline_id: 2, order_nr: 0, deal_probability: 100 },
      { id: 25, name: 'Offer sent', pipeline_id: 2, order_nr: 1, deal_probability: 100 },
    ],
  };
}

// ---------- the field lists ----------

const option = (id: number | string, label: string): JsonObject => ({ id, label });

/** A field as version 2 describes it. */
const v2Field = (code: string, name: string, type: string, more: JsonObject = {}): JsonObject => ({
  field_name: name,
  field_code: code,
  field_type: type,
  is_custom_field: /^[0-9a-f]{40}$/.test(code),
  is_optional_response_field: false,
  options: null,
  subfields: null,
  ...more,
});

/** A field as version 1 describes it: `edit_flag` marks a custom one. */
const v1Field = (key: string, name: string, type: string, more: JsonObject = {}): JsonObject => ({
  key,
  name,
  field_type: type,
  edit_flag: /^[0-9a-f]{40}$/.test(key),
  active_flag: true,
  mandatory_flag: false,
  bulk_edit_allowed: true,
  ...more,
});

const V2_TIMES = [
  v2Field('add_time', 'Created', 'date'),
  v2Field('update_time', 'Changed', 'date'),
];
const LABEL = (options: JsonObject[]) => v2Field('label_ids', 'Labels', 'set', { options });

/** The field lists, by the connector's names of them; each call gives new ones. */
function fieldsOfAll(): Record<string, JsonObject[]> {
  return {
    organizations: [
      v2Field('id', 'ID', 'int'),
      v2Field('name', 'Name', 'varchar'),
      v2Field('owner_id', 'Owner', 'user'),
      v2Field('address', 'Address', 'address'),
      v2Field('website', 'Website', 'varchar'),
      v2Field('annual_revenue', 'Annual revenue', 'double'),
      v2Field('employee_count', 'Employees', 'int'),
      LABEL([option(51, 'Customer')]),
      ...V2_TIMES,
      v2Field(CUSTOM.orgSize, 'Size', 'varchar'),
    ],
    persons: [
      v2Field('id', 'ID', 'int'),
      v2Field('name', 'Name', 'varchar'),
      v2Field('first_name', 'First name', 'varchar'),
      v2Field('last_name', 'Last name', 'varchar'),
      v2Field('org_id', 'Organization', 'org'),
      v2Field('owner_id', 'Owner', 'user'),
      v2Field('emails', 'Email', 'varchar'),
      v2Field('phones', 'Phone', 'phone'),
      LABEL([option(61, 'Hot'), option(62, 'Paper|mail')]),
      ...V2_TIMES,
      // A custom field with the label of a standard one's key.
      v2Field(CUSTOM.personNumber, 'name', 'varchar'),
    ],
    deals: [
      v2Field('id', 'ID', 'int'),
      v2Field('title', 'Title', 'varchar'),
      v2Field('value', 'Value', 'monetary'),
      v2Field('currency', 'Currency', 'varchar'),
      v2Field('status', 'Status', 'status', {
        options: [option('open', 'Open'), option('won', 'Won'), option('lost', 'Lost')],
      }),
      v2Field('pipeline_id', 'Pipeline', 'double'),
      v2Field('stage_id', 'Stage', 'stage'),
      v2Field('person_id', 'Person', 'people'),
      v2Field('org_id', 'Organization', 'org'),
      v2Field('owner_id', 'Owner', 'user'),
      v2Field('expected_close_date', 'Expected close date', 'date'),
      v2Field('won_time', 'Won time', 'date'),
      v2Field('lost_time', 'Lost time', 'date'),
      v2Field('lost_reason', 'Lost reason', 'varchar_options'),
      LABEL([option(71, 'Urgent')]),
      ...V2_TIMES,
      v2Field(CUSTOM.region, 'Region', 'enum', {
        options: [option(31, 'North | coast'), option(32, 'Inland')],
      }),
      v2Field(CUSTOM.services, 'Services', 'set', {
        options: [option(41, 'Repair'), option(42, 'Storage'), option(43, 'Transport')],
      }),
      v2Field(CUSTOM.budget, 'Budget', 'monetary'),
      v2Field(CUSTOM.site, 'Site', 'address'),
      v2Field(CUSTOM.period, 'Period', 'daterange'),
      v2Field(CUSTOM.callAt, 'Call at', 'time'),
      v2Field(CUSTOM.openHours, 'Open hours', 'timerange'),
      v2Field(CUSTOM.reference, 'Reference', 'varchar'),
      v2Field(CUSTOM.secondOwner, 'Second owner', 'user'),
    ],
    products: [
      v2Field('id', 'ID', 'int'),
      v2Field('name', 'Name', 'varchar'),
      v2Field('code', 'Product code', 'varchar'),
      v2Field('description', 'Description', 'text'),
      v2Field('unit', 'Unit', 'varchar'),
      v2Field('tax', 'Tax', 'double'),
      v2Field('prices', 'Unit prices', 'price_list'),
      ...V2_TIMES,
    ],
    deal_products: [
      v2Field('id', 'ID', 'int'),
      v2Field('deal_id', 'Deal', 'deal'),
      v2Field('product_id', 'Product', 'int'),
      v2Field('name', 'Name', 'varchar'),
      v2Field('quantity', 'Quantity', 'double'),
      v2Field('item_price', 'Price', 'monetary'),
      v2Field('discount', 'Discount', 'double'),
      v2Field('sum', 'Sum', 'monetary'),
      ...V2_TIMES,
    ],
    activities: [
      v1Field('id', 'ID', 'double'),
      v1Field('subject', 'Subject', 'varchar'),
      v1Field('type', 'Type', 'enum', {
        options: [option('call', 'Call'), option('lunch', 'Lunch'), option('email', 'Email')],
      }),
      v1Field('due_date', 'Due date', 'date'),
      v1Field('due_time', 'Due time', 'time'),
      v1Field('done', 'Done', 'enum', { options: [option(0, 'To do'), option(1, 'Done')] }),
      v1Field('deal_id', 'Deal', 'int'),
      v1Field('person_id', 'Person', 'people'),
      v1Field('org_id', 'Organization', 'org'),
      v1Field('note', 'Note', 'text'),
      v1Field('add_time', 'Created', 'date'),
      v1Field('update_time', 'Changed', 'date'),
    ],
    notes: [
      v1Field('id', 'ID', 'double'),
      v1Field('content', 'Content', 'text'),
      v1Field('user_id', 'User', 'user'),
      v1Field('person_id', 'Person', 'people'),
      v1Field('org_id', 'Organization', 'org'),
      v1Field('add_time', 'Created', 'date'),
      v1Field('update_time', 'Changed', 'date'),
    ],
    leads: [
      v1Field('id', 'ID', 'varchar'),
      v1Field('title', 'Title', 'varchar'),
      v1Field('value', 'Value', 'monetary'),
      v1Field('label_ids', 'Labels', 'set'),
      v1Field('person_id', 'Person', 'people'),
      v1Field('organization_id', 'Organization', 'org'),
      v1Field('owner_id', 'Owner', 'user'),
      v1Field('expected_close_date', 'Expected close date', 'date'),
      v1Field('source_name', 'Source', 'varchar'),
      v1Field('add_time', 'Created', 'date'),
      v1Field('update_time', 'Changed', 'date'),
    ],
    lead_labels: [
      { id: LABEL_HOT, name: 'Hot', color: 'red' },
      { id: LABEL_COLD, name: 'Cold | later', color: 'blue' },
    ],
  };
}

// ---------- the answers ----------

const json = (status: number, body: JsonObject): TestReply => ({
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'x-ratelimit-limit': '20',
    'x-ratelimit-remaining': '17',
    'x-ratelimit-reset': '2',
  },
  body: JSON.stringify(body),
});
const refused = (status: number, error: string): TestReply =>
  json(status, { success: false, error, error_info: 'Please check the documentation.' });

const V1 = '/api/v1';
const V2 = '/api/v2';
/** Lists by cursor: path, list, and what narrows it. */
const BY_CURSOR: Readonly<Record<string, { rows?: string; fields?: string; by?: string }>> = {
  [`${V2}/organizations`]: { rows: 'organizations', by: 'updated_since' },
  [`${V2}/persons`]: { rows: 'persons', by: 'updated_since' },
  [`${V2}/deals`]: { rows: 'deals', by: 'updated_since' },
  [`${V2}/deals/archived`]: { rows: 'archived_deals', by: 'updated_since' },
  [`${V2}/activities`]: { rows: 'activities', by: 'updated_since' },
  [`${V2}/products`]: { rows: 'products', by: 'updated_since' },
  [`${V2}/deals/products`]: { rows: 'deal_products', by: 'deal_ids' },
  [`${V2}/pipelines`]: { rows: 'pipelines' },
  [`${V2}/stages`]: { rows: 'stages', by: 'pipeline_id' },
  [`${V2}/organizationFields`]: { fields: 'organizations' },
  [`${V2}/personFields`]: { fields: 'persons' },
  [`${V2}/dealFields`]: { fields: 'deals' },
  [`${V2}/productFields`]: { fields: 'products' },
  [`${V2}/dealProductFields`]: { fields: 'deal_products' },
};
const LEAD_SORT = ['id', 'title', 'owner_id', 'creator_id', 'was_seen', 'expected_close_date'];
/** Lists by `start`: the largest page, the names a list can be sorted by and the paging form. */
const BY_START: Readonly<
  Record<string, { rows: string; most: number; sort: string[]; by?: string; direct: boolean }>
> = {
  [`${V1}/leads`]: {
    rows: 'leads',
    most: 500,
    sort: [...LEAD_SORT, 'next_activity_id', 'add_time', 'update_time'],
    by: 'updated_since',
    direct: true,
  },
  [`${V1}/leads/archived`]: {
    rows: 'archived_leads',
    most: 500,
    sort: [...LEAD_SORT, 'next_activity_id', 'add_time', 'update_time'],
    direct: true,
  },
  [`${V1}/notes`]: {
    rows: 'notes',
    most: 500,
    sort: ['id', 'user_id', 'deal_id', 'person_id', 'org_id', 'content', 'add_time', 'update_time'],
    by: 'updated_since',
    direct: false,
  },
  [`${V1}/files`]: { rows: 'files', most: 100, sort: ['id', 'update_time'], direct: false },
};

const UNTIL_100 = { start: 0, limit: 100, more_items_in_collection: false };
const timeOf = (row: JsonObject): number => {
  const text = String(row.update_time ?? row.add_time);
  return Date.parse(text.includes('T') ? text : `${text.replace(' ', 'T')}Z`);
};
const compare = (a: Json | undefined, b: Json | undefined): number => {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const [left, right] = [String(a ?? ''), String(b ?? '')];
  return left < right ? -1 : left > right ? 1 : 0;
};

/** Orders the rows by `name ASC, name DESC`; `null` for an order the list does not take. */
function sorted(rows: JsonObject[], sort: string, names: readonly string[]): JsonObject[] | null {
  const parts = sort.split(',').map((part) => /^\s*([a-z_]+) (ASC|DESC)\s*$/.exec(part));
  if (parts.some((part) => part === null || !names.includes(part[1] as string))) return null;
  return [...rows].sort((a, b) => {
    for (const part of parts) {
      const [, name, way] = part as RegExpExecArray;
      const order = compare(a[name as string], b[name as string]);
      if (order !== 0) return way === 'DESC' ? -order : order;
    }
    return 0;
  });
}

const amount = (text: string | undefined, otherwise: number): number =>
  text === undefined ? otherwise : /^\d+$/.test(text) ? Number(text) : Number.NaN;

function pipedriveWorld(old = 0): FakeWorld {
  const rows = rowsOfAll(old);
  const fields = fieldsOfAll();
  let [age, added] = [0, 0];

  /** The rows a query is for, or `null` when the vendor cannot read it. */
  function chosen(list: JsonObject[], by: string | undefined, query: Record<string, string>) {
    const value = by === undefined ? undefined : query[by];
    if (by === 'deal_ids') {
      // Without it, or with more than 100, there is no such list.
      const ids = value?.split(',') ?? [];
      const good = ids.length > 0 && ids.length <= 100 && ids.every((id) => /^\d+$/.test(id));
      return good ? list.filter((row) => ids.includes(String(row.deal_id))) : null;
    }
    if (value === undefined) return list;
    if (by === 'pipeline_id') return list.filter((row) => String(row.pipeline_id) === value);
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)) return null;
    return list.filter((row) => timeOf(row) >= Date.parse(value));
  }

  function byCursor(req: RecordedRequest): TestReply | null {
    const known = Object.hasOwn(BY_CURSOR, req.path) ? BY_CURSOR[req.path] : undefined;
    if (known === undefined) return null;
    const { query } = req;
    const names = ['limit', 'cursor', ...(known.by === undefined ? [] : [known.by])];
    if (Object.keys(query).some((name) => !names.includes(name))) return refused(400, 'query');
    const limit = amount(query.limit, 100);
    if (!(limit >= 1 && limit <= 500)) return refused(400, 'limit');
    const isFields = known.fields !== undefined;
    const all = (isFields ? fields[known.fields ?? ''] : rows[known.rows ?? '']) ?? [];
    const list = chosen(all, known.by, query);
    if (list === null) return refused(400, known.by ?? 'query');
    // The cursor holds the last id of a list, and the place in a list of fields. A filter is not in
    // it: it must be sent again, or the next page is another list.
    const last = (row: JsonObject, at: number): number => (isFields ? at : (row.id as number));
    let after = -1;
    if (query.cursor !== undefined) {
      const place = placeOf(query.cursor);
      if (place === null || place.path !== req.path || place.age !== age) {
        return refused(400, 'Invalid cursor');
      }
      after = place.after as number;
    }
    const ordered = isFields ? list : [...list].sort((a, b) => compare(a.id, b.id));
    const rest = ordered
      .map((row, at) => ({ row, at: last(row, at) }))
      .filter(({ at }) => at > after);
    const page = rest.slice(0, limit);
    const end = page.at(-1);
    const next =
      rest.length > page.length && end !== undefined
        ? Buffer.from(JSON.stringify({ path: req.path, after: end.at, age })).toString('base64')
        : null;
    const data = page.map(({ row }) => row);
    return json(200, { success: true, data, additional_data: { next_cursor: next } });
  }

  function byStart(req: RecordedRequest): TestReply | null {
    const known = Object.hasOwn(BY_START, req.path) ? BY_START[req.path] : undefined;
    if (known === undefined) return null;
    const { query } = req;
    const names = ['start', 'limit', 'sort', ...(known.by === undefined ? [] : [known.by])];
    if (Object.keys(query).some((name) => !names.includes(name))) return refused(400, 'query');
    const [start, limit] = [amount(query.start, 0), amount(query.limit, 100)];
    if (Number.isNaN(start) || !(limit >= 1 && limit <= known.most)) return refused(400, 'limit');
    // Converted leads come only with a parameter nobody sends here.
    const all = (rows[known.rows] ?? []).filter(
      (row) => !known.rows.endsWith('leads') || row.deal_id === null,
    );
    const list = chosen(all, known.by, query);
    const ordered =
      list && (query.sort === undefined ? list : sorted(list, query.sort, known.sort));
    if (ordered === null) return refused(400, 'sort');
    const data = ordered.slice(start, start + limit);
    const more = start + data.length < ordered.length;
    const paging = { start, limit, more_items_in_collection: more };
    const nested = { pagination: { ...paging, ...(more && { next_start: start + limit }) } };
    return json(200, { success: true, data, additional_data: known.direct ? paging : nested });
  }

  function answer(req: RecordedRequest, tokens: ReadonlySet<string>): TestReply {
    if (req.method !== 'GET') return refused(405, 'Method not allowed');
    if (!tokens.has(req.headers['x-api-token'] ?? '')) return refused(401, 'unauthorized access');
    const page = byCursor(req) ?? byStart(req);
    if (page !== null) return page;
    const { path, query } = req;
    if (path === `${V1}/leadFields`) {
      const [start, limit] = [amount(query.start, 0), amount(query.limit, 100)];
      const all = fields.leads ?? [];
      const data = all.slice(start, start + limit);
      const more = start + data.length < all.length;
      const paging = { start, limit, more_items_in_collection: more };
      return json(200, { success: true, data, additional_data: paging });
    }
    if (req.url !== path) return refused(400, 'query');
    switch (path) {
      case `${V1}/activityFields`:
        return json(200, {
          success: true,
          data: fields.activities ?? [],
          additional_data: UNTIL_100,
        });
      case `${V1}/noteFields`:
        return json(200, { success: true, data: fields.notes ?? [], additional_data: UNTIL_100 });
      case `${V1}/leadLabels`:
        return json(200, { success: true, data: fields.lead_labels ?? [] });
      case `${V1}/users`:
        return json(200, { success: true, data: rows.users ?? [] });
      case `${V1}/users/me`:
        return json(200, {
          success: true,
          data: {
            ...(rows.users?.[0] ?? {}),
            company_id: 7001234,
            company_name: 'Nordic Harbour Works',
            company_domain: 'nordicharbour',
            company_country: 'SE',
            language: { language_code: 'en', country_code: 'US' },
          },
        });
      default:
        return refused(404, 'Unknown method .');
    }
  }

  return {
    answer,
    addField(object) {
      // First in the list and in every row, so that everything else moves. The custom fields of
      // leads are those of deals, and stand at the top level.
      added += 1;
      // 40 hexadecimal characters however many are added, or it would not be a custom one.
      const code = (0xad00 + added).toString(16).padStart(40, '0');
      const isV1 = object === 'activities' || object === 'notes';
      const make = isV1 ? v1Field : v2Field;
      fields[object === 'leads' ? 'deals' : object]?.unshift(make(code, 'Added', 'varchar'));
      const flat = object === 'leads' || object === 'notes';
      for (const name of [object, `archived_${object}`]) {
        rows[name]?.forEach((row, i, list) => {
          const custom = { [code]: 'new', ...(row.custom_fields as JsonObject | undefined) };
          list[i] = flat ? { [code]: 'new', ...row } : { ...row, custom_fields: custom };
        });
      }
    },
    deleteRow(name, id) {
      for (const list of [rows[name], rows[`archived_${name}`]]) {
        const at = list?.findIndex((row) => String(row.id) === id) ?? -1;
        if (at >= 0) list?.splice(at, 1);
      }
    },
    // The vendor gives no marks.
    change() {},
    expireMarks() {},
    expireCursors() {
      age += 1;
    },
  };
}

function placeOf(cursor: string): JsonObject | null {
  try {
    const place: Json = JSON.parse(Buffer.from(cursor, 'base64').toString('utf8'));
    return place !== null && typeof place === 'object' && !Array.isArray(place) ? place : null;
  } catch {
    return null;
  }
}

// ---------- what the kit is told ----------

const ROW_PATHS = [
  ...Object.keys(BY_CURSOR).filter((path) => {
    const { rows, fields } = BY_CURSOR[path] ?? {};
    return fields === undefined && rows !== 'pipelines' && rows !== 'stages';
  }),
  ...Object.keys(BY_START),
];
const PATHS = [
  ...Object.keys(BY_CURSOR),
  ...Object.keys(BY_START),
  ...['leadFields', 'activityFields', 'noteFields', 'leadLabels', 'users', 'users/me'].map(
    (name) => `${V1}/${name}`,
  ),
];

/**
 * The vendor's side of the fake. What a source makes of it (objects with their columns, pipelines,
 * users, files and notices) is added where the source is tested.
 */
export const pipedriveVendor: Omit<
  SourceFake,
  'objects' | 'pipelines' | 'users' | 'files' | 'notices'
> = {
  hosts: [HOST],
  entries: [{ connector: 'pipedrive', settings: {}, secrets: { token: PIPEDRIVE_TOKEN } }],
  world: () => pipedriveWorld(),
  account: { id: '7001234', label: 'Nordic Harbour Works' },
  offsetLists: ['files'],
  params: {},
  inputs: {
    import_account: [{}],
    import_page: [
      { list: 'persons', limit: 500, cursor: 'abc=', updated_since: '2026-03-02T08:00:00Z' },
      { list: 'deal_products', limit: 500, cursor: 'abc=', deal_ids: ['201', '206'] },
    ],
    import_page_v1: [
      { list: 'leads', start: 499, limit: 500, updated_since: '2026-03-02T08:00:00Z' },
      { list: 'archived_leads', start: 0, limit: 500 },
      { list: 'notes', start: 0, limit: 500 },
    ],
    import_fields: [
      { object: 'deals', cursor: 'abc=' },
      { object: 'leads', start: 0 },
      { object: 'lead_labels' },
      { object: 'activities' },
      { object: 'notes' },
    ],
    import_pipelines: [
      { list: 'pipelines', cursor: 'abc=' },
      { list: 'stages', cursor: 'abc=', pipeline_id: '1' },
    ],
    import_users: [{}],
    import_files: [{ start: 99, limit: 100 }],
  },
  paths: PATHS.map((path) => new RegExp(`^${path}$`)),
  posts: [],
  freeText: [
    'name',
    'first_name',
    'last_name',
    'title',
    'subject',
    'content',
    'note',
    'comments',
    'description',
    'lost_reason',
    'archive_reason',
    'field_name',
    'label',
    'company_name',
  ],
  ids: ['id'],
  asked: (req: RecordedRequest) =>
    ROW_PATHS.includes(req.path) ? amount(req.query.limit, 100) : null,
  edit(req: RecordedRequest, body: JsonObject, change: AnswerChange): JsonObject {
    // The account is one object, not a list.
    if (!Array.isArray(body.data)) return body;
    const row = change.row ?? ((same: JsonObject) => same);
    const data = change.noRows ? [] : (body.data as JsonObject[]).map(row);
    const { next } = change;
    if (next === undefined) return { ...body, data };
    if (req.path.startsWith(V2)) return { ...body, data, additional_data: { next_cursor: next } };
    const paging = {
      start: amount(req.query.start, 0),
      limit: amount(req.query.limit, 100),
      more_items_in_collection: true,
      next_start: /^\d+$/.test(next) ? Number(next) : next,
    };
    const direct = !isNested(body);
    return { ...body, data, additional_data: direct ? paging : { pagination: paging } };
  },
};

function isNested(body: JsonObject): boolean {
  const more = body.additional_data;
  return more !== null && typeof more === 'object' && 'pagination' in more;
}

// ---------- what a read must give, written out by hand ----------

/** A row by its id and the minute it changed, with its cells where they are written out. */
const row = (id: number | string, minute: number, cells?: FakeRow['cells']): FakeRow => ({
  id: String(id),
  changedAt: moment(minute),
  ...(cells && { cells }),
});
const leadRow = (n: number, minute: number, cells?: FakeRow['cells']): FakeRow => ({
  ...row(leadId(n), minute, cells),
  changedAt: leadTime(minute),
});

/** The parts of an address, in the order of their columns. */
const ADDRESS_PARTS = [
  'country',
  'admin_area_level_1',
  'admin_area_level_2',
  'locality',
  'sublocality',
  'route',
  'street_number',
  'subpremise',
  'postal_code',
] as const;
const SITE = ['Site', ...ADDRESS_PARTS.map((part) => `Site_${part}`), 'Site_formatted_address'];
/** The custom fields of deals, which leads carry too. */
const CUSTOM_COLUMNS = [
  'Region',
  'Services',
  'Budget',
  'Budget_currency',
  ...SITE,
  'Period',
  'Period_until',
  'Call at',
  'Call at_timezone_name',
  'Open hours',
  'Open hours_until',
  'Open hours_timezone_name',
  'Reference',
  'Second owner',
];

const ORGANIZATIONS: FakeObject = {
  key: 'organizations',
  idField: 'id',
  changes: 'since',
  paging: 'cursor',
  columns: [
    'id',
    'name',
    'owner_id',
    'address',
    ...ADDRESS_PARTS.map((part) => `address_${part}`),
    'website',
    'annual_revenue',
    'employee_count',
    'label_ids',
    'add_time',
    'update_time',
    'Size',
  ],
  rows: [
    row(101, 161, {
      id: '101',
      name: 'Nordkaj Varv AB',
      owner_id: '11',
      address: 'Kajvägen 3, 451 34 Uddevalla',
      address_country: 'Sweden',
      address_admin_area_level_1: null,
      address_admin_area_level_2: null,
      address_locality: 'Uddevalla',
      address_sublocality: null,
      address_route: 'Kajvägen',
      address_street_number: '3',
      address_subpremise: null,
      address_postal_code: '451 34',
      website: 'https://nordkaj.example.com',
      annual_revenue: '4200000',
      employee_count: '14',
      label_ids: 'Customer',
      add_time: '2026-03-02T09:41:05.000Z',
      update_time: '2026-03-02T10:41:05.000Z',
      Size: 'Medium',
    }),
    row(102, 162, { name: 'Ö & Å Bygg', address: null, address_locality: null, label_ids: null }),
    row(103, 163, { name: 'Fyrens "Café"', owner_id: '13' }),
    row(104, 164),
  ],
  deleted: ['105'],
  since: { at: moment(163), ids: ['103', '104'], deleted: ['105'] },
  raw: { id: 'id', text: 'name', textColumn: 'name' },
};

const PERSONS: FakeObject = {
  key: 'persons',
  idField: 'id',
  changes: 'since',
  paging: 'cursor',
  columns: [
    'id',
    'name',
    'first_name',
    'last_name',
    'org_id',
    'owner_id',
    'emails',
    'emails_all',
    'phones',
    'phones_all',
    'label_ids',
    'add_time',
    'update_time',
    // The custom field labelled `name`.
    'name_2',
  ],
  rows: [
    row(1, 31, {
      id: '1',
      name: 'Bosse Brolund',
      first_name: 'Bosse',
      last_name: 'Brolund',
      org_id: '102',
      owner_id: '12',
      emails: 'alva@example.com',
      emails_all:
        '[{"value":"alva.privat@example.com","primary":false,"label":"home"},' +
        '{"value":"alva@example.com","primary":true,"label":"work"}]',
      phones: '+46 31 555 01 01',
      phones_all:
        '[{"value":"+46 31 555 01 01","primary":true,"label":"work"},' +
        '{"value":"0705550102","primary":false,"label":"mobile"}]',
      label_ids: 'Hot|Paper/mail',
      add_time: '2026-03-02T08:01:05.000Z',
      update_time: '2026-03-02T08:31:05.000Z',
      name_2: 'K-0001',
    }),
    row(2, 32, { name: 'Cilla Castberg', org_id: '102', emails: null, emails_all: null }),
    row(3, 33, { org_id: null, emails: 'didrik.dalstrand.3@example.com', name_2: null }),
    ...range(4, 1120).map((id) => row(id, id + 30)),
  ],
  since: { at: moment(1148), ids: ['1118', '1119', '1120'] },
  raw: { id: 'id', text: 'name', textColumn: 'name' },
};

const DEALS: FakeObject = {
  key: 'deals',
  idField: 'id',
  changes: 'since',
  paging: 'cursor',
  columns: [
    'id',
    'title',
    'value',
    'value_currency',
    'currency',
    'status',
    'pipeline_id',
    'stage_id',
    'person_id',
    'org_id',
    'owner_id',
    'expected_close_date',
    'won_time',
    'lost_time',
    'lost_reason',
    'label_ids',
    'add_time',
    'update_time',
    'is_archived',
    ...CUSTOM_COLUMNS,
  ],
  rows: [
    row(201, 291, {
      id: '201',
      title: 'New pier',
      value: '98500.75',
      value_currency: 'SEK',
      currency: 'SEK',
      status: 'Open',
      pipeline_id: '1',
      stage_id: '21',
      person_id: '1',
      org_id: '101',
      owner_id: '11',
      expected_close_date: '2026-06-30',
      won_time: null,
      lost_time: null,
      lost_reason: null,
      label_ids: 'Urgent',
      add_time: '2026-03-02T11:21:05.000Z',
      update_time: '2026-03-02T12:51:05.000Z',
      is_archived: 'false',
      Region: 'North / coast',
      Services: 'Repair|Transport',
      Budget: '125000.5',
      Budget_currency: 'EUR',
      Site: 'Tegelgatan 7, 118 20 Stockholm',
      Site_country: 'Sweden',
      Site_admin_area_level_1: null,
      Site_admin_area_level_2: null,
      Site_locality: 'Stockholm',
      Site_sublocality: null,
      Site_route: 'Tegelgatan',
      Site_street_number: '7',
      Site_subpremise: null,
      Site_postal_code: '118 20',
      Site_formatted_address: 'Tegelgatan 7, 118 20 Stockholm, Sweden',
      Period: '2026-05-04',
      Period_until: '2026-05-29',
      'Call at': '09:30:00',
      'Call at_timezone_name': 'Europe/Stockholm',
      'Open hours': '08:00:00',
      'Open hours_until': '16:30:00',
      'Open hours_timezone_name': 'Europe/Stockholm',
      Reference: 'Ref 17/B',
      'Second owner': '12',
    }),
    row(202, 292, {
      status: 'Won',
      won_time: '2026-03-02T14:40:05.000Z',
      is_archived: 'false',
      Budget: null,
      Budget_currency: null,
      Site: null,
      Site_locality: null,
    }),
    row(203, 293, {
      status: 'Lost',
      lost_time: '2026-03-02T14:50:05.000Z',
      lost_reason: 'Too expensive',
    }),
    row(204, 294, { pipeline_id: '2', stage_id: '24' }),
    row(205, 295, { person_id: null, owner_id: '13' }),
    row(190, 280, { title: 'Old jetty', status: 'Lost', is_archived: 'true' }),
    row(206, 296, { title: 'Paused refit', is_archived: 'true' }),
  ],
  since: { at: moment(294), ids: ['204', '205', '206'] },
  raw: { id: 'id', text: 'title', textColumn: 'title' },
};

const LEADS: FakeObject = {
  key: 'leads',
  idField: 'id',
  changes: 'since',
  paging: 'offset',
  columns: [
    'id',
    'title',
    'value',
    'value_currency',
    'person_id',
    'organization_id',
    'owner_id',
    'expected_close_date',
    'source_name',
    'add_time',
    'update_time',
    'label_ids',
    'is_archived',
    ...CUSTOM_COLUMNS,
  ],
  rows: [
    leadRow(1, 121, {
      id: '9e3779b1-6c1e-11f1-9d2b-000000000001',
      title: 'Boat lift for spring',
      value: '15000',
      value_currency: 'SEK',
      person_id: '1',
      organization_id: '101',
      owner_id: '11',
      expected_close_date: '2026-04-15',
      source_name: 'Manually created',
      add_time: '2026-03-02T08:00:05.250Z',
      update_time: '2026-03-02T10:01:05.250Z',
      label_ids: 'Hot|Cold / later',
      is_archived: 'false',
      Region: 'Inland',
      Services: 'Repair|Storage',
      Budget: '80000',
      Budget_currency: 'SEK',
      Site: 'Bryggan 2, Smögen',
      Site_country: null,
      Site_admin_area_level_1: null,
      Site_admin_area_level_2: null,
      Site_locality: 'Smögen',
      Site_sublocality: null,
      Site_route: null,
      Site_street_number: null,
      Site_subpremise: null,
      Site_postal_code: null,
      Site_formatted_address: null,
      Period: '2026-04-01',
      Period_until: '2026-04-30',
      'Call at': null,
      'Call at_timezone_name': null,
      'Open hours': null,
      'Open hours_until': null,
      'Open hours_timezone_name': null,
      Reference: null,
      'Second owner': null,
    }),
    leadRow(2, 122, { title: 'Quote for ropes', value: null, value_currency: null }),
    ...range(3, 520).map((n) => leadRow(n, n + 120)),
    leadRow(801, 921, { title: 'Asked twice', is_archived: 'true' }),
    leadRow(802, 922, { title: 'No answer', is_archived: 'true' }),
    ...range(1001, 1000 + OLD_LEADS).map((n) => leadRow(n, 60, { is_archived: 'true' })),
  ],
  // Those archived long ago are older; the vendor has no filter for them.
  since: { at: moment(639), ids: [519, 520, 801, 802].map(leadId) },
  raw: { id: 'id', text: 'title', textColumn: 'title' },
};

const ACTIVITIES: FakeObject = {
  key: 'activities',
  idField: 'id',
  changes: 'since',
  paging: 'cursor',
  columns: [
    'id',
    'subject',
    'type',
    'due_date',
    'due_time',
    'done',
    'deal_id',
    'person_id',
    'org_id',
    'note',
    'add_time',
    'update_time',
    // Not in the vendor's list of fields.
    'lead_id',
  ],
  rows: [
    row(301, 311, {
      id: '301',
      subject: 'Call about the pier',
      type: 'Call',
      due_date: '2026-03-20',
      due_time: '09:00:00',
      done: 'To do',
      deal_id: '201',
      person_id: '1',
      org_id: '101',
      note: null,
      add_time: '2026-03-02T13:01:05.000Z',
      update_time: '2026-03-02T13:11:05.000Z',
      lead_id: null,
    }),
    row(302, 312, { type: 'Lunch', done: 'Done', note: '<p>Likes the <b>blue</b> one</p>' }),
    row(303, 313, { type: 'Email', lead_id: '9e3779b1-6c1e-11f1-9d2b-000000000001' }),
  ],
  since: { at: moment(312), ids: ['302', '303'] },
  raw: { id: 'id', text: 'subject', textColumn: 'subject' },
};

const NOTES: FakeObject = {
  key: 'notes',
  idField: 'id',
  changes: 'since',
  paging: 'offset',
  columns: [
    'id',
    'content',
    'user_id',
    'person_id',
    'org_id',
    'add_time',
    'update_time',
    // Not in the vendor's list of fields.
    'deal_id',
    'lead_id',
  ],
  rows: [
    row(401, 416, {
      id: '401',
      content: '<p>Wants an offer<br>before Easter</p>',
      user_id: '11',
      person_id: '1',
      org_id: null,
      add_time: '2026-03-02T14:41:05.000Z',
      update_time: '2026-03-02T14:56:05.000Z',
      deal_id: '201',
      lead_id: null,
    }),
    row(402, 417, {
      content: 'Gate code 4 | 7',
      person_id: null,
      deal_id: null,
      lead_id: '9e3779b1-6c1e-11f1-9d2b-000000000001',
    }),
    ...range(403, 910).map((id) => row(id, id + 15, { content: `<p>Note ${id}</p>` })),
  ],
  since: { at: moment(923), ids: ['908', '909', '910'] },
  raw: { id: 'id', text: 'content', textColumn: 'content' },
};

const PRODUCTS: FakeObject = {
  key: 'products',
  idField: 'id',
  changes: 'since',
  paging: 'cursor',
  columns: [
    'id',
    'name',
    'code',
    'description',
    'unit',
    'tax',
    'prices',
    'add_time',
    'update_time',
  ],
  rows: [
    row(501, 521, {
      id: '501',
      name: 'Hull cleaning',
      code: 'ART-501',
      description: null,
      unit: 'h',
      tax: '25',
      prices:
        '[{"product_id":501,"price":450,"currency":"SEK","cost":200,"direct_cost":null},' +
        '{"product_id":501,"price":42.5,"currency":"EUR","cost":20,"direct_cost":null}]',
      add_time: '2026-03-02T16:21:05.000Z',
      update_time: '2026-03-02T16:41:05.000Z',
    }),
    row(502, 522, { name: 'Rope, 10 m', prices: null }),
    row(503, 523),
  ],
  since: { at: moment(523), ids: ['503'] },
  raw: { id: 'id', text: 'name', textColumn: 'name' },
};

const DEAL_PRODUCTS: FakeObject = {
  key: 'deal_products',
  idField: 'id',
  changes: 'full',
  paging: 'cursor',
  columns: [
    'id',
    'deal_id',
    'product_id',
    'name',
    'quantity',
    'item_price',
    'item_price_currency',
    'discount',
    'sum',
    'sum_currency',
    'add_time',
    'update_time',
  ],
  rows: [
    row(601, 601, {
      id: '601',
      deal_id: '201',
      product_id: '501',
      name: 'Hull cleaning',
      quantity: '2',
      item_price: '450',
      item_price_currency: 'SEK',
      discount: '0',
      sum: '900',
      sum_currency: 'SEK',
      add_time: '2026-03-02T18:01:05.000Z',
      update_time: '2026-03-02T18:01:05.000Z',
    }),
    row(602, 602, { deal_id: '201', product_id: '503', quantity: '1.5', item_price: '99.9' }),
    // Of an archived one.
    row(603, 603, { deal_id: '206', product_id: '502', name: 'Rope, 10 m', discount: '10' }),
  ],
  raw: { id: 'id', text: 'name', textColumn: 'name' },
};

/** The whole fake for the kit: the vendor's side, and what the source must make of it. */
export const pipedriveFake: SourceFake = {
  ...pipedriveVendor,
  // Two pages of archived leads, so that a row deleted between them is tried too (V9).
  world: () => pipedriveWorld(OLD_LEADS),
  objects: [ORGANIZATIONS, PERSONS, DEALS, LEADS, ACTIVITIES, NOTES, PRODUCTS, DEAL_PRODUCTS],
  pipelines: [
    {
      id: '1',
      label: 'Sales',
      object: 'deals',
      field: 'pipeline_id',
      stages: [
        { id: '21', label: 'Asked', order: 0, outcome: 'open' },
        { id: '22', label: 'Offer sent', order: 1, outcome: 'open' },
        { id: '23', label: 'Decided', order: 2, outcome: 'open' },
      ],
    },
    {
      id: '2',
      label: 'Service',
      object: 'deals',
      field: 'pipeline_id',
      stages: [
        { id: '24', label: 'Booked', order: 0, outcome: 'open' },
        { id: '25', label: 'Offer sent', order: 1, outcome: 'open' },
      ],
    },
  ],
  users: [
    { id: '11', name: 'Maja Lind', email: 'maja.lind@example.com', active: true, role: '1' },
    { id: '12', name: 'Nils Åberg', email: 'nils.aberg@example.com', active: true, role: '2' },
    { id: '13', name: 'Olga Berg', email: 'olga.berg@example.com', active: false, role: '2' },
  ],
  files: [
    { id: '701', name: 'drawing.pdf', size: 9216, object: 'deals', recordId: '201' },
    { id: '702', name: 'photo.jpg', size: 1024, object: 'persons', recordId: '1' },
    ...range(703, 821).map((id) => ({
      id: String(id),
      name: `scan-${id}.pdf`,
      size: 1024 * (1 + (id % 9)),
      object: 'persons',
      recordId: String(1 + (id % 40)),
    })),
  ],
  notices: [],
};

// ---------- a long list ----------

/** The text that brings a person of the long list to about 1 KB; it is different in every row. */
export const longText = (id: number): string => `K-${id}.`.repeat(160).slice(0, 640);

export interface LongList {
  /** How many persons there are; their ids are 1 to this number. */
  rows: number;
  /** Called for each good request for persons, before the answer: the id the page starts at. */
  asked(first: number): void | Promise<void>;
}

/**
 * The same vendor with a list of persons of any length. A person is made from its number when a page
 * asks for it, and no list of them is held; everything but the persons is the ordinary fake.
 */
export function pipedriveLong({ rows, asked }: LongList): SourceFake {
  const path = `${V2}/persons`;
  const world = (): FakeWorld => {
    const rest = pipedriveWorld();
    return {
      ...rest,
      async answer(req, tokens) {
        const { query } = req;
        const known = Object.keys(query).every((name) => name === 'limit' || name === 'cursor');
        const signedIn = tokens.has(req.headers['x-api-token'] ?? '');
        if (req.path !== path || req.method !== 'GET' || !known || !signedIn) {
          return rest.answer(req, tokens);
        }
        const limit = amount(query.limit, 100);
        if (!(limit >= 1 && limit <= 500)) return refused(400, 'limit');
        const place = query.cursor === undefined ? { path, after: 0 } : placeOf(query.cursor);
        if (place === null || place.path !== path) return refused(400, 'Invalid cursor');
        const after = place.after as number;
        await asked(after + 1);
        const end = Math.min(after + limit, rows);
        const data = range(after + 1, end).map((id) =>
          person(id, { custom_fields: { [CUSTOM.personNumber]: longText(id) } }),
        );
        const cursor = Buffer.from(JSON.stringify({ path, after: end })).toString('base64');
        const next = end < rows ? cursor : null;
        return json(200, { success: true, data, additional_data: { next_cursor: next } });
      },
    };
  };
  return { ...pipedriveFake, world };
}
