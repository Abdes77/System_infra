// Helpers of the tests of the shelf of learned import profiles (track TIMPL1; the design is
// docs/design/part-40-changes.md, L3 to L9): a body with a planted word, planting an offer or a
// profile as the migrator (a bad body cannot come through a good server), the search for a word in
// every table of schema `platform`, the template the bodies fit, and two calls that meet at a lock.
// Used by the attack cases of both halves (`attack.test.ts` here and
// `packages/server/test/isolation/intake-profiles.test.ts`).
import type { DraftOp } from '@erp/config';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { pollUntil, withConn } from '@erp/db/testing';
import type { LearnedBody } from '@erp/server';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import { deleteTenant } from '../../src/procedures/delete.ts';

export const OFFERS = 'platform.intake_profile_offers';
export const PROFILES = 'platform.intake_profiles';

type Rows = Record<string, unknown>[];
export const asMigrator = (text: string, params: unknown[] = []): Promise<Rows> =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
export const asClient = (text: string, params: unknown[] = []): Promise<Rows> =>
  withConn('client', 'platform', (c) => c.query(text, params));

// ---------- words, signatures, bodies ----------

const hex = (): string => crypto.randomUUID().replaceAll('-', '');
/** Ten random letters: a header of five digits or more would read as data. */
export const letters = (): string =>
  [...hex().slice(0, 10)].map((c) => String.fromCharCode(97 + Number.parseInt(c, 16))).join('');
/** A header nobody else has: a familiar word it is not, and data it does not look like. */
export const plantedWord = (): string => `plantedheader${letters()}`;
/** A signature nobody else has: 64 lower-case hexadecimal characters. */
export const newSignature = (): string => hex() + hex();

export const TYPE_KEY = 'visitor';
export const FIELD_KEYS = ['name', 'badge'] as const;

/** A good body of one table: `name` from the familiar header "name", `badge` from `header`. */
export function bodyWith(header: string, signature: string, template = 'crm'): LearnedBody {
  return {
    version: 1,
    template,
    tables: [
      {
        id: 't1',
        signature,
        columnCount: 3,
        typeKey: TYPE_KEY,
        match: { by: 'field', fieldKey: 'name' },
        fields: [
          {
            fieldKey: 'name',
            from: ['name'],
            transform: { kind: 'text' },
            onError: 'skip_row',
          },
          {
            fieldKey: 'badge',
            from: [header],
            transform: { kind: 'text' },
            onError: 'skip_value',
          },
        ],
      },
    ],
  };
}

/** Publishes a template with the type and the two fields of `bodyWith`; gives its key. */
export async function publishTestTemplate(): Promise<string> {
  const actor = { userId: null, staffId: newId(), requestId: 'intake-profiles-test' };
  const key = `imp_${letters()}`;
  const typeId = newId();
  const add = (id: string, kind: string, objectKey: string, body: unknown) =>
    ({ op: 'add', object: { id, kind, key: objectKey, body } }) as DraftOp;
  await withConn('admin', 'platform', async (conn) => {
    const template = await createTemplate(conn, actor, { key, name: `Import ${key}` });
    await saveTemplateDraft(conn, actor, template.id, [
      add(typeId, 'record_type', TYPE_KEY, {
        name: { en: 'Visitor', sv: 'Besökare' },
        pluralName: { en: 'Visitors', sv: 'Besökare' },
        storage: 'json',
      }),
      add(newId(), 'field', 'name', {
        typeId,
        name: { en: 'Name', sv: 'Namn' },
        type: 'text',
        order: 10,
      }),
      add(newId(), 'field', 'badge', {
        typeId,
        name: { en: 'Badge', sv: 'Bricka' },
        type: 'text',
        order: 20,
      }),
    ]);
    await publishTemplateVersion(conn, actor, template.id);
  });
  return key;
}

// ---------- planting and reading rows ----------

export interface OfferToPlant {
  tenantId: string;
  offeredBy: string;
  signatures: string[];
  body: unknown;
  unfamiliar: string[];
}

/** An open offer, written as the migrator; gives its id. */
export async function plantOffer(offer: OfferToPlant): Promise<string> {
  const id = newId();
  await asMigrator(
    `insert into ${OFFERS} (id, tenant_id, offered_by, offered_at, state, signatures, body, unfamiliar)
     values ($1::uuid, $2::uuid, $3::uuid, now(), 'offered', $4::text[], $5::text::jsonb, $6::text[])`,
    [
      id,
      offer.tenantId,
      offer.offeredBy,
      offer.signatures,
      JSON.stringify(offer.body),
      offer.unfamiliar,
    ],
  );
  return id;
}

export interface ProfileToPlant {
  name: string;
  signatures: string[];
  /** Null for a withdrawn one. */
  body: unknown;
  state?: 'published' | 'retired' | 'withdrawn';
  /** The offers that stand behind it: they become `published`. */
  offers?: string[];
}

/** A profile as staff would have made it, written as the migrator; gives its id. */
export async function plantProfile(profile: ProfileToPlant): Promise<string> {
  const id = newId();
  const staffId = newId();
  await asMigrator(
    `insert into ${PROFILES}
       (id, name, version, state, signatures, body, published_by, published_at, updated_at)
     values ($1::uuid, $2, 1, $3, $4::text[], $5::text::jsonb, $6::uuid, now(), now())`,
    [
      id,
      profile.name,
      profile.state ?? 'published',
      profile.signatures,
      profile.body === null ? null : JSON.stringify(profile.body),
      staffId,
    ],
  );
  await asMigrator(
    `update ${OFFERS} set state = 'published', profile_id = $1::uuid, reviewed_by = $2::uuid,
            reviewed_at = now()
      where id = any($3::uuid[])`,
    [id, staffId, profile.offers ?? []],
  );
  return id;
}

export interface OfferRow {
  state: string;
  body: unknown;
  unfamiliar: string[];
  profile_id: string | null;
}
export async function offerRow(id: string): Promise<OfferRow | undefined> {
  const [row] = await asMigrator(
    `select state, body, unfamiliar, profile_id::text as profile_id from ${OFFERS}
      where id = $1::uuid`,
    [id],
  );
  return row as OfferRow | undefined;
}

export interface ProfileRow {
  id: string;
  state: string;
  version: number;
  body: unknown;
}
/** The profiles, of any state, that hold one of the signatures. */
export async function profilesWith(signatures: string[]): Promise<ProfileRow[]> {
  const rows = await asMigrator(
    `select id::text as id, state, version, body from ${PROFILES}
      where signatures && $1::text[] order by id`,
    [signatures],
  );
  return rows as unknown as ProfileRow[];
}

/** A whole row as text, for "unchanged byte for byte"; null when there is none. */
export async function rowText(table: string, id: string): Promise<string | null> {
  const [row] = await asMigrator(`select x::text as text from ${table} x where x.id = $1::uuid`, [
    id,
  ]);
  return (row?.text as string | undefined) ?? null;
}

/** The tables of schema `platform`, from the catalog, with a row that holds the word. */
export async function rowsHolding(word: string): Promise<string[]> {
  return withConn('migrator', 'platform', async (c) => {
    const tables = await c.query<{ name: string }>(
      `select format('%I.%I', n.nspname, r.relname) as name
         from pg_catalog.pg_class r join pg_catalog.pg_namespace n on n.oid = r.relnamespace
        where n.nspname = 'platform' and r.relkind in ('r', 'p', 'm') and not r.relispartition
        order by 1`,
    );
    const found = await c.query<{ name: string }>(
      tables
        .map(
          ({ name }) =>
            `select '${name}' as name
              where exists (select 1 from ${name} x where strpos(x::text, $1::text) > 0)`,
        )
        .join(' union all '),
      [word],
    );
    return found.map((r) => r.name).sort();
  });
}

/** Published profiles with one of the signatures and no `published` offer behind them. */
export async function unbacked(signatures: string[]): Promise<string[]> {
  const rows = await asMigrator(
    `select p.id::text as id from ${PROFILES} p
      where p.state = 'published' and p.signatures && $1::text[]
        and not exists (select 1 from ${OFFERS} o where o.profile_id = p.id and o.state = 'published')`,
    [signatures],
  );
  return rows.map((r) => String(r.id));
}

/** Removes what a file left: the offers of its tenants, the profiles whose name holds `run`. */
export async function forget(tenantIds: string[], run: string): Promise<void> {
  // The hook must not be what fails where the tables are missing: the cases say that.
  const [has] = await asMigrator('select to_regclass($1) is not null as tables', [OFFERS]);
  if (!has?.tables) return;
  await asMigrator(`delete from ${OFFERS} where tenant_id = any($1::uuid[])`, [tenantIds]);
  await asMigrator(`delete from ${PROFILES} where strpos(name, $1) > 0`, [run]);
}

// ---------- calls of the workspace's side ----------

export interface Refusal {
  code: string;
  message: string;
  /** Everything PostgreSQL says of the error besides its code. */
  text: string;
}
/** What a statement is refused with; null when it is not. */
export async function refusalOf(call: Promise<unknown>): Promise<Refusal | null> {
  try {
    await call;
    return null;
  } catch (error) {
    const e = error as Record<string, unknown>;
    const said = [e.message, e.detail, e.hint, e.where].filter((x) => x !== undefined);
    return { code: String(e.code), message: String(e.message), text: said.map(String).join('\n') };
  }
}

/** A workspace withdraws an offer, as its server does. */
export const withdraw = (tenantId: string, offerId: string): Promise<Rows> =>
  asClient('select platform_api.intake_profile_withdraw($1::uuid, $2::uuid) as answer', [
    tenantId,
    offerId,
  ]);

/**
 * Deletes a workspace, waiting long for the shelf: it has one lock for everybody, and a case that is
 * not about the limit of that wait (SHELF_WAIT_MS) may meet the other test files there.
 */
export const removeWorkspace = (tenantId: string) =>
  deleteTenant(tenantId, undefined, { shelfWaitMs: 30_000 });

// ---------- two calls that meet ----------

/**
 * The session that waits for a lock of one of `ahead`, not one of them. A call that ends without
 * waiting is an error: it took no lock.
 */
export function waiterOf(
  holder: SqlRunner,
  which: string,
  call: Promise<unknown>,
  ahead: number[],
): Promise<number> {
  let ended = false;
  const end = () => {
    ended = true;
  };
  call.then(end, end);
  return pollUntil(async () => {
    const over = ended;
    const [waiter] = await holder.query<{ pid: number }>(
      `select l.pid from pg_catalog.pg_locks l
        where not l.granted and l.pid <> all($1::int[])
          and pg_catalog.pg_blocking_pids(l.pid) && $1::int[]
          -- not an index built concurrently by another file: it waits for every open one
          and l.locktype <> 'virtualxid'
        limit 1`,
      [ahead],
    );
    if (!waiter && over) {
      throw new Error(`intake_profile race: the ${which} call ended without waiting`);
    }
    return waiter?.pid;
  });
}

/**
 * Holds the row of an offer in a transaction of the test, starts `first`, starts `second` once a
 * session waits for the held row, lets the row go once another session waits behind one of the
 * two, and gives both answers. A call that ends without waiting fails the race: it took no lock.
 * `pg_locks` says who waits, so nothing here rests on time. (The shelf has one advisory lock for
 * everybody: a session of another test file may be the second that waits. The outcome is the same,
 * because `first` already holds that lock.)
 */
export function meetAt<A, B>(
  offerId: string,
  first: () => Promise<A>,
  second: () => Promise<B>,
): Promise<[A, B]> {
  return withConn('migrator', 'platform', async (holder) => {
    await holder.query('begin');
    const [held] = await holder.query<{ pid: number }>(
      `select pg_catalog.pg_backend_pid() as pid from ${OFFERS} where id = $1::uuid for update`,
      [offerId],
    );
    if (!held) throw new Error(`intake_profile race: no offer ${offerId}`);
    const one = first();
    const waiting = await waiterOf(holder, 'first', one, [held.pid]);
    const two = second();
    await waiterOf(holder, 'second', two, [held.pid, waiting]);
    await holder.query('commit');
    return Promise.all([one, two]);
  });
}
