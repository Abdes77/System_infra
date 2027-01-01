// pnpm seed [--target dev|e2e] [--storage 1|2] [--urls-from-env]: platform data, templates and the
// demo tenants. Safe to run again. `--urls-from-env` seeds the databases the environment's URLs name
// (the variables of `erp_migrator`, `erp_admin` and `erp_client`) instead of a local target, each of
// which must be on this machine (`localUrlsProblem`): `pnpm rehearse:standby` seeds a private cluster
// of tools/standby/pg-local.mjs with it. `--storage` is the form new tenants' configurations are
// stored in (1 whole documents, 2 rows per object; default 2), so a rehearsal can seed tenants in
// the old form.
//   acme, globex  the newest CRM template, users admin@, sales@, viewer@<name>.test with the role
//                 of that name, ten records per record type (none of a document table); acme
//                 also has sales2@acme.test (for tests that change roles), names for all of these
//                 but the administrator (`PEOPLE`), branding (logo and two colours) and a working
//                 inbox and schedule (tools/seed/inbox-demo.mjs), whose record types get no
//                 generic records
//   nordic        as acme, users admin@, sales@, viewer@ and branch@ (role sales), with the keys of
//                 NORDIC_FEATURES by override, for the browser tests of units, roles, access,
//                 network and the audit log
//   basic         the same users and records as globex on the plan `basic` (BASIC_PLAN: `builder`,
//                 `core` and `org.units`, not public) without an override: the browser tests that
//                 need a workspace without a feature sign in here (e2e/README.md)
//   flows         the same users and records as globex without an override: the workspace of the
//                 browser tests of the workflows, which get their keys from tools/e2e/reset.mjs;
//                 sales@ and viewer@ have a name (`PEOPLE`)
//   gallery       CRM plus its own layer (tools/seed/gallery.mjs), users admin@ and member@ (the
//                 member has a name of `PEOPLE`; no other user outside acme and flows has one)
//   fjord         CRM, users as globex, for the browser tests of the AI chat: the keys of
//                 FJORD_FEATURES by override and the button workflow "Close the task"
//   multi@demo.test belongs to acme and globex
//   staff         owner@staff.test and support@staff.test (roles owner and support) for the admin
//                 app, each with an enrolled authenticator whose known Base32 test secret is in
//                 SEEDED_STAFF (packages/server-admin/src/auth/users.ts): add it to an
//                 authenticator app, or compute the code with totpCode(). Signed with
//                 ADMIN_AUTH_SECRET, the local one of tools/dev/lib.mjs when it is unset.
// Tenants are made by `provision` (packages/server/src/provision.ts) from a paid signup: the
// tenant, the organization, the first configuration version and the owner's role; the seed then
// adds the other members and their roles.
import { fileURLToPath } from 'node:url';
import {
  commandEnv,
  DbEnvError,
  localDbEnv,
  loadDbEnv as readDbEnv,
  targetFromArgs,
} from '../../packages/db/src/env.ts';
import { typedTable } from '../../packages/records/src/model/index.ts';
import { LOCAL_ADMIN_AUTH_SECRET, LOCAL_TENANT_SECRETS_KEYS } from '../dev/lib.mjs';
import { errorText, standbyCleaner } from '../standby/secrets.mjs';
import { isOnThisMachine, requireLocalDatabase } from './local.mjs';

const DOMAIN = 'localhost';
// The domain the workspaces live under, from the caller's TENANT_DOMAIN (host part, no port);
// unset means the same as APP_DOMAIN, so `acme.localhost` (rehearsals, restore checks).
const tenantHostDomain = () =>
  (process.env.TENANT_DOMAIN ?? '').trim().toLowerCase().replace(/:\d*$/, '').replace(/\.$/, '') ||
  DOMAIN;
const PORT = 3000;
const SEATS = 50;
const PLAN = 'standard';
const TEMPLATE = 'crm';
const RECORDS_PER_TYPE = 10;
const GALLERY_ITEMS = 30;

// A 1x1 PNG, the logo of acme.
const LOGO_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64',
);
const ACME_COLORS = { primary: '#0f766e', accent: '#f59e0b' };
// The made-up names of acme's members, of two of flows and of the member of gallery, whom the page
// `Timeline` mentions (the people lookup finds nobody without a name). Every other user has none, as
// after a sign-up by email; nor has admin@acme.test, who owns the generic records: `e2e/rtl.spec.ts`
// takes a name that no record holds for a text that was not translated.
const PEOPLE = {
  'sales@acme.test': 'Marcus Feld',
  'viewer@acme.test': 'Priya Raman',
  'sales2@acme.test': 'Elena Duarte',
  'member@gallery.test': 'Nora Lind',
  // A workflow asks a person who is found by name.
  'sales@flows.test': 'Tomas Berg',
  'viewer@flows.test': 'Ines Falk',
};

/** The features `nordic` has by override; no plan is asked for them. */
export const NORDIC_FEATURES = [
  'org.units',
  'access.rules',
  'access.tags',
  'access.explain',
  'signin.network',
  'audit.log',
  'builder.role_preview',
];

/** Turns `NORDIC_FEATURES` on for one tenant by override; a second call changes nothing. */
export async function overrideNordicFeatures(sql, tenantId) {
  const features = JSON.stringify(Object.fromEntries(NORDIC_FEATURES.map((key) => [key, true])));
  await sql.unsafe(
    `insert into platform.tenant_overrides (tenant_id, features)
     values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update
       set features = platform.tenant_overrides.features || $2::jsonb`,
    [tenantId, features],
  );
}

const pad = (n, w = 2) => String(n).padStart(w, '0');

/** `--storage 1|2` (or `--storage=1|2`) of the arguments; default 2. Anything else is refused. */
export function storageFromArgs(argv) {
  const at = argv.indexOf('--storage');
  const inline = argv.find((a) => a.startsWith('--storage='));
  if (at === -1 && inline === undefined) return 2;
  const value = at === -1 ? inline.slice('--storage='.length) : argv[at + 1];
  if (value !== '1' && value !== '2') throw new Error(`seed: --storage takes 1 or 2, not ${value}`);
  return Number(value);
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/**
 * Why the database URLs of `env` cannot be seeded with `--urls-from-env`, or null: the roles
 * erp_migrator, erp_admin and erp_client need their platform and tenant URLs, and every database
 * URL of `env` must point at this machine, so a shell that holds a hosted address never seeds it.
 * The message names variables, never a value.
 */
export function localUrlsProblem(env) {
  for (const role of ['migrator', 'admin', 'client']) {
    try {
      readDbEnv(role, env);
    } catch (e) {
      if (e instanceof DbEnvError) return e.message;
      throw e;
    }
  }
  for (const [name, value] of Object.entries(env)) {
    if (!name.includes('DATABASE_URL') || !value) continue;
    let isLocal;
    try {
      isLocal = isOnThisMachine(value);
    } catch {
      return `${name} is not a URL`;
    }
    if (!isLocal) return `${name} does not point at this machine`;
  }
  return null;
}

/**
 * The order in which the seed fills the record types: by id, except that a type comes after the
 * types its required references point to, so a required reference always finds a record (a
 * template may give a type a required reference to a type with a higher id, as
 * `inbox_conversation` to `lead`). A cycle keeps the id order for the types left.
 */
export function seedOrder(types) {
  const left = [...types].sort((a, b) => (a.id < b.id ? -1 : 1));
  const ids = new Set(left.map((t) => t.id));
  const needs = (t) =>
    t.fields
      .filter(
        (f) =>
          f.required &&
          f.type === 'reference' &&
          f.targetTypeId !== t.id &&
          ids.has(f.targetTypeId),
      )
      .map((f) => f.targetTypeId);
  const out = [];
  const done = new Set();
  while (left.length > 0) {
    let at = left.findIndex((t) => needs(t).every((id) => done.has(id)));
    if (at < 0) at = 0;
    const [next] = left.splice(at, 1);
    out.push(next);
    done.add(next.id);
  }
  return out;
}

/**
 * The record types the seed makes records of: all but documents, their lines and their rows. A
 * document takes a legal entity and is numbered and posted, and its rows are the system's: made
 * up values would be no invoice, and no role of the template may create one.
 */
export function seededTypes(types) {
  return types.filter((t) => {
    const table = t.storage === 'table' && t.table !== undefined ? typedTable(t.table) : null;
    return !table?.document && !table?.parent;
  });
}

/** A value for a field of a seeded record; null where none is made. */
export function valueFor(field, type, i, ctx) {
  const n = i + 1;
  switch (field.type) {
    case 'text':
      // A country is its two-letter code: a type may have a rule that refuses anything else.
      if (field.key.replace(/^x_/, '') === 'country') return 'SE';
      return field.id === ctx.labelFieldId
        ? `${cap(type.key.replace(/^x_/, ''))} ${n}`
        : `${field.key.replace(/^x_/, '')} ${n}`;
    case 'longText':
      return `Seeded ${type.key.replace(/^x_/, '')} ${n}`;
    case 'number':
      return n;
    case 'money':
      return { amount: n * 10000, currency: 'EUR' };
    case 'date':
      return `2030-01-${pad(n)}`;
    case 'dateTime':
      return `2030-01-01T10:${pad(i)}:00Z`;
    case 'boolean':
      return i % 2 === 0;
    case 'choice':
      return field.options?.length ? field.options[i % field.options.length].id : null;
    case 'multiChoice':
      return field.options?.length ? [field.options[i % field.options.length].id] : null;
    case 'reference': {
      const pool = ctx.created.get(field.targetTypeId) ?? [];
      return pool.length > 0 ? pool[i % pool.length] : null;
    }
    case 'multiReference': {
      const pool = ctx.created.get(field.targetTypeId) ?? [];
      return pool.length > 0 ? [pool[i % pool.length]] : null;
    }
    case 'attachment':
      // A file id must name a stored file; the seed uploads none.
      return null;
    case 'orgUnit':
      // A unit id must name a live unit of the tenant; the seed makes none.
      return null;
    case 'legalEntity':
      // An entity id must name a legal entity of the tenant; the seed gives none.
      return null;
    case 'user':
      return ctx.ownerId;
    case 'email':
      return `${field.key.replace(/^x_/, '')}${n}@example.test`;
    case 'phone':
      return `+1415555${pad(n, 4)}`;
    case 'url':
      return `https://example.test/${field.key.replace(/^x_/, '')}/${n}`;
    default:
      return null;
  }
}

/** The features `fjord` has by override: no plan has them, and no other workspace. */
export const FJORD_FEATURES = ['ai.history', 'ai.actions', 'workflows.core'];

/** Switches `FJORD_FEATURES` on for a tenant by override; false when they were on already. */
export async function switchOnFjordFeatures(sql, tenantId) {
  const features = JSON.stringify(Object.fromEntries(FJORD_FEATURES.map((key) => [key, true])));
  const changed = await sql.unsafe(
    `insert into platform.tenant_overrides (tenant_id, features)
     values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update
       set features = platform.tenant_overrides.features || $2::jsonb
       where not platform.tenant_overrides.features @> $2::jsonb
     returning tenant_id`,
    [tenantId, features],
  );
  return changed.length > 0;
}

/**
 * The draft operations that give `fjord` its button workflow on `task`: it sets `done` as the
 * person who starts it, whatever their role. None when the workspace has an object of that key.
 */
export function fjordOps({ existing, template, newId }) {
  const key = 'x_close_task';
  if (existing.some((o) => o.kind === 'workflow' && o.key === key)) return [];
  const type = template.find((o) => o.kind === 'record_type' && o.key === 'task');
  const done = template.find(
    (o) => o.kind === 'field' && o.key === 'done' && o.body.typeId === type?.id,
  );
  if (!type || !done) throw new Error('seed: the template has no field done on the type task');
  const step = newId();
  const body = {
    name: { en: 'Close the task' },
    enabled: true,
    trigger: { kind: 'button', typeId: type.id },
    runAs: { kind: 'trigger' },
    start: step,
    steps: [
      {
        id: step,
        type: 'updateRecord',
        target: { kind: 'trigger' },
        values: { [done.id]: { formula: 'TRUE' } },
      },
    ],
  };
  return [{ op: 'add', object: { id: newId(), kind: 'workflow', key, body } }];
}

/**
 * Fills every record type of `types` through `store` until it has `perType` records, with
 * `valueFor`; answers how many it made. `only`: just the type of that key. `leaveOut`: the keys of
 * the types that get none; a reference to one of them takes a record it has already.
 */
export async function fillRecords(store, types, { ownerId, perType, only, leaveOut = [] }) {
  const ordered = seedOrder(types).filter((t) => !only || t.key === only);
  const created = new Map();
  for (const type of ordered) {
    const have = await store.list({ typeId: type.id, limit: 200 });
    created.set(
      type.id,
      have.rows.map((r) => r.id),
    );
  }
  let made = 0;
  for (const type of ordered) {
    if (leaveOut.includes(type.key)) continue;
    const ids = created.get(type.id);
    const ctx = { created, ownerId, labelFieldId: type.labelFieldId };
    for (let i = ids.length; i < perType; i++) {
      const values = {};
      for (const field of type.fields) {
        const v = valueFor(field, type, i, ctx);
        if (v !== null) values[field.id] = v;
      }
      const row = await store.create(type.id, { values });
      ids.push(row.id);
      made++;
    }
  }
  return made;
}

/** A command line or environment the seed refuses, before it opens a connection. */
class SeedRefusal extends Error {}

/** What the command line asks for: `{ storage, target }`, `target` undefined with `--urls-from-env`. */
function optionsOf(argv, env) {
  try {
    const storage = storageFromArgs(argv);
    const target = targetFromArgs(argv);
    if (!argv.includes('--urls-from-env')) {
      commandEnv(target ?? 'dev'); // refuses an unknown target
      return { storage, target: target ?? 'dev' };
    }
    if (target !== undefined) {
      throw new Error('seed: --urls-from-env and --target do not go together');
    }
    const problem = localUrlsProblem(env);
    if (problem) throw new Error(`seed: --urls-from-env: ${problem}`);
    return { storage };
  } catch (e) {
    throw new SeedRefusal(e.message);
  }
}

/**
 * `pnpm seed` as a function: 0 when seeded, 1 when refused or failed. What it prints of an error
 * holds no URL or password of `env` (KSB5). `seed` is replaced in tests.
 */
export async function runSeed({ argv = [], env = process.env, log = console.error, seed = main }) {
  const clean = standbyCleaner(env);
  try {
    await seed(optionsOf(argv, env));
    return 0;
  } catch (e) {
    log(e instanceof SeedRefusal ? clean(e.message) : errorText(e, clean));
    return 1;
  }
}

async function main({ storage, target }) {
  if (target !== undefined) Object.assign(process.env, localDbEnv(target));
  // Before anything is written: a hosted `TENANT_DATABASE_URL_<ID>` of the shell is still there.
  requireLocalDatabase();
  process.env.APP_DOMAIN = `${DOMAIN}:${PORT}`;
  process.env.APP_ENV ??= 'development';
  process.env.ADMIN_AUTH_SECRET ||= LOCAL_ADMIN_AUTH_SECRET;

  const { connectSeed } = await import('./connect.mjs');
  const { loadDbEnv } = await import('../../packages/db/src/env.ts');
  const db = await import('../../packages/db/src/index.ts');
  const { newId } = await import('../../packages/db/src/id.ts');
  const { BASIC_PLAN, seedPlan, seedPlatform } = await import('./platform.mjs');
  const { seedTemplate, templateFolders } = await import('./templates.mjs');
  const server = await import('../../packages/server/src/auth/index.ts');
  const { instanceOf } = await import('../../packages/server/src/auth/instance.ts');
  const { storeFile } = await import('../../packages/server/src/adapters/files.ts');
  const cfg = await import('../../packages/config/src/server/index.ts');
  const { CONFIG_SCHEMA_VERSION } = await import('../../packages/config/src/contract.ts');
  const { applyUpgrade } = await import('../../packages/server-admin/src/config/index.ts');
  const { provision } = await import('../../packages/server/src/provision.ts');
  const { setUserRoles } = await import('../../packages/permissions/src/server/index.ts');
  const { createRecordStore } = await import('../../packages/records/src/index.ts');
  const { GALLERY_FEATURES, galleryOps, readPageFiles } = await import('./gallery.mjs');
  const staffAuth = await import('../../packages/server-admin/src/auth/index.ts');

  // ---- platform and templates (as erp_admin) ----
  const sql = connectSeed(loadDbEnv('admin', process.env).platformUrl);
  try {
    const r = await seedPlatform(sql);
    await sql.begin((tx) => seedPlan(tx, BASIC_PLAN));
    console.log(`seed: ${r.features} features, plans ${r.plan} and ${BASIC_PLAN.key}`);
    const conn = {
      query: async (text, params = []) => (await sql.unsafe(text, params)).map((x) => ({ ...x })),
    };
    const actor = { userId: null, staffId: null, requestId: 'seed-templates' };
    for (const folder of templateFolders()) {
      const t = await seedTemplate(conn, actor, folder);
      console.log(`seed: template ${t.key} version ${t.version}`);
    }
  } finally {
    await sql.end({ timeout: 5 });
  }

  // ---- staff users of the admin app (as erp_admin) ----
  for (const staff of staffAuth.SEEDED_STAFF) {
    await staffAuth.ensureStaffUser(staff);
    console.log(`seed: staff ${staff.email} (${staff.roleKey}) with its test authenticator`);
  }

  const platform = db.platformApi();
  const crm = await platform.latest_template(TEMPLATE);
  if (!crm) throw new Error(`seed: template ${TEMPLATE} is not published`);
  const crmPin = { templateId: crm.templateId, version: crm.version };
  const crmDoc = typeof crm.doc === 'string' ? JSON.parse(crm.doc) : crm.doc;
  const crmObjects = crmDoc.objects;
  const roleOf = (key) => crmObjects.find((o) => o.kind === 'role' && o.key === key);
  const templateByKey = new Map(crmObjects.map((o) => [o.key, o]));

  const actorOf = (userId) => ({ userId, staffId: null, requestId: 'seed' });
  const hostOf = (name) => `${name}.${tenantHostDomain()}`;

  async function user(email) {
    const id = await server.findOrCreateUser(email);
    // As a user who has signed in before (an ordinary sign-in, no first-time cleanup).
    const context = await instanceOf(server.createAuth()).$context;
    const name = PEOPLE[email];
    await context.internalAdapter.updateUser(id, { emailVerified: true, ...(name && { name }) });
    return id;
  }

  async function ensureTenant(name, ownerId, planKey = PLAN) {
    const host = hostOf(name);
    const found = await platform.resolve_host(host);
    if (found) return found.tenantId;
    const signup = await platform.signup_create({
      id: newId(),
      email: `admin@${name}.test`,
      userId: ownerId,
      companyName: cap(name),
      subdomain: name,
      planKey,
      seats: SEATS,
    });
    return (await provision(signup.id, { domain: tenantHostDomain(), configStorage: storage }))
      .tenantId;
  }

  async function ensureConfig(tenantId, ownerId) {
    const tdb = db.getTenantDb(tenantId);
    const published = await cfg.getPublished(tdb);
    if (!published) {
      await cfg.commitVersion(tdb, actorOf(ownerId), {
        source: 'provision',
        expectedVersion: null,
        pins: [crmPin],
        doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
        storage,
      });
      return;
    }
    const pinned = published.pins.find((p) => p.templateId === crmPin.templateId);
    if (pinned && pinned.version < crmPin.version) {
      const [outcome] = await applyUpgrade([tenantId], crmPin, actorOf(null));
      if (!outcome?.ok) throw new Error(`seed: upgrading ${tenantId} failed: ${outcome?.message}`);
    }
  }

  async function ensureMember(tenantId, userId, roleIds) {
    if (!(await server.isMember(tenantId, userId))) {
      await server.addOrganizationMember(tenantId, userId);
    }
    await setUserRoles(db.getTenantDb(tenantId), actorOf(userId), userId, roleIds);
  }

  async function seedRecords(tenantId, adminId, options) {
    const runtime = await platform.tenant_runtime(tenantId);
    cfg.resetLoaderCaches();
    const access = await cfg.loadAccess({
      tenantId,
      user: { id: adminId },
      features: runtime?.features ?? [],
    });
    const store = createRecordStore({
      db: db.getTenantDb(tenantId),
      schema: access.schema,
      policy: access.policy,
      actor: actorOf(adminId),
    });
    return fillRecords(store, seededTypes(access.schema.types), { ownerId: adminId, ...options });
  }

  // `first` makes records of its own, before the generic ones, and answers the keys of the record
  // types it made them for: those get no generic records.
  async function seedCrmTenant(name, extraUsers, { planKey = PLAN, first = async () => [] } = {}) {
    const ownerId = await user(`admin@${name}.test`);
    const tenantId = await ensureTenant(name, ownerId, planKey);
    await server.provisionOrganization(tenantId, cap(name), ownerId, undefined, hostOf(name));
    await ensureConfig(tenantId, ownerId);
    const people = [
      ['admin', ownerId],
      ['sales', await user(`sales@${name}.test`)],
      ['viewer', await user(`viewer@${name}.test`)],
    ];
    for (const [role, id] of people) await ensureMember(tenantId, id, [roleOf(role).id]);
    for (const [email, role] of extraUsers) {
      await ensureMember(tenantId, await user(email), [roleOf(role).id]);
    }
    const leaveOut = await first({ tenantId, admin: ownerId, sales: people[1][1] });
    const made = await seedRecords(tenantId, ownerId, { perType: RECORDS_PER_TYPE, leaveOut });
    console.log(`seed: ${name} ready (${made} records made)`);
    return { tenantId, ownerId };
  }

  // acme's inbox and meetings: their features by override (no plan has them) and made-up leads,
  // conversations and bookings instead of the generic records of those types.
  async function acmeInbox({ tenantId, admin, sales }) {
    const sql = connectSeed(loadDbEnv('admin', process.env).platformUrl);
    try {
      await sql.unsafe(
        `insert into platform.tenant_overrides (tenant_id, features)
         values ($1::uuid, '{"inbox.core": true, "inbox.test": true, "inbox.ai.reply": true, "schedule.core": true, "calendar.view": true}'::jsonb)
         on conflict (tenant_id) do update
           set features = platform.tenant_overrides.features
             || '{"inbox.core": true, "inbox.test": true, "inbox.ai.reply": true, "schedule.core": true, "calendar.view": true}'::jsonb`,
        [tenantId],
      );
      console.log(
        'seed: acme has inbox.core, inbox.test, inbox.ai.reply, schedule.core and calendar.view',
      );
    } finally {
      await sql.end({ timeout: 5 });
    }
    // The test channel's secret is sealed with the key the local stack opens it with.
    process.env.TENANT_SECRETS_KEYS ||= LOCAL_TENANT_SECRETS_KEYS;
    const { INBOX_DEMO_TYPES, seedInboxDemo } = await import('./inbox-demo.mjs');
    const made = await seedInboxDemo({ tenantId, members: { admin, sales } });
    console.log(
      `seed: acme inbox ready (${made.messages} messages and ${made.bookings} meetings made)`,
    );
    return INBOX_DEMO_TYPES;
  }

  const acme = await seedCrmTenant('acme', [['sales2@acme.test', 'sales']], { first: acmeInbox });
  const globex = await seedCrmTenant('globex', []);
  await seedCrmTenant('basic', [], { planKey: BASIC_PLAN.key });
  await seedCrmTenant('flows', []);

  // acme's branding: a logo stored through storeFile and two colours, as branding.get reads them.
  const acmeRef = await platform.resolve_host(hostOf('acme'));
  if (!acmeRef?.branding?.logoFileId) {
    const logoFileId = await storeFile(db.getTenantDb(acme.tenantId), actorOf(acme.ownerId), {
      kind: 'logo',
      contentType: 'image/png',
      bytes: new Uint8Array(LOGO_PNG),
    });
    await db.platformApi('admin').branding_set(acme.tenantId, { logoFileId, colors: ACME_COLORS });
    console.log('seed: acme branding set');
  }

  // acme has the visual page editor (R57), CSV import and export, PDF of a record, the AI chat (R60), the
  // custom domain (R61) and search across record types by override, on top of plan `standard`, which
  // now holds them too (the override stays: the staff tests read it); connections (connectors.core,
  // http, slack), the timeline of a record (records.comments, records.history), print templates and the
  // notifications of a mention (notifications.inbox) by override only: no plan has them. So are the website
  // chat and the knowledge base (TUI18S01), for the browser tests, beside the inbox that `acmeInbox`
  // gave; not `knowledge.crawl`: no test may read a real site.
  {
    const sql = connectSeed(loadDbEnv('admin', process.env).platformUrl);
    try {
      await sql.unsafe(
        `insert into platform.tenant_overrides (tenant_id, features)
         values ($1::uuid, '{"editor.visual": true, "records.csv": true, "records.pdf": true, "ai.chat": true, "domains.custom": true, "records.search": true, "connectors.core": true, "connectors.http": true, "connectors.slack": true, "records.comments": true, "records.history": true, "print.templates": true, "notifications.inbox": true, "inbox.widget": true, "knowledge.core": true}'::jsonb)
         on conflict (tenant_id) do update
           set features = platform.tenant_overrides.features
             || '{"editor.visual": true, "records.csv": true, "records.pdf": true, "ai.chat": true, "domains.custom": true, "records.search": true, "connectors.core": true, "connectors.http": true, "connectors.slack": true, "records.comments": true, "records.history": true, "print.templates": true, "notifications.inbox": true, "inbox.widget": true, "knowledge.core": true}'::jsonb`,
        [acme.tenantId],
      );
      console.log(
        'seed: acme has editor.visual, records.csv, records.pdf, ai.chat, domains.custom, records.search, connectors.core, connectors.http, connectors.slack, records.comments, records.history, print.templates, notifications.inbox, inbox.widget and knowledge.core',
      );
    } finally {
      await sql.end({ timeout: 5 });
    }
  }

  // acme and globex look at the app as a role in the builder's preview, set a home page, an
  // order and blocks per role and edit their theme by override; no plan has
  // `builder.role_preview`, `builder.role_apps` or `builder.theme`.
  {
    const sql = connectSeed(loadDbEnv('admin', process.env).platformUrl);
    try {
      for (const t of [acme, globex]) {
        await sql.unsafe(
          `insert into platform.tenant_overrides (tenant_id, features)
           values ($1::uuid, '{"builder.role_preview": true, "builder.role_apps": true, "builder.theme": true}'::jsonb)
           on conflict (tenant_id) do update
             set features = platform.tenant_overrides.features
               || '{"builder.role_preview": true, "builder.role_apps": true, "builder.theme": true}'::jsonb`,
          [t.tenantId],
        );
      }
      console.log(
        'seed: acme and globex have builder.role_preview, builder.role_apps and builder.theme',
      );
      // Saved views, calculated fields and the builder's AI help: globex only, so that acme shows
      // each screen without them. No plan has them.
      await sql.unsafe(
        `insert into platform.tenant_overrides (tenant_id, features)
         values ($1::uuid, '{"views.core": true, "records.formulas": true, "ai.builder": true}'::jsonb)
         on conflict (tenant_id) do update
           set features = platform.tenant_overrides.features
             || '{"views.core": true, "records.formulas": true, "ai.builder": true}'::jsonb`,
        [globex.tenantId],
      );
      console.log('seed: globex has views.core, records.formulas and ai.builder');
    } finally {
      await sql.end({ timeout: 5 });
    }
  }

  // nordic: the workspace of the browser tests that need units, access rules, the network list or
  // the audit log, so none of them waits for the server to read another plan.
  {
    const nordic = await seedCrmTenant('nordic', [['branch@nordic.test', 'sales']]);
    const sql = connectSeed(loadDbEnv('admin', process.env).platformUrl);
    try {
      await overrideNordicFeatures(sql, nordic.tenantId);
      console.log(`seed: nordic has ${NORDIC_FEATURES.join(', ')}`);
    } finally {
      await sql.end({ timeout: 5 });
    }
  }

  // multi@demo.test: a member of both workspaces.
  const multiId = await user('multi@demo.test');
  for (const t of [acme, globex]) await ensureMember(t.tenantId, multiId, [roleOf('viewer').id]);

  // ---- gallery ----
  {
    const ownerId = await user('admin@gallery.test');
    const tenantId = await ensureTenant('gallery', ownerId);
    await server.provisionOrganization(tenantId, 'Gallery', ownerId, undefined, hostOf('gallery'));
    await ensureConfig(tenantId, ownerId);
    // The gallery has the features of its pages and browser tests by override: no plan has all of
    // them.
    {
      const features = JSON.stringify(Object.fromEntries(GALLERY_FEATURES.map((k) => [k, true])));
      const sql = connectSeed(loadDbEnv('admin', process.env).platformUrl);
      try {
        await sql.unsafe(
          `insert into platform.tenant_overrides (tenant_id, features)
           values ($1::uuid, $2::text::jsonb)
           on conflict (tenant_id) do update
             set features = platform.tenant_overrides.features || $2::text::jsonb`,
          [tenantId, features],
        );
        console.log(`seed: gallery has ${GALLERY_FEATURES.join(', ')}`);
      } finally {
        await sql.end({ timeout: 5 });
      }
    }
    const tdb = db.getTenantDb(tenantId);
    const actor = actorOf(ownerId);
    const published = await cfg.getPublished(tdb);
    const { ops, memberRoleId } = galleryOps({
      existing: published.doc.objects,
      template: templateByKey,
      pages: readPageFiles(),
    });
    const memberId = memberRoleId;
    if (ops.length > 0) {
      let view = await cfg.getDraft(tdb);
      for (let i = 0; i < ops.length; i += 200) {
        view = await cfg.applyDraftOps(tdb, actor, {
          expectedRev: view.rev,
          ops: ops.slice(i, i + 200),
        });
      }
      await cfg.publish(tdb, actor, {
        baseVersion: view.baseVersion,
        expectedRev: view.rev,
        note: 'seed: gallery',
      });
    }
    await ensureMember(tenantId, ownerId, [roleOf('admin').id]);
    await ensureMember(tenantId, await user('member@gallery.test'), [memberId]);
    const made = await seedRecords(tenantId, ownerId, { perType: GALLERY_ITEMS, only: 'x_item' });
    console.log(`seed: gallery ready (${made} items made)`);
  }

  // ---- fjord: the AI chat's own workspace; what it has already is neither made nor named again ----
  {
    const { tenantId, ownerId } = await seedCrmTenant('fjord', []);
    const sql = connectSeed(loadDbEnv('admin', process.env).platformUrl);
    try {
      if (await switchOnFjordFeatures(sql, tenantId)) {
        console.log(`seed: fjord has ${FJORD_FEATURES.join(', ')}`);
      }
    } finally {
      await sql.end({ timeout: 5 });
    }
    const tdb = db.getTenantDb(tenantId);
    const actor = actorOf(ownerId);
    const published = await cfg.getPublished(tdb);
    const ops = fjordOps({ existing: published.doc.objects, template: crmObjects, newId });
    if (ops.length > 0) {
      const draft = await cfg.getDraft(tdb);
      const view = await cfg.applyDraftOps(tdb, actor, { expectedRev: draft.rev, ops });
      await cfg.publish(tdb, actor, {
        baseVersion: view.baseVersion,
        expectedRev: view.rev,
        note: 'seed: fjord',
      });
      console.log('seed: fjord has the workflow "Close the task"');
    }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(await runSeed({ argv: process.argv.slice(2) }));
}
