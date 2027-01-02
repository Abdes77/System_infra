// The `grounds` of every `read` row, proven on data (TAS8S07ar; docs/design/part-46.md 4.1). Each
// row runs as the owner of tenant A of the isolation world with the input of the isolation
// registry, and once more for a page of one where it takes a `limit`. Every id of a record in the
// answer (inside a longer text, a key or a page's cursor too) must be named under its own type,
// every id named must be a record, and a text only a record holds asks for that record too. What the
// world leaves empty is filled here (`seed`): an empty answer proves nothing.
//
// The known case (docs/DECISIONS.md, TAS8S03): the value of a link field is the id of another
// record whose type the output does not say. Such an id may stay unnamed only there, in a record
// that is named itself; the last case prints how many it found.
import { AsyncLocalStorage } from 'node:async_hooks';
import { subscribe as listen, unsubscribe as unlisten } from 'node:diagnostics_channel';
import dns from 'node:dns';
import { Resolver } from 'node:dns/promises';
import { once } from 'node:events';
import http from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import { applyDraftOps, publish } from '@erp/config/server';
import type { JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { applyDeleteRules, type SchemaView } from '@erp/records';
import { recordTablesOf } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fixture, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { insertSql } from '../../../db/test/contract/support.ts';
import { type ActionResult, runAction } from '../../src/assistant/index.ts';
import { allRules } from '../../src/assistant/rules/index.ts';
import type { ActionRule, Grounds } from '../../src/assistant/rules/types.ts';
import { offeredAction } from '../../src/assistant/run.ts';
import { publishedSchema } from '../../src/inbox/binding.ts';
import { UNREAD_SCAN_MAX } from '../../src/inbox/leads.ts';
import { testApp } from '../../src/testing.ts';
import { ensureStandardPlan, testPlan } from '../billing/support.ts';
import { callAs } from '../isolation/api.ts';
import { entryOf, tenantProcedures, tenantRows } from '../isolation/registry.ts';
import {
  asTableOwner,
  changed,
  createWorld,
  type Fingerprint,
  fingerprint,
  refresh,
  type World,
} from '../isolation/world.ts';
import { contextOf } from './support.ts';

/** Calls that run side by side. */
const GROUP = 8;
const actor = { userId: null, staffId: null, requestId: 'grounds-seed' };

/**
 * The lists that stay empty in an answer that is right, by row, with the reason. A list that is
 * filled after all fails the row's case, so nothing stays here longer than it is true.
 */
const EMPTY: Record<string, { lists: string[]; why: string }> = {
  'finance.tax.settings.get': {
    lists: ['exemptionOptions', 'dropped'],
    why: 'the settings are those the pack writes; both lists hold codes of a pack',
  },
  'formulas.check': { lists: ['issues'], why: 'the formula is right; an issue is a code' },
  'inbox.ai.settings.get': { lists: ['issues'], why: 'the stored settings are valid' },
  'inbox.conversations.replyOptions': {
    lists: ['templates'],
    why: 'the conversation is none of WhatsApp; the list holds templates, and the row is `overflow`',
  },
  'inbox.leads.assessment.get': {
    lists: ['unconfirmed'],
    why: 'no fact of the lead comes from an email; the list holds keys, and the row is `overflow`',
  },
  'inbox.leads.settings.get': { lists: ['issues'], why: 'the stored settings are valid' },
  'inbox.settings.get': { lists: ['issues'], why: 'the binding fits the record types' },
  'invoicing.documents.calculate': {
    lists: ['issues'],
    why: 'the draft can be posted; one with an issue has no tax rows, and the row is `overflow`',
  },
  'knowledge.playbook.get': {
    lists: ['overriddenSections'],
    why: 'no playbook of the trade is published here; the list holds names of sections',
  },
  'print.preview': {
    lists: ['notices', 'strictProblems'],
    why: 'the template draws without a problem; the page is there, and the row is `overflow`',
  },
  'settings.module.get': { lists: ['issues'], why: 'the stored settings are valid' },
  'workflows.check': {
    lists: ['issues', 'features'],
    why: 'the workflow is right and needs no further feature; both lists hold codes and keys',
  },
  ...Object.fromEntries(
    ['inbox.leads', 'members.all', 'members.invitations', 'members.seats', 'people.all'].map(
      (view) => [
        `views.${view}`,
        {
          lists: ['hidden'],
          why: 'no column is hidden from the owner; the list holds column names',
        },
      ],
    ),
  ),
};

/** Inputs besides the registry's: answers that hold ids or values of records in another place. */
const MORE: Record<string, (w: World) => unknown[]> = {
  'records.totals': ({ shared }) =>
    [shared.refFieldId, shared.nameFieldId].map((field) => ({
      typeId: shared.sharedTypeId,
      groupBy: { field },
      measures: [{ fn: 'count' }],
    })),
  // No unread lead is the owner's own: an empty page, whose cursor holds the lead read last.
  'inbox.leads.list': ({ a }) => [{ filter: { unreadOnly: true, assignee: a.ids.ownerId } }],
};

const inputOf = (path: string): unknown => entryOf(path)?.input(w.a.ids);

type ReadRule = Extract<ActionRule, { class: 'read' }>;
const isRead = (rule: ActionRule | undefined): rule is ReadRule => rule?.class === 'read';
const READS = [...allRules()].flatMap(([path, rule]) => (isRead(rule) ? [{ path, rule }] : []));

/** One call and its answer; the first of a row has the input of `inputOf`. */
interface Run {
  input: unknown;
  result: ActionResult;
}
interface RecordOfA {
  typeId: string;
  /** Its texts that carry the tenant's name: no other text of the tenant is the same. */
  texts: string[];
}

const app = testApp();
let w: World;
let stripe: Awaited<ReturnType<typeof startStripeMock>> | undefined;
let schema: SchemaView;
const runs = new Map<string, Run[]>();
/** Every record of A by its id, removed ones too, read from the record tables. */
const records = new Map<string, RecordOfA>();
/** Unnamed values of link fields: the known case. */
const linked: string[] = [];
/** Everything of tenant A, before and after all the rows ran. */
const whole: { before?: Fingerprint; after?: Fingerprint } = {};
/** What left the process by `fetch` while they ran, as `POST api.example.com/path`. */
const sent: string[] = [];

/**
 * With the hosting set up as in production, a stand-in for its API that says no name is verified;
 * any other request goes where it was meant to.
 */
function watchRequests(): void {
  for (const name of ['API_TOKEN', 'PROJECT_ID', 'PORTAL_PROJECT_ID'])
    vi.stubEnv(`HOSTING_${name}`, `test-${name}`);
  const real = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const { method, url } = new Request(input, init);
    const { host, pathname } = new URL(url);
    sent.push(`${method} ${host}${pathname}`);
    if (host !== 'api.vercel.com') return real(input, init);
    return Response.json({ verified: false, misconfigured: true });
  });
}

/** A call of A's owner; without an input that of the registry. Throws when it is refused. */
async function call(path: string, ...given: [unknown?]): Promise<unknown> {
  const input = given.length > 0 ? given[0] : entryOf(path)?.input(w.a.ids);
  const place = { host: w.a.ids.host, cookie: w.a.owner.cookie };
  const { status, data } = await callAs(app, place, path, input);
  if (status !== 200) throw new Error(`seed: ${path} answered ${status} ${JSON.stringify(data)}`);
  return data;
}

/** A row of `tenant.<table>` of A: the one of its row factory with `values`. */
async function row(table: string, values: JsonObject = {}): Promise<void> {
  const { tenantId } = w.a.ids;
  const made = tenantRows[table]?.(tenantId);
  if (!made) throw new Error(`seed: no row factory of tenant.${table}`);
  const { text, params } = insertSql(table, { ...made.row, ...values });
  await asTableOwner(tenantId, text, params);
}

/** A subscription of A at the Stripe stand-in, which `billing.status` and `.plans` tell of. */
async function subscribe(mock: Awaited<ReturnType<typeof startStripeMock>>): Promise<void> {
  const { tenantId, subscriptionId } = w.a.ids;
  const customer = `cus_${newId()}`;
  const id = `sub_${newId()}`;
  await testPlan({ mock }, 'grounds', { unitAmount: 3000 });
  const made = structuredClone(fixture('customer.subscription.created').data.object);
  mock.state.customers.set(customer, { id: customer, object: 'customer', balance: 0 });
  // In the middle of its period, for a change is charged from now to the period's end.
  const now = Math.floor(Date.now() / 1000);
  const period = { current_period_start: now - 86_400, current_period_end: now + 86_400 };
  const items = { ...made.items, data: [{ ...made.items.data[0], ...period }] };
  mock.state.subscriptions.set(id, { ...made, id, customer, status: 'active', items });
  await withConn('migrator', 'platform', async (c) => {
    await c.query('update auth.organization set stripe_customer_id = $2 where id = $1::uuid', [
      tenantId,
      customer,
    ]);
    await c.query('update auth.subscription set stripe_subscription_id = $2 where id = $1::uuid', [
      subscriptionId,
      id,
    ]);
  });
}

/**
 * Links between records, one of them to a record removed since: the delete rules (the job
 * `records.links.apply`) empty that link, and the history names the removed record as the cause.
 */
async function seedLinks(): Promise<void> {
  const { shared } = w;
  const { sharedTypeId: typeId, nameFieldId, recordId, spareRecordId } = w.a.ids;
  // `records.search` of the registry asks for words that begin with "a".
  const name = `${w.a.sentinel} another record`;
  const gone = (await call('records.create', { typeId, values: { [nameFieldId]: name } })) as {
    id: string;
    version: number;
  };
  const link = async (values: Record<string, unknown>) => {
    await refresh(w.a);
    const expectedVersion = w.a.ids.recordVersion;
    await call('records.update', { typeId, id: recordId, expectedVersion, values });
  };
  await link({ [shared.refFieldId]: gone.id });
  await call('records.remove', { typeId, id: gone.id, expectedVersion: gone.version });
  const rules = { db: w.a.db, schema: await publishedSchema(w.a.ids.tenantId) };
  const emptied = await applyDeleteRules(rules, { typeId, recordId: gone.id, limit: 10 });
  if (emptied.handled !== 1) throw new Error(`seed: ${emptied.handled} links were emptied`);
  await link({ [shared.refFieldId]: spareRecordId, [shared.multiRefFieldId]: [spareRecordId] });
  await call('records.create', {
    typeId,
    values: { [nameFieldId]: `${w.a.sentinel} asked for`, [shared.refFieldId]: recordId },
  });
}

/**
 * As many unread leads as one call of `inbox.leads.list` reads, older than the world's and without
 * a record: the page ends there, and its cursor holds the world's lead, shown or not.
 */
async function seedUnread(): Promise<void> {
  await asTableOwner(
    w.a.ids.tenantId,
    `insert into tenant.inbox_lead_state (tenant_id, lead_id, type_id, unread_count, last_message_at)
     select s.tenant_id, made.id, s.type_id, 1, s.last_message_at - interval '1 day'
       from tenant.inbox_lead_state s cross join unnest($2::uuid[]) made(id)
      where s.lead_id = $1::uuid`,
    [w.a.ids.inboxLeadId, Array.from({ length: UNREAD_SCAN_MAX }, () => newId())],
  );
}

/** What the world has none of, so that no list of an answer is empty. */
async function seed(): Promise<void> {
  const { ids } = w.a;
  await seedLinks();
  await seedUnread();

  // A field of the shared type computed on read, and the state row of a stored one.
  await refresh(w.a);
  const view = await applyDraftOps(w.a.db, actor, {
    expectedRev: ids.draftRev,
    ops: [
      {
        op: 'add',
        object: {
          id: newId(),
          kind: 'field',
          key: 'x_g_length',
          body: {
            typeId: ids.sharedTypeId,
            type: 'number',
            name: { en: 'Length' },
            order: 90,
            computed: { formula: 'LEN(x_name) + 0 * YEAR(TODAY())' },
          },
        },
      },
    ],
  });
  await publish(w.a.db, actor, { baseVersion: ids.latestVersion, expectedRev: view.rev });

  await row('computed_fields', { field_id: ids.fieldId, type_id: ids.typeId });

  await call('domains.request');
  await call('portalDomains.request');
  // A working set, a call's path and a mail's reference can each hold the id of a record.
  await call('offline.workingSetSet', {
    typeId: ids.sharedTypeId,
    filter: {
      v: 1,
      root: { op: 'eq', left: { field: w.shared.refFieldId }, right: { value: ids.recordId } },
    },
    maxRows: 100,
  });
  await row('inbox_wa_templates', { channel_id: ids.inboxWaChannelId });
  await call('knowledge.playbook.override');
  await call('knowledge.profile.update');
  // The number `finance.vat.history` of the registry asks for.
  await row('tax_vat_checks', { country: 'DE', number: '123456788' });
  // A closed month of the company, so that `finance.periods.list` has a lock to answer.
  await call('finance.periods.lock');
  // What `invoicing.settings.get` answers besides numbers and switches.
  await call('invoicing.settings.set', {
    legalEntityId: ids.entityId,
    patch: { accounts: [{ kind: 'bankgiro', account: '5050-1055' }], footer: { en: 'Thank you' } },
  });
  // The payment of the posted invoice, voided: every text `invoicing.payments.list` can answer.
  await call('invoicing.payments.void', {
    id: ids.invoicePaymentId,
    reason: `${w.a.sentinel} void`,
  });
  // A currency with the world's manual rate and one that has no rate anywhere.
  await call('money.currencies.set', { codes: ['SEK', 'KWD'] });
  await asTableOwner(
    ids.tenantId,
    `update tenant.portal_users set record_type_id = $2::uuid, record_id = $3::uuid
      where id = $1::uuid`,
    [ids.portalUserId, ids.sharedTypeId, ids.recordId],
  );
  await row('connector_calls', { connection_id: ids.connectionId, path: `/items/${ids.recordId}` });
  await row('integration_oauth', { connection_id: ids.oauthConnectionId, scopes: ['read'] });
  await row('email_messages', { ref_kind: 'record', ref_id: ids.recordId });
  await row('email_senders');
  // Older than the one the registry's cursor names.
  await row('staff_access');
  await row('record_unique_fields', {
    field_id: ids.uniqueFieldId,
    type_id: ids.sharedTypeId,
    state: 'failed',
    duplicates: 2,
    sample: [ids.recordId, ids.spareRecordId],
  });
  await asTableOwner(
    ids.tenantId,
    `update tenant.imports set failed = 1, errors = $2::jsonb where id = $1::uuid`,
    [ids.importId, JSON.stringify([{ row: 2, field: 'x_name', message: 'invalid_type' }])],
  );
  await asTableOwner(
    ids.tenantId,
    `update tenant.print_outputs set notices = $2::jsonb where id = $1::uuid`,
    [ids.printOutputId, JSON.stringify([{ key: 'rows_cut', count: 1 }])],
  );
}

/** Reads the published types and every record of A as the owner of the tables. */
async function readRecords(): Promise<void> {
  const { tenantId } = w.a.ids;
  schema = await publishedSchema(tenantId);
  // Every type of the world and of the CRM template keeps its records in the one record table, but
  // for the invoice types, which have tables of their own.
  const typed = schema.types.filter((t) => t.storage !== 'json');
  expect(typed.map((t) => t.table).sort()).toEqual([
    'rt_invoice',
    'rt_invoice_line',
    'rt_invoice_tax',
  ]);
  const { records: table } = await recordTablesOf(w.a.db);
  const rows = await asTableOwner(
    tenantId,
    `select id::text as id, type_id::text as type_id, data from ${table}`,
  );
  for (const r of rows) {
    const texts = [...strings(r.data)].filter((s) => s.includes(w.a.sentinel));
    records.set(r.id as string, { typeId: r.type_id as string, texts });
  }
  for (const { id: typeId, table: own } of typed) {
    const typedRows = await asTableOwner(
      tenantId,
      `select id::text as id, to_jsonb(t) as data from tenant.${own} t where tenant_id = $1::uuid`,
      [tenantId],
    );
    for (const r of typedRows) {
      const texts = [...strings(r.data)].filter((s) => s.includes(w.a.sentinel));
      records.set(r.id as string, { typeId, texts });
    }
  }
}

/** Every text of a value, the keys of its objects included. */
function* strings(value: unknown): Generator<string> {
  if (typeof value === 'string') yield value;
  else if (typeof value === 'object' && value !== null) {
    for (const [key, v] of Object.entries(value)) {
      if (!Array.isArray(value)) yield key;
      yield* strings(v);
    }
  }
}

const UUIDS = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
/** The records whose id stands in a text, as it is or inside a cursor (base64url). */
function recordsIn(text: string): string[] {
  const inside = /^[A-Za-z0-9_-]{24,}$/.test(text)
    ? Buffer.from(text, 'base64url').toString('utf8')
    : '';
  const ids = `${text} ${inside}`.match(UUIDS) ?? [];
  return ids.map((id) => id.toLowerCase()).filter((id) => records.has(id));
}

interface Found {
  id: string;
  /** Set for the value of a link field: the record it stands in. */
  holder?: { typeId: string; id: string };
}
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The ids of records in an answer, and which of them are values of a link field. */
function idsIn(path: string, output: unknown, input: unknown): Found[] {
  const found: Found[] = [];
  /** The values by field of one record: a row's `values`, or the `changes` of its history. */
  const valuesOf = (values: Obj, holder: { typeId: string; id: string }) => {
    const fields = schema.types.find((t) => t.id === holder.typeId)?.fields ?? [];
    for (const [fieldId, value] of Object.entries(values)) {
      walk(fieldId);
      const def = fields.find((f) => f.id === fieldId);
      const link = def?.type === 'reference' || def?.type === 'multiReference';
      for (const text of strings(value)) {
        for (const id of recordsIn(text)) {
          const known = link && text === id && records.get(id)?.typeId === def.targetTypeId;
          found.push(known ? { id, holder } : { id });
        }
      }
    }
  };
  const walk = (value: unknown): void => {
    if (typeof value === 'string') found.push(...recordsIn(value).map((id) => ({ id })));
    else if (Array.isArray(value)) value.forEach(walk);
    else if (isObj(value)) {
      const { typeId, id, values, changes } = value;
      for (const [key, v] of Object.entries(value)) {
        walk(key);
        if (key === 'values' && isObj(values) && typeof typeId === 'string') {
          valuesOf(values, { typeId, id: String(id) });
        } else if (key === 'changes' && isObj(changes) && path === 'records.history') {
          valuesOf(changes, input as { typeId: string; id: string });
        } else walk(v);
      }
    }
  };
  walk(output);
  return found;
}

const names = (grounds: Grounds, typeId: string | undefined, id: string): boolean =>
  typeId !== undefined && (grounds[typeId] ?? []).includes(id);

/** What is wrong with the grounds of one answer; the known case goes into `linked`. */
function wrongWith(path: string, { input, result }: Run): string[] {
  if (!result.ok) return [`refused: ${JSON.stringify(result)}`];
  const { output, grounds } = result;
  if (grounds === 'overflow') return [];
  const wrong: string[] = [];
  for (const [typeId, ids] of Object.entries(grounds)) {
    for (const id of ids) {
      if (records.get(id)?.typeId !== typeId) wrong.push(`names ${id}, no record of ${typeId}`);
    }
  }
  for (const { id, holder } of idsIn(path, output, input)) {
    if (names(grounds, records.get(id)?.typeId, id)) continue;
    if (holder && names(grounds, holder.typeId, holder.id)) linked.push(`${path} ${id}`);
    else wrong.push(`holds the record ${id}, which it does not name`);
  }
  for (const text of strings(output)) {
    const owners = [...records].filter(([, r]) => r.texts.some((t) => text.includes(t)));
    if (owners.length > 0 && !owners.some(([id, r]) => names(grounds, r.typeId, id))) {
      wrong.push(`holds the value "${text}" of a record it does not name`);
    }
  }
  return wrong;
}

/** The lists of an answer that hold nothing; `output` for an answer that is nothing itself. */
function emptyIn(output: unknown): string[] {
  const nothing = (v: unknown) =>
    typeof v === 'object' && v !== null && Object.keys(v).length === 0;
  if (output === null || output === undefined || nothing(output)) return ['output'];
  return Object.entries(output as Obj)
    .filter(([, v]) => nothing(v))
    .map(([key]) => key);
}

const takesLimit = (path: string): boolean => {
  const input = offeredAction(path)?.input as { properties?: Obj } | null | undefined;
  return input?.properties?.limit !== undefined;
};

beforeAll(async () => {
  stripe = await startStripeMock({ port: 0, deliver: async () => ({ status: 200 }) });
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', stripe.url);
  await ensureStandardPlan();
  w = await createWorld(app);
  await subscribe(stripe);
  await seed();
  // `prepare` changes the tenant, so each runs alone, with what the one before it left, and before
  // every call.
  for (const { path } of READS) {
    const prepare = entryOf(path)?.prepare;
    if (!prepare) continue;
    await refresh(w.a);
    await prepare(
      (p, input) => callAs(app, { host: w.a.ids.host, cookie: w.a.owner.cookie }, p, input),
      w.a.ids,
    );
  }
  await refresh(w.a);
  await readRecords();

  const ctx = await contextOf(w.a.owner, w.a.ids.host);
  const calls = READS.flatMap(({ path }) => {
    const input = inputOf(path);
    const one = takesLimit(path) ? [{ ...(input as Obj | undefined), limit: 1 }] : [];
    const inputs = [input, ...one, ...(MORE[path]?.(w) ?? [])];
    const answers: Run[] = [];
    runs.set(path, answers);
    return inputs.map((given, at) => async () => {
      answers[at] = { input: given, result: await runAction(ctx, path, given, 'none') };
    });
  });
  watchRequests();
  whole.before = await fingerprint(w.a);
  for (let at = 0; at < calls.length; at += GROUP) {
    await Promise.all(calls.slice(at, at + GROUP).map((run) => run()));
  }
  whole.after = await fingerprint(w.a);
}, 180_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await stripe?.close();
});

describe('every read row only reads', () => {
  it('changes nothing of the tenant, in no table', () => {
    const { before, after } = whole;
    if (!before || !after) throw new Error('the rows did not run');
    expect(changed(before, after)).toEqual([]);
  });

  // Both lists ask the hosting for each name still pending, with a POST that verifies it there.
  it('F-54: asks no system outside to do something, and both lists of domains are asked for', async () => {
    expect(sent.filter((request) => !request.startsWith('GET '))).toEqual([]);
    const ctx = await contextOf(w.a.owner, w.a.ids.host);
    const before = sent.length;
    for (const path of ['domains.list', 'portalDomains.list']) {
      const unasked = await runAction(ctx, path, undefined, 'none');
      expect(unasked, path).toEqual({ ok: false, code: 'NOT_APPROVED' });
      expect(sent.length, path).toBe(before);
    }
    const asked = await runAction(ctx, 'domains.list', undefined, 'confirmed');
    expect(asked).toMatchObject({ ok: true });
    expect(sent.slice(before).some((request) => request.startsWith('POST '))).toBe(true);
  });
});

/**
 * Notes every name that is asked of the DNS, which needs no socket of ours, and answers none but those of
 * the databases: a name can carry a value out too. Gives back what undoes it.
 */
function watchDns(databases: ReadonlySet<string>, note: (what: string) => void): () => void {
  type Asks = Record<string, unknown>;
  const undo: (() => void)[] = [];
  for (const [of, isPromise] of [
    [dns, false],
    [dns.promises, true],
    [dns.Resolver.prototype, false],
    [dns.promises.Resolver.prototype, true],
  ] as const) {
    const asks = of as unknown as Asks;
    for (const [name, real] of Object.entries(asks)) {
      if (!/^(lookup|resolve|reverse)/.test(name) || typeof real !== 'function') continue;
      asks[name] = function (this: unknown, host: string, ...more: unknown[]) {
        if (databases.has(host)) return Reflect.apply(real, this, [host, ...more]);
        note(`dns ${host}`);
        const failure = Object.assign(new Error('no network'), { code: 'ENOTFOUND' });
        if (isPromise) return Promise.reject(failure);
        const done = more.at(-1) as (error: Error) => void;
        return void setImmediate(() => done(failure));
      };
      undo.push(() => {
        asks[name] = real;
      });
    }
  }
  // What a module imported by name follows.
  syncBuiltinESMExports();
  return () => {
    for (const each of undo) each();
    syncBuiltinESMExports();
  };
}

describe('every read row against a network that lets nothing out', () => {
  // A `read` runs unasked, so a planted text could send values out through one that hands its input to
  // an outside system (TAS1S05). Such a procedure is `always` or `never`.
  it('asks nobody; only the two of `billing`, which take no input, ask the payment provider', async () => {
    // Connection URLs only: `PGUSER=postgres` and the like are none.
    const urls = Object.values(process.env)
      .filter((value) => /^postgres(ql)?:\/\//.test(value ?? ''))
      .map((value) => new URL(value as string));
    const databases = new Set(urls.map(({ port }) => port || '5432'));
    // Of the row that began it, not of the one that runs by then: `billing.plans` asks for the price of
    // each plan side by side and ends with the first failure, while the other questions still set out.
    const began = new AsyncLocalStorage<string>();
    const asked: { row: string; what: string; stack: string }[] = [];
    const note = (what: string) => {
      const row = began.getStore() ?? 'outside every row';
      const frames = (new Error().stack ?? '').split('\n').slice(2);
      asked.push({ row, what, stack: frames.filter((f) => !f.includes('node:')).join('\n') });
    };
    const askedBy = (row: string) => asked.filter((a) => a.row === row).map((a) => a.what);
    vi.stubGlobal('fetch', async (input: string | URL | Request) => {
      note(`fetch ${new URL(input instanceof Request ? input.url : input).host}`);
      throw new TypeError('fetch failed');
    });
    // A request over a connection that is open already opens none.
    const overHttp = (message: unknown) => {
      const { request } = message as { request: http.ClientRequest };
      note(`http ${request.getHeader('host')}`);
    };
    listen('http.client.request.created', overHttp);
    // Every client that is not `fetch` opens its connections through this one method.
    const connect = net.Socket.prototype.connect;
    const spy = vi.spyOn(net.Socket.prototype, 'connect').mockImplementation(function (
      this: net.Socket,
      ...args: unknown[]
    ) {
      const [first] = args.flat() as { host?: string; port?: number }[];
      if (databases.has(String(first?.port))) {
        return (connect as (...a: unknown[]) => net.Socket).apply(this, args);
      }
      note(`connect ${first?.host}:${first?.port}`);
      // As a real one fails: later. At once, an HTTP client does not listen yet and waits for ever.
      setImmediate(() => this.destroy(new Error('no network')));
      return this;
    } as never);
    const ofDatabases = new Set(urls.map(({ hostname }) => hostname));
    const unwatch = watchDns(ofDatabases, note);
    const refusedRows: string[] = [];
    try {
      const ctx = await contextOf(w.a.owner, w.a.ids.host);
      // The stand-in sees every way out, and refuses all but a connection that is open already.
      await began.run('itself', async () => {
        await expect(fetch('https://example.com/')).rejects.toThrow('fetch failed');
        await expect(once(net.connect(443, 'example.com'), 'connect')).rejects.toThrow(
          'no network',
        );
        await expect(once(http.get('http://example.com/'), 'response')).rejects.toThrow(
          'Socket is closed',
        );
        await expect(dns.promises.resolveTxt('example.com')).rejects.toThrow('no network');
        await expect(new Resolver().resolveMx('example.com')).rejects.toThrow('no network');
      });
      // One that is over before its request sets out: the request is still its own.
      let setOut = () => {};
      const gate = new Promise<void>((resolve) => {
        setOut = resolve;
      });
      const late = began.run('one that is over', () =>
        gate.then(() => fetch('https://late.example.com/')).catch(() => {}),
      );
      for (const { path } of READS) {
        const report = () => {};
        const result = await began.run(path, async () => {
          setOut();
          await late;
          return runAction(ctx, path, inputOf(path), 'none', { report });
        });
        if (!result.ok) refusedRows.push(path);
      }
    } finally {
      unlisten('http.client.request.created', overHttp);
      unwatch();
      spy.mockRestore();
      watchRequests();
    }
    expect(askedBy('itself')).toEqual([
      'fetch example.com',
      'connect example.com:443',
      'connect example.com:80',
      'http example.com',
      'dns example.com',
      'dns example.com',
    ]);
    expect(askedBy('one that is over')).toEqual(['fetch late.example.com']);
    const billing = ['billing.plans', 'billing.status'];
    const known = ['itself', 'one that is over', ...billing];
    // Each with where it came from, for whoever reads a red run.
    const others = asked.filter(({ row }) => !known.includes(row));
    expect(others.map(({ row, what, stack }) => `${row}: ${what}\n${stack}`)).toEqual([]);
    // Every other one reached its end without a network.
    expect(refusedRows.filter((path) => !billing.includes(path))).toEqual([]);
    for (const path of billing) expect(offeredAction(path)?.input ?? null, path).toBeNull();
    for (const path of ['billing.preview', 'dataSources.rows']) {
      expect(READS.map((row) => row.path)).not.toContain(path);
    }
  }, 60_000);
});

describe('the grounds of every read row', () => {
  it('ran every read row of the registry', () => {
    const offered = tenantProcedures.filter(({ path }) => isRead(allRules().get(path)));
    expect([...runs.keys()].sort()).toEqual(offered.map((p) => p.path).sort());
    expect(READS.filter(({ path }) => !entryOf(path)).map((r) => r.path)).toEqual([]);
    const answered = [...runs].filter(([, answers]) => answers.every((run) => run.result.ok));
    expect(answered).toHaveLength(READS.length);
    const reads = new Set(READS.map((r) => r.path));
    for (const listed of [EMPTY, MORE]) {
      expect(Object.keys(listed).filter((path) => !reads.has(path))).toEqual([]);
    }
  });

  for (const { path, rule } of READS) {
    it(`${path} answers something and names every record in it`, () => {
      const answers = runs.get(path) ?? [];
      expect(answers.flatMap((run) => wrongWith(path, run))).toEqual([]);
      const first = answers[0]?.result;
      if (!first?.ok) throw new Error('refused');
      expect(emptyIn(first.output), 'its empty lists').toEqual(EMPTY[path]?.lists ?? []);
      // A row that names records proves it on one at least.
      if (typeof rule.grounds === 'function') expect(first.grounds).not.toEqual({});
    });
  }

  // A stored answer is shown again after its records were checked, and nothing checks a grant again.
  it("F-67: what stands behind a grant is 'overflow', whatever its row says", () => {
    const groundsOf = (path: string) =>
      (runs.get(path) ?? []).map(({ result }) => (result.ok ? result.grounds : 'refused'));
    const behind = READS.filter(({ path }) => offeredAction(path)?.meta.grant !== undefined);
    expect(behind.filter(({ rule }) => rule.grounds !== 'overflow').length).toBeGreaterThan(20);
    const wrong = behind.filter(({ path }) => groundsOf(path).some((g) => g !== 'overflow'));
    expect(wrong.map(({ path }) => path)).toEqual([]);
    // The handlers of `billing` ask for the billing user themselves.
    for (const path of ['billing.status', 'billing.plans']) {
      expect(new Set(groundsOf(path)), path).toEqual(new Set(['overflow']));
    }
  });

  // Without these answers the cases above would pass for a row that names neither.
  it('met a history with a cause, and a page of leads whose cursor holds a lead it does not show', () => {
    const outputs = (path: string) =>
      (runs.get(path) ?? []).map(({ result }) => (result.ok ? result.output : null));
    expect(JSON.stringify(outputs('records.history'))).toContain('"cause":{"kind":"link"');
    const page = outputs('inbox.leads.list').at(-1) as { items: unknown[]; nextCursor: string };
    expect(page.items).toEqual([]);
    // The one read last: of the world's two leads the one who wrote first.
    expect(recordsIn(page.nextCursor)).toEqual([w.a.ids.inboxOtherLeadId]);
  });

  it('leaves a linked record unnamed only as the value of a link field of a named one', () => {
    const rows = new Set(linked.map((l) => l.split(' ')[0]));
    process.stdout.write(
      `grounds: ${READS.length} read rows; ${linked.length} linked ids unnamed, in ${[...rows].join(', ')}\n`,
    );
    expect(linked.length).toBeGreaterThan(0);
  });
});
