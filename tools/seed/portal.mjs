// The demonstration portal (TUI23S04): a company's own customers in the workspaces `nordic` and
// `globex` of the seed. `pnpm seed:portal [--target dev|e2e]`, after `pnpm seed`; safe to run again.
// `pnpm dev:stack` runs it for the target `dev` and `pnpm test:portal` for its own database; no
// other suite sees it.
//   both   the features of FEATURES by override, and one published layer: the record type `x_ticket`,
//          the portal roles `x_customer` and `x_quote_link`, pages and menu items of the portal,
//          and one page for members only.
//   nordic the portal on, with the company's colours; two customer companies that must never meet,
//          Alpha (anna@alpha.test) and Beta (bo@beta.test), and nils@none.test, who has no role
//          and no record. Browser tests read and write records here and change no setting.
//   globex the same layer and one customer company, the portal off and nobody invited: browser
//          tests that switch, publish, invite or give roles do it here.
// The ids of `portalSeed` are fixed (made once with `newId()`), so a test names a row without
// asking the database; this file imports nothing at its top but what Node has, so that the helpers
// of the browser tests can import it.
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

export const PORTAL_COMPANIES = ['nordic', 'globex'];

/** The features both companies have by override; no plan is asked for them. */
export const PORTAL_SEED_FEATURES = [
  'portal',
  'portal.links',
  'portal.domains',
  'files.attachments',
  'builder.role_apps',
];

/** The colours of nordic, as the portal draws them. */
export const NORDIC_COLORS = { primary: '#1d4ed8', accent: '#c2410c' };

/** The titles of the page for members only: no customer may ever read it. */
export const STAFF_PAGE_TITLE = 'Staff only: margin review';

/** The record types of the CRM template that the portal shows (the seed checks each one). */
const TEMPLATE_TYPES = {
  company: '0190f200-0000-7000-8000-000000000101',
  contact: '0190f200-0000-7000-8000-000000000102',
  deal: '0190f200-0000-7000-8000-000000000103',
  quote: '0190f200-0000-7000-8000-000000000106',
  quote_line: '0190f200-0000-7000-8000-000000000107',
};

// ---------- ids ----------

const layer = {
  x_ticket: '01a2c56f-ad00-7060-8358-1bf43d6d06b8',
  x_title: '01a2c56f-ad00-7061-bec8-063a7666bc90',
  x_text: '01a2c56f-ad00-7062-aeb9-2ef704c7f0a7',
  x_status: '01a2c56f-ad00-7063-8053-515a70303a63',
  x_company: '01a2c56f-ad00-7064-938b-7bac2e2a3c33',
  x_files: '01a2c56f-ad00-7065-be32-d397d6fd709e',
  x_agent: '01a2c56f-ad00-7066-9720-de5bec7121e0',
  x_internal_note: '01a2c56f-ad00-7067-b82e-2991445346b4',
  x_customer: '01a2c56f-ad00-7068-af71-f48591a22522',
  x_quote_link: '01a2c56f-ad00-7069-ba9b-452afc4ce0a8',
  x_portal_home: '01a2c56f-ad00-706a-90a4-461e74472dcb',
  x_portal_quote: '01a2c56f-ad00-706b-b44e-ec4e560b7d4c',
  x_portal_tickets: '01a2c56f-ad00-706c-9b4e-1837c9575d12',
  x_portal_ticket: '01a2c56f-ad00-706d-8e41-0c2ce3057467',
  x_portal_ticket_new: '01a2c56f-ad00-706e-984f-b304972f567b',
  x_portal_staff: '01a2c56f-ad00-706f-9e08-6853c20fee99',
  x_nav_portal_home: '01a2c56f-ad00-7070-b39b-631df7c00be8',
  x_nav_portal_tickets: '01a2c56f-ad00-7071-965d-1e9616d43b7b',
};

/** The ids of the blocks of the pages. */
const nodes = {
  homeText: '01a2c56f-ad00-7072-bf56-44423bd76eaa',
  homeList: '01a2c56f-ad00-7073-863d-5b550c330bcd',
  quoteText: '01a2c56f-ad00-7074-90ea-3730df0889b0',
  quoteDetail: '01a2c56f-ad00-7075-940d-5f06e09fc203',
  quoteLines: '01a2c56f-ad00-7076-8cbe-c9b585baee4b',
  ticketsList: '01a2c56f-ad00-7077-9843-97a3558c544e',
  ticketText: '01a2c56f-ad00-7078-858b-bc7938159f0b',
  ticketDetail: '01a2c56f-ad00-7079-841e-2b1375817c28',
  ticketForm: '01a2c56f-ad00-707a-8e50-5b1eb84789e6',
  ticketNewForm: '01a2c56f-ad00-707b-8904-97ce8c7e7e5b',
  staffText: '01a2c56f-ad00-707c-adcb-386841c13146',
};

/**
 * The ids by company and key: the layer's objects, the template's types (the same in both), and
 * each company's records, files and people.
 */
export const portalSeed = {
  nordic: {
    ...TEMPLATE_TYPES,
    ...layer,
    alpha: '01a2c56f-ad00-707d-9f71-bc92c5987e04',
    beta: '01a2c56f-ad00-707e-a3ee-e8dcc08e0243',
    alpha_contact: '01a2c56f-ad00-707f-a6c1-9764fdc67b42',
    beta_contact: '01a2c56f-ad00-7080-8d21-faf812362a89',
    alpha_deal: '01a2c56f-ad00-7081-9730-6546dbb96e6a',
    beta_deal: '01a2c56f-ad00-7082-879f-e20eacfcfa72',
    alpha_quote: '01a2c56f-ad00-7083-b617-cf732c1e4e68',
    alpha_quote_2: '01a2c56f-ad00-7084-86a1-2497ee526024',
    beta_quote: '01a2c56f-ad00-7085-8c53-130b19c20e73',
    alpha_line_1: '01a2c56f-ad00-7086-a8bc-a48b88fe4164',
    alpha_line_2: '01a2c56f-ad00-7087-9dd5-8182b82ef849',
    alpha_line_3: '01a2c56f-ad00-7088-a231-6fa2897506b1',
    beta_line_1: '01a2c56f-ad00-7089-9f8b-5420fa3ab2c8',
    alpha_ticket: '01a2c56f-ad00-708a-874b-1ac6d103fa5e',
    beta_ticket: '01a2c56f-ad00-708b-9d88-db5eb2af85fd',
    file_clean: '01a2c56f-ad00-708c-92ab-4eee3b6478eb',
    file_waiting: '01a2c56f-ad00-708d-81f6-9221756de2e3',
    file_blocked: '01a2c56f-ad00-708e-990b-8c825efa6d1a',
    anna: '01a2c56f-ad00-708f-bb39-1f0d571f6f06',
    bo: '01a2c56f-ad00-7090-b808-e78b55860158',
    nils: '01a2c56f-ad00-7091-b50a-40fc8f8e43a9',
  },
  globex: {
    ...TEMPLATE_TYPES,
    ...layer,
    gamma: '01a2c56f-ad00-7092-ae90-6e819c74b6f1',
    gamma_contact: '01a2c56f-ad00-7093-ae74-98b451d62e37',
    gamma_deal: '01a2c56f-ad00-7094-a6c3-bb8b93d4f4a4',
    gamma_quote: '01a2c56f-ad00-7095-affa-07b25ad1dde4',
    gamma_line_1: '01a2c56f-ad00-7096-9d80-66cbb3dab1f0',
    gamma_line_2: '01a2c56f-ad00-7097-b44e-a5ee4ccd9a13',
    gamma_ticket: '01a2c56f-ad00-7098-b730-92a27dd81ade',
  },
};

/** The three people of nordic: `customer` is the key of their company's record, null for none. */
export const PORTAL_PEOPLE = {
  anna: { email: 'anna@alpha.test', name: 'Anna Alpha', customer: 'alpha' },
  bo: { email: 'bo@beta.test', name: 'Bo Beta', customer: 'beta' },
  nils: { email: 'nils@none.test', name: 'Nils Nobody', customer: null },
};

/** The customer company that a person of a company stands for when a test names none. */
export const PORTAL_FIRST_CUSTOMER = { nordic: 'alpha', globex: 'gamma' };

/**
 * What each company has: its customer companies, each with its records, and its tickets. A ticket
 * is written by `by` (the customer themselves, who may then change it) or else by the admin.
 */
const DATA = {
  nordic: {
    customers: [
      {
        key: 'alpha',
        name: 'Alpha Cooperative',
        contact: ['alpha_contact', 'Anna', 'Alpha'],
        deal: ['alpha_deal', 'Alpha heat pumps'],
        quotes: [
          {
            key: 'alpha_quote',
            status: 'sent',
            lines: [
              ['alpha_line_1', 'Heat pump', 2, 420000],
              ['alpha_line_2', 'Installation', 1, 150000],
            ],
          },
          {
            key: 'alpha_quote_2',
            status: 'accepted',
            lines: [['alpha_line_3', 'Service visit', 3, 9000]],
          },
        ],
        ticket: {
          key: 'alpha_ticket',
          title: 'Alpha asks about the delivery date',
          text: 'When does the heat pump arrive?',
          note: 'Alpha pays late; ask finance first.',
          by: 'anna',
          files: true,
        },
      },
      {
        key: 'beta',
        name: 'Beta Works',
        contact: ['beta_contact', 'Bo', 'Beta'],
        deal: ['beta_deal', 'Beta roof panels'],
        quotes: [
          {
            key: 'beta_quote',
            status: 'sent',
            lines: [['beta_line_1', 'Roof panels', 12, 31000]],
          },
        ],
        ticket: {
          key: 'beta_ticket',
          title: 'Beta reports a loose cable',
          text: 'A cable hangs from the roof.',
          note: 'Beta has a second contract pending.',
          by: 'bo',
        },
      },
    ],
  },
  globex: {
    customers: [
      {
        key: 'gamma',
        name: 'Gamma Studio',
        contact: ['gamma_contact', 'Gina', 'Gamma'],
        deal: ['gamma_deal', 'Gamma lighting'],
        quotes: [
          {
            key: 'gamma_quote',
            status: 'sent',
            lines: [
              ['gamma_line_1', 'Studio light', 4, 26000],
              ['gamma_line_2', 'Dimmer', 4, 4000],
            ],
          },
        ],
        ticket: {
          key: 'gamma_ticket',
          title: 'Gamma asks for a manual',
          text: 'Where is the manual of the dimmer?',
          note: 'Send it with the invoice.',
        },
      },
    ],
  },
};

/** The files of the ticket that has them: one clean, one waiting for the scanner, one blocked. */
const FILES = [
  { key: 'file_clean', name: 'delivery-plan.txt', status: 'clean' },
  { key: 'file_waiting', name: 'photo-of-the-site.txt', status: 'scanning' },
  { key: 'file_blocked', name: 'invoice-scan.txt', status: 'infected' },
];

// ---------- the layer ----------

const text = (en) => ({ en });
const choice = (id, label) => ({ id, label: text(label) });
const column = (field) => ({ field });
const eq = (field, variable) => ({ op: 'eq', left: { field }, right: { var: variable } });
const ofUser = (field, variable) => ({ v: 1, root: eq(field, variable) });
const all = { allow: true };

/**
 * The objects of the layer, from the effective document of the tenant (`template`, by key): the
 * objects that are added or changed, and the rules of the template's member roles on `x_ticket`.
 */
function layerObjects(published, company) {
  // A key names one object within its kind: the CRM has a page `company` beside the type.
  const template = (kind, key) => {
    const found = published.find((o) => o.kind === kind && o.key === key);
    if (!found) throw new Error(`seed:portal: the workspace has no "${key}" (is the CRM seeded?)`);
    return found;
  };
  for (const [key, id] of Object.entries(TEMPLATE_TYPES)) {
    if (template('record_type', key).id !== id)
      throw new Error(`seed:portal: "${key}" has another id than ${id}`);
  }
  const fieldId = (typeKey, key) => {
    const typeId = TEMPLATE_TYPES[typeKey];
    const found = published.find(
      (o) => o.kind === 'field' && o.key === key && o.body.typeId === typeId,
    );
    if (!found) throw new Error(`seed:portal: ${typeKey} has no field "${key}"`);
    return found.id;
  };
  const id = portalSeed[company];
  const wanted = [];
  const want = (key, kind, body) => wanted.push({ id: id[key], key, kind, body });

  want('x_ticket', 'record_type', {
    name: text('Ticket'),
    pluralName: text('Tickets'),
    storage: 'json',
    labelFieldId: id.x_title,
  });
  const field = (key, order, name, body) =>
    want(key, 'field', { typeId: id.x_ticket, order, name: text(name), ...body });
  field('x_title', 10, 'Title', { type: 'text', required: true });
  field('x_text', 20, 'What is it about?', { type: 'longText' });
  field('x_status', 30, 'Status', {
    type: 'choice',
    options: [choice('open', 'Open'), choice('answered', 'Answered')],
    defaultValue: { formula: '"open"' },
  });
  field('x_company', 40, 'Company', {
    type: 'reference',
    targetTypeId: TEMPLATE_TYPES.company,
    indexed: true,
  });
  field('x_files', 50, 'Files', { type: 'attachment' });
  field('x_agent', 60, 'Handled by', { type: 'user' });
  field('x_internal_note', 70, 'Internal note', { type: 'longText' });

  const lines = fieldId('quote_line', 'quote');
  const via = (...fields) => ({ allow: true, via: fields.map((f) => ({ field: f })) });
  const portalRole = (key, name, rules) =>
    want(key, 'role', { name: text(name), grants: {}, rules, audience: 'portal' });
  // The company too, which is asked of the changed row as well (permissions.md §4.3): with the maker
  // alone, a customer could move their ticket to another customer's company, who would then read it.
  const own = {
    allow: true,
    when: {
      v: 1,
      root: {
        op: 'and',
        args: [eq('createdBy', 'user.id'), eq(id.x_company, 'user.portalRecord')],
      },
    },
  };
  portalRole('x_customer', 'Customer', {
    [TEMPLATE_TYPES.company]: {
      read: { allow: true, when: ofUser('id', 'user.portalRecord') },
    },
    [TEMPLATE_TYPES.contact]: { read: via(fieldId('contact', 'company')) },
    // A condition and not `via`: a link rule follows one step (permissions.md §3.2), so the lines
    // of a quote and its total are read only when the quote's own rule needs no link.
    [TEMPLATE_TYPES.quote]: {
      read: { allow: true, when: ofUser(fieldId('quote', 'company'), 'user.portalRecord') },
    },
    [TEMPLATE_TYPES.quote_line]: { read: via(lines) },
    [id.x_ticket]: {
      read: via(id.x_company),
      create: via(id.x_company),
      update: own,
      delete: own,
      fields: { [id.x_internal_note]: 'hidden' },
    },
  });
  portalRole('x_quote_link', 'Holder of a link to a quote', {
    [TEMPLATE_TYPES.quote]: {
      read: { allow: true, when: ofUser('id', 'user.portalRecord') },
    },
    [TEMPLATE_TYPES.quote_line]: { read: via(lines) },
  });

  const customer = [id.x_customer];
  const page = (key, title, root, more = {}) =>
    want(key, 'page', { title: text(title), params: [], vars: [], roles: customer, ...more, root });
  const node = (key, type, settings, more = {}) => ({
    id: nodes[key],
    type,
    v: type === 'list' ? 2 : 1,
    settings,
    ...more,
  });
  const open = (pageKey, params) => ({ do: 'openPage', pageId: id[pageKey], ...params });
  const thisRecord = { params: { id: { field: 'id' } } };
  const byId = { params: [{ name: 'id', type: 'id', required: true }] };
  const list = (key, typeId, columns, more, on) =>
    node(
      key,
      'list',
      { typeId, columns: columns.map(column), sort: [], pageSize: 10, userFilter: false, ...more },
      on ? { on } : {},
    );
  const say = (key, en, children) =>
    node(key, 'text', { text: text(en) }, children ? { children } : {});

  page(
    'x_portal_home',
    'Home',
    say('homeText', 'Welcome. Here are the quotes we prepared for you.', [
      list(
        'homeList',
        TEMPLATE_TYPES.quote,
        ['number', 'status', 'total'].map((k) => fieldId('quote', k)),
        {},
        { rowClick: open('x_portal_quote', thisRecord) },
      ),
    ]),
  );
  page(
    'x_portal_quote',
    'Quote',
    say('quoteText', 'Your quote.', [
      node('quoteDetail', 'detail', {
        typeId: TEMPLATE_TYPES.quote,
        recordId: { var: 'page.id' },
        sections: [
          {
            title: text('Quote'),
            fields: ['number', 'status', 'issued_on', 'valid_until', 'total', 'deal'].map((k) =>
              fieldId('quote', k),
            ),
          },
        ],
      }),
      list(
        'quoteLines',
        TEMPLATE_TYPES.quote_line,
        ['product', 'quantity', 'unit_price', 'amount'].map((k) => fieldId('quote_line', k)),
        {
          filter: { v: 1, root: { op: 'eq', left: { field: lines }, right: { var: 'page.id' } } },
        },
      ),
    ]),
    { ...byId, roles: [id.x_customer, id.x_quote_link] },
  );
  page(
    'x_portal_tickets',
    'Tickets',
    list(
      'ticketsList',
      id.x_ticket,
      [id.x_title, id.x_status],
      { createLabel: text('New ticket') },
      { rowClick: open('x_portal_ticket', thisRecord), create: open('x_portal_ticket_new') },
    ),
  );
  const sections = (fields) => [{ title: text('Ticket'), fields }];
  page(
    'x_portal_ticket',
    'Ticket',
    say('ticketText', 'Your ticket.', [
      node(
        'ticketDetail',
        'detail',
        {
          typeId: id.x_ticket,
          recordId: { var: 'page.id' },
          showDelete: true,
          sections: sections([
            id.x_title,
            id.x_text,
            id.x_status,
            id.x_company,
            id.x_files,
            id.x_agent,
            id.x_internal_note,
          ]),
        },
        { on: { deleted: open('x_portal_tickets') } },
      ),
      node('ticketForm', 'form', {
        typeId: id.x_ticket,
        mode: 'edit',
        recordId: { var: 'page.id' },
        sections: sections([id.x_title, id.x_text, id.x_files]),
      }),
    ]),
    byId,
  );
  page(
    'x_portal_ticket_new',
    'New ticket',
    node(
      'ticketNewForm',
      'form',
      {
        typeId: id.x_ticket,
        mode: 'create',
        sections: sections([id.x_title, id.x_text, id.x_company, id.x_files]),
      },
      {
        on: {
          saved: open('x_portal_ticket', thisRecord),
          cancelled: open('x_portal_tickets'),
        },
      },
    ),
  );
  // Without roles: every member sees it, and the portal drops it (configuration.md §5.13).
  want('x_portal_staff', 'page', {
    title: text(STAFF_PAGE_TITLE),
    params: [],
    vars: [],
    root: say('staffText', 'Margins are reviewed on the first Monday of the month.'),
  });

  const menu = (key, label, order, pageKey) =>
    want(key, 'nav_item', { label: text(label), order, pageId: id[pageKey], roles: customer });
  menu('x_nav_portal_home', 'Home', 1000, 'x_portal_home');
  menu('x_nav_portal_tickets', 'Tickets', 1010, 'x_portal_tickets');

  // The members of the workspace work with tickets: their roles of the template get the rules.
  const full = { read: all, create: all, update: all, delete: all };
  for (const [key, rule] of [
    ['admin', full],
    ['sales', full],
    ['viewer', { read: all }],
  ]) {
    const role = template('role', key);
    wanted.push({
      id: role.id,
      key,
      kind: 'role',
      body: { ...role.body, rules: { ...role.body.rules, [id.x_ticket]: rule } },
    });
  }
  return wanted;
}

// ---------- the seed ----------

/** What `seedPortal` needs, loaded when it runs (the browser tests import this file for its ids). */
async function modules() {
  const db = await import('../../packages/db/src/index.ts');
  const cfg = await import('../../packages/config/src/server/index.ts');
  const { effectiveConfig, toSchemaView } = await import('../../packages/config/src/index.ts');
  const { createRecordStore } = await import('../../packages/records/src/index.ts');
  const { systemPolicy } = await import('../../packages/records/src/system.ts');
  const { objectStore } = await import('../../packages/server/src/adapters/object-store.ts');
  const { loadDbEnv } = await import('../../packages/db/src/env.ts');
  const { connectSeed } = await import('./connect.mjs');
  return {
    db,
    cfg,
    effectiveConfig,
    toSchemaView,
    createRecordStore,
    systemPolicy,
    objectStore,
    loadDbEnv,
    connectSeed,
  };
}

async function overrideFeatures(m, tenantId) {
  const features = JSON.stringify(Object.fromEntries(PORTAL_SEED_FEATURES.map((k) => [k, true])));
  const sql = m.connectSeed(m.loadDbEnv('admin', process.env).platformUrl);
  try {
    await sql.unsafe(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || $2::text::jsonb`,
      [tenantId, features],
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** Publishes the layer when the effective document differs from it; resolves to its schema. */
async function publishLayer(m, company, tdb, actor) {
  const effective = async () => m.effectiveConfig(await m.cfg.loadConfigInput(tdb.tenantId, []));
  const before = (await effective()).objects;
  const have = new Map(before.map((o) => [o.id, o]));
  const ops = [];
  for (const object of layerObjects(before, company)) {
    const old = have.get(object.id);
    if (!old) ops.push({ op: 'add', object });
    else if (!isDeepStrictEqual(old.body, object.body)) {
      ops.push({ op: 'update', id: object.id, body: object.body });
    }
  }
  if (ops.length > 0) {
    const draft = await m.cfg.getDraft(tdb);
    const view = await m.cfg.applyDraftOps(tdb, actor, { expectedRev: draft.rev, ops });
    await m.cfg.publish(tdb, actor, {
      baseVersion: view.baseVersion,
      expectedRev: view.rev,
      note: 'seed: portal',
    });
  }
  return { schema: m.toSchemaView(await effective()), published: ops.length > 0 };
}

/** One row of the seed written through `commitChange`, only when `missing` says it is not there. */
async function write(m, tdb, actor, { action, kind, id, missing, sql, params }) {
  const [found] = await tdb.read((tx) => tx.query(missing.sql, [tx.tenantId, ...missing.params]));
  if (found) return false;
  await m.db.commitChange(tdb, {
    actor,
    action,
    object: { kind, id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(sql, [tx.tenantId, ...params]);
    },
    audit: () => ({ seed: 'portal' }),
    events: () => [{ topic: 'portal.seed.written', payload: { id } }],
  });
  return true;
}

/** The records, files and people of one company. */
async function seedData(m, company, tdb, actor, schema) {
  const id = portalSeed[company];
  const storeAs = (userId) =>
    m.createRecordStore({
      db: tdb,
      schema,
      policy: m.systemPolicy(),
      actor: { ...actor, userId },
    });
  const admin = storeAs(actor.userId);
  const typeOf = (key) => {
    const type = schema.types.find((t) => t.id === id[key]);
    if (!type) throw new Error(`seed:portal: no record type ${key}`);
    return type;
  };
  const record = async (store, typeKey, key, values) => {
    const type = typeOf(typeKey);
    if (await store.get(type.id, id[key])) return;
    const byFieldId = Object.fromEntries(
      Object.entries(values).map(([name, value]) => {
        const field = type.fields.find((f) => f.key === name);
        if (!field) throw new Error(`seed:portal: ${type.key} has no field "${name}"`);
        return [field.id, value];
      }),
    );
    try {
      await store.create(type.id, { id: id[key], values: byFieldId });
    } catch (error) {
      // Somebody deleted it (Anna's ticket page has a button for that): it stays deleted, and the
      // next `pnpm dev:stack` still starts.
      if (!error?.issues?.some((i) => i.path === 'id' && i.code === 'id_taken')) throw error;
    }
  };
  const stage = typeOf('deal').fields.find((f) => f.key === 'stage')?.options?.[0]?.id;

  for (const c of DATA[company].customers) {
    await record(admin, 'company', c.key, { name: c.name });
    const [contact, first, last] = c.contact;
    await record(admin, 'contact', contact, {
      first_name: first,
      last_name: last,
      company: id[c.key],
    });
    const [deal, dealName] = c.deal;
    await record(admin, 'deal', deal, { name: dealName, stage, company: id[c.key] });
    for (const quote of c.quotes) {
      await record(admin, 'quote', quote.key, {
        status: quote.status,
        company: id[c.key],
        contact: id[contact],
        deal: id[deal],
      });
      for (const [position, [key, product, quantity, price]] of quote.lines.entries()) {
        await record(admin, 'quote_line', key, {
          quote: id[quote.key],
          position: position + 1,
          product,
          quantity,
          unit_price: { amount: price, currency: 'EUR' },
        });
      }
    }
  }

  // The people before the tickets: a customer's own ticket is written in their name.
  if (company === 'nordic') {
    for (const [key, person] of Object.entries(PORTAL_PEOPLE)) {
      const linked = person.customer !== null;
      await write(m, tdb, actor, {
        action: 'portal.user.invite',
        kind: 'portal_user',
        id: id[key],
        missing: {
          // By the id too: somebody may have given the person another address.
          sql: `select 1 from tenant.portal_users
                 where tenant_id = $1::uuid and (email = $2 or id = $3::uuid)`,
          params: [person.email, id[key]],
        },
        sql: `insert into tenant.portal_users
                (tenant_id, id, email, name, status, record_type_id, record_id, invited_by, role_ids)
              values ($1::uuid, $2::uuid, $3, $4, 'invited', $5::uuid, $6::uuid, $7::uuid,
                      $8::uuid[])`,
        params: [
          id[key],
          person.email,
          person.name,
          linked ? id.company : null,
          linked ? id[person.customer] : null,
          actor.userId,
          linked ? [id.x_customer] : [],
        ],
      });
    }
  }

  for (const c of DATA[company].customers) {
    const ticket = c.ticket;
    const author = ticket.by ? id[ticket.by] : actor.userId;
    const store = storeAs(author);
    const exists = await admin.get(id.x_ticket, id[ticket.key]);
    if (!exists && ticket.files) await seedFiles(m, company, tdb, { ...actor, userId: author });
    await record(store, 'x_ticket', ticket.key, {
      x_title: ticket.title,
      x_text: ticket.text,
      x_company: id[c.key],
      x_internal_note: ticket.note,
      ...(ticket.files ? { x_files: FILES.map((f) => id[f.key]) } : {}),
    });
    if (ticket.files) await judgeFiles(m, company, tdb, actor);
  }
}

/**
 * The files of the ticket, uploaded by its author and not yet judged: a save claims only a file
 * that is `scanning` or `clean`, so the blocked one is judged after it (`judgeFiles`). The one that
 * waits says the sweep asked for it far ahead, so that it stays waiting.
 */
async function seedFiles(m, company, tdb, actor) {
  const id = portalSeed[company];
  const store = m.objectStore();
  if (!store) throw new Error('seed:portal: no object store is configured');
  const made = await tdb.read((tx) =>
    tx.query(
      `select id::text as id from tenant.file_objects
        where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [tx.tenantId, FILES.map((f) => id[f.key])],
    ),
  );
  // A file that has its row keeps the bytes it has, or has lost (the blocked one, a swept one).
  for (const file of FILES.filter((f) => !made.some((row) => row.id === id[f.key]))) {
    const bytes = new TextEncoder().encode(`${file.name}: a file of the demonstration portal.\n`);
    await store.write({
      tenantId: tdb.tenantId,
      fileId: id[file.key],
      contentType: 'text/plain',
      bytes,
    });
    await write(m, tdb, actor, {
      action: 'file.store',
      kind: 'file',
      id: id[file.key],
      missing: {
        sql: 'select 1 from tenant.file_objects where tenant_id = $1::uuid and id = $2::uuid',
        params: [id[file.key]],
      },
      sql: `insert into tenant.file_objects
              (tenant_id, id, kind, name, content_type, size, sha256, status, scanned_at,
               uploaded_by)
            values ($1::uuid, $2::uuid, 'attachment', $3, 'text/plain', $4::bigint, $5, $6,
                    $7::timestamptz, $8::uuid)`,
      params: [
        id[file.key],
        file.name,
        bytes.byteLength,
        createHash('sha256').update(bytes).digest('hex'),
        file.status === 'clean' ? 'clean' : 'scanning',
        file.status === 'clean' ? new Date().toISOString() : '2100-01-01T00:00:00Z',
        actor.userId,
      ],
    });
  }
}

/** The blocked file gets its verdict and loses its bytes, as the scan job does it. */
async function judgeFiles(m, company, tdb, actor) {
  const id = portalSeed[company];
  for (const file of FILES.filter((f) => f.status === 'infected')) {
    const written = await write(m, tdb, actor, {
      action: 'file.scan',
      kind: 'file',
      id: id[file.key],
      missing: {
        sql: `select 1 from tenant.file_objects
               where tenant_id = $1::uuid and id = $2::uuid and status = 'infected'`,
        params: [id[file.key]],
      },
      sql: `update tenant.file_objects
               set status = 'infected', scanned_at = now(), deleted_at = now()
             where tenant_id = $1::uuid and id = $2::uuid`,
      params: [id[file.key]],
    });
    if (written) await m.objectStore()?.remove({ tenantId: tdb.tenantId, fileId: id[file.key] });
  }
}

/**
 * Makes the demonstration portal in the two workspaces, each already a CRM workspace with its
 * member roles: `companies.<name>` is `{ tenantId, ownerId }`, `ownerId` the member in whose name
 * it is written. A second run writes nothing to the tenants' tables.
 */
export async function seedPortal(companies) {
  const m = await modules();
  for (const company of PORTAL_COMPANIES) {
    const { tenantId, ownerId } = companies[company];
    const tdb = m.db.getTenantDb(tenantId);
    const actor = { userId: ownerId, staffId: null, requestId: 'seed-portal' };
    await overrideFeatures(m, tenantId);
    const { schema, published } = await publishLayer(m, company, tdb, actor);
    await seedData(m, company, tdb, actor, schema);
    if (company === 'nordic') {
      await m.db.platformApi('admin').branding_set(tenantId, { colors: NORDIC_COLORS });
      await write(m, tdb, actor, {
        action: 'portal.settings.set',
        kind: 'portal_settings',
        id: tenantId,
        missing: {
          sql: 'select 1 from tenant.portal_settings where tenant_id = $1::uuid and enabled',
          params: [],
        },
        sql: `insert into tenant.portal_settings (tenant_id, enabled, updated_by)
              values ($1::uuid, true, $2::uuid)
              on conflict (tenant_id) do update
                set enabled = true, version = portal_settings.version + 1, updated_at = now()`,
        params: [ownerId],
      });
    }
    console.log(`seed:portal: ${company} ready${published ? ' (layer published)' : ''}`);
  }
}

/** `pnpm seed:portal`: finds the two workspaces of the seed in the local database of the target. */
async function main(argv) {
  const { commandEnv, localDbEnv, targetFromArgs } = await import('../../packages/db/src/env.ts');
  const target = targetFromArgs(argv) ?? 'dev';
  commandEnv(target); // refuses an unknown target
  const { envFile, LOCAL_ADMIN_AUTH_SECRET } = await import('../dev/lib.mjs');
  Object.assign(process.env, envFile(target), localDbEnv(target));
  const { requireLocalDatabase } = await import('./local.mjs');
  requireLocalDatabase();
  process.env.APP_DOMAIN ||= 'localhost:3000';
  process.env.APP_ENV ||= 'development';
  process.env.ADMIN_AUTH_SECRET ||= LOCAL_ADMIN_AUTH_SECRET;
  const m = await modules();
  const { findOrCreateUser } = await import('../../packages/server/src/auth/index.ts');
  const companies = {};
  const sql = m.connectSeed(m.loadDbEnv('admin', process.env).platformUrl);
  try {
    for (const company of PORTAL_COMPANIES) {
      const found = await sql.unsafe(
        `select distinct tenant_id::text as id from platform.tenant_domains
          where hostname like $1`,
        [`${company}.%`],
      );
      if (found.length !== 1) {
        throw new Error(`seed:portal: not exactly one workspace ${company}; run pnpm seed first`);
      }
      companies[company] = { tenantId: found[0].id };
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
  for (const company of PORTAL_COMPANIES) {
    companies[company].ownerId = await findOrCreateUser(`admin@${company}.test`);
  }
  await seedPortal(companies);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).then(
    () => process.exit(0),
    (error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    },
  );
}
