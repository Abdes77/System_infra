// What the tests of the job `sites.entry` (track TWS8, step S03) share: a workspace with a record type
// for leads, what a stranger sends to its website, the queue's own runner, and what is left behind.
// Everybody here is made up, under `.example.test`.
import type { ConfigObject } from '@erp/config';
import { commitVersion, getPublished } from '@erp/config/server';
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  getTenantDb,
  type SqlRunner,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, type TestTenant, withConn } from '@erp/db/testing';
import { runJobsUntilIdle } from '@erp/jobs/testing';
import {
  createRecordStore,
  type RecordRow,
  type RecordStore,
  searchWords,
  type Values,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { recordTablesOf } from '@erp/records/testing';
import { publishedSchema } from '../../../src/binding/by-keys.ts';
import { readTenantValues, setTenantValue } from '../../../src/settings-module/store.ts';
import { type EntryInput, storeEntry } from '../../../src/sites/index.ts';
import { inChange } from '../seams-support.ts';
import { type MadeSite, makeSite, setFeatures, tenantSql } from '../support.ts';

export const actor: Actor = { userId: null, staffId: null, requestId: 'test-site-leads' };

export interface LeadIds {
  typeId: string;
  name: string;
  email: string;
  phone: string;
  /** A second text field: nobody binds it. */
  note: string;
}
export const leadIds = (): LeadIds => ({
  typeId: newId(),
  name: newId(),
  email: newId(),
  phone: newId(),
  note: newId(),
});

/** A workspace with a live website. */
export interface LeadSide {
  t: TestTenant;
  db: TenantDb;
  site: MadeSite;
  ids: LeadIds;
}

const en = (text: string) => ({ en: text });
export const fieldObject = (
  typeId: string,
  id: string,
  key: string,
  body: Record<string, unknown> = {},
): ConfigObject =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, name: en(key), order: 10, type: 'text', ...body },
  }) as unknown as ConfigObject;

/** A type `x_customer` with a name, an e-mail, a phone and a note: nothing its keys would find. */
export const leadObjects = (ids: LeadIds): ConfigObject[] => [
  {
    id: ids.typeId,
    kind: 'record_type',
    key: 'x_customer',
    rev: 1,
    body: {
      name: en('Customer'),
      pluralName: en('Customers'),
      storage: 'json',
      labelFieldId: ids.name,
    },
  } as unknown as ConfigObject,
  fieldObject(ids.typeId, ids.name, 'x_name', { required: true }),
  fieldObject(ids.typeId, ids.email, 'x_email', { type: 'email' }),
  fieldObject(ids.typeId, ids.phone, 'x_phone', { type: 'phone' }),
  fieldObject(ids.typeId, ids.note, 'x_note'),
];

/** Sets the workspace's own binding; null: by the keys. Its event queues what waits. */
export async function bind(
  { db }: Pick<LeadSide, 'db'>,
  ids: Pick<LeadIds, 'typeId' | 'name' | 'email' | 'phone'> | null,
): Promise<void> {
  const row = (await readTenantValues(db, 'sites')).find(({ key }) => key === 'binding');
  await setTenantValue(db, actor, {
    module: 'sites',
    key: 'binding',
    value:
      ids === null
        ? null
        : {
            lead: {
              typeId: ids.typeId,
              name: ids.name,
              email: ids.email,
              phone: ids.phone,
              assignee: null,
            },
          },
    expectedVersion: row?.version ?? null,
  });
}

/** A tenant with `core` alone, the feature of both jobs: none of the websites' own is on. */
export async function coreTenant(): Promise<TestTenant> {
  const t = await createTestTenant();
  await setFeatures(t.tenantId, { core: true });
  return t;
}

/** `bound: false`: nothing says which type is a lead. The jobs must be registered. */
export async function leadSide({ bound = true }: { bound?: boolean } = {}): Promise<LeadSide> {
  const t = await coreTenant();
  const db = getTenantDb(t.tenantId);
  const ids = leadIds();
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 2, objects: leadObjects(ids) },
  });
  const side = { t, db, site: await makeSite(t), ids };
  if (bound) await bind(side, ids);
  // What the configuration and the setting started.
  await work(side);
  return side;
}

/** Publishes the objects `change` makes of those that are published. */
export async function republish(
  { db }: Pick<LeadSide, 'db'>,
  change: (objects: ConfigObject[]) => ConfigObject[],
): Promise<void> {
  const published = await getPublished(db);
  if (!published) throw new Error('nothing is published');
  const doc = published.doc as unknown as { schemaVersion: 2; objects: ConfigObject[] };
  await commitVersion(db, actor, {
    source: 'upgrade',
    expectedVersion: published.version,
    pins: published.pins,
    doc: { ...doc, objects: change(doc.objects) },
  });
}

/** The same object with other values in its body. */
export const changed = (
  objects: ConfigObject[],
  id: string,
  over: { key?: string; body?: Record<string, unknown> },
): ConfigObject[] =>
  objects.map((object) =>
    object.id === id
      ? ({
          ...object,
          ...(over.key === undefined ? {} : { key: over.key }),
          rev: object.rev + 1,
          body: { ...object.body, ...over.body },
        } as unknown as ConfigObject)
      : object,
  );

// ---- people and what they send ----

let count = 0;
export interface Someone {
  name: string;
  email: string;
  phone: string;
}
/** Somebody nobody else in this process is. */
export function someone(): Someone {
  count += 1;
  const tag = newId().slice(-8);
  return {
    name: 'Anna Example',
    email: `anna-${count}-${tag}@customer.example.test`,
    phone: `+4670${String(2_000_000 + count)}`,
  };
}
/** `+46702000001` as people write it: the country in front, the blanks where they like them. */
export const spaced = (phone: string): string =>
  `${phone.slice(0, 3)} ${phone.slice(3, 5)} ${phone.slice(5, 8)} ${phone.slice(8, 10)} ${phone.slice(10)}`;
/** With the zero people dial at home left standing in brackets. */
export const homeZero = (phone: string): string => `${phone.slice(0, 3)} (0)${phone.slice(3)}`;
export const withZeros = (phone: string): string => `00${phone.slice(1)}`;

export const LANDING = 'https://www.example.test/offer?utm_source=paper&gclid=Click987';

export const entryInput = (side: LeadSide, over: Partial<EntryInput> = {}): EntryInput => ({
  site: { tenantId: side.t.tenantId, siteId: side.site.siteId, host: 'www.example.test' },
  ticket: {
    command: newId(),
    versionId: side.site.versionId,
    pageKey: 'home',
    sectionId: 'contact',
  },
  kind: 'form',
  reference: null,
  hold: false,
  person: someone(),
  answers: [{ label: 'Message', kind: 'message', value: 'Our roof leaks.' }],
  suspect: false,
  visitorId: null,
  landingUrl: null,
  consent: 'unknown',
  ...over,
});

/** Stores what somebody sent; the id of its entry. */
export const send = async (side: LeadSide, over: Partial<EntryInput> = {}): Promise<string> => {
  const given = entryInput(side, over);
  return (await inChange(side.t, (tx) => storeEntry(tx, given))).entryId;
};
/** The same with a person, whose e-mail or phone may be missing. */
export const sendAs = (
  side: LeadSide,
  person: Partial<EntryInput['person']>,
  over: Partial<EntryInput> = {},
): Promise<string> =>
  send(side, { person: { name: 'Anna Example', email: null, phone: null, ...person }, ...over });

// ---- running ----

export interface EntryRun {
  ref: string | null;
  outcome: string;
}
/**
 * The passes of a run that shares a workspace with a second process: its queue gives one job at a
 * time, and each one the other process has just then ends a pass.
 */
export const SHARED_PASSES = 5_000;
/** Runs what is due with the queue's own runner; the runs of `sites.entry`. */
export async function work(side: Pick<LeadSide, 't'>, maxPasses?: number): Promise<EntryRun[]> {
  const ran = await runJobsUntilIdle({
    tenantIds: [side.t.tenantId],
    ...(maxPasses === undefined ? {} : { maxPasses }),
  });
  return ran
    .filter(({ job }) => job === 'sites.entry')
    .map(({ ref, outcome }) => ({ ref, outcome }));
}

// ---- what is there ----

export type Entry = {
  id: string;
  state: string;
  type_id: string | null;
  record_id: string | null;
  lead_command_id: string | null;
  outcome_id: string | null;
  error_code: string | null;
  visitor_id: string | null;
  landing: string | null;
  consent: string;
  answers: unknown;
};
export const entriesOf = ({ db }: Pick<LeadSide, 'db'>): Promise<Entry[]> =>
  db.read((tx) =>
    tx.query<Entry>(
      'select e.* from tenant.site_entries e where e.tenant_id = $1::uuid order by e.id',
      [tx.tenantId],
    ),
  );
export async function entryOf(side: Pick<LeadSide, 'db'>, id: string): Promise<Entry> {
  const entry = (await entriesOf(side)).find((e) => e.id === id);
  if (!entry) throw new Error('no such entry');
  return entry;
}

/** The record store with every right, as a member who may do everything has it. */
export async function leadStore(side: Pick<LeadSide, 't' | 'db'>): Promise<RecordStore> {
  const schema = await publishedSchema(side.t.tenantId);
  return createRecordStore({ db: side.db, schema, policy: systemPolicy(), actor });
}
/** A lead a member writes down by hand. */
export async function staffLead(side: LeadSide, person: Partial<Someone>): Promise<RecordRow> {
  const { ids } = side;
  const values: Record<string, string> = { [ids.name]: person.name ?? 'By Hand' };
  if (person.email !== undefined) values[ids.email] = person.email;
  if (person.phone !== undefined) values[ids.phone] = person.phone;
  return (await leadStore(side)).create(ids.typeId, { id: newId(), values });
}

/**
 * Many leads at once, as rows with the text the record store indexes for them: its words, for the
 * database would read an address as one. In the order given, the last with the newest id.
 */
export async function plantLeads(
  { t, db, ids }: Pick<LeadSide, 't' | 'db' | 'ids'>,
  people: readonly Partial<Someone>[],
): Promise<string[]> {
  const { records } = await recordTablesOf(db);
  const rows = people.map(({ name = 'By Hand', email, phone }) => ({
    id: newId(),
    data: {
      [ids.name]: name,
      ...(email === undefined ? {} : { [ids.email]: email }),
      ...(phone === undefined ? {} : { [ids.phone]: phone }),
    },
    words: searchWords([name, email, phone].filter(Boolean).join(' ')).join(' '),
  }));
  const given = [t.tenantId, ids.typeId, JSON.stringify(rows)];
  await tenantSql(t, 'migrator', [
    [
      `insert into ${records} (tenant_id, id, type_id, data)
       select $1::uuid, r.id, $2::uuid, r.data
         from jsonb_to_recordset($3::jsonb) as r(id uuid, data jsonb)`,
      given,
    ],
    [
      `insert into tenant.search_index (tenant_id, type_id, record_id, tsv)
       select $1::uuid, $2::uuid, r.id, to_tsvector('simple', r.words)
         from jsonb_to_recordset($3::jsonb) as r(id uuid, words text)`,
      given,
    ],
    // The tables are counted again, as the server does by itself a minute after so many rows: until
    // then it plans the search as for an empty table.
    [`analyze ${records}`, []],
    ['analyze tenant.search_index', []],
  ]);
  return rows.map((row) => row.id);
}

export interface LeadNow {
  id: string;
  version: number;
  updatedAt: string;
  values: Values;
}
/** Every lead of the workspace that is not deleted, by id. */
export async function leadsOf(side: LeadSide, typeId = side.ids.typeId): Promise<LeadNow[]> {
  const store = await leadStore(side);
  const found: LeadNow[] = [];
  let cursor: string | undefined;
  do {
    const page = await store.list({ typeId, limit: 100, ...(cursor ? { cursor } : {}) });
    for (const { id, version, updatedAt, values } of page.rows) {
      found.push({ id, version, updatedAt, values });
    }
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return found.sort((a, b) => (a.id < b.id ? -1 : 1));
}
/** Those with this e-mail or phone as the store keeps them. */
export const leadsWith = async (side: LeadSide, value: string): Promise<LeadNow[]> =>
  (await leadsOf(side)).filter(({ values }) => Object.values(values).includes(value));

/** What the audit says was done to one object, in the order it was. */
export async function auditOf(side: Pick<LeadSide, 'db'>, objectId: string): Promise<string[]> {
  const rows = await side.db.read((tx) =>
    tx.query<{ action: string }>(
      `select a.action from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.object_id = $2 order by a.id`,
      [tx.tenantId, objectId],
    ),
  );
  return rows.map(({ action }) => action);
}

// ---- a second connection ----

/** Waits until `is` holds; fails with `what` after `limitMs`. */
export async function until(
  what: string,
  is: () => Promise<boolean>,
  limitMs = 8_000,
): Promise<void> {
  const end = Date.now() + limitMs;
  while (!(await is())) {
    if (Date.now() > end) throw new Error(`never came: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/**
 * Runs `take` in a transaction of a connection of its own and keeps it open, with its locks, until
 * `release` (commit) is called. Nobody of the product waits for it longer than a transaction may.
 */
export async function holding(
  { t }: Pick<LeadSide, 't'>,
  take: (c: SqlRunner) => Promise<unknown>,
): Promise<{ pid: number; release: () => Promise<void> }> {
  let letGo = (): void => {};
  const wanted = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  let ended: Promise<void> = Promise.resolve();
  const pid = await new Promise<number>((resolve, reject) => {
    ended = withConn('client', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const [own] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      await take(c);
      resolve(own?.pid as number);
      await wanted;
      await c.query('commit');
    });
    ended.catch(reject);
  });
  return {
    pid,
    release: async () => {
      letGo();
      await ended;
    },
  };
}
/**
 * The same with a change of the product, over a connection of the app: `apply` has run, and the
 * change is committed only when `release` is called. Shorter than a transaction may last.
 */
export async function changing(
  { t }: Pick<LeadSide, 't'>,
  apply: (tx: TenantWriteTx) => Promise<unknown>,
): Promise<{ pid: number; release: () => Promise<void> }> {
  let letGo = (): void => {};
  const wanted = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  let ended: Promise<void> = Promise.resolve();
  const pid = await new Promise<number>((resolve, reject) => {
    ended = inChange(t, async (tx) => {
      const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      await apply(tx);
      resolve(own?.pid as number);
      await wanted;
    });
    ended.catch(reject);
  });
  return {
    pid,
    release: async () => {
      letGo();
      await ended;
    },
  };
}
/** An entry's row, held. */
export const holdingEntry = (side: LeadSide, entryId: string) =>
  holding(side, (c) =>
    c.query(
      'select 1 from tenant.site_entries where tenant_id = $1::uuid and id = $2::uuid for update',
      [side.t.tenantId, entryId],
    ),
  );

/** The sessions that wait for the advisory lock `name` of `hashtextextended`. */
export async function waitingFor({ t }: Pick<LeadSide, 't'>, name: string): Promise<number> {
  return withConn('migrator', t.target, async (c) => {
    const [row] = await c.query<{ n: number }>(
      `select count(*)::int as n from pg_locks l
        where l.locktype = 'advisory' and not l.granted and l.objsubid = 1
          and l.database = (select oid from pg_database where datname = current_database())
          and ((l.classid::int8 << 32) | l.objid::int8) = hashtextextended($1, 0)`,
      [name],
    );
    return row?.n ?? 0;
  });
}
/** The sessions that wait for the one that `pid` is. */
export async function behind({ t }: Pick<LeadSide, 't'>, pid: number): Promise<number[]> {
  return withConn('migrator', t.target, async (c) => {
    const rows = await c.query<{ pid: number }>(
      `select a.pid from pg_stat_activity a
        where $1::int = any(pg_blocking_pids(a.pid)) order by a.pid`,
      [pid],
    );
    return rows.map((row) => row.pid);
  });
}
export const waitingBehind = async (side: Pick<LeadSide, 't'>, pid: number): Promise<number> =>
  (await behind(side, pid)).length;
