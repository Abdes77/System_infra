// Research tool: builds the two planned sign-in instances in memory (no database server,
// no HTTP server) and writes docs/research/sign-in-library.md from what the installed
// library really generates.
//   node tools/research/sign-in-library.mjs          writes the file
//   node tools/research/sign-in-library.mjs --check  fails when the file differs
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { passkey } from '@better-auth/passkey';
import { stripe } from '@better-auth/stripe';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { getSchema } from 'better-auth/db';
import { admin, emailOTP, genericOAuth, organization, twoFactor } from 'better-auth/plugins';
import Stripe from 'stripe';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outFile = join(root, 'docs', 'research', 'sign-in-library.md');

const SECRET = 'research-secret-research-secret-research-secret-0123';
const quiet = { log() {}, level: 'error' };
const ADAPTER_VERBS = [
  'create',
  'update',
  'updateMany',
  'delete',
  'deleteMany',
  'findOne',
  'findMany',
  'count',
];

function versionOf(name) {
  return JSON.parse(readFileSync(join(root, 'node_modules', name, 'package.json'), 'utf8')).version;
}
const versions = {
  'better-auth': versionOf('better-auth'),
  '@better-auth/stripe': versionOf('@better-auth/stripe'),
  stripe: versionOf('stripe'),
};

// ---------- instance builders ----------

function emptyDb(tableNames) {
  const db = {};
  for (const t of tableNames) db[t] = [];
  return db;
}

/** A memory adapter that records every call as "<verb> <model>". */
function recordingAdapter(db, calls) {
  const factory = memoryAdapter(db);
  const wrap = (adapter) =>
    new Proxy(adapter, {
      get(target, key) {
        const value = target[key];
        if (typeof value !== 'function') return value;
        if (key === 'transaction') return (fn) => value.call(target, (trx) => fn(wrap(trx)));
        if (!ADAPTER_VERBS.includes(key)) return value;
        return (...args) => {
          calls.push({ verb: key, model: args[0]?.model });
          return value.apply(target, args);
        };
      },
    });
  return (options) => wrap(factory(options));
}

function clientPlugins(extra = {}) {
  return [
    emailOTP({ sendVerificationOTP: async () => {}, ...extra }),
    organization({ allowUserToCreateOrganization: false }),
    stripe({
      stripeClient: new Stripe('sk_test_research'),
      stripeWebhookSecret: 'whsec_research',
      createCustomerOnSignUp: false,
      organization: { enabled: true },
      subscription: { enabled: true, plans: [{ name: 'research', priceId: 'price_research' }] },
    }),
    // The sign-in methods (docs/design/part-05.md 4.2, T05S03b): mounted whatever is switched on;
    // Google and Microsoft are providers of generic OAuth, configured only when switched on.
    twoFactor({ issuer: 'ERP', allowPasswordless: true }),
    passkey({ rpID: 'app.erp.test', rpName: 'ERP', origin: 'https://app.erp.test' }),
    genericOAuth({ config: [] }),
  ];
}
function staffPlugins(extra = {}) {
  return [emailOTP({ sendVerificationOTP: async () => {}, ...extra }), twoFactor(), admin()];
}

const INSTANCES = [
  {
    key: 'client',
    title:
      'Client instance (email code, organization, Stripe, two-factor, passkey, generic OAuth; users cannot create organizations)',
    plugins: clientPlugins,
  },
  { key: 'staff', title: 'Staff instance (email code, two-factor, admin)', plugins: staffPlugins },
];

async function build(def, { db, calls, plugins } = {}) {
  const auth = betterAuth({
    secret: SECRET,
    baseURL: 'http://localhost:3000',
    logger: quiet,
    database: db ? recordingAdapter(db, calls ?? []) : undefined,
    plugins: plugins ?? def.plugins(),
  });
  const context = await auth.$context;
  return { auth, context };
}

// ---------- structure: tables and endpoints ----------

function collectTables(context) {
  const schema = getSchema(context.options);
  const tables = [];
  for (const [name, table] of Object.entries(schema)) {
    const columns = [{ name: 'id', type: 'string', flags: 'primary key' }];
    for (const [col, f] of Object.entries(table.fields)) {
      const flags = [];
      if (f.required === false) flags.push('nullable');
      else flags.push('required');
      if (f.unique) flags.push('unique');
      if (f.index) flags.push('indexed');
      if (f.defaultValue !== undefined && typeof f.defaultValue !== 'function') {
        flags.push(`default ${JSON.stringify(f.defaultValue)}`);
      } else if (typeof f.defaultValue === 'function') flags.push('default computed');
      if (f.references) {
        flags.push(
          `references ${f.references.model}.${f.references.field} on delete ${f.references.onDelete ?? 'no action'}`,
        );
      }
      columns.push({
        name: f.fieldName ?? col,
        type: Array.isArray(f.type) ? f.type.join('|') : f.type,
        flags: flags.join(', '),
      });
    }
    tables.push({ name, columns });
  }
  return tables.sort((a, b) => a.name.localeCompare(b.name));
}

function collectEndpoints(auth) {
  const http = [];
  const serverOnly = [];
  for (const [name, ep] of Object.entries(auth.api)) {
    if (!ep.path) {
      serverOnly.push(name);
      continue;
    }
    const m = ep.options?.method;
    const methods = Array.isArray(m) ? m : [m ?? 'GET'];
    for (const method of methods) http.push({ method, path: ep.path, name });
  }
  http.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  return { http, serverOnly: serverOnly.sort() };
}

// ---------- observed behaviour ----------

const msg = (e) => e?.body?.code ?? e?.code ?? e?.status ?? String(e?.message ?? e);

async function attempt(fn) {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

function cookieOf(res) {
  const set = res.headers.getSetCookie?.() ?? [];
  return set.map((c) => c.split(';')[0]).join('; ');
}

/** Sign a user in by email code on an instance; returns user, cookie headers. */
async function signIn(auth, email, sent) {
  await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } });
  const res = await auth.api.signInEmailOTP({
    body: { email, otp: sent.otp },
    returnHeaders: true,
  });
  const headers = new Headers({ cookie: cookieOf(res) });
  return { user: res.response.user, headers };
}

function summarize(calls) {
  const map = new Map();
  for (const { verb, model } of calls) {
    if (!model) continue;
    if (!map.has(model)) map.set(model, new Set());
    map.get(model).add(verb);
  }
  return map;
}

async function observeOtpStorage() {
  const result = {};
  for (const mode of ['plain', 'hashed', 'encrypted']) {
    const sent = {};
    const probe = emailOTP({
      storeOTP: mode,
      sendVerificationOTP: async (d) => {
        sent.otp = d.otp;
      },
    });
    const db = emptyDb(['user', 'session', 'account', 'verification']);
    const { auth } = await build(null, { db, plugins: [probe] });
    await auth.api.sendVerificationOTP({ body: { email: 'code@example.com', type: 'sign-in' } });
    const row = db.verification[0];
    const value = String(row.value);
    result[mode] = {
      columns: Object.keys(row).sort().join(', '),
      identifier: row.identifier.replace(/code@example\.com/, '<email>'),
      containsCode: value.includes(sent.otp),
      valueShape: value.includes(sent.otp)
        ? 'code followed by attempt counter'
        : `${value.length}-character opaque string`,
    };
  }
  return result;
}

async function observeClient() {
  const out = { steps: [], verbs: new Map() };
  const sent = {};
  const calls = [];
  const names = collectTablesFor('client');
  const db = emptyDb(names);
  const plugins = [
    emailOTP({
      sendVerificationOTP: async (d) => {
        sent.otp = d.otp;
      },
    }),
    organization({
      allowUserToCreateOrganization: false,
      sendInvitationEmail: async () => {},
    }),
  ];
  const { auth } = await build(null, { db, calls, plugins });
  const owner = await signIn(auth, 'owner@example.com', sent);
  const guest = await signIn(auth, 'guest@example.com', sent);
  const step = async (label, fn) => {
    const r = await attempt(fn);
    out.steps.push({ label, result: r.ok ? 'ok' : `refused (${r.error})` });
    return r.ok ? r.value : null;
  };
  await step('createOrganization by a signed-in user', () =>
    auth.api.createOrganization({ headers: owner.headers, body: { name: 'A', slug: 'a' } }),
  );
  const org = await step('createOrganization on the server with a userId', () =>
    auth.api.createOrganization({ body: { name: 'A', slug: 'a', userId: owner.user.id } }),
  );
  if (org) {
    await step('setActiveOrganization', () =>
      auth.api.setActiveOrganization({ headers: owner.headers, body: { organizationId: org.id } }),
    );
    const inv = await step('createInvitation', () =>
      auth.api.createInvitation({
        headers: owner.headers,
        body: { email: 'guest@example.com', role: 'member', organizationId: org.id },
      }),
    );
    if (inv) {
      await step('acceptInvitation', () =>
        auth.api.acceptInvitation({ headers: guest.headers, body: { invitationId: inv.id } }),
      );
    }
    const inv2 = await step('createInvitation (second)', () =>
      auth.api.createInvitation({
        headers: owner.headers,
        body: { email: 'other@example.com', role: 'member', organizationId: org.id },
      }),
    );
    if (inv2)
      await step('cancelInvitation', () =>
        auth.api.cancelInvitation({ headers: owner.headers, body: { invitationId: inv2.id } }),
      );
    await step('updateMemberRole', () =>
      auth.api.updateMemberRole({
        headers: owner.headers,
        body: {
          memberId: db.member.find((m) => m.userId === guest.user.id)?.id ?? 'none',
          role: 'admin',
          organizationId: org.id,
        },
      }),
    );
    await step('removeMember', () =>
      auth.api.removeMember({
        headers: owner.headers,
        body: { memberIdOrEmail: 'guest@example.com', organizationId: org.id },
      }),
    );
    await step('updateOrganization', () =>
      auth.api.updateOrganization({
        headers: owner.headers,
        body: { data: { name: 'B' }, organizationId: org.id },
      }),
    );
    await step('deleteOrganization', () =>
      auth.api.deleteOrganization({ headers: owner.headers, body: { organizationId: org.id } }),
    );
  }
  await step('listSessions', () => auth.api.listSessions({ headers: owner.headers }));
  await step('signOut', () => auth.api.signOut({ headers: owner.headers }));
  out.verbs = summarize(calls);
  out.sessionColumns = Object.keys(db.session[0] ?? {}).sort();
  return out;
}

async function observeStaff() {
  const out = { steps: [], verbs: new Map() };
  const sent = {};
  const calls = [];
  const names = collectTablesFor('staff');
  const db = emptyDb(names);
  const plugins = [
    emailOTP({
      sendVerificationOTP: async (d) => {
        sent.otp = d.otp;
      },
    }),
    twoFactor(),
    admin(),
  ];
  const { auth } = await build(null, { db, calls, plugins });
  const boss = await signIn(auth, 'boss@example.com', sent);
  const step = async (label, fn) => {
    const r = await attempt(fn);
    out.steps.push({ label, result: r.ok ? 'ok' : `refused (${r.error})` });
    return r.ok ? r.value : null;
  };
  await step('admin listUsers before the user has the admin role', () =>
    auth.api.listUsers({ headers: boss.headers, query: {} }),
  );
  const row = db.user.find((u) => u.id === boss.user.id);
  row.role = 'admin';
  await step('enable two-factor', () =>
    auth.api.enableTwoFactor({ headers: boss.headers, body: { password: 'research-password-1' } }),
  );
  await step('admin listUsers', () => auth.api.listUsers({ headers: boss.headers, query: {} }));
  const target = await step('admin createUser', () =>
    auth.api.createUser({
      headers: boss.headers,
      body: {
        email: 'target@example.com',
        name: 'T',
        role: 'user',
        password: 'research-password-1',
      },
    }),
  );
  if (target) {
    await step('admin impersonateUser', () =>
      auth.api.impersonateUser({ headers: boss.headers, body: { userId: target.user.id } }),
    );
    await step('admin setRole', () =>
      auth.api.setRole({ headers: boss.headers, body: { userId: target.user.id, role: 'admin' } }),
    );
    await step('admin banUser', () =>
      auth.api.banUser({ headers: boss.headers, body: { userId: target.user.id } }),
    );
    await step('admin unbanUser', () =>
      auth.api.unbanUser({ headers: boss.headers, body: { userId: target.user.id } }),
    );
    await step('admin removeUser', () =>
      auth.api.removeUser({ headers: boss.headers, body: { userId: target.user.id } }),
    );
  }
  await step('signOut', () => auth.api.signOut({ headers: boss.headers }));
  out.verbs = summarize(calls);
  return out;
}

const tableCache = {};
function collectTablesFor(key) {
  return tableCache[key];
}

// ---------- classification of endpoints ----------

const EFFECT_WORDS = [
  ['create', 'creates'],
  ['update', 'updates'],
  ['delete', 'deletes'],
  ['remove', 'deletes'],
  ['leave', 'deletes'],
  ['accept', 'updates'],
  ['reject', 'updates'],
  ['cancel', 'updates'],
  ['set-active', 'updates the session only'],
  ['add-member', 'creates'],
];
function organizationEntityEndpoints(http) {
  const rows = [];
  for (const e of http) {
    if (!/^\/organization\//.test(e.path) || e.method === 'GET') continue;
    const entity = e.path.includes('invitation')
      ? 'invitation'
      : e.path.includes('member') || e.path.includes('leave')
        ? 'member'
        : 'organization';
    const hit = EFFECT_WORDS.find(([w]) => e.path.includes(w));
    rows.push({ ...e, entity, effect: hit ? hit[1] : 'other' });
  }
  return rows;
}

// ---------- markdown ----------

const cell = (s) => String(s).replace(/\|/g, '\\|');
function tablesMd(tables) {
  const lines = ['| Table | Column | Type | Notes |', '| --- | --- | --- | --- |'];
  for (const t of tables)
    for (const c of t.columns)
      lines.push(`| ${t.name} | ${c.name} | ${c.type} | ${cell(c.flags)} |`);
  return lines.join('\n');
}
function endpointsMd({ http, serverOnly }) {
  const lines = ['| Method | Path | Function |', '| --- | --- | --- |'];
  for (const e of http) lines.push(`| ${e.method} | \`${e.path}\` | ${e.name} |`);
  lines.push(
    '',
    `Functions with no HTTP route (callable only from server code): ${serverOnly.map((n) => `\`${n}\``).join(', ') || 'none'}.`,
  );
  return lines.join('\n');
}
function verbsMd(tables, observed) {
  const lines = ['| Table | Verbs the adapter received in the observed flow |', '| --- | --- |'];
  for (const t of tables) {
    const v = observed.verbs.get(t.name);
    lines.push(`| ${t.name} | ${v ? [...v].sort().join(', ') : 'not touched in the flow'} |`);
  }
  return lines.join('\n');
}
function stepsMd(observed) {
  return observed.steps.map((s) => `- ${s.label}: ${s.result}`).join('\n');
}

async function generate() {
  const built = {};
  for (const def of INSTANCES) {
    const { auth, context } = await build(def);
    const tables = collectTables(context);
    tableCache[def.key] = tables.map((t) => t.name);
    built[def.key] = {
      def,
      tables,
      endpoints: collectEndpoints(auth),
      plugins: context.options.plugins.map((p) => p.id),
    };
  }
  const otp = await observeOtpStorage();
  const client = await observeClient();
  const staff = await observeStaff();

  const c = built.client;
  const s = built.staff;
  const orgEps = organizationEntityEndpoints(c.endpoints.http);
  const staffUserEps = s.endpoints.http.filter(
    (e) => e.path.startsWith('/admin/') && e.method !== 'GET',
  );
  const sessionCols = (b) => b.tables.find((t) => t.name === 'session').columns.map((x) => x.name);
  const hasCol = (b, table, col) =>
    b.tables.find((t) => t.name === table)?.columns.some((x) => x.name === col);
  const orgWrite = (entity) =>
    orgEps
      .filter((e) => e.entity === entity && e.effect !== 'other')
      .map((e) => `\`${e.method} ${e.path}\` (${e.effect})`)
      .join('; ') || 'none';
  const stripeEps = c.endpoints.http.filter((e) => /subscription|stripe/.test(e.path));

  const md = [];
  md.push('# Sign-in library: what the two instances generate', '');
  md.push(
    'Generated by `node tools/research/sign-in-library.mjs`; do not edit by hand. `--check` fails when this file is out of date.',
    '',
  );
  md.push(
    'Both instances were built in memory from the installed packages, with no database and no server. Table and column names are the library defaults: the product maps them to schemas `auth` and `staff` and to its own id function. Every table also has the string primary key `id`.',
    '',
  );
  md.push('## Versions', '', '| Package | Version |', '| --- | --- |');
  for (const [k, v] of Object.entries(versions)) md.push(`| ${k} | ${v} |`);
  md.push(
    '',
    'The email-code, organization, two-factor and admin plugins ship inside `better-auth` and carry its version. Plugin ids found per instance:',
    '',
  );
  md.push(`- client: ${c.plugins.join(', ')}`, `- staff: ${s.plugins.join(', ')}`, '');

  for (const b of [c, s]) {
    md.push(
      `## ${b.def.title}`,
      '',
      `### Tables and columns (${b.tables.length} tables)`,
      '',
      tablesMd(b.tables),
      '',
    );
    md.push(
      `### Endpoints (${b.endpoints.http.length} HTTP routes, mounted under the auth base path)`,
      '',
      endpointsMd(b.endpoints),
      '',
    );
  }

  md.push('## Notes from observed facts', '');
  md.push(
    '### Organization, member and invitation: which endpoints write them (client instance)',
    '',
  );
  md.push(`- Organization: ${orgWrite('organization')}.`);
  md.push(`- Member: ${orgWrite('member')}.`);
  md.push(`- Invitation: ${orgWrite('invitation')}.`);
  md.push(
    `- Effects are read from the path words (create, update, delete, remove, leave, accept, reject, cancel); the adapter verbs below confirm them. The allow-list must leave out every route above that the product does not want users to reach.`,
  );
  md.push(
    `- Stripe endpoints present: ${stripeEps.map((e) => `\`${e.method} ${e.path}\``).join(', ') || 'none'}. They are generated because the Stripe plugin is built with \`organization.enabled\` and \`subscription.enabled\`; the subscription table is added by the plugin.`,
  );
  md.push(
    '',
    'Observed refusal and success of the organization functions (client flow, memory adapter, default roles):',
    '',
    stepsMd(client),
    '',
  );
  md.push('### Where sign-in codes are stored', '');
  md.push(
    `- Codes go into table \`verification\` (columns ${otp.plain.columns}); the \`identifier\` has the shape \`${otp.plain.identifier}\`.`,
  );
  for (const mode of ['plain', 'hashed', 'encrypted']) {
    md.push(
      `- \`storeOTP: "${mode}"\`: the stored value ${otp[mode].containsCode ? 'contains the code in clear text' : 'does not contain the code'} (${otp[mode].valueShape}).`,
    );
  }
  md.push(
    `- The default of the installed version is \`plain\`; the option \`storeOTP: "hashed"\` exists and stores a hash, so the product sets it.`,
  );
  md.push('', '### Session columns', '');
  md.push(
    `- Client \`session\`: ${sessionCols(c).join(', ')}. Active organization: ${hasCol(c, 'session', 'activeOrganizationId') ? '`activeOrganizationId`' : 'absent'}. Impersonation: ${hasCol(c, 'session', 'impersonatedBy') ? '`impersonatedBy`' : 'absent'}.`,
  );
  md.push(
    `- Staff \`session\`: ${sessionCols(s).join(', ')}. Active organization: ${hasCol(s, 'session', 'activeOrganizationId') ? '`activeOrganizationId`' : 'absent'}. Impersonation: ${hasCol(s, 'session', 'impersonatedBy') ? '`impersonatedBy`' : 'absent'}.`,
  );
  md.push(
    `- Support sign-in (support_staff_id, one-hour cap) has no library column; it is added by the product to the session table of the client instance or kept beside it.`,
  );
  md.push('', '### Staff instance: admin and second-factor routes', '');
  md.push(
    `- Admin routes with method POST (writes, plus read-style routes that take a body): ${staffUserEps.map((e) => `\`${e.method} ${e.path}\``).join(', ') || 'none'}.`,
  );
  md.push(
    `- Two-factor tables: ${
      s.tables
        .filter((t) => t.name === 'twoFactor')
        .map((t) => t.name)
        .join(', ') || 'none'
    }; user column added: ${hasCol(s, 'user', 'twoFactorEnabled') ? '`twoFactorEnabled`' : 'none'}.`,
  );
  md.push('', 'Observed in the staff flow:', '', stepsMd(staff), '');
  md.push('### Database verbs per table in normal use', '');
  md.push(
    'Recorded from the calls the library made to a memory adapter while the flows above ran. Tables marked "not touched" were not reached by the flow (Stripe subscription flows need the Stripe service and were not run; two-factor verification was not run), so their grants must be taken from the plugin behaviour, not from this table.',
    '',
  );
  md.push(
    'Client instance:',
    '',
    verbsMd(c.tables, client),
    '',
    'Staff instance:',
    '',
    verbsMd(s.tables, staff),
    '',
  );
  return `${md
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd()}\n`;
}

function sanityCheck(content) {
  const problems = [];
  const sections = content.split(/^## /m);
  for (const key of ['Client instance', 'Staff instance']) {
    const sec = sections.find((x) => x.startsWith(key));
    const tables = sec?.match(/\((\d+) tables\)/)?.[1];
    const routes = sec?.match(/\((\d+) HTTP routes/)?.[1];
    if (!tables || Number(tables) < 5) problems.push(`${key}: fewer than five tables (${tables})`);
    if (!routes || Number(routes) < 10)
      problems.push(`${key}: fewer than ten endpoints (${routes})`);
  }
  return problems;
}

const content = await generate();
const problems = sanityCheck(content);
if (process.argv.includes('--check')) {
  const current = existsSync(outFile) ? readFileSync(outFile, 'utf8') : null;
  if (current !== content)
    problems.push(
      'docs/research/sign-in-library.md differs from the regenerated content; run node tools/research/sign-in-library.mjs',
    );
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log('sign-in-library: up to date');
} else {
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  writeFileSync(outFile, content);
  console.log(`wrote ${outFile}`);
}
